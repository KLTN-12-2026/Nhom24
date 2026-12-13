import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_MATCH_EXPLANATION, setMockResponder } from '../src/ai/providers/mock.js';
import { env } from '../src/config/env.js';
import { Application, CandidateProfile, Company, Job, MatchResult, User } from '../src/models/index.js';
import {
  API,
  app,
  bearer,
  clearDb,
  createJob,
  createPublishedJob,
  jobBody,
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
afterEach(() => {
  setMockResponder(null);
  env.LLM_PROVIDER = 'mock';
});

const breakAi = () => {
  env.LLM_PROVIDER = 'gemini'; // LLM_API_KEY rỗng trong test nên trả AI_UNAVAILABLE ngay, không gọi mạng
};

/** Đếm số lần LLM được gọi để viết explanation */
function countExplanationCalls() {
  const counter = { n: 0 };
  setMockResponder(async ({ jsonSchema }) => {
    if (jsonSchema?.title === 'MatchExplanation') counter.n++;
    return jsonSchema?.title === 'MatchExplanation' ? { ...MOCK_MATCH_EXPLANATION } : {};
  });
  return counter;
}

const get = (path, user) => request(app).get(`${API}${path}`).set(user.auth);

// Job khớp hoàn toàn skill của registerCandidateWithCv (Node.js) và job không khớp skill nào
const MATCHING = { title: 'Node.js Developer', requiredSkills: [{ name: 'Node.js' }], niceToHaveSkills: [], minYearsExperience: 0, minEducation: 'none' };
const UNRELATED = {
  title: 'Kế toán tổng hợp',
  description: 'Hạch toán kế toán',
  requirements: 'Excel, kế toán',
  category: 'finance-accounting',
  requiredSkills: [{ name: 'Kế toán' }],
  niceToHaveSkills: [],
};

const makePublic = (candidate) =>
  CandidateProfile.updateOne({ userId: candidate.id }, { isPublic: true, headline: 'Lập trình viên Node.js' });

describe('embedding khi tạo/sửa tin và hồ sơ', () => {
  it('tạo tin: lưu embedding + embeddingHash; sửa nội dung thì tính lại, sửa trường khác thì giữ nguyên', async () => {
    const employer = await registerUser('employer');
    const job = await createJob(employer);
    let doc = await Job.findById(job.id).select('+embedding');
    expect(doc.embedding).toHaveLength(env.EMBEDDING_DIM);
    const firstHash = doc.embeddingHash;
    expect(firstHash).toBeTruthy();

    await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ vacancies: 5 });
    expect((await Job.findById(job.id)).embeddingHash).toBe(firstHash);

    await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ description: 'Mô tả hoàn toàn mới' });
    doc = await Job.findById(job.id).select('+embedding');
    expect(doc.embeddingHash).not.toBe(firstHash);
    expect(doc.embedding).toHaveLength(env.EMBEDDING_DIM);
  });

  it('AI lỗi khi tạo tin: vẫn 201, để trống embeddingHash để tính lại sau', async () => {
    const employer = await registerUser('employer');
    breakAi();
    const res = await request(app).post(`${API}/jobs`).set(employer.auth).send(jobBody());
    expect(res.status).toBe(201);
    const doc = await Job.findById(res.body.data.id).select('+embedding');
    expect(doc.embeddingHash).toBeUndefined();
    expect(doc.embedding).toHaveLength(0);
  });

  it('sửa hồ sơ: tính embedding; AI lỗi thì vẫn 200 và để lại cờ tính lại', async () => {
    const candidate = await registerUser('candidate');
    await fillGeneral(candidate.id);
    let res = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ headline: 'Backend Developer' });
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty('profileEmbedding');
    let doc = await CandidateProfile.findOne({ userId: candidate.id }).select('+profileEmbedding');
    expect(doc.profileEmbedding).toHaveLength(env.EMBEDDING_DIM);

    breakAi();
    res = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ headline: 'Fullstack Developer' });
    expect(res.status).toBe(200);
    doc = await CandidateProfile.findOne({ userId: candidate.id });
    expect(doc.embeddingHash).toBeUndefined();
  });
});

describe('POST /jobs/:jobId/apply: điểm AI thật', () => {
  it('tính matchScore + matchBreakdown, không gọi LLM viết explanation', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const good = await createPublishedJob(employer, MATCHING);
    const bad = await createPublishedJob(employer, UNRELATED);
    const calls = countExplanationCalls();

    const goodApp = (await request(app).post(`${API}/jobs/${good.id}/apply`).set(candidate.auth).send({})).body.data;
    const badApp = (await request(app).post(`${API}/jobs/${bad.id}/apply`).set(candidate.auth).send({})).body.data;

    expect(goodApp.matchScore).toBeGreaterThan(badApp.matchScore);
    expect(badApp.matchScore).toBeLessThanOrEqual(40); // thiếu toàn bộ skill bắt buộc
    expect(goodApp.matchBreakdown).toMatchObject({
      totalScore: goodApp.matchScore,
      matchedSkills: ['nodejs'],
      missingRequiredSkills: [],
    });
    expect(goodApp.matchBreakdown.explanation).not.toBe(MOCK_MATCH_EXPLANATION.explanation);
    expect(calls.n).toBe(0);
  });

  it('AI lỗi: vẫn nộp được, điểm tính với semantic = 0 kèm ghi chú', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer, MATCHING);
    breakAi();

    const res = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    expect(res.status).toBe(201);
    expect(res.body.data.matchBreakdown.breakdown.semantic).toBe(0);
    expect(res.body.data.matchBreakdown.notes.join(' ')).toContain('embedding');
    expect(res.body.data.matchScore).toBe(res.body.data.matchBreakdown.totalScore);
  });

  it('tin đã đóng: JOB_NOT_OPEN, không tạo đơn', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer);
    await Job.updateOne({ _id: job.id }, { status: 'closed' });
    const res = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('JOB_NOT_OPEN');
    expect(await Application.countDocuments()).toBe(0);
  });

  it('employer mở chi tiết đơn: có explanation đầy đủ từ LLM và được cache; ứng viên chỉ thấy bản đã cache/câu mẫu', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer, MATCHING);
    const applied = (await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({})).body.data;
    const calls = countExplanationCalls();

    const own = await get(`/applications/${applied.id}`, candidate);
    expect(own.body.data.matchResult.explanation).not.toBe(MOCK_MATCH_EXPLANATION.explanation);
    expect(calls.n).toBe(0);

    const first = await get(`/applications/${applied.id}`, employer);
    expect(first.status).toBe(200);
    expect(first.body.data.matchResult.explanation).toBe(MOCK_MATCH_EXPLANATION.explanation);
    expect(first.body.data.matchResult.totalScore).toBe(applied.matchScore);
    expect(calls.n).toBe(1);

    await get(`/applications/${applied.id}`, employer);
    expect(calls.n).toBe(1); // lần hai lấy từ matchResults
    expect(await MatchResult.countDocuments()).toBe(1);

    // sau khi cache đã có, ứng viên cũng thấy bản đầy đủ
    const again = await get(`/applications/${applied.id}`, candidate);
    expect(again.body.data.matchResult.explanation).toBe(MOCK_MATCH_EXPLANATION.explanation);
  });
});

describe('chi tiết đơn chấm theo snapshot CV đã nộp', () => {
  it('hồ sơ đổi sau khi nộp không làm đổi MatchResult; cache theo hash của snapshot', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer, { ...MATCHING, niceToHaveSkills: [{ name: 'MongoDB' }] });
    const applied = (await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({})).body.data;
    expect(applied.cvSnapshot.parsedSnapshot.headline).toBe('Lập trình viên Node.js');

    // Sau khi nộp: thêm skill MongoDB và đổi headline. Nếu chấm theo hồ sơ hiện tại thì sẽ khớp thêm MongoDB.
    await request(app)
      .put(`${API}/candidates/me`)
      .set(candidate.auth)
      .send({ skills: [{ name: 'Node.js' }, { name: 'MongoDB' }, { name: 'Docker' }] });
    await CandidateProfile.updateOne({ userId: candidate.id }, { headline: 'Hoàn toàn khác' });
    const calls = countExplanationCalls();

    const first = await get(`/applications/${applied.id}`, employer);
    expect(first.body.data.matchResult).toMatchObject({
      matchedSkills: ['nodejs'],
      missingNiceToHave: ['mongodb'],
      totalScore: applied.matchScore,
      explanation: MOCK_MATCH_EXPLANATION.explanation,
    });
    expect(calls.n).toBe(1);

    const second = await get(`/applications/${applied.id}`, employer);
    expect(second.body.data.matchResult).toEqual(first.body.data.matchResult);
    expect(calls.n).toBe(1);
    expect(await MatchResult.countDocuments()).toBe(1);

    // /ai/match vẫn chấm theo hồ sơ hiện tại
    const current = await get(`/ai/match/${job.id}`, candidate);
    expect(current.body.data.matchedSkills).toEqual(['nodejs', 'mongodb']);
  });

  it('AI lỗi khi chấm snapshot: vẫn trả kết quả (semantic = 0), không cache', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer, MATCHING);
    const applied = (await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({})).body.data;
    await CandidateProfile.updateOne({ userId: candidate.id }, { headline: 'Đã đổi' });

    breakAi();
    const res = await get(`/applications/${applied.id}`, employer);
    expect(res.status).toBe(200);
    expect(res.body.data.matchResult.matchedSkills).toEqual(['nodejs']);
    expect(res.body.data.matchResult.breakdown.semantic).toBe(0);
    expect(await MatchResult.countDocuments()).toBe(0);
  });
});

describe('GET /ai/recommendations', () => {
  it('xếp theo totalScore giảm dần, bỏ tin đã ứng tuyển và tin không published, không lộ embedding', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const bad = await createPublishedJob(employer, UNRELATED);
    const good = await createPublishedJob(employer, MATCHING);
    const applied = await createPublishedJob(employer, { ...MATCHING, title: 'Đã nộp' });
    await createJob(employer, { ...MATCHING, title: 'Bản nháp' }); // draft
    await Job.create({
      ...jobBody(MATCHING),
      companyId: (await Job.findById(good.id)).companyId,
      employerId: employer.id,
      status: 'published',
      title: 'Hết hạn',
      deadline: new Date(Date.now() - 1000),
    });
    await request(app).post(`${API}/jobs/${applied.id}/apply`).set(candidate.auth).send({});

    const res = await get('/ai/recommendations', candidate);
    expect(res.status).toBe(200);
    const items = res.body.data;
    expect(items.map((i) => i.job.id)).toEqual([good.id, bad.id]);
    expect(items[0].result.totalScore).toBeGreaterThan(items[1].result.totalScore);
    expect(items[0].result).toMatchObject({ label: expect.any(String), matchedSkills: ['nodejs'] });
    expect(items[0].job.company).toMatchObject({ name: 'Công ty 1' });
    expect(items[0].job).not.toHaveProperty('embedding');
    expect(items[0].job).not.toHaveProperty('description');
    expect(JSON.stringify(res.body)).not.toContain('"embedding"');
  });

  it('lọc category/city, giới hạn limit (tối đa 30)', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await createPublishedJob(employer, { ...MATCHING, city: 'Hà Nội' });
    await createPublishedJob(employer, { ...MATCHING, city: 'Hồ Chí Minh' });
    await createPublishedJob(employer, UNRELATED);

    expect((await get('/ai/recommendations?limit=1', candidate)).body.data).toHaveLength(1);
    expect((await get('/ai/recommendations?category=finance-accounting', candidate)).body.data).toHaveLength(1);
    const hanoi = await get('/ai/recommendations?city=hà nội', candidate);
    expect(hanoi.body.data.map((i) => i.job.city)).toEqual(['Hà Nội']);
    expect((await get('/ai/recommendations?limit=1000', candidate)).status).toBe(200);
    expect((await get('/ai/recommendations?limit=abc', candidate)).body.error.code).toBe('VALIDATION_ERROR');
    expect((await get('/ai/recommendations?category=khac', candidate)).body.error.code).toBe('VALIDATION_ERROR');
  });

  it('hồ sơ trống: CV_REQUIRED', async () => {
    const candidate = await registerUser('candidate');
    const res = await get('/ai/recommendations', candidate);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CV_REQUIRED');
  });

  it('chưa có embedding và AI lỗi: AI_UNAVAILABLE; AI phục hồi thì tính bù embedding hồ sơ và tin', async () => {
    const employer = await registerUser('employer');
    breakAi();
    const job = await createPublishedJob(employer, MATCHING); // tạo lúc AI lỗi -> chưa có embedding
    env.LLM_PROVIDER = 'mock';
    const candidate = await registerCandidateWithCv(); // gắn thẳng vào DB -> chưa có embedding

    breakAi();
    const down = await get('/ai/recommendations', candidate);
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('AI_UNAVAILABLE');

    env.LLM_PROVIDER = 'mock';
    const ok = await get('/ai/recommendations', candidate);
    expect(ok.status).toBe(200);
    expect(ok.body.data[0].result.notes).toEqual([]); // đủ embedding nên không còn ghi chú thiếu embedding
    expect((await Job.findById(job.id).select('+embedding')).embedding).toHaveLength(env.EMBEDDING_DIM);
    const profile = await CandidateProfile.findOne({ userId: candidate.id }).select('+profileEmbedding');
    expect(profile.profileEmbedding).toHaveLength(env.EMBEDDING_DIM);
  });

  it('AI lỗi nhưng hồ sơ đã có embedding: vẫn trả gợi ý', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await createPublishedJob(employer, MATCHING);
    await get('/ai/recommendations', candidate); // tính bù embedding
    breakAi();
    const res = await get('/ai/recommendations', candidate);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
  });

  it('chỉ so khớp tối đa 300 tin mới nhất', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const seed = await createPublishedJob(employer, UNRELATED);
    const { companyId } = await Job.findById(seed.id);
    await Job.deleteMany({});

    const base = Date.now();
    const docs = Array.from({ length: 302 }, (_, i) => ({
      ...jobBody(i < 2 ? MATCHING : UNRELATED), // 2 tin cũ nhất là tin khớp nhất
      title: i < 2 ? `Cũ ${i}` : `Mới ${i}`,
      companyId,
      employerId: employer.id,
      status: 'published',
      createdAt: new Date(base - (302 - i) * 1000),
    }));
    await Job.insertMany(docs);

    const res = await get('/ai/recommendations?limit=30', candidate);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(30);
    expect(res.body.data.some((i) => i.job.title.startsWith('Cũ'))).toBe(false);
  });

  it('sai quyền và chưa đăng nhập', async () => {
    const employer = await registerUser('employer');
    expect((await get('/ai/recommendations', employer)).status).toBe(403);
    expect((await request(app).get(`${API}/ai/recommendations`)).status).toBe(401);
  });

  it('bị RATE_LIMITED khi vượt AI_RATE_LIMIT_PER_HOUR', async () => {
    const candidate = await registerUser('candidate');
    env.isTest = false; // aiLimiter bỏ qua khi chạy test; bật lại để kiểm tra việc gắn middleware
    const burst = env.AI_BURST_PER_MINUTE;
    env.AI_BURST_PER_MINUTE = 1000; // v1.23: ở đây chỉ thử hạn mức theo giờ, hạn mức bùng nổ có test riêng (aiBudget.test.js)
    try {
      for (let i = 0; i < env.AI_RATE_LIMIT_PER_HOUR; i++) {
        expect((await get('/ai/recommendations', candidate)).status).toBe(422);
      }
      const limited = await get('/ai/recommendations', candidate);
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
    } finally {
      env.isTest = true;
      env.AI_BURST_PER_MINUTE = burst;
    }
  });
});

describe('GET /ai/match/:jobId', () => {
  it('trả MatchResult đầy đủ có explanation, cache theo profileHash/jobHash', async () => {
    const employer = await registerUser('employer');
    await Company.updateOne({ ownerId: employer.id }, { verificationStatus: 'verified' }); // v1.27: công ty chưa verified sửa nội dung thì tin về chờ duyệt
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer, MATCHING);
    const calls = countExplanationCalls();

    const res = await get(`/ai/match/${job.id}`, candidate);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      label: expect.any(String),
      explanation: MOCK_MATCH_EXPLANATION.explanation,
      matchedSkills: ['nodejs'],
      missingRequiredSkills: [],
    });
    expect(res.body.data.breakdown.weights).toEqual({ skillMatch: 0.5, semantic: 0.3, experienceEducation: 0.2 });
    expect(calls.n).toBe(1);
    expect(await MatchResult.countDocuments()).toBe(1);

    const again = await get(`/ai/match/${job.id}`, candidate);
    expect(again.body.data).toEqual(res.body.data);
    expect(calls.n).toBe(1); // dùng lại cache

    // hồ sơ đổi -> profileHash đổi -> tính lại
    await request(app)
      .put(`${API}/candidates/me`)
      .set(candidate.auth)
      .send({ skills: [{ name: 'Node.js' }, { name: 'MongoDB' }] });
    await get(`/ai/match/${job.id}`, candidate);
    expect(calls.n).toBe(2);
    expect(await MatchResult.countDocuments()).toBe(1); // ghi đè, không nhân bản

    // tin đổi -> jobHash đổi -> tính lại
    await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ requirements: 'Yêu cầu mới: Node.js, Redis' });
    await get(`/ai/match/${job.id}`, candidate);
    expect(calls.n).toBe(3);
  });

  it('LLM viết explanation lỗi: vẫn trả kết quả với câu mẫu và không cache', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer, MATCHING);
    setMockResponder(async () => {
      throw new Error('LLM sập');
    });

    const res = await get(`/ai/match/${job.id}`, candidate);
    expect(res.status).toBe(200);
    expect(res.body.data.explanation).toContain('Khớp 1 kỹ năng');
    expect(await MatchResult.countDocuments()).toBe(0);
  });

  it('CV_REQUIRED khi chưa có CV đã phân tích', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const job = await createPublishedJob(employer);
    const res = await get(`/ai/match/${job.id}`, candidate);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CV_REQUIRED');
  });

  it('tin không tồn tại / chưa published: NOT_FOUND; id sai: VALIDATION_ERROR', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const draft = await createJob(employer);
    expect((await get(`/ai/match/${draft.id}`, candidate)).status).toBe(404);
    expect((await get('/ai/match/64b64b64b64b64b64b64b64b', candidate)).body.error.code).toBe('NOT_FOUND');
    expect((await get('/ai/match/abc', candidate)).body.error.code).toBe('VALIDATION_ERROR');
  });

  it('employer bị chặn', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    expect((await get(`/ai/match/${job.id}`, employer)).status).toBe(403);
  });
});

describe('GET /ai/candidates-for-job/:jobId', () => {
  async function setup() {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer, MATCHING);
    return { employer, job };
  }

  it('chỉ hồ sơ công khai, chưa ứng tuyển, ẩn email/phone, xếp theo điểm', async () => {
    const { employer, job } = await setup();
    const strong = await registerCandidateWithCv(1);
    const weak = await registerCandidateWithCv(2);
    const hidden = await registerCandidateWithCv(3); // không công khai
    await CandidateProfile.updateOne({ userId: hidden.id }, { isPublic: false }); // v1.23: mặc định đã là true nên tắt tường minh
    const appliedC = await registerCandidateWithCv(4);
    await CandidateProfile.updateOne({ userId: weak.id }, { skills: [{ name: 'Excel', normalized: 'excel', type: 'tool' }] });
    for (const c of [strong, weak, appliedC]) await makePublic(c);
    await request(app).post(`${API}/jobs/${job.id}/apply`).set(appliedC.auth).send({});

    const res = await get(`/ai/candidates-for-job/${job.id}`, employer);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    const [first, second] = res.body.data;
    expect(first.fullName).toBe('candidate 1');
    expect(second.fullName).toBe('candidate 2');
    expect(first.result.totalScore).toBeGreaterThan(second.result.totalScore);
    expect(Object.keys(first).sort()).toEqual(
      ['fullName', 'headline', 'location', 'profileId', 'result', 'skills', 'totalYearsExperience'].sort(),
    );
    const json = JSON.stringify(res.body);
    expect(json).not.toContain('@test.com');
    expect(json).not.toContain('profileEmbedding');
    expect(json).not.toContain(hidden.fullName);
  });

  it('limit, minScore và bỏ qua tài khoản bị khóa', async () => {
    const { employer, job } = await setup();
    const a = await registerCandidateWithCv(1);
    const b = await registerCandidateWithCv(2);
    const locked = await registerCandidateWithCv(3);
    for (const c of [a, b, locked]) await makePublic(c);
    await CandidateProfile.updateOne({ userId: b.id }, { skills: [{ name: 'Excel', normalized: 'excel', type: 'tool' }] });
    await User.updateOne({ _id: locked.id }, { status: 'locked' });

    expect((await get(`/ai/candidates-for-job/${job.id}`, employer)).body.data).toHaveLength(2);
    expect((await get(`/ai/candidates-for-job/${job.id}?limit=1`, employer)).body.data).toHaveLength(1);
    const min = await get(`/ai/candidates-for-job/${job.id}?minScore=60`, employer);
    expect(min.body.data.map((c) => c.fullName)).toEqual(['candidate 1']);
    expect((await get(`/ai/candidates-for-job/${job.id}?minScore=200`, employer)).body.error.code).toBe('VALIDATION_ERROR');
  });

  it('chỉ xét tối đa 300 hồ sơ công khai mới nhất', async () => {
    const { employer, job } = await setup();
    const now = Date.now();
    const users = await User.insertMany(
      Array.from({ length: 301 }, (_, i) => ({
        email: `pool${i}@test.com`,
        passwordHash: 'x',
        fullName: `Pool ${i}`,
        role: 'candidate',
      })),
    );
    await CandidateProfile.insertMany(
      users.map((u, i) => ({
        userId: u._id,
        isPublic: true,
        headline: 'Lập trình viên',
        // i = 0 là hồ sơ cũ nhất và là hồ sơ duy nhất khớp skill: nếu không bị cắt thì sẽ đứng đầu
        skills: [i === 0 ? { name: 'Node.js', normalized: 'nodejs', type: 'technical' } : { name: 'Excel', normalized: 'excel', type: 'tool' }],
        createdAt: new Date(now - (301 - i) * 1000),
        updatedAt: new Date(now - (301 - i) * 1000),
      })),
      { timestamps: false },
    );

    const res = await get(`/ai/candidates-for-job/${job.id}?limit=30`, employer);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(30);
    expect(res.body.data.map((c) => c.fullName)).not.toContain('Pool 0');
  });

  it('chỉ chủ tin; candidate bị chặn; tin không tồn tại', async () => {
    const { employer, job } = await setup();
    const other = await registerUser('employer', 2);
    const candidate = await registerCandidateWithCv();
    expect((await get(`/ai/candidates-for-job/${job.id}`, other)).status).toBe(403);
    expect((await get(`/ai/candidates-for-job/${job.id}`, candidate)).status).toBe(403);
    expect((await get('/ai/candidates-for-job/64b64b64b64b64b64b64b64b', employer)).status).toBe(404);
    expect((await request(app).get(`${API}/ai/candidates-for-job/${job.id}`).set(bearer('x'))).status).toBe(401);
  });
});
