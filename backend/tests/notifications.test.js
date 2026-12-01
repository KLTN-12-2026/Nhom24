import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Notification } from '../src/models/index.js';
import {
  API,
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

async function employerWithNotifications(count = 3) {
  const employer = await registerUser('employer');
  const job = await createPublishedJob(employer);
  for (let n = 1; n <= count; n += 1) {
    const candidate = await registerCandidateWithCv(n);
    await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
  }
  return employer;
}

describe('Thông báo', () => {
  it('phân trang, meta có unreadCount, mới nhất lên đầu', async () => {
    const employer = await employerWithNotifications(3);
    const res = await request(app).get(`${API}/notifications`).query({ limit: 2 }).set(employer.auth);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2, unreadCount: 3 });
    expect(res.body.data[0]).toMatchObject({ type: 'new_application', isRead: false, title: 'Có ứng viên mới' });
    expect(res.body.data[0].message).toContain('candidate 3');
  });

  it('đánh dấu đã đọc một thông báo, unreadOnly, rồi read-all', async () => {
    const employer = await employerWithNotifications(3);
    const list = await request(app).get(`${API}/notifications`).set(employer.auth);

    const read = await request(app).patch(`${API}/notifications/${list.body.data[0].id}/read`).set(employer.auth);
    expect(read.body.data.isRead).toBe(true);

    const unread = await request(app).get(`${API}/notifications`).query({ unreadOnly: 'true' }).set(employer.auth);
    expect(unread.body.data).toHaveLength(2);
    expect(unread.body.meta).toMatchObject({ total: 2, unreadCount: 2 });

    const all = await request(app).patch(`${API}/notifications/read-all`).set(employer.auth);
    expect(all.body.data.updatedCount).toBe(2);
    expect((await request(app).get(`${API}/notifications`).set(employer.auth)).body.meta.unreadCount).toBe(0);
    expect(await Notification.countDocuments({ isRead: false })).toBe(0);
  });

  it('id sai: 400; id không tồn tại: 404; unreadOnly sai: 400', async () => {
    const employer = await registerUser('employer');
    expect((await request(app).patch(`${API}/notifications/xyz/read`).set(employer.auth)).status).toBe(400);
    expect((await request(app).patch(`${API}/notifications/64b7f0f0f0f0f0f0f0f0f0f0/read`).set(employer.auth)).status).toBe(404);
    expect((await request(app).get(`${API}/notifications`).query({ unreadOnly: 'maybe' }).set(employer.auth)).status).toBe(400);
  });
});

describe('Câu chữ thông báo (v1.13)', () => {
  it('đổi trạng thái đơn: tiêu đề và nội dung nêu rõ vị trí, công ty; duyệt/từ chối tin có lý do và liên kết sửa', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer, { title: 'Kế toán tổng hợp' });
    const candidate = await registerCandidateWithCv(1);
    const applied = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    const id = applied.body.data.id;

    const newApp = (await request(app).get(`${API}/notifications`).set(employer.auth)).body.data[0];
    expect(newApp.message).toMatch(/vừa ứng tuyển vị trí "Kế toán tổng hợp"/);

    await request(app).patch(`${API}/applications/${id}/status`).set(employer.auth).send({ status: 'shortlisted' });
    await request(app).patch(`${API}/applications/${id}/status`).set(employer.auth).send({ status: 'interview' });
    const [latest] = (await request(app).get(`${API}/notifications`).set(candidate.auth)).body.data;
    expect(latest.title).toBe('Bạn được mời phỏng vấn');
    expect(latest.message).toContain('"Kế toán tổng hợp"');
    expect(latest.message).toContain('Công ty 1');

    const admin = await registerAdmin();
    const pending = await request(app).post(`${API}/jobs`).set(employer.auth).send({ ...job, title: 'Tin chờ', deadline: new Date(Date.now() + 5e9).toISOString(), requiredSkills: [{ name: 'Excel' }] });
    await request(app).patch(`${API}/jobs/${pending.body.data.id}/status`).set(employer.auth).send({ status: 'pending' });
    await request(app).patch(`${API}/admin/jobs/${pending.body.data.id}/review`).set(admin.auth).send({ decision: 'reject', reviewNote: 'Thiếu mức lương' });
    const [rejected] = (await request(app).get(`${API}/notifications`).set(employer.auth)).body.data;
    expect(rejected.type).toBe('job_rejected');
    expect(rejected.message).toContain('Lý do: Thiếu mức lương');
    expect(rejected.link).toBe(`/employer/jobs/${pending.body.data.id}/edit`);
  });
});
