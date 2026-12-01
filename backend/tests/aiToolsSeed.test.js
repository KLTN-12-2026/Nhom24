import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setMockResponder } from '../src/ai/providers/mock.js';
import { AiToolResult, InterviewPractice, User } from '../src/models/index.js';
import { seed, seedAiTools } from '../scripts/seed.js';
import { API, app, bearer, clearDb, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);
afterEach(() => setMockResponder(null));

const login = async (email, password) => {
  const res = await request(app).post(`${API}/auth/login`).send({ email, password });
  expect(res.status, email).toBe(200);
  return bearer(res.body.data.accessToken);
};

describe('seed: kết quả công cụ AI mẫu (v1.21)', () => {
  it('có đủ ba loại kết quả và lượt luyện tập cho candidate1..3, dựng bằng thuật toán, không gọi LLM', async () => {
    let llmCalls = 0;
    setMockResponder(async () => {
      llmCalls++;
      return {};
    });
    const summary = await seed();
    expect(llmCalls).toBe(0);
    expect(summary.aiTools.results).toBeGreaterThanOrEqual(9);
    expect(summary.aiTools.practices).toBeGreaterThanOrEqual(3);

    const docs = await AiToolResult.find({});
    expect(new Set(docs.map((d) => d.kind))).toEqual(new Set(['cv_review', 'cover_letter', 'interview_set']));
    expect(docs.every((d) => d.seeded && d.aiGenerated === false && d.result.aiGenerated === false)).toBe(true);
    expect(docs.every((d) => d.result.aiFailureReason === 'sample')).toBe(true);
    for (const d of docs.filter((x) => x.kind === 'interview_set')) {
      expect(d.result.questions).toHaveLength(10);
    }
    for (const d of docs.filter((x) => x.kind === 'cv_review')) {
      expect(d.result.suggestions.length).toBeGreaterThanOrEqual(3);
      expect(d.result.issues.length).toBeGreaterThan(0);
    }
    for (const d of docs.filter((x) => x.kind === 'cover_letter')) {
      expect(d.result.text).toContain('Kính gửi');
    }
    expect(await InterviewPractice.countDocuments()).toBe(summary.aiTools.practices);
  });

  it('chạy lại không tạo thêm, không ghi đè', async () => {
    await seed();
    const total = await AiToolResult.countDocuments();
    const practices = await InterviewPractice.countDocuments();
    const target = await AiToolResult.findOne({ kind: 'cover_letter' });
    await AiToolResult.updateOne({ _id: target._id }, { 'result.text': 'Bản đã sửa tay' });

    const again = await seed();
    expect(again.aiTools).toEqual({ results: 0, practices: 0 });
    expect((await seedAiTools()).results).toBe(0);
    expect(await AiToolResult.countDocuments()).toBe(total);
    expect(await InterviewPractice.countDocuments()).toBe(practices);
    expect((await AiToolResult.findById(target._id)).result.text).toBe('Bản đã sửa tay');
  });

  it.each([
    ['--reset', { reset: true }],
    ['--full', { full: true }],
    ['--demo', { demo: true }],
    ['--full --demo --reset', { full: true, demo: true, reset: true }],
  ])('chạy được với %s', async (_, options) => {
    const first = await seed(options);
    const count = await AiToolResult.countDocuments();
    expect(first.aiTools.results).toBeGreaterThanOrEqual(9);
    expect(count).toBe(first.aiTools.results);

    const second = await seed({ ...options, reset: false });
    expect(second.aiTools.results).toBe(0);
    expect(await AiToolResult.countDocuments()).toBe(count);

    if (options.reset) {
      const reset = await seed(options);
      expect(reset.aiTools.results).toBe(count);
      expect(await AiToolResult.countDocuments()).toBe(count);
    }
  }, 120_000);

  it('qua API: ứng viên xem được bộ câu hỏi và lịch sử luyện tập mẫu mà không tốn lượt; người khác không thấy', async () => {
    await seed();
    const candidate = { auth: await login('candidate1@demo.com', 'Candidate@123') };
    const other = { auth: await login('candidate2@demo.com', 'Candidate@123') };

    const list = await request(app).get(`${API}/ai/interview-sets`).set(candidate.auth);
    expect(list.status).toBe(200);
    expect(list.body.data.length).toBeGreaterThanOrEqual(1);
    expect(list.body.data[0]).toMatchObject({ questionCount: 10, practiceCount: 1, aiGenerated: false });

    const detail = await request(app).get(`${API}/ai/interview-sets/${list.body.data[0].id}`).set(candidate.auth);
    expect(detail.status).toBe(200);
    expect(detail.body.data.practices).toHaveLength(1);
    expect(detail.body.data.practices[0].score).toBeGreaterThanOrEqual(1);
    expect(detail.body.data.aiFailureReason).toBe('sample');

    const usage = await request(app).get(`${API}/ai/usage`).set(candidate.auth);
    expect(usage.body.data.used).toBe(0);

    const foreign = await request(app).get(`${API}/ai/interview-sets/${list.body.data[0].id}`).set(other.auth);
    expect(foreign.status).toBe(404);
  });

  it('bản mẫu không bị dùng làm cache: bấm chấm CV với AI sẵn sàng thì tính mới', async () => {
    await seed();
    const candidate = { auth: await login('candidate1@demo.com', 'Candidate@123') };
    const me = await User.findOne({ email: 'candidate1@demo.com' });
    const sample = await AiToolResult.findOne({ kind: 'cv_review', userId: me._id });
    expect(sample.seeded).toBe(true);
    const res = await request(app).post(`${API}/ai/cv-reviews`).set(candidate.auth).send({ jobId: String(sample.jobId) });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ cached: false, aiGenerated: true });
    expect(res.body.data.id).not.toBe(String(sample._id));
  });
});
