import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { APPLICATION_STATUS } from '../src/config/constants.js';
import { Application, ApplicationMessage, Job, Notification } from '../src/models/index.js';
import { seed, seedHiring } from '../scripts/seed.js';
import { API, app, bearer, clearDb, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const login = async (email, password) => {
  const res = await request(app).post(`${API}/auth/login`).send({ email, password });
  expect(res.status, email).toBe(200);
  return bearer(res.body.data.accessToken);
};

describe('seed: hồ sơ ứng tuyển mẫu (v1.20)', () => {
  it('có đơn ở đủ mọi trạng thái, sao, ghi chú, lịch phỏng vấn và tin nhắn', async () => {
    const summary = await seed();
    expect(summary.hiring.applications).toBeGreaterThanOrEqual(10);

    const statuses = new Set((await Application.find({}).select('status')).map((a) => a.status));
    expect([...statuses].sort()).toEqual([...APPLICATION_STATUS].sort());

    expect(await Application.countDocuments({ rating: { $gte: 1 }, employerNote: { $exists: true } })).toBeGreaterThanOrEqual(5);
    expect(await ApplicationMessage.countDocuments()).toBeGreaterThanOrEqual(5);
    const interviews = await Application.find({ 'interview.scheduledAt': { $exists: true }, status: 'interview' });
    expect(interviews.length).toBeGreaterThanOrEqual(3);
    expect(new Set(interviews.map((a) => a.interview.confirmation))).toEqual(new Set(['confirmed', 'pending', 'reschedule_requested']));
    expect(interviews.every((a) => a.interview.scheduledAt.getTime() > Date.now())).toBe(true);

    // lịch sử trạng thái liền mạch: mỗi dòng có `from` đúng bằng trạng thái dòng trước
    for (const a of await Application.find({})) {
      a.statusHistory.forEach((h, i) => expect(h.from ?? null).toBe(i === 0 ? null : a.statusHistory[i - 1].status));
      expect(a.statusHistory.at(-1).status).toBe(a.status);
    }
    expect(await Notification.countDocuments({ type: { $in: ['application_message', 'interview'] } })).toBeGreaterThan(0);
  });

  it('applicationsCount của tin tăng đúng số đơn nạp', async () => {
    await seed();
    const total = await Application.countDocuments();
    const jobs = await Job.find({ _id: { $in: await Application.distinct('jobId') } }).select('applicationsCount');
    expect(jobs.reduce((sum, j) => sum + j.applicationsCount, 0)).toBe(total);
  });

  it('chạy lại không tạo thêm đơn hay tin nhắn, và không ghi đè đơn đã sửa', async () => {
    await seed();
    const applications = await Application.countDocuments();
    const messages = await ApplicationMessage.countDocuments();
    const target = await Application.findOne({ rating: 5 });
    await Application.updateOne({ _id: target._id }, { rating: 1, employerNote: 'Đã sửa tay' });

    const again = await seed();
    expect(again.hiring).toEqual({ applications: 0, messages: 0 });
    expect(await Application.countDocuments()).toBe(applications);
    expect(await ApplicationMessage.countDocuments()).toBe(messages);
    expect(await Application.findById(target._id)).toMatchObject({ rating: 1, employerNote: 'Đã sửa tay' });
    expect((await seedHiring()).applications).toBe(0);
  });

  it.each([
    ['--reset', { reset: true }],
    ['--full', { full: true }],
    ['--demo', { demo: true }],
    ['--full --demo --reset', { full: true, demo: true, reset: true }],
  ])('chạy được với %s và vẫn đủ đơn mẫu', async (_, options) => {
    const first = await seed(options);
    const count = await Application.countDocuments();
    expect(first.hiring.applications).toBeGreaterThanOrEqual(10);
    expect(count).toBe(first.hiring.applications);

    const second = await seed({ ...options, reset: false });
    expect(second.hiring.applications).toBe(0);
    expect(await Application.countDocuments()).toBe(count);

    if (options.reset) {
      const reset = await seed(options);
      expect(reset.hiring.applications).toBe(count);
      expect(await Application.countDocuments()).toBe(count);
    }
  }, 120_000);

  it('qua API: nhà tuyển dụng thấy đơn, sao, lịch và tin chưa đọc; ứng viên thấy đơn nhưng không thấy sao hay ghi chú', async () => {
    await seed();
    const employer = { auth: await login('employer1@demo.com', 'Employer@123') };
    const candidate = { auth: await login('candidate1@demo.com', 'Candidate@123') };

    const jobs = await request(app).get(`${API}/employer/jobs`).set(employer.auth).query({ limit: 50 });
    const backend = jobs.body.data.find((j) => j.title === 'Backend Developer (Node.js)');
    const list = await request(app).get(`${API}/jobs/${backend.id}/applications`).set(employer.auth).query({ sort: 'rating' });
    expect(list.body.data).toHaveLength(3);
    expect(list.body.data[0]).toMatchObject({ rating: 5, status: 'interview', interview: { confirmation: 'confirmed' } });
    expect(list.body.data[0].messages.unread).toBe(0);
    expect(list.body.data[1].messages.unread).toBe(0); // tin của nhà tuyển dụng nên không tính là chưa đọc với chính họ
    expect(list.body.meta.statusCounts).toMatchObject({ submitted: 1, shortlisted: 1, interview: 1 });

    const upcoming = await request(app).get(`${API}/interviews/upcoming`).set(employer.auth);
    expect(upcoming.body.data.length).toBeGreaterThanOrEqual(2);
    const mineUpcoming = await request(app).get(`${API}/interviews/upcoming`).set(candidate.auth);
    expect(mineUpcoming.body.data.length).toBeGreaterThanOrEqual(1);

    const mine = await request(app).get(`${API}/applications/me`).set(candidate.auth).query({ limit: 50 });
    expect(mine.body.data.length).toBeGreaterThanOrEqual(3);
    const text = JSON.stringify(mine.body);
    expect(text).not.toContain('Nền tảng Node.js tốt');
    expect(text).not.toContain('"rating"');
    expect(text).not.toContain('"employerNote"');
    const withMessages = mine.body.data.find((a) => a.messages.total > 0);
    expect(withMessages.messages.unread).toBe(1);
  });
});
