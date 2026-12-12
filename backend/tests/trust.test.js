import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { LIMITS } from '../src/config/constants.js';
import { createLimiter } from '../src/middlewares/rateLimit.js';
import { errorHandler } from '../src/middlewares/error.js';
import { Application, CandidateProfile, Company, Job, JobReport, Notification, User } from '../src/models/index.js';
import { isDisposableEmail, isFreeEmail } from '../src/utils/email.js';
import {
  API,
  DAY_MS,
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

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< >>\nendobj\ntrailer\n<< >>\n%%EOF\n');
const submitVerification = (employer, { taxCode = '0312345678', file = true, filename = 'gp.pdf', type = 'application/pdf' } = {}) => {
  let req = request(app).post(`${API}/companies/me/verification`).set(employer.auth);
  if (taxCode !== null) req = req.field('taxCode', taxCode);
  if (file) req = req.attach('license', PDF, { filename, contentType: type });
  return req;
};
const submit = (employer, id) => request(app).patch(`${API}/jobs/${id}/status`).set(employer.auth).send({ status: 'pending' });
const review = (admin, id, body) => request(app).patch(`${API}/admin/companies/${id}/review`).set(admin.auth).send(body);
const companyOf = (employer) => Company.findOne({ ownerId: employer.id });

describe('Xác minh công ty', () => {
  it('gửi hồ sơ: lưu giấy phép ở thư mục không công khai, trạng thái pending, không lộ đường dẫn', async () => {
    const employer = await registerUser('employer');
    const res = await submitVerification(employer, { taxCode: '0312345678' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ verificationStatus: 'pending', taxCode: '0312345678', verified: false });
    expect(res.body.data.businessLicense).toMatchObject({ originalName: 'gp.pdf', mimeType: 'application/pdf' });
    expect(JSON.stringify(res.body)).not.toContain('storedPath');

    const company = await companyOf(employer);
    expect(company.businessLicense.storedPath).toMatch(/^private\/licenses\/[0-9a-f]{24}\/[\w-]+\.pdf$/);
    expect(fs.existsSync(path.join(env.UPLOAD_DIR, company.businessLicense.storedPath))).toBe(true);

    const mine = await request(app).get(`${API}/companies/me`).set(employer.auth);
    expect(mine.body.data.verificationStatus).toBe('pending');
  });

  it('kiểm tra mã số thuế (10 hoặc 13 số), bắt buộc có giấy phép, chỉ nhận PDF/ảnh', async () => {
    const employer = await registerUser('employer');
    for (const bad of ['123', '12345678901', 'abcdefghij', '031234567']) {
      expect((await submitVerification(employer, { taxCode: bad })).status, bad).toBe(400);
    }
    expect((await submitVerification(employer, { taxCode: null })).status).toBe(400);
    const noFile = await submitVerification(employer, { file: false });
    expect(noFile.status).toBe(400);
    expect(noFile.body.error.details[0].field).toBe('license');
    const exe = await submitVerification(employer, { filename: 'gp.exe', type: 'application/octet-stream' });
    expect(exe.status).toBe(415);
    // hồ sơ bị từ chối không để lại file mồ côi
    const dir = path.join(env.UPLOAD_DIR, 'private', 'licenses', employer.id);
    expect(fs.existsSync(dir) ? fs.readdirSync(dir) : []).toHaveLength(0);

    const thirteen = await submitVerification(employer, { taxCode: '0312345678-001' });
    expect(thirteen.status).toBe(200);
    expect(thirteen.body.data.taxCode).toBe('0312345678001');
  });

  it('cần xác minh email trước khi gửi hồ sơ; mã số thuế không dùng trùng', async () => {
    const unverified = await registerUser('employer', 1, { verified: false });
    expect((await submitVerification(unverified)).body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const a = await registerUser('employer', 2);
    const b = await registerUser('employer', 3);
    expect((await submitVerification(a, { taxCode: '0311111111' })).status).toBe(200);
    const dup = await submitVerification(b, { taxCode: '0311111111' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].field).toBe('taxCode');
  });

  it('chỉ nhà tuyển dụng gửi được; công ty đã verified không gửi lại', async () => {
    const candidate = await registerUser('candidate');
    expect((await request(app).post(`${API}/companies/me/verification`).set(candidate.auth).field('taxCode', '0312345678')).status).toBe(403);
    const employer = await registerUser('employer');
    await Company.updateOne({ ownerId: employer.id }, { verificationStatus: 'verified' });
    expect((await submitVerification(employer)).status).toBe(409);
  });

  it('admin xem danh sách chờ, tải giấy phép; người khác không tải được', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const other = await registerUser('employer', 2);
    await submitVerification(employer);
    const company = await companyOf(employer);

    const list = await request(app).get(`${API}/admin/companies`).set(admin.auth);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: company.id, verificationStatus: 'pending', taxCode: '0312345678' });
    expect(list.body.data[0].owner).toMatchObject({ email: employer.email, freeEmail: false });

    const file = await request(app).get(`${API}/admin/companies/${company.id}/license`).set(admin.auth);
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toContain('gp.pdf');
    expect(Buffer.from(file.body).toString().startsWith('%PDF')).toBe(true);

    for (const user of [employer, other]) {
      expect((await request(app).get(`${API}/admin/companies/${company.id}/license`).set(user.auth)).status).toBe(403);
    }
    expect((await request(app).get(`${API}/admin/companies/${company.id}/license`)).status).toBe(401);
    // thư mục private không được phục vụ qua đường dẫn nào khác
    expect((await request(app).get(`/uploads/${company.businessLicense.storedPath}`)).status).toBe(404);
  });

  it('admin duyệt: verified, có nhãn công khai, thông báo cho nhà tuyển dụng; mã số thuế và giấy phép không lộ công khai', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    await submitVerification(employer);
    const company = await companyOf(employer);
    await createPublishedJob(employer);

    const ok = await review(admin, company.id, { decision: 'approve' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ verificationStatus: 'verified', verified: true });
    expect(await Notification.findOne({ userId: employer.id, title: /đã được xác minh/ })).toBeTruthy();

    const pub = await request(app).get(`${API}/companies/${company.id}`);
    expect(pub.body.data.verified).toBe(true);
    const json = JSON.stringify(pub.body);
    for (const secret of ['taxCode', '0312345678', 'businessLicense', 'verificationStatus', 'storedPath']) expect(json).not.toContain(secret);

    const jobs = await request(app).get(`${API}/jobs`);
    expect(jobs.body.data[0].company.verified).toBe(true);
    const list = await request(app).get(`${API}/companies`);
    expect(list.body.data[0].verified).toBe(true);
    expect((await request(app).get(`${API}/jobs/${jobs.body.data[0].id}`)).body.data.company.verified).toBe(true);

    // đã xử lý rồi thì không duyệt lại
    expect((await review(admin, company.id, { decision: 'reject', reason: 'x' })).status).toBe(422);
  });

  it('admin từ chối cần lý do; nhà tuyển dụng thấy lý do và gửi lại được', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    await submitVerification(employer);
    const company = await companyOf(employer);

    const noReason = await review(admin, company.id, { decision: 'reject' });
    expect(noReason.status).toBe(400);
    const rejected = await review(admin, company.id, { decision: 'reject', reason: 'Ảnh giấy phép bị mờ' });
    expect(rejected.body.data.verificationStatus).toBe('rejected');
    const note = await Notification.findOne({ userId: employer.id, title: /chưa được duyệt/ });
    expect(note.message).toContain('Ảnh giấy phép bị mờ');

    const mine = await request(app).get(`${API}/companies/me`).set(employer.auth);
    expect(mine.body.data).toMatchObject({ verificationStatus: 'rejected', verificationNote: 'Ảnh giấy phép bị mờ', verified: false });

    const again = await submitVerification(employer, { file: false });
    expect(again.status).toBe(200); // dùng lại giấy phép đã tải
    expect(again.body.data).toMatchObject({ verificationStatus: 'pending' });
    expect(again.body.data.verificationNote).toBeUndefined();
  });

  it('chỉ admin duyệt; lọc theo trạng thái', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    await submitVerification(employer);
    const company = await companyOf(employer);
    expect((await review(employer, company.id, { decision: 'approve' })).status).toBe(403);
    const all = await request(app).get(`${API}/admin/companies?status=all`).set(admin.auth);
    expect(all.body.meta.total).toBe(1);
    const verified = await request(app).get(`${API}/admin/companies?status=verified`).set(admin.auth);
    expect(verified.body.data).toHaveLength(0);
    expect((await request(app).get(`${API}/admin/companies?status=abc`).set(admin.auth)).status).toBe(400);
  });

  it('email miền miễn phí chỉ cảnh báo admin, không chặn', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer', 1, { email: 'chu.cong.ty@gmail.com' });
    await submitVerification(employer);
    const list = await request(app).get(`${API}/admin/companies`).set(admin.auth);
    expect(list.body.data[0].owner.freeEmail).toBe(true);

    const job = await createJob(employer);
    expect((await submit(employer, job.id)).status).toBe(200);
    const jobs = await request(app).get(`${API}/admin/jobs`).set(admin.auth);
    expect(jobs.body.data[0].employer.freeEmail).toBe(true);
    expect(isFreeEmail('a@mail.yahoo.com')).toBe(true);
    expect(isFreeEmail('a@congty.vn')).toBe(false);
  });

  it('công ty chưa verified gửi duyệt tối đa 3 tin mỗi ngày; công ty verified không bị giới hạn', async () => {
    const employer = await registerUser('employer');
    const ids = [];
    for (let i = 0; i < 4; i += 1) ids.push((await createJob(employer, { title: `Tin ${i}` })).id);
    for (let i = 0; i < 3; i += 1) expect((await submit(employer, ids[i])).status).toBe(200);
    const blocked = await submit(employer, ids[3]);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.body.error.message).toContain('3 tin');

    // sau 24 giờ thì được gửi tiếp
    await Job.updateMany({ employerId: employer.id }, { submittedAt: new Date(Date.now() - DAY_MS - 1000) });
    expect((await submit(employer, ids[3])).status).toBe(200);

    const rich = await registerUser('employer', 2);
    await Company.updateOne({ ownerId: rich.id }, { verificationStatus: 'verified' });
    for (let i = 0; i < 5; i += 1) {
      const job = await createJob(rich, { title: `Tin giàu ${i}` });
      expect((await submit(rich, job.id)).status).toBe(200);
    }
  });
});

describe('Chống lạm dụng', () => {
  const register = (body) =>
    request(app).post(`${API}/auth/register`).send({ password: 'Password123', fullName: 'Tên', role: 'candidate', acceptTerms: true, ...body });

  it('chặn email dùng miền tạm thời (cả miền con), danh sách ở file cấu hình', async () => {
    const res = await register({ email: 'abc@mailinator.com' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('email');
    expect((await register({ email: 'abc@x.guerrillamail.com' })).status).toBe(400);
    expect((await register({ email: 'abc@congty.vn' })).status).toBe(201);
    expect(isDisposableEmail('a@YOPMAIL.com')).toBe(true);
    expect(isDisposableEmail('a@gmail.com')).toBe(false);
    expect(await User.countDocuments({ email: 'abc@mailinator.com' })).toBe(0);
  });

  it('trường ẩn chống bot ở form đăng ký', async () => {
    const bot = await register({ email: 'bot@congty.vn', website: 'http://spam.example.com' });
    expect(bot.status).toBe(400);
    expect(await User.countDocuments({ email: 'bot@congty.vn' })).toBe(0);
    expect((await register({ email: 'human@congty.vn', website: '' })).status).toBe(201);
  });

  it('mỗi ứng viên nộp tối đa 30 đơn mỗi ngày', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv(1);
    const profile = await CandidateProfile.findOne({ userId: candidate.id });
    const docs = Array.from({ length: LIMITS.APPLICATIONS_PER_DAY }, () => ({
      jobId: new mongoose.Types.ObjectId(),
      candidateId: candidate.id,
      profileId: profile._id,
      cvSnapshot: { originalName: 'cv.pdf', parseStatus: 'done' },
    }));
    await Application.insertMany(docs);

    const job = await createPublishedJob(employer, { title: 'Tin thứ 31' });
    const res = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');

    // đơn của hôm qua không tính
    await Application.collection.updateMany({}, { $set: { createdAt: new Date(Date.now() - DAY_MS - 1000) } });
    expect((await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({})).status).toBe(201);
  });

  it('bộ giới hạn theo IP/tài khoản trả RATE_LIMITED (bật lại ngoài môi trường test)', async () => {
    const mini = express();
    mini.use(express.json());
    const limiter = createLimiter({
      windowMs: 60_000,
      limit: 2,
      message: 'Quá nhiều lần',
      key: (req) => `e:${req.body.email}`,
      skip: () => false,
    });
    mini.post('/x', limiter, (req, res) => res.json({ ok: true }));
    mini.use(errorHandler);

    const hit = (email) => request(mini).post('/x').send({ email });
    expect((await hit('a@x.com')).status).toBe(200);
    expect((await hit('a@x.com')).status).toBe(200);
    const blocked = await hit('a@x.com');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatchObject({ code: 'RATE_LIMITED', message: 'Quá nhiều lần' });
    expect((await hit('b@x.com')).status).toBe(200); // tài khoản khác không bị ảnh hưởng
  });
});

describe('Báo cáo tin', () => {
  const report = (user, id, body = { reason: 'scam' }) => {
    const req = request(app).post(`${API}/jobs/${id}/report`);
    return (user ? req.set(user.auth) : req).send(body);
  };

  it('người đã đăng nhập báo cáo một tin, mỗi người một lần', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const candidate = await registerUser('candidate');

    const ok = await report(candidate, job.id, { reason: 'incorrect', detail: 'Mức lương không đúng thực tế' });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ reason: 'incorrect', status: 'open' });

    const dup = await report(candidate, job.id);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    expect(await JobReport.countDocuments()).toBe(1);

    const another = await registerUser('candidate', 2);
    expect((await report(another, job.id, { reason: 'duplicate' })).status).toBe(201);
  });

  it('cần đăng nhập; lý do hợp lệ; "khác" phải mô tả; không báo cáo tin của mình hay tin không công khai', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const draft = await createJob(employer, { title: 'Nháp' });
    const candidate = await registerUser('candidate');

    expect((await report(null, job.id)).status).toBe(401);
    expect((await report(candidate, job.id, { reason: 'spam' })).status).toBe(400);
    expect((await report(candidate, job.id, { reason: 'other' })).status).toBe(400);
    expect((await report(candidate, job.id, { reason: 'other', detail: 'Tin quảng cáo khóa học' })).status).toBe(201);
    expect((await report(employer, job.id)).status).toBe(403);
    expect((await report(candidate, draft.id)).status).toBe(404);
    expect((await report(candidate, '64b64b64b64b64b64b64b64b')).status).toBe(404);
  });

  it('giới hạn số báo cáo mỗi ngày', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    for (let i = 0; i < LIMITS.REPORTS_PER_DAY; i += 1) {
      const job = await createPublishedJob(employer, { title: `Tin ${i}` });
      expect((await report(candidate, job.id)).status).toBe(201);
    }
    const extra = await createPublishedJob(employer, { title: 'Tin cuối' });
    expect((await report(candidate, extra.id)).status).toBe(429);
  });

  it('admin bỏ qua báo cáo', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const candidate = await registerUser('candidate');
    await report(candidate, job.id);

    const list = await request(app).get(`${API}/admin/reports`).set(admin.auth);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      reason: 'scam',
      status: 'open',
      reporter: { email: candidate.email },
      job: { id: job.id, title: job.title, openReportCount: 1 },
      employer: { email: employer.email },
    });

    const res = await request(app)
      .patch(`${API}/admin/reports/${list.body.data[0].id}/resolve`)
      .set(admin.auth)
      .send({ action: 'dismiss', note: 'Thông tin đúng' });
    expect(res.status).toBe(200);
    expect((await Job.findById(job.id)).status).toBe('published');
    expect((await request(app).get(`${API}/admin/reports`).set(admin.auth)).body.data).toHaveLength(0);
    const done = await request(app).get(`${API}/admin/reports?status=dismissed`).set(admin.auth);
    expect(done.body.data[0].adminNote).toBe('Thông tin đúng');
    // xử lý rồi không xử lý lại
    const again = await request(app).patch(`${API}/admin/reports/${list.body.data[0].id}/resolve`).set(admin.auth).send({ action: 'dismiss' });
    expect(again.status).toBe(422);
  });

  it('admin gỡ tin và khóa tài khoản kèm ghi chú: tin về rejected, mọi báo cáo của tin được xử lý, chủ tin bị khóa', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const a = await registerUser('candidate');
    const b = await registerUser('candidate', 2);
    await report(a, job.id);
    await report(b, job.id, { reason: 'duplicate' });
    const [first] = (await request(app).get(`${API}/admin/reports`).set(admin.auth)).body.data;
    expect(first.job.openReportCount).toBe(2);

    const resolve = (body) => request(app).patch(`${API}/admin/reports/${first.id}/resolve`).set(admin.auth).send(body);
    expect((await resolve({ action: 'remove' })).status).toBe(400); // phải có ghi chú
    expect((await request(app).patch(`${API}/admin/reports/${first.id}/resolve`).set(a.auth).send({ action: 'dismiss' })).status).toBe(403);

    const res = await resolve({ action: 'remove', note: 'Lừa đảo thu phí tuyển dụng', lockAccount: true });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ resolution: 'remove', lockedAccount: true });

    const removed = await Job.findById(job.id);
    expect(removed.status).toBe('rejected');
    expect(removed.reviewNote).toBe('Lừa đảo thu phí tuyển dụng');
    expect(await JobReport.countDocuments({ status: 'open' })).toBe(0);
    expect((await User.findById(employer.id)).status).toBe('locked');
    expect((await request(app).get(`${API}/jobs/${job.id}`)).status).toBe(404);
    expect((await request(app).get(`${API}/auth/me`).set(employer.auth)).status).toBe(403);
    const login = await request(app).post(`${API}/auth/login`).send({ email: employer.email, password: 'Password123' });
    expect(login.status).toBe(403);
    expect(await Notification.findOne({ userId: employer.id, title: /bị gỡ/ })).toBeTruthy();
  });

  it('gỡ tin không khóa tài khoản khi không yêu cầu', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const candidate = await registerUser('candidate');
    await report(candidate, job.id);
    const [item] = (await request(app).get(`${API}/admin/reports`).set(admin.auth)).body.data;
    await request(app).patch(`${API}/admin/reports/${item.id}/resolve`).set(admin.auth).send({ action: 'remove', note: 'Sai thông tin' });
    expect((await User.findById(employer.id)).status).toBe('active');
    expect((await Job.findById(job.id)).status).toBe('rejected');
  });
});

describe('Quyền riêng tư số điện thoại ứng viên', () => {
  const PHONE = '0933445566';

  async function scenario() {
    const admin = await registerAdmin();
    const owner = await registerUser('employer');
    const stranger = await registerUser('employer', 2);
    const job = await createPublishedJob(owner);
    const candidate = await registerCandidateWithCv(1);
    await User.updateOne({ _id: candidate.id }, { phone: PHONE });
    await CandidateProfile.updateOne({ userId: candidate.id }, { isPublic: true });
    return { admin, owner, stranger, job, candidate };
  }
  const leaks = (res) => JSON.stringify(res.body).includes(PHONE);

  it('API công khai và gợi ý ứng viên không lộ số', async () => {
    const { owner, stranger, job } = await scenario();
    const otherJob = await createPublishedJob(stranger, { title: 'Tin khác' });
    for (const url of [
      `/jobs`,
      `/jobs/${job.id}`,
      `/companies`,
      `/meta/stats`,
      `/ai/candidates-for-job/${job.id}`,
    ]) {
      const res = await request(app).get(`${API}${url}`).set(owner.auth);
      expect(res.status, url).toBe(200);
      expect(leaks(res), url).toBe(false);
    }
    const strangerRes = await request(app).get(`${API}/ai/candidates-for-job/${job.id}`).set(stranger.auth);
    expect(strangerRes.status).toBe(403);
    expect((await request(app).get(`${API}/ai/candidates-for-job/${otherJob.id}`).set(stranger.auth)).status).toBe(200);
  });

  it('nhà tuyển dụng của tin đã nộp đơn thấy số; nhà tuyển dụng khác thì không', async () => {
    const { owner, stranger, job, candidate } = await scenario();
    const applied = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    expect(applied.status).toBe(201);
    const appId = applied.body.data.id;

    const list = await request(app).get(`${API}/jobs/${job.id}/applications`).set(owner.auth);
    expect(list.body.data[0].candidate.phone).toBe(PHONE);
    const detail = await request(app).get(`${API}/applications/${appId}`).set(owner.auth);
    expect(detail.body.data.candidate.phone).toBe(PHONE);

    for (const url of [`/jobs/${job.id}/applications`, `/applications/${appId}`]) {
      const res = await request(app).get(`${API}${url}`).set(stranger.auth);
      expect(res.status, url).toBe(403);
      expect(leaks(res)).toBe(false);
    }
    // gợi ý ứng viên không còn hồ sơ đã nộp đơn, và không bao giờ có số
    const suggested = await request(app).get(`${API}/ai/candidates-for-job/${job.id}`).set(owner.auth);
    expect(leaks(suggested)).toBe(false);
  });

  it('thông báo và các API admin ngoài trang người dùng không chứa số', async () => {
    const { admin, owner, job, candidate } = await scenario();
    await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    const reporter = await registerUser('candidate', 2);
    await User.updateOne({ _id: reporter.id }, { phone: PHONE });
    await request(app).post(`${API}/jobs/${job.id}/report`).set(reporter.auth).send({ reason: 'scam' });
    await request(app).post(`${API}/companies/me/verification`).set(owner.auth).field('taxCode', '0312345678').attach('license', PDF, 'gp.pdf');

    for (const [url, user] of [
      ['/notifications', owner],
      ['/notifications', admin],
      ['/employer/stats', owner],
      ['/employer/jobs', owner],
      ['/admin/jobs?status=published', admin],
      ['/admin/jobs', admin],
      ['/admin/companies?status=all', admin],
      ['/admin/reports?status=all', admin],
      ['/admin/stats', admin],
    ]) {
      const res = await request(app).get(`${API}${url}`).set(user.auth);
      expect(res.status, url).toBe(200);
      expect(leaks(res), url).toBe(false);
    }
  });

  it('ứng viên tự xem được số của mình', async () => {
    const { candidate } = await scenario();
    const me = await request(app).get(`${API}/auth/me`).set(candidate.auth);
    expect(me.body.data.user.phone).toBe(PHONE);
    expect((await request(app).get(`${API}/candidates/me`).set(candidate.auth)).body.data.phone).toBe(PHONE);
  });
});
