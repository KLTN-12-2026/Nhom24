import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { embedTexts } from '../src/ai/index.js';
import { embed } from '../src/ai/providers/llmProvider.js';
import * as mock from '../src/ai/providers/mock.js';
import { env } from '../src/config/env.js';
import { AiDailyStat, AppSetting, CandidateProfile, Job } from '../src/models/index.js';
import { setEnabled } from '../src/modules/ai/budget.js';
import { usageDay } from '../src/modules/ai/quota.js';
import {
  API,
  app,
  clearDb,
  createJob,
  createPublishedJob,
  registerAdmin,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
  fillGeneral,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const saved = {};
beforeEach(() => {
  saved.limit ??= env.AI_GLOBAL_DAILY_LIMIT;
  env.AI_GLOBAL_DAILY_LIMIT = 500;
});
afterEach(() => {
  env.AI_GLOBAL_DAILY_LIMIT = saved.limit;
  vi.restoreAllMocks();
});

const today = () => AiDailyStat.findOne({ day: usageDay() }).lean();

describe('embedding qua cầu dao ngân sách tổng (CONTRACT 7.9, v1.24)', () => {
  it('mỗi lần embed cộng đúng một lượt cho công cụ embedding, một lô vẫn là một lượt', async () => {
    await embedTexts(['một']);
    await embedTexts(['hai', 'ba', 'bốn']);
    const stat = await today();
    expect(stat.calls).toBe(2);
    expect(stat.byTool.embedding.calls).toBe(2);
  });

  it('hết ngân sách: embed ném AI_UNAVAILABLE (budget) và không gọi nhà cung cấp', async () => {
    env.AI_GLOBAL_DAILY_LIMIT = 1;
    const spy = vi.spyOn(mock, 'embed');
    await embed(['một']);
    expect(spy).toHaveBeenCalledTimes(1);
    await expect(embed(['hai'])).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
      details: [{ field: 'reason', message: 'budget' }],
    });
    expect(spy).toHaveBeenCalledTimes(1); // lần thứ hai bị chặn trước khi gọi
    const stat = await today();
    expect(stat.calls).toBe(1);
    expect(stat.blocked.budget).toBe(1);
  });

  it('công tắc admin tắt thì embed cũng bị chặn (lý do disabled)', async () => {
    await setEnabled(null, false);
    await expect(embed(['một'])).rejects.toMatchObject({ details: [{ field: 'reason', message: 'disabled' }] });
    expect((await today()).blocked.disabled).toBe(1);
    await AppSetting.deleteMany({});
  });

  it('lỗi nhà cung cấp được ghi vào failures nhưng vẫn tính lượt', async () => {
    vi.spyOn(mock, 'embed').mockRejectedValue(Object.assign(new Error('x'), { code: 'AI_UNAVAILABLE', reason: 'overloaded' }));
    await expect(embed(['một'])).rejects.toBeTruthy();
    const stat = await today();
    expect(stat.calls).toBe(1);
    expect(stat.failures.overloaded).toBe(1);
  });

  it('đóng cầu dao: lưu hồ sơ và tạo tin vẫn thành công, embedding để trống', async () => {
    env.AI_GLOBAL_DAILY_LIMIT = 0;
    const employer = await registerUser('employer');
    const job = await createJob(employer);
    expect(job.id).toBeTruthy();
    expect((await Job.findById(job.id).select('+embedding')).embedding ?? []).toHaveLength(0);

    const candidate = await registerUser('candidate');
    await fillGeneral(candidate.id);
    const put = await request(app)
      .put(`${API}/candidates/me`)
      .set(candidate.auth)
      .send({ headline: 'Lập trình viên', about: 'Làm backend với Node.js' });
    expect(put.status).toBe(200);
    const profile = await CandidateProfile.findOne({ userId: candidate.id }).select('+profileEmbedding');
    expect(profile.profileEmbedding ?? []).toHaveLength(0);
    expect(profile.embeddingHash).toBeFalsy(); // hash trống để tính bù khi cầu dao mở lại
  });

  it('đóng cầu dao: chấm điểm vẫn chạy, không có phần ngữ nghĩa và được đánh dấu rõ', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await CandidateProfile.updateOne({ userId: candidate.id }, { about: 'Backend Node.js', totalYearsExperience: 2 });
    const job = await createPublishedJob(employer);

    env.AI_GLOBAL_DAILY_LIMIT = 0;
    const res = await request(app).get(`${API}/ai/match/${job.id}`).set(candidate.auth);
    expect(res.status).toBe(200);
    const match = res.body.data;
    expect(match.semanticAvailable).toBe(false);
    expect(match.breakdown.semantic).toBe(0);
    expect(match.notes.join(' ')).toMatch(/embedding/);
    expect(typeof match.totalScore).toBe('number');

    const recs = await request(app).get(`${API}/ai/recommendations`).set(candidate.auth);
    expect([200, 422, 503]).toContain(recs.status);
    if (recs.status === 200) expect(recs.body.data.every((r) => r.result.semanticAvailable === false)).toBe(true);
  });

  it('còn ngân sách: kết quả có semanticAvailable = true', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await CandidateProfile.updateOne({ userId: candidate.id }, { about: 'Backend Node.js', totalYearsExperience: 2 });
    const job = await createPublishedJob(employer);
    const res = await request(app).get(`${API}/ai/match/${job.id}`).set(candidate.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.semanticAvailable).toBe(true);
  });

  it('trang theo dõi AI của admin hiện được công cụ embedding', async () => {
    await embedTexts(['một']);
    const admin = await registerAdmin();
    const res = await request(app).get(`${API}/admin/ai/stats`).set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.totals.byTool.embedding.calls).toBe(1);
  });
});
