import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { User } from '../src/models/index.js';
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
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

describe('GET /admin/users', () => {
  it('lọc theo role, status, từ khóa q và phân trang; không lộ passwordHash', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate', 1, { fullName: 'Nguyễn Văn An' });
    await registerUser('candidate', 2);
    await User.updateOne({ _id: candidate.id }, { status: 'locked' });

    const get = (query) => request(app).get(`${API}/admin/users`).query(query).set(admin.auth);

    const all = await get({});
    expect(all.body.meta).toMatchObject({ total: 4, page: 1, limit: 10 });
    expect(JSON.stringify(all.body)).not.toContain('passwordHash');

    expect((await get({ role: 'employer' })).body.data.map((u) => u.id)).toEqual([employer.id]);
    expect((await get({ status: 'locked' })).body.data.map((u) => u.id)).toEqual([candidate.id]);
    expect((await get({ q: 'văn an' })).body.data.map((u) => u.id)).toEqual([candidate.id]);
    expect((await get({ q: '.*' })).body.data).toEqual([]); // ký tự regex được escape
    expect((await get({ limit: 2, page: 2 })).body.data).toHaveLength(2);
    expect((await get({ role: 'boss' })).status).toBe(400);
  });
});

describe('PATCH /admin/users/:id/status', () => {
  it('khóa và mở khóa; người bị khóa không đăng nhập và không dùng được token cũ', async () => {
    const admin = await registerAdmin();
    const candidate = await registerCandidateWithCv();
    const patch = (id, status) => request(app).patch(`${API}/admin/users/${id}/status`).set(admin.auth).send({ status });

    expect((await patch(candidate.id, 'locked')).body.data.status).toBe('locked');
    expect((await request(app).get(`${API}/applications/me`).set(candidate.auth)).status).toBe(403);
    const login = await request(app).post(`${API}/auth/login`).send({ email: 'candidate1@test.com', password: 'Password123' });
    expect(login.status).toBe(403);

    expect((await patch(candidate.id, 'active')).body.data.status).toBe('active');
    expect((await request(app).get(`${API}/applications/me`).set(candidate.auth)).status).toBe(200);
  });

  it('không được khóa chính mình; user không tồn tại: 404; status sai: 400', async () => {
    const admin = await registerAdmin();
    const patch = (id, status) => request(app).patch(`${API}/admin/users/${id}/status`).set(admin.auth).send({ status });

    const self = await patch(admin.id, 'locked');
    expect(self.status).toBe(403);
    expect((await User.findById(admin.id)).status).toBe('active');
    expect((await patch('64b7f0f0f0f0f0f0f0f0f0f0', 'locked')).status).toBe(404);
    expect((await patch(admin.id, 'banned')).status).toBe(400);
  });
});

describe('GET /admin/jobs và /admin/stats', () => {
  it('danh sách tin theo status (mặc định pending)', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const pending = await createJob(employer);
    await request(app).patch(`${API}/jobs/${pending.id}/status`).set(employer.auth).send({ status: 'pending' });
    await createPublishedJob(employer, { title: 'Đã đăng' });

    const queue = await request(app).get(`${API}/admin/jobs`).set(admin.auth);
    expect(queue.body.data.map((j) => j.id)).toEqual([pending.id]);
    const published = await request(app).get(`${API}/admin/jobs`).query({ status: 'published' }).set(admin.auth);
    expect(published.body.data.map((j) => j.title)).toEqual(['Đã đăng']);
  });

  it('thống kê tổng quan', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    await createPublishedJob(employer, { title: 'IT 1' });
    const job = await createPublishedJob(employer, { title: 'IT 2' });
    await createPublishedJob(employer, { title: 'Design', category: 'design' });
    await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});

    const res = await request(app).get(`${API}/admin/stats`).set(admin.auth);
    expect(res.status).toBe(200);
    const stats = res.body.data;
    expect(stats.usersByRole).toEqual({ candidate: 1, employer: 1, admin: 1 });
    expect(stats.jobsByStatus).toMatchObject({ published: 3, draft: 0 });
    expect(stats.totalApplications).toBe(1);
    expect(stats.newUsersLast30Days).toHaveLength(30);
    expect(stats.newUsersLast30Days.at(-1).count).toBe(3);
    expect(stats.topCategories).toEqual([
      { category: 'it-software', count: 2 },
      { category: 'design', count: 1 },
    ]);
  });
});
