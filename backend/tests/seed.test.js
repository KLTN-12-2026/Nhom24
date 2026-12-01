import { env } from '../src/config/env.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CandidateProfile, Company, Job, User } from '../src/models/index.js';
import { buildExtraJobs, embedSeedData, seed } from '../scripts/seed.js';
import { API, app, clearDb, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

describe('scripts/seed.js', () => {
  it('nạp tài khoản và tin mẫu; đăng nhập được bằng tài khoản mục 12.1', async () => {
    const summary = await seed();
    expect(summary.createdUsers.length).toBeGreaterThanOrEqual(6);
    expect(await Job.countDocuments()).toBeGreaterThanOrEqual(10);
    expect(await Company.countDocuments()).toBe(await User.countDocuments({ role: 'employer' }));

    const profile = await CandidateProfile.findOne({ 'cv.parseStatus': 'done' });
    expect(profile.skills[0].normalized).toBeTruthy();

    for (const [email, password, role] of [
      ['admin@demo.com', 'Admin@123', 'admin'],
      ['employer1@demo.com', 'Employer@123', 'employer'],
      ['candidate1@demo.com', 'Candidate@123', 'candidate'],
    ]) {
      const path = role === 'admin' ? 'auth/admin/login' : 'auth/login';
      const res = await request(app).post(`${API}/${path}`).send({ email, password });
      expect(res.status, email).toBe(200);
      expect(res.body.data.user.role).toBe(role);
    }
  });

  it('tin mẫu hiển thị công khai và candidate seed ứng tuyển được', async () => {
    await seed();
    const list = await request(app).get(`${API}/jobs`).query({ limit: 50 });
    expect(list.body.meta.total).toBeGreaterThanOrEqual(8); // trừ tin pending và draft

    const login = await request(app).post(`${API}/auth/login`).send({ email: 'candidate1@demo.com', password: 'Candidate@123' });
    const token = login.body.data.accessToken;
    const apply = await request(app)
      .post(`${API}/jobs/${list.body.data[0].id}/apply`)
      .set({ Authorization: `Bearer ${token}` })
      .send({});
    expect(apply.status).toBe(201);
  });

  it('chạy lại không tạo trùng; --reset nạp lại từ đầu', async () => {
    await seed();
    const users = await User.countDocuments();
    const jobs = await Job.countDocuments();

    const again = await seed();
    expect(again.createdUsers).toEqual([]);
    expect(again.createdJobs).toEqual([]);
    expect(await User.countDocuments()).toBe(users);
    expect(await Job.countDocuments()).toBe(jobs);

    await User.create({ email: 'extra@x.com', passwordHash: 'x', fullName: 'Extra', role: 'candidate' });
    await seed({ reset: true });
    expect(await User.exists({ email: 'extra@x.com' })).toBeNull();
    expect(await Job.countDocuments()).toBe(jobs);
  });

  it('--full: thêm 30 tin, rải đều employer, có tin pending/draft, hạn còn hạn, chạy lại không trùng, kết hợp --reset', async () => {
    await seed();
    const base = await Job.countDocuments();

    const first = await seed({ full: true });
    expect(first.createdJobs).toHaveLength(30);
    expect(await Job.countDocuments()).toBe(base + 30);

    const extras = await Job.find({ title: { $in: first.createdJobs } });
    const perEmployer = {};
    for (const j of extras) perEmployer[j.employerId] = (perEmployer[j.employerId] ?? 0) + 1;
    expect(Object.keys(perEmployer)).toHaveLength((await User.countDocuments({ role: 'employer' })) - 1); // trừ employer-unverified (seedModeration, v1.27)
    expect(Object.values(perEmployer).every((n) => n === 15)).toBe(true);
    expect(extras.filter((j) => j.status === 'published').length).toBeGreaterThanOrEqual(24);
    expect(extras.some((j) => j.status === 'pending')).toBe(true);
    expect(extras.some((j) => j.status === 'draft')).toBe(true);
    expect(extras.every((j) => j.deadline > new Date())).toBe(true);
    expect(extras[0].toObject().evalId).toBeUndefined();

    const again = await seed({ full: true });
    expect(again.createdJobs).toEqual([]);
    expect(await Job.countDocuments()).toBe(base + 30);

    await seed({ full: true, reset: true });
    expect(await Job.countDocuments()).toBe(base + 30);
  });

  it('--full: báo lỗi rõ khi không có employer', () => {
    expect(() => buildExtraJobs([{ title: 'x' }], [])).toThrow(/employer/);
  });

  it('embedSeedData (--embed): nhúng tin và hồ sơ theo lô, chạy lại không nhúng lại, lô lỗi được đếm', async () => {
    await seed();
    const progress = [];
    const first = await embedSeedData({ batchSize: 4, onProgress: (p) => progress.push(p) });
    expect(first.jobs.embedded).toBe(await Job.countDocuments());
    expect(first.profiles.embedded).toBe(await CandidateProfile.countDocuments());
    expect(first.jobs.failed + first.profiles.failed).toBe(0);
    expect(progress.filter((p) => p.kind === 'jobs').at(-1)).toMatchObject({ done: first.jobs.embedded, total: first.jobs.embedded });
    expect(Math.max(...progress.map((p) => p.done))).toBeGreaterThan(4); // nhiều lô

    const job = await Job.findOne().select('+embedding');
    expect(job.embedding).toHaveLength(env.EMBEDDING_DIM);
    expect(job.embeddingHash).toBeTruthy();

    const again = await embedSeedData({ batchSize: 4 });
    expect(again.jobs.embedded + again.profiles.embedded).toBe(0);

    await Job.updateOne({ _id: job._id }, { $unset: { embeddingHash: 1 } });
    env.LLM_PROVIDER = 'gemini'; // khóa rỗng trong test -> AI_UNAVAILABLE
    try {
      const failed = await embedSeedData({ batchSize: 4 });
      expect(failed.jobs).toMatchObject({ embedded: 0, failed: 1 });
    } finally {
      env.LLM_PROVIDER = 'mock';
    }
  });
});
