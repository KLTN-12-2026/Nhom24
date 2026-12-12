import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Company, Job, Notification, User } from '../src/models/index.js';
import { dispatchPendingJobs } from '../src/modules/alerts/dispatcher.js';
import { mailOutbox } from '../src/providers/mail/index.js';
import {
  API,
  app,
  clearDb,
  createPublishedJob,
  DAY_MS,
  registerAdmin,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  mailOutbox.clear();
});

const get = (url, who) => (who ? request(app).get(`${API}${url}`).set(who.auth) : request(app).get(`${API}${url}`));
const patch = (url, who, body) => request(app).patch(`${API}${url}`).set(who.auth).send(body);

/** Một tin đang đăng và `count` ứng viên đã nộp đơn */
async function setup(count = 1) {
  const employer = await registerUser('employer');
  const job = await createPublishedJob(employer, { title: 'Kế toán tổng hợp' });
  const candidates = [];
  const ids = [];
  for (let n = 1; n <= count; n += 1) {
    const candidate = await registerCandidateWithCv(n);
    const res = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    candidates.push(candidate);
    ids.push(res.body.data.id);
  }
  mailOutbox.clear(); // bỏ thư xác minh lúc đăng ký
  return { employer, job, candidates, ids };
}

const notices = (candidate) => Notification.find({ userId: candidate.id, 'meta.event': 'job_closed' });
const mails = (candidate) => mailOutbox.items.filter((m) => m.to === candidate.email);
const close = (ctx) => patch(`/jobs/${ctx.job.id}/status`, ctx.employer, { status: 'closed' });

describe('Báo ứng viên khi tin đóng (A2-03)', () => {
  it('nhà tuyển dụng đóng tin: chỉ đơn đang xử lý được báo; tắt email thì không có thư; mở lại rồi đóng không báo nữa', async () => {
    const ctx = await setup(3);
    const [active, rejected, muted] = ctx.candidates;
    await patch(`/applications/${ctx.ids[1]}/status`, ctx.employer, { status: 'rejected' });
    await patch('/notifications/settings', muted, { email: false });
    mailOutbox.clear();

    expect((await close(ctx)).status).toBe(200);
    const [notice] = await notices(active);
    expect(notice).toMatchObject({ title: 'Tin bạn ứng tuyển đã đóng', link: `/candidate/applications?app=${ctx.ids[0]}` });
    expect(notice.message).toContain('"Kế toán tổng hợp" tại Công ty 1');
    expect(mails(active)).toHaveLength(1);
    expect(await notices(rejected)).toHaveLength(0);
    expect(mails(rejected)).toHaveLength(0);
    expect(await notices(muted)).toHaveLength(1);
    expect(mails(muted)).toHaveLength(0);

    expect((await close(ctx)).status).toBe(422);
    await patch(`/jobs/${ctx.job.id}/status`, ctx.employer, { status: 'published' });
    await close(ctx);
    expect(await notices(active)).toHaveLength(1);
    expect(mails(active)).toHaveLength(1);
  });

  it('hết hạn: tác vụ nền báo một lần dù chạy lại; tin hết hạn đã lâu không bị báo dồn; đóng sau đó không báo thêm', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    await Job.updateOne({ _id: ctx.job.id }, { deadline: new Date(Date.now() - 30 * DAY_MS) });
    await dispatchPendingJobs();
    expect(await notices(candidate)).toHaveLength(0);

    await Job.updateOne({ _id: ctx.job.id }, { deadline: new Date(Date.now() - 60_000) });
    await dispatchPendingJobs();
    await dispatchPendingJobs();
    await close(ctx);
    expect((await notices(candidate)).map((n) => n.title)).toEqual(['Tin bạn ứng tuyển đã hết hạn']);
    expect(mails(candidate)).toHaveLength(1);
  });

  it('admin gỡ tin: ứng viên được báo, ghi chú nội bộ không lộ', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    const admin = await registerAdmin();
    const res = await request(app).post(`${API}/admin/jobs/${ctx.job.id}/takedown`).set(admin.auth).send({ note: 'Thu phí ứng viên' });
    expect(res.status).toBe(200);
    const [notice] = await notices(candidate);
    expect(notice.title).toBe('Tin bạn ứng tuyển đã bị gỡ');
    expect(notice.message).not.toContain('Thu phí');
    expect(mails(candidate)[0].text).not.toContain('Thu phí');
    expect((await get(`/jobs/${ctx.job.id}`, candidate)).status).toBe(404);
  });
});

describe('Gỡ vì vi phạm luôn được báo', () => {
  const titles = async (candidate) => (await notices(candidate).sort({ createdAt: 1 })).map((n) => n.title);

  it('đã báo hết hạn vẫn báo gỡ, một lần; hết hạn không lặp lại', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    const admin = await registerAdmin();
    const outsider = await registerCandidateWithCv(2);
    await request(app).post(`${API}/jobs/${ctx.job.id}/report`).set(outsider.auth).send({ reason: 'scam' });
    await Job.updateOne({ _id: ctx.job.id }, { deadline: new Date(Date.now() - 60_000) });
    await dispatchPendingJobs();
    await dispatchPendingJobs();
    expect(await titles(candidate)).toEqual(['Tin bạn ứng tuyển đã hết hạn']);

    await request(app).post(`${API}/admin/jobs/${ctx.job.id}/takedown`).set(admin.auth).send({ note: 'Thu phí' });
    const report = (await get('/admin/reports', admin)).body.data[0];
    await patch(`/admin/reports/${report.id}/resolve`, admin, { action: 'remove', note: 'Thu phí' });
    expect(await titles(candidate)).toEqual(['Tin bạn ứng tuyển đã hết hạn', 'Tin bạn ứng tuyển đã bị gỡ']);
    expect(mails(candidate)).toHaveLength(2);
  });

  it('từ chối tin đang chờ duyệt vì bị báo cáo cũng là gỡ vì vi phạm', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    const admin = await registerAdmin();
    await close(ctx);
    await Job.updateOne({ _id: ctx.job.id }, { status: 'pending', pendingReason: 'reported' });
    await patch(`/admin/jobs/${ctx.job.id}/review`, admin, { decision: 'reject', reviewNote: 'Thu phí' });
    expect(await titles(candidate)).toEqual(['Tin bạn ứng tuyển đã đóng', 'Tin bạn ứng tuyển đã bị gỡ']);
  });
});

describe('Xem lại tin đã đóng (B1)', () => {
  it('người đã nộp xem được, người khác 404, không tăng lượt xem; chủ tin bị khóa thì 404', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    const outsider = await registerCandidateWithCv(2);
    await close(ctx);
    const views = (await Job.findById(ctx.job.id)).viewsCount;

    const res = await get(`/jobs/${ctx.job.id}`, candidate);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'closed', appliedByMe: true });
    expect((await Job.findById(ctx.job.id)).viewsCount).toBe(views);
    expect((await get(`/jobs/${ctx.job.id}`, outsider)).status).toBe(404);
    expect((await get(`/jobs/${ctx.job.id}`)).status).toBe(404);

    await User.updateOne({ _id: ctx.employer.id }, { status: 'locked' });
    expect((await get(`/jobs/${ctx.job.id}`, candidate)).status).toBe(404);
  });
});

describe('Báo cáo tin đang bị ẩn', () => {
  const report = (who, job) => request(app).post(`${API}/jobs/${job.id}/report`).set(who.auth).send({ reason: 'scam' });
  const HIDDEN = 'Tin tuyển dụng không tồn tại hoặc không còn hiển thị nên không thể báo cáo';

  it('chủ tin bị khóa hoặc tin bị gỡ: không nhận báo cáo', async () => {
    const ctx = await setup();
    const reporter = await registerCandidateWithCv(2);
    await User.updateOne({ _id: ctx.employer.id }, { status: 'locked' });
    const locked = await report(reporter, ctx.job);
    expect(locked.status).toBe(404);
    expect(locked.body.error.message).toBe(HIDDEN);

    await User.updateOne({ _id: ctx.employer.id }, { status: 'active' });
    await Job.updateOne({ _id: ctx.job.id }, { status: 'rejected' });
    expect((await report(reporter, ctx.job)).body.error.message).toBe(HIDDEN);

    await Job.updateOne({ _id: ctx.job.id }, { status: 'published' });
    expect((await report(reporter, ctx.job)).status).toBe(201);
  });
});

describe('Tin đang được xét duyệt lại', () => {
  it('người đã nộp chỉ thấy tiêu đề và công ty; người khác 404; chủ tin bị khóa thì 404', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    const outsider = await registerCandidateWithCv(2);
    await Job.updateOne({ _id: ctx.job.id }, { status: 'pending', pendingReason: 'reported' });

    const res = await get(`/jobs/${ctx.job.id}`, candidate);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      id: ctx.job.id,
      title: 'Kế toán tổng hợp',
      status: 'pending',
      underReview: true,
      appliedByMe: true,
      company: { id: expect.any(String), name: 'Công ty 1' },
    });
    expect((await get(`/jobs/${ctx.job.id}`, outsider)).status).toBe(404);
    expect((await get(`/jobs/${ctx.job.id}`)).status).toBe(404);

    await User.updateOne({ _id: ctx.employer.id }, { status: 'locked' });
    expect((await get(`/jobs/${ctx.job.id}`, candidate)).status).toBe(404);
  });

  it('bị gỡ vì vi phạm rồi gửi duyệt lại: người đã nộp cũng không xem được', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    const admin = await registerAdmin();
    await request(app).post(`${API}/admin/jobs/${ctx.job.id}/takedown`).set(admin.auth).send({ note: 'Thu phí' });
    expect((await patch(`/jobs/${ctx.job.id}/status`, ctx.employer, { status: 'draft' })).status).toBe(200);
    // Công ty đã xác minh có thể được tự đăng, nên đặt về chưa xác minh để tin phải chờ duyệt
    await Company.updateOne({ ownerId: ctx.employer.id }, { verificationStatus: 'unverified' });
    const resent = await patch(`/jobs/${ctx.job.id}/status`, ctx.employer, { status: 'pending' });
    expect(resent.body.data.status).toBe('pending');
    expect((await get(`/jobs/${ctx.job.id}`, candidate)).status).toBe(404);
  });

  it('bị từ chối khi đang chờ vì báo cáo cũng tính là vi phạm', async () => {
    const ctx = await setup();
    const [candidate] = ctx.candidates;
    const admin = await registerAdmin();
    await Job.updateOne({ _id: ctx.job.id }, { status: 'pending', pendingReason: 'reported' });
    await patch(`/admin/jobs/${ctx.job.id}/review`, admin, { decision: 'reject', reviewNote: 'Thu phí' });
    await Job.updateOne({ _id: ctx.job.id }, { status: 'pending', pendingReason: 'unverified_company' });
    expect((await get(`/jobs/${ctx.job.id}`, candidate)).status).toBe(404);
  });
});

describe('Lý do khóa ở màn hình đăng nhập (A2-02)', () => {
  const login = (email, password = 'Password123') => request(app).post(`${API}/auth/login`).send({ email, password });

  it('chỉ đúng mật khẩu mới thấy lý do; mở khóa thì xóa lý do', async () => {
    const ctx = await setup();
    const admin = await registerAdmin();
    const [candidate] = ctx.candidates;
    await request(app).post(`${API}/jobs/${ctx.job.id}/report`).set(candidate.auth).send({ reason: 'scam', detail: 'Yêu cầu đóng phí' });
    const report = (await get('/admin/reports', admin)).body.data[0];
    const resolved = await patch(`/admin/reports/${report.id}/resolve`, admin, { action: 'remove', note: 'Tin thu phí.', lockAccount: true });
    expect(resolved.body.data.lockedAccount).toBe(true);

    const ok = await login(ctx.employer.email);
    expect(ok.status).toBe(403);
    expect(ok.body.error.message).toBe('Tài khoản đã bị khóa. Lý do: Tin thu phí. Vui lòng liên hệ bộ phận hỗ trợ qua trang Liên hệ.');

    const wrong = await login(ctx.employer.email, 'SaiMatKhau1');
    expect(wrong.status).toBe(401);
    expect(JSON.stringify(wrong.body)).not.toContain('thu phí');
    expect(wrong.body).toEqual((await login('khong-co@test.com', 'SaiMatKhau1')).body);

    await patch(`/admin/users/${ctx.employer.id}/status`, admin, { status: 'active' });
    await patch(`/admin/users/${ctx.employer.id}/status`, admin, { status: 'locked' });
    expect((await login(ctx.employer.email)).body.error.message).not.toContain('Lý do');
  });

  it('admin khóa ở trang Người dùng: lý do không bắt buộc, giới hạn 500 ký tự', async () => {
    const admin = await registerAdmin();
    const candidate = await registerUser('candidate');
    const setStatus = (body) => patch(`/admin/users/${candidate.id}/status`, admin, body);

    expect((await setStatus({ status: 'locked', reason: 'x'.repeat(501) })).status).toBe(400);
    const res = await setStatus({ status: 'locked', reason: '  Đăng nội dung rác  ' });
    expect(res.status).toBe(200);
    expect(res.body.data.lockReason).toBeUndefined();
    expect((await login(candidate.email)).body.error.message).toContain('Lý do: Đăng nội dung rác.');

    await setStatus({ status: 'active' });
    expect((await User.findById(candidate.id).select('+lockReason')).lockReason).toBeUndefined();
    expect((await setStatus({ status: 'locked' })).status).toBe(200);
  });
});
