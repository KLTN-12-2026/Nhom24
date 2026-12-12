import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_CAREER_ADVICE, setMockResponder } from '../src/ai/providers/mock.js';
import { env } from '../src/config/env.js';
import { CandidateProfile, CareerAdvice } from '../src/models/index.js';
import { ApiError } from '../src/utils/ApiError.js';
import {
  API,
  app,
  clearDb,
  createPublishedJob,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);
afterEach(() => {
  setMockResponder(null);
  env.LLM_PROVIDER = 'mock';
});

const post = (user, body = {}) => request(app).post(`${API}/ai/advice`).set(user.auth).send(body);
const get = (user, path = '') => request(app).get(`${API}/ai/advice${path}`).set(user.auth);

/** Đếm số lần LLM được gọi để viết lời tư vấn */
function countAdviceCalls(responder) {
  const counter = { n: 0 };
  setMockResponder(async (opts) => {
    if (opts.jsonSchema?.title !== 'CareerAdvice') return {};
    counter.n++;
    return responder ? responder(opts) : structuredClone(MOCK_CAREER_ADVICE);
  });
  return counter;
}

// Tin Backend: Node.js + MongoDB bắt buộc; Docker ưu tiên ở 4 tin đầu
async function seedMarket(employer, count = 6) {
  const jobs = [];
  for (let i = 0; i < count; i++) {
    jobs.push(
      await createPublishedJob(employer, {
        title: 'Backend Developer',
        niceToHaveSkills: i < 4 ? [{ name: 'Docker' }] : [],
      }),
    );
  }
  return jobs;
}

const TARGET = { targetRole: 'Backend Developer', targetCategory: 'it-software' };

describe('POST /ai/advice: thuật toán', () => {
  it('skillGaps, demand, importance và readinessScore tính bằng thuật toán; dùng tên hiển thị', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv(); // có Node.js
    await seedMarket(employer);

    const res = await post(candidate, TARGET);
    expect(res.status).toBe(200);
    const advice = res.body.data;
    expect(advice.id).toBeTruthy();
    expect(advice.marketJobCount).toBe(6);
    expect(advice.marketScope).toBe('role');
    expect(advice.skillGaps.map((g) => g.skill)).toEqual(['mongodb', 'docker']);
    expect(advice.skillGaps[0]).toMatchObject({ importance: 'high', demandCount: 6, demandPercent: 100 });
    expect(advice.skillGaps[1]).toMatchObject({ importance: 'high', demandCount: 4, demandPercent: 67 });
    // trọng số top skill: nodejs 6, mongodb 6, docker 4; hồ sơ có nodejs nên 6/16
    expect(advice.readinessScore).toBe(38);
    expect(advice.skillLabels).toMatchObject({ mongodb: 'MongoDB', docker: 'Docker' });
    expect(advice.suggestedJobIds.length).toBeGreaterThan(0);
    expect(advice.recommendedRoles[0]).toMatchObject({ title: 'Backend Developer' });
  });

  it('lấy vị trí/ngành từ hồ sơ khi bỏ trống; thiếu tin đúng vị trí thì mở rộng ra cả category', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await CandidateProfile.updateOne(
      { userId: candidate.id },
      { targetRole: 'Backend Developer', targetCategory: 'it-software' },
    );
    await seedMarket(employer, 3);
    await createPublishedJob(employer, { title: 'Frontend Developer', requiredSkills: [{ name: 'React' }] });

    const res = await post(candidate);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ targetRole: 'Backend Developer', marketScope: 'category', marketJobCount: 4 });
    expect(res.body.data.notes.join(' ')).toContain('toàn bộ tin cùng ngành');
  });

  it('không có tin thị trường: vẫn 200, không gọi LLM, readiness 0', async () => {
    const candidate = await registerCandidateWithCv();
    const calls = countAdviceCalls();
    const res = await post(candidate, TARGET);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ marketJobCount: 0, readinessScore: 0, skillGaps: [], aiGenerated: false });
    expect(calls.n).toBe(0);
  });

  it('LLM chỉ được giữ kỹ năng trong danh sách thiếu và url luôn null', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await seedMarket(employer);
    countAdviceCalls(() => ({
      summary: 'x'.repeat(900),
      strengths: ['Mạnh Node.js'],
      learningRoadmap: [
        {
          phase: 1,
          durationWeeks: 999,
          goal: 'Học cơ sở dữ liệu',
          skills: ['MongoDB', 'Kubernetes'],
          actions: ['Làm bài tập'],
          resources: [{ title: 'Trang bịa', type: 'doc', url: 'https://fake.example' }],
        },
      ],
    }));
    const advice = (await post(candidate, TARGET)).body.data;
    expect(advice.summary.length).toBeLessThanOrEqual(400);
    expect(advice.learningRoadmap[0].skills).toEqual(['mongodb']);
    expect(advice.learningRoadmap[0].durationWeeks).toBeLessThanOrEqual(26);
    expect(advice.learningRoadmap[0].resources[0].url).toBeNull();
  });
});

describe('POST /ai/advice: LLM lỗi và cache', () => {
  it('LLM lỗi (kể cả 429): trả bản mẫu 200, aiGenerated=false, skill gap vẫn đầy đủ, không cache', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await seedMarket(employer);
    const calls = countAdviceCalls(() => {
      throw new ApiError('AI_UNAVAILABLE', 'Dịch vụ AI trả lỗi (HTTP 429)');
    });

    const first = await post(candidate, TARGET);
    expect(first.status).toBe(200);
    const advice = first.body.data;
    expect(advice.aiGenerated).toBe(false);
    expect(advice.notes.join(' ')).toContain('nội dung mẫu');
    expect(advice.skillGaps).toHaveLength(2);
    expect(advice.summary).toContain('38/100');
    expect(advice.learningRoadmap[0].skills).toEqual(['mongodb', 'docker']);
    expect(advice.learningRoadmap.flatMap((p) => p.resources).every((r) => r.url === null)).toBe(true);

    await post(candidate, TARGET); // bản mẫu không được dùng lại làm cache
    expect(calls.n).toBe(2);
  });

  it('provider không khả dụng (thiếu khóa) cũng rơi về bản mẫu', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await seedMarket(employer);
    env.LLM_PROVIDER = 'gemini';
    const res = await post(candidate, TARGET);
    expect(res.status).toBe(200);
    expect(res.body.data.aiGenerated).toBe(false);
  });

  it('cache theo hash: cùng đầu vào dùng lại; refresh, đổi hồ sơ hoặc đổi thị trường thì tính lại', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await seedMarket(employer);
    const calls = countAdviceCalls();

    const a = (await post(candidate, TARGET)).body.data;
    const b = (await post(candidate, TARGET)).body.data;
    expect(a.aiGenerated).toBe(true);
    expect(b.id).toBe(a.id);
    expect(calls.n).toBe(1);

    const forced = (await post(candidate, { ...TARGET, refresh: true })).body.data;
    expect(forced.id).not.toBe(a.id);
    expect(calls.n).toBe(2);

    await CandidateProfile.updateOne({ userId: candidate.id }, { headline: 'Lập trình viên Backend' });
    await post(candidate, TARGET);
    expect(calls.n).toBe(3);

    await createPublishedJob(employer, { title: 'Backend Developer' });
    await post(candidate, TARGET);
    expect(calls.n).toBe(4);
  });

  it('cache không lẫn giữa các user', async () => {
    const employer = await registerUser('employer');
    const c1 = await registerCandidateWithCv(1);
    const c2 = await registerCandidateWithCv(2);
    await seedMarket(employer);
    const calls = countAdviceCalls();
    const a = (await post(c1, TARGET)).body.data;
    const b = (await post(c2, TARGET)).body.data;
    expect(b.id).not.toBe(a.id);
    expect(calls.n).toBe(2);
  });
});

describe('POST /ai/advice: validation và quyền', () => {
  it('hồ sơ trống: CV_REQUIRED', async () => {
    const candidate = await registerUser('candidate');
    const res = await post(candidate, TARGET);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CV_REQUIRED');
  });

  it('không có mục tiêu ở cả body và hồ sơ: VALIDATION_ERROR; ngành sai: 400', async () => {
    const candidate = await registerCandidateWithCv();
    expect((await post(candidate, {})).status).toBe(400);
    const bad = await post(candidate, { targetCategory: 'khong-co' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('chỉ candidate; chưa đăng nhập 401', async () => {
    const employer = await registerUser('employer');
    expect((await post(employer, {})).status).toBe(403);
    expect((await request(app).post(`${API}/ai/advice`).send({})).status).toBe(401);
    expect((await get(employer)).status).toBe(403);
  });
});

describe('GET /ai/advice và /ai/advice/:id', () => {
  it('lịch sử tóm tắt, chi tiết đủ, người khác không xem được', async () => {
    const employer = await registerUser('employer');
    const owner = await registerCandidateWithCv(1);
    const other = await registerCandidateWithCv(2);
    await seedMarket(employer);
    const created = (await post(owner, TARGET)).body.data;

    const list = await get(owner);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      id: created.id,
      targetRole: 'Backend Developer',
      readinessScore: created.readinessScore,
    });
    expect(list.body.data[0]).not.toHaveProperty('skillGaps');

    const detail = await get(owner, `/${created.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({ id: created.id, skillGaps: created.skillGaps });

    expect((await get(other, `/${created.id}`)).status).toBe(404);
    expect((await get(other)).body.data).toEqual([]);
    expect((await get(owner, '/not-an-id')).status).toBe(400);
  });

  it('giữ tối đa 10 bản mới nhất mỗi user', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await seedMarket(employer);
    countAdviceCalls();
    for (let i = 0; i < 12; i++) await post(candidate, { ...TARGET, refresh: true });
    expect(await CareerAdvice.countDocuments({ userId: candidate.id })).toBe(10);
    expect((await get(candidate)).body.data).toHaveLength(10);
  });
});
