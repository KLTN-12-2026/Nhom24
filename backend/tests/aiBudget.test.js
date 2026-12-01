import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateJson } from '../src/ai/providers/llmProvider.js';
import { MOCK_COVER_LETTER, MOCK_CV_REVIEW, setMockResponder } from '../src/ai/providers/mock.js';
import { AI_LIMITS } from '../src/config/constants.js';
import { env } from '../src/config/env.js';
import {
  aiBurstLimiter,
  aiDeviceLimiter,
  aiIpLimiter,
  registerDeviceLimiter,
} from '../src/middlewares/rateLimit.js';
import { AiDailyStat, AiUsage, AiUserDaily, AppSetting, CandidateProfile, Notification, User } from '../src/models/index.js';
import { getStats, systemStatus } from '../src/modules/ai/budget.js';
import { usageDay } from '../src/modules/ai/quota.js';
import { ApiError } from '../src/utils/ApiError.js';
import { deviceIdOf, hashDevice, hashIp } from '../src/utils/privacy.js';
import {
  API,
  DAY_MS,
  app,
  clearDb,
  createPublishedJob,
  registerAdmin,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const saved = {};
beforeEach(() => {
  for (const k of ['AI_GLOBAL_DAILY_LIMIT', 'AI_TOOLS_DAILY_LIMIT', 'AI_BURST_PER_MINUTE', 'AI_IP_HOURLY_LIMIT', 'AI_DEVICE_HOURLY_LIMIT', 'REGISTER_DEVICE_PER_HOUR', 'isTest']) {
    saved[k] ??= env[k];
  }
  env.AI_GLOBAL_DAILY_LIMIT = 500;
  env.AI_TOOLS_DAILY_LIMIT = 50;
});
afterEach(() => {
  setMockResponder(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.assign(env, saved);
});

const post = (user, path, body = {}) => request(app).post(`${API}/ai/${path}`).set(user.auth).send(body);

/** Ghi lại mọi lần gọi LLM; mặc định trả bản chấm CV / thư mẫu hợp lệ */
function spyLlm(handlers = {}) {
  const calls = [];
  setMockResponder(async (opts) => {
    const title = opts.jsonSchema?.title;
    calls.push(opts);
    if (handlers[title]) return handlers[title](opts);
    return structuredClone({ CvReview: MOCK_CV_REVIEW, CoverLetter: MOCK_COVER_LETTER }[title] ?? {});
  });
  return calls;
}

async function setup() {
  const employer = await registerUser('employer');
  const candidate = await registerCandidateWithCv();
  await CandidateProfile.updateOne({ userId: candidate.id }, { about: 'Lập trình viên backend, thích xây dựng API gọn gàng.', totalYearsExperience: 2 });
  const job = await createPublishedJob(employer, { title: 'Backend Developer', description: 'Phát triển API cho hệ thống tuyển dụng', requirements: 'Thành thạo Node.js' });
  // v1.24: tạo tin / lưu hồ sơ cũng tốn lượt embedding; các test dưới đây đếm lượt LLM nên xóa bộ đếm sau bước dựng dữ liệu
  await AiDailyStat.deleteMany({});
  await AiUserDaily.deleteMany({});
  return { employer, candidate, job };
}

const review = (user, jobId) => post(user, 'cv-reviews', { jobId, refresh: true });
const today = () => AiDailyStat.findOne({ day: usageDay() }).lean();

describe('cầu dao ngân sách AI tổng (AI_GLOBAL_DAILY_LIMIT)', () => {
  it('cộng đúng từng lượt, chạm ngưỡng thì trả bản mẫu lý do budget mà không gọi LLM, hoàn lượt cá nhân', async () => {
    const { candidate, job } = await setup();
    env.AI_GLOBAL_DAILY_LIMIT = 3;
    const calls = spyLlm();

    for (let i = 0; i < 3; i++) {
      const res = await review(candidate, job.id);
      expect(res.status).toBe(200);
      expect(res.body.data.aiGenerated).toBe(true);
    }
    expect(calls).toHaveLength(3);
    expect((await today()).calls).toBe(3);

    const blocked = await review(candidate, job.id);
    expect(blocked.status).toBe(200); // hệ thống vẫn chạy
    expect(blocked.body.data).toMatchObject({ aiGenerated: false, aiFailureReason: 'budget' });
    expect(calls).toHaveLength(3); // không gọi LLM thêm
    const stat = await today();
    expect(stat.calls).toBe(3); // không vượt ngưỡng
    expect(stat.blocked.budget).toBe(1);
    // lượt cá nhân của lần bị chặn đã được hoàn lại
    expect((await AiUsage.findOne({ userId: candidate.id, day: usageDay() })).count).toBe(3);
  });

  it('mọi công cụ AI cùng chia một ngân sách; công cụ bị chặn đều trả bản mẫu lý do budget', async () => {
    const { candidate, job } = await setup();
    env.AI_GLOBAL_DAILY_LIMIT = 0; // chặn hết
    const calls = spyLlm();

    const letter = await post(candidate, 'cover-letters', { jobId: job.id });
    expect(letter.status).toBe(200);
    expect(letter.body.data).toMatchObject({ aiGenerated: false, aiFailureReason: 'budget' });
    expect(letter.body.data.body ?? letter.body.data.text ?? JSON.stringify(letter.body.data)).toBeTruthy();

    const set = await post(candidate, 'interview-sets', { jobId: job.id });
    expect(set.status).toBe(200);
    expect(set.body.data).toMatchObject({ aiGenerated: false, aiFailureReason: 'budget' });
    expect(set.body.data.questions.length).toBeGreaterThanOrEqual(8); // vẫn luyện tập được bằng bản mẫu

    const advice = await post(candidate, 'advice', { targetRole: 'Backend Developer', targetCategory: 'it-software' });
    expect(advice.status).toBe(200);
    expect(advice.body.data.aiGenerated).toBe(false);

    expect(calls).toHaveLength(0);
    expect((await systemStatus()).budgetExhausted).toBe(true);
  });

  it('tự mở lại lúc 0h giờ Việt Nam: sang ngày mới thì đếm lại từ 0', async () => {
    const { candidate, job } = await setup();
    env.AI_GLOBAL_DAILY_LIMIT = 1;
    spyLlm();
    expect((await review(candidate, job.id)).body.data.aiGenerated).toBe(true);
    expect((await review(candidate, job.id)).body.data.aiFailureReason).toBe('budget');

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + DAY_MS + 60_000 });
    // token truy cập cũ đã quá hạn theo đồng hồ giả: đăng nhập lại ở "ngày mới"
    const login = await request(app).post(`${API}/auth/login`).send({ email: candidate.email, password: 'Password123' });
    const fresh = { auth: { Authorization: `Bearer ${login.body.data.accessToken}` } };
    const next = await review(fresh, job.id);
    expect(next.body.data.aiGenerated).toBe(true);
    expect(await AiDailyStat.countDocuments()).toBe(2);
  });

  it('cảnh báo đúng một lần khi đạt 80%: log và thông báo cho admin', async () => {
    const { candidate, job } = await setup();
    const admin = await registerAdmin();
    env.AI_GLOBAL_DAILY_LIMIT = 5; // 80% = 4 lượt
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    spyLlm();

    for (let i = 0; i < 3; i++) await review(candidate, job.id);
    expect(await Notification.countDocuments({ userId: admin.id, type: 'system' })).toBe(0);
    await review(candidate, job.id); // lượt thứ 4
    await review(candidate, job.id); // lượt thứ 5, không cảnh báo lần hai

    const notices = await Notification.find({ userId: admin.id, type: 'system' }).lean();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ link: '/admin/ai', meta: { calls: 4, limit: 5 } });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('[ai-budget]'))).toHaveLength(1);
    expect((await today()).warnedAt).toBeTruthy();
  });

  it('lỗi không làm hỏng thống kê: lượt lỗi vẫn tính và được ghi theo nhóm', async () => {
    const { candidate, job } = await setup();
    spyLlm({
      CvReview: () => {
        throw new ApiError('AI_UNAVAILABLE', 'quá tải', [{ field: 'reason', message: 'quota' }]);
      },
    });
    const res = await review(candidate, job.id);
    expect(res.body.data).toMatchObject({ aiGenerated: false, aiFailureReason: 'quota' });
    const stat = await today();
    expect(stat.calls).toBe(1);
    expect(stat.failures.quota).toBe(1);
    expect(stat.byTool.cv_review).toMatchObject({ calls: 1, results: 1, templates: 1 });
  });
});

describe('công tắc tạm tắt AI của admin', () => {
  it('chỉ admin đổi được; tắt thì mọi công cụ trả bản mẫu lý do disabled; bật lại là chạy', async () => {
    const { candidate, job } = await setup();
    const admin = await registerAdmin();
    const calls = spyLlm();
    const patch = (user, body) => request(app).patch(`${API}/admin/ai/settings`).set(user.auth).send(body);

    expect((await patch(candidate, { enabled: false })).status).toBe(403);
    expect((await patch(admin, { enabled: 'no' })).status).toBe(400);
    expect((await request(app).get(`${API}/admin/ai/settings`).set(admin.auth)).body.data).toEqual({ enabled: true });

    expect((await patch(admin, { enabled: false })).body.data).toEqual({ enabled: false });
    expect((await request(app).get(`${API}/ai/usage`).set(candidate.auth)).body.data.system).toEqual({ enabled: false, budgetExhausted: false });
    const off = await review(candidate, job.id);
    expect(off.body.data).toMatchObject({ aiGenerated: false, aiFailureReason: 'disabled' });
    expect(calls).toHaveLength(0);
    expect((await today()).blocked.disabled).toBe(1);

    await patch(admin, { enabled: true });
    expect((await review(candidate, job.id)).body.data.aiGenerated).toBe(true);
    expect(await AppSetting.countDocuments({ key: 'ai' })).toBe(1);
  });
});

describe('thống kê cho trang "Theo dõi AI"', () => {
  it('GET /admin/ai/stats: lượt theo ngày và công cụ, tỉ lệ bản mẫu, lỗi theo nhóm, người dùng nhiều nhất', async () => {
    const { candidate, job } = await setup();
    const other = await registerCandidateWithCv(2);
    const admin = await registerAdmin();
    env.AI_GLOBAL_DAILY_LIMIT = 10;
    spyLlm();
    await review(candidate, job.id);
    await review(candidate, job.id);
    await post(candidate, 'cover-letters', { jobId: job.id });
    spyLlm({ CvReview: () => { throw new ApiError('AI_UNAVAILABLE', 'x', [{ field: 'reason', message: 'overloaded' }]); } });
    await review(other, job.id);

    const get = (user, query = '') => request(app).get(`${API}/admin/ai/stats${query}`).set(user.auth);
    expect((await get(candidate)).status).toBe(403);
    expect((await get(admin, '?days=0')).status).toBe(400);
    expect((await get(admin, '?days=99')).status).toBe(400);

    const res = await get(admin);
    expect(res.status).toBe(200);
    const s = res.body.data;
    expect(s.today).toMatchObject({ day: usageDay(), calls: 4, limit: 10, percent: 40, warnPercent: 80, warned: false, exhausted: false });
    expect(s.enabled).toBe(true);
    expect(s.days).toHaveLength(AI_LIMITS.STATS_DEFAULT_DAYS);
    expect(s.days.at(-1)).toMatchObject({ day: usageDay(), calls: 4 });
    expect(s.days[0].calls).toBe(0);
    expect(s.totals.byTool.cv_review).toMatchObject({ calls: 3, results: 3, templates: 1 });
    expect(s.totals.byTool.cover_letter).toMatchObject({ calls: 1, results: 1, templates: 0 });
    expect(s.totals.templateRate).toBe(0.25);
    expect(s.totals.failures).toMatchObject({ quota: 0, overloaded: 1, config: 0, invalid_output: 0 });
    expect(s.topUsers[0]).toMatchObject({ userId: candidate.id, calls: 3 });
    expect(s.topUsers[1]).toMatchObject({ userId: other.id, calls: 1 });

    expect((await get(admin, '?days=3')).body.data.days).toHaveLength(3);
    expect((await getStats(2)).days).toHaveLength(2);
    expect(await AiUserDaily.countDocuments()).toBe(2);
  });
});

describe('giới hạn đầu vào và đầu ra từng công cụ', () => {
  it('gửi maxOutputTokens theo công cụ xuống provider', async () => {
    const { candidate, job } = await setup();
    const calls = spyLlm();
    await review(candidate, job.id);
    await post(candidate, 'cover-letters', { jobId: job.id });
    expect(calls[0].maxOutputTokens).toBe(AI_LIMITS.MAX_OUTPUT_TOKENS.cv_review);
    expect(calls[1].maxOutputTokens).toBe(AI_LIMITS.MAX_OUTPUT_TOKENS.cover_letter);
    const toolOf = { CvReview: 'cv_review', CoverLetter: 'cover_letter' };
    for (const c of calls) {
      expect(AI_LIMITS.PROMPT_MAX_CHARS[toolOf[c.jsonSchema.title]]).toBeGreaterThanOrEqual(c.system.length + c.prompt.length);
    }
  });

  it('mọi công cụ đã khai báo trần; lời gọi không khai báo dùng trần mặc định', async () => {
    const calls = spyLlm();
    await generateJson({ system: 's', prompt: 'p' });
    expect(calls[0].maxOutputTokens).toBe(AI_LIMITS.DEFAULT_MAX_OUTPUT_TOKENS);
    for (const tool of Object.keys(AI_LIMITS.PROMPT_MAX_CHARS)) {
      expect(AI_LIMITS.MAX_OUTPUT_TOKENS[tool], tool).toBeGreaterThan(0);
    }
  });

  it('từ chối prompt quá dài trước cầu dao: không gọi LLM, không tốn ngân sách', async () => {
    const calls = spyLlm();
    const prompt = 'a'.repeat(AI_LIMITS.PROMPT_MAX_CHARS.match_explain + 1);
    await expect(generateJson({ tool: 'match_explain', system: 's', prompt })).rejects.toMatchObject({ code: 'AI_PARSE_FAILED' });
    expect(calls).toHaveLength(0);
    expect(await today()).toBeNull();
  });

  it('câu trả lời phỏng vấn dài hơn 3000 ký tự bị từ chối ở validation', async () => {
    const { candidate, job } = await setup();
    spyLlm();
    const set = await post(candidate, 'interview-sets', { jobId: job.id });
    const res = await post(candidate, `interview-sets/${set.body.data.id}/answers`, { questionId: 'q1', answer: 'x'.repeat(3001) });
    expect(res.status).toBe(400);
  });
});

describe('giới hạn tần suất theo người dùng, IP, thiết bị', () => {
  const asProd = () => {
    env.isTest = false; // các bộ giới hạn bỏ qua khi chạy test; bật lại để thử việc gắn middleware
    env.AI_BURST_PER_MINUTE = 1000;
    env.AI_IP_HOURLY_LIMIT = 1000;
    env.AI_DEVICE_HOURLY_LIMIT = 1000;
  };
  const probe = (user, headers = {}) =>
    request(app).get(`${API}/ai/recommendations`).set(user.auth).set(headers); // 422 CV_REQUIRED nhưng vẫn tính vào giới hạn
  const resetIp = () => ['::ffff:127.0.0.1', '127.0.0.1', '::1'].forEach((ip) => aiIpLimiter.resetKey(hashIp(ip)));

  it('bùng nổ: quá AI_BURST_PER_MINUTE lượt trong một phút thì 429, người khác không bị ảnh hưởng', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    asProd();
    env.AI_BURST_PER_MINUTE = 3;
    for (let i = 0; i < 3; i++) expect((await probe(a)).status).toBe(422);
    const limited = await probe(a);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect((await probe(b)).status).toBe(422);
    aiBurstLimiter.resetKey(`b:${a.id}`);
  });

  it('theo IP (đã băm): quá AI_IP_HOURLY_LIMIT thì 429 dù là người dùng khác', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    asProd();
    resetIp();
    env.AI_IP_HOURLY_LIMIT = 2;
    expect((await probe(a)).status).toBe(422);
    expect((await probe(b)).status).toBe(422);
    expect((await probe(a)).status).toBe(429);
    resetIp();
  });

  it('theo thiết bị: cùng X-Device-Id thì chung bộ đếm; không có mã hoặc mã sai định dạng thì bỏ qua', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    asProd();
    env.AI_DEVICE_HOURLY_LIMIT = 2;
    const device = { 'X-Device-Id': 'device-test-abcdef12' };
    expect((await probe(a, device)).status).toBe(422);
    expect((await probe(b, device)).status).toBe(422);
    expect((await probe(a, device)).status).toBe(429);
    expect((await probe(a)).status).toBe(422); // không gửi mã thiết bị
    expect((await probe(a, { 'X-Device-Id': 'x' })).status).toBe(422); // sai định dạng
    aiDeviceLimiter.resetKey(`d:${hashDevice({ get: () => device['X-Device-Id'], headers: {} })}`);
  });

  it('đăng ký: giới hạn thêm theo thiết bị', async () => {
    asProd();
    env.REGISTER_DEVICE_PER_HOUR = 2;
    const device = { 'X-Device-Id': 'device-register-xyz987' };
    const register = (n) =>
      request(app)
        .post(`${API}/auth/register`)
        .set(device)
        .send({ email: `d${n}@test.com`, password: 'Password123', fullName: 'Tên', role: 'candidate', acceptTerms: true });
    expect((await register(1)).status).toBe(201);
    expect((await register(2)).status).toBe(201);
    expect((await register(3)).status).toBe(429);
    registerDeviceLimiter.resetKey(`d:${hashDevice({ get: () => device['X-Device-Id'], headers: {} })}`);
  });

  it('không lưu IP thô: băm cố định 24 ký tự hex, đổi khóa thì đổi băm, mã thiết bị lạ bị bỏ', async () => {
    const h = hashIp('203.0.113.7');
    expect(h).toMatch(/^[0-9a-f]{24}$/);
    expect(h).not.toContain('203');
    expect(hashIp('203.0.113.7')).toBe(h);
    expect(hashIp('203.0.113.8')).not.toBe(h);
    const saveSecret = env.PRIVACY_HASH_SECRET;
    env.PRIVACY_HASH_SECRET = 'khoa-khac';
    expect(hashIp('203.0.113.7')).not.toBe(h);
    env.PRIVACY_HASH_SECRET = saveSecret;
    expect(deviceIdOf({ headers: { 'x-device-id': 'ok-device-1234' } })).toBe('ok-device-1234');
    expect(deviceIdOf({ headers: { 'x-device-id': '<script>' } })).toBeNull();
    expect(hashDevice({ headers: {} })).toBeNull();
  });

  it('nhật ký admin đăng nhập và log không chứa IP thô', async () => {
    await registerAdmin();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await request(app).post(`${API}/auth/admin/login`).send({ email: 'admin@test.com', password: 'Password123' });
    const line = info.mock.calls.flat().join('\n');
    expect(line).toMatch(/\[admin-login\] success email=admin@test\.com ip=[0-9a-f]{24}/);
    expect(line).not.toMatch(/127\.0\.0\.1|::1/);
    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
  });
});
