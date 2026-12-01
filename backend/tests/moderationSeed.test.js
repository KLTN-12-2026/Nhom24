import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Company, Job, JobReport, ModerationEvent, User } from '../src/models/index.js';
import { seed, seedModeration } from '../scripts/seed.js';
import { API, app, bearer, clearDb, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const moderationJobs = async () => {
  const unverified = await User.findOne({ email: 'employer-unverified@demo.com' });
  const owners = await User.find({ email: { $in: ['employer1@demo.com', 'employer2@demo.com', 'employer-unverified@demo.com'] } }).select('_id');
  const jobs = await Job.find({ employerId: { $in: owners.map((o) => o._id) }, publishSource: { $in: ['auto'] } });
  return { unverified, jobs };
};

const find = (title) => Job.findOne({ title: new RegExp(title) });

describe('seed: tin kiểm duyệt mẫu (v1.27)', () => {
  it('có đủ bốn tình huống: tự đăng, chờ vì dấu hiệu, chờ vì báo cáo, chờ vì công ty chưa xác minh', async () => {
    const summary = await seed();
    expect(summary.moderation).toEqual({ jobs: 4, events: 5, reports: 3 });

    const auto = await find('tự đăng');
    expect(auto).toMatchObject({ status: 'published', publishSource: 'auto', autoFlags: [] });
    expect(auto.reviewedHash).toBeTruthy();
    expect((await Company.findById(auto.companyId)).verificationStatus).toBe('verified');

    const flagged = await find('Cộng tác viên làm việc tại nhà');
    expect(flagged).toMatchObject({ status: 'pending', pendingReason: 'content_flags' });
    expect(flagged.autoFlags).toEqual(expect.arrayContaining(['phone', 'scam_keyword']));

    const reported = await find('đang bị báo cáo');
    expect(reported).toMatchObject({ status: 'pending', pendingReason: 'reported' });
    expect(await JobReport.countDocuments({ jobId: reported._id, status: 'open' })).toBe(3);
    expect(await ModerationEvent.countDocuments({ jobId: reported._id, action: 'reported_to_review' })).toBe(1);

    const waiting = await find('công ty chưa xác minh');
    expect(waiting).toMatchObject({ status: 'pending', pendingReason: 'unverified_company' });
    expect((await Company.findById(waiting.companyId)).verificationStatus).toBe('unverified');
    expect(await ModerationEvent.countDocuments({ jobId: waiting._id, action: 'sent_to_review' })).toBe(1);
  });

  it('hiển thị đúng ở API: tin tự đăng công khai, tin chờ chỉ admin lọc được, chủ tin chỉ thấy lý do chung chung', async () => {
    await seed();
    const adminLogin = await request(app).post(`${API}/auth/admin/login`).send({ email: 'admin@demo.com', password: 'Admin@123' });
    const admin = bearer(adminLogin.body.data.accessToken);

    const autoJob = await find('tự đăng');
    expect((await request(app).get(`${API}/jobs/${autoJob.id}`)).status).toBe(200);
    for (const title of ['làm việc tại nhà', 'đang bị báo cáo', 'công ty chưa xác minh']) {
      expect((await request(app).get(`${API}/jobs/${(await find(title)).id}`)).status, title).toBe(404);
    }

    const byReason = async (reason) => (await request(app).get(`${API}/admin/jobs?status=pending&reason=${reason}`).set(admin)).body.data;
    expect((await byReason('content_flags')).map((j) => j.moderation.flags)).toEqual([expect.arrayContaining(['phone', 'scam_keyword'])]);
    expect(await byReason('reported')).toHaveLength(1);
    expect((await byReason('unverified_company'))[0].company.verified).toBe(false);
    const autoPublished = (await request(app).get(`${API}/admin/jobs?status=published&source=auto`).set(admin)).body.data;
    expect(autoPublished.map((j) => j.title)).toContain('Chuyên viên Phân tích hệ thống (tự đăng)');

    const login = await request(app).post(`${API}/auth/login`).send({ email: 'employer-unverified@demo.com', password: 'Employer@123' });
    expect(login.status).toBe(200);
    const mine = await request(app).get(`${API}/employer/jobs`).set(bearer(login.body.data.accessToken));
    expect(mine.body.data[0]).toMatchObject({ status: 'pending', reviewInfo: { code: 'unverified_company' } });
    expect(JSON.stringify(mine.body)).not.toMatch(/pendingReason|autoFlags/);
  });

  it('chạy lại và các chế độ seed khác nhau không tạo thêm, không trùng', async () => {
    await seed();
    const counts = async () => [await Job.countDocuments(), await ModerationEvent.countDocuments(), await JobReport.countDocuments(), await User.countDocuments()];
    const before = await counts();

    const again = await seed();
    expect(again.moderation).toEqual({ jobs: 0, events: 0, reports: 0 });
    expect(await counts()).toEqual(before);
    expect(await seedModeration()).toEqual({ jobs: 0, events: 0, reports: 0 });

    // --reset và --full tạo lại đủ bốn tin
    const reset = await seed({ reset: true, full: true });
    expect(reset.moderation.jobs).toBe(4);
    expect(await Job.countDocuments({ title: /tự đăng|làm việc tại nhà|đang bị báo cáo|công ty chưa xác minh/ })).toBe(4);
  }, 120_000);

  it('--demo cũng nạp đủ và chạy lại an toàn', async () => {
    const demo = await seed({ demo: true });
    expect(demo.moderation.jobs).toBe(4);
    const again = await seed({ demo: true });
    expect(again.moderation).toEqual({ jobs: 0, events: 0, reports: 0 });
    const { unverified, jobs } = await moderationJobs();
    expect(unverified).toBeTruthy();
    expect(jobs).toHaveLength(2); // tin tự đăng và tin bị báo cáo (từng được tự đăng)
  }, 120_000);
});
