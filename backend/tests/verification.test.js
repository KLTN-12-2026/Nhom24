import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { Application, User, VerificationToken } from '../src/models/index.js';
import { mailOutbox, sendMail } from '../src/providers/mail/index.js';
import { smsOutbox } from '../src/providers/sms/index.js';
import { normalizePhone } from '../src/utils/phone.js';
import { sha256 } from '../src/utils/hash.js';
import {
  API,
  app,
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
beforeEach(async () => {
  await clearDb();
  mailOutbox.clear();
  smsOutbox.clear();
});

const post = (path, user, body = {}) => {
  const req = request(app).post(`${API}${path}`);
  return (user ? req.set(user.auth) : req).send(body);
};
const tokenFor = (email) => mailOutbox.last((m) => m.to === email)?.text.match(/token=([\w-]+)/)?.[1];
const codeFor = (phone) => smsOutbox.last((m) => m.to === phone)?.text.match(/\b(\d{6})\b/)?.[1];
/** Lùi thời điểm tạo token để vượt thời gian chờ gửi lại */
const ageTokens = (userId, type, ms = 61_000) =>
  // createdAt là immutable trong Mongoose nên ghi thẳng bằng driver
  VerificationToken.collection.updateMany(
    { userId: new mongoose.Types.ObjectId(userId), type },
    { $set: { createdAt: new Date(Date.now() - ms) } },
  );

describe('Xác minh email', () => {
  it('đăng ký gửi thư có đường dẫn /verify-email?token=..., token lưu dạng băm, chưa xác minh', async () => {
    const user = await registerUser('candidate', 1, { verified: false });
    const mail = mailOutbox.last((m) => m.to === user.email);
    expect(mail.subject).toContain('Xác minh email');
    const token = tokenFor(user.email);
    expect(mail.text).toContain(`/verify-email?token=${token}`);

    const stored = await VerificationToken.findOne({ userId: user.id, type: 'email' });
    expect(stored.tokenHash).toBe(sha256(token));
    expect(stored.tokenHash).not.toBe(token);
    expect(stored.expiresAt.getTime() - Date.now()).toBeGreaterThan(23.9 * 3600_000);
    expect(stored.expiresAt.getTime() - Date.now()).toBeLessThan(24.1 * 3600_000);

    const me = await request(app).get(`${API}/auth/me`).set(user.auth);
    expect(me.body.data.user).toMatchObject({ emailVerified: false, phoneVerified: false });
  });

  it('POST /auth/verify-email: thành công, bấm lại vẫn báo thành công', async () => {
    const user = await registerUser('candidate', 1, { verified: false });
    const token = tokenFor(user.email);
    const ok = await post('/auth/verify-email', null, { token });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ verified: true, alreadyVerified: false });
    expect((await User.findById(user.id)).emailVerified).toBe(true);

    const again = await post('/auth/verify-email', null, { token });
    expect(again.status).toBe(200);
    expect(again.body.data.alreadyVerified).toBe(true);
  });

  it('token sai hoặc hết hạn trả mã lỗi riêng', async () => {
    const user = await registerUser('candidate', 1, { verified: false });
    const bad = await post('/auth/verify-email', null, { token: 'khong-ton-tai-khong-ton-tai' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('TOKEN_INVALID');
    expect((await post('/auth/verify-email', null, {})).body.error.code).toBe('VALIDATION_ERROR');

    await VerificationToken.updateMany({ userId: user.id }, { expiresAt: new Date(Date.now() - 1000) });
    const expired = await post('/auth/verify-email', null, { token: tokenFor(user.email) });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
    expect((await User.findById(user.id)).emailVerified).toBe(false);
  });

  it('resend-verification: chờ 60 giây, tối đa 5 lần mỗi giờ, thư mới thay thư cũ', async () => {
    const user = await registerUser('candidate', 1, { verified: false });
    const first = tokenFor(user.email);

    const tooSoon = await post('/auth/resend-verification', user);
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.error.code).toBe('RATE_LIMITED');

    await ageTokens(user.id, 'email');
    const ok = await post('/auth/resend-verification', user);
    expect(ok.status).toBe(200);
    const second = tokenFor(user.email);
    expect(second).not.toBe(first);
    expect((await post('/auth/verify-email', null, { token: first })).body.error.code).toBe('TOKEN_INVALID');

    for (let i = 0; i < 3; i += 1) {
      await ageTokens(user.id, 'email');
      expect((await post('/auth/resend-verification', user)).status).toBe(200);
    }
    await ageTokens(user.id, 'email'); // đã đủ 5 thư trong giờ vừa qua (1 lúc đăng ký + 4 lần gửi lại)
    const limited = await post('/auth/resend-verification', user);
    expect(limited.status).toBe(429);

    expect((await post('/auth/resend-verification', null)).status).toBe(401);
  });

  it('đã xác minh thì resend không gửi thêm thư', async () => {
    const user = await registerUser('candidate', 1);
    mailOutbox.clear();
    const res = await post('/auth/resend-verification', user);
    expect(res.body.data.alreadyVerified).toBe(true);
    expect(mailOutbox.items).toHaveLength(0);
  });

  it('chưa xác minh: đăng nhập được nhưng không nộp đơn, không đăng hoặc gửi duyệt tin', async () => {
    const employer = await registerUser('employer', 1, { verified: false });
    const login = await request(app).post(`${API}/auth/login`).send({ email: employer.email, password: 'Password123' });
    expect(login.status).toBe(200);

    const created = await post('/jobs', employer, {
      title: 'Backend Developer',
      description: 'Phát triển API',
      requirements: 'Node.js',
      category: 'it-software',
      level: 'junior',
      employmentType: 'full-time',
      workMode: 'hybrid',
      city: 'Hà Nội',
      requiredSkills: [{ name: 'Node.js' }],
      deadline: new Date(Date.now() + 30 * 86400_000).toISOString(),
    });
    expect(created.status).toBe(403);
    expect(created.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    // đã xác minh thì tạo được; trước khi xác minh lại, gửi duyệt phải bị chặn
    await User.updateOne({ _id: employer.id }, { emailVerified: true });
    const job = await createJob(employer);
    await User.updateOne({ _id: employer.id }, { emailVerified: false });
    const submit = await request(app).patch(`${API}/jobs/${job.id}/status`).set(employer.auth).send({ status: 'pending' });
    expect(submit.status).toBe(403);
    expect(submit.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const candidate = await registerCandidateWithCv(5);
    await User.updateOne({ _id: candidate.id }, { emailVerified: false });
    await User.updateOne({ _id: employer.id }, { emailVerified: true });
    const published = await createPublishedJob(employer, { title: 'Tin khác' });
    const apply = await post(`/jobs/${published.id}/apply`, candidate, {});
    expect(apply.status).toBe(403);
    expect(apply.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(await Application.countDocuments()).toBe(0);

    await User.updateOne({ _id: candidate.id }, { emailVerified: true });
    expect((await post(`/jobs/${published.id}/apply`, candidate, {})).status).toBe(201);
  });

  it('chưa xác minh vẫn đóng được tin đang đăng', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    await User.updateOne({ _id: employer.id }, { emailVerified: false });
    const res = await request(app).patch(`${API}/jobs/${job.id}/status`).set(employer.auth).send({ status: 'closed' });
    expect(res.status).toBe(200);
  });
});

describe('Provider thư và SMS', () => {
  const originals = {};
  afterEach(() => {
    Object.assign(env, originals);
    vi.restoreAllMocks();
  });
  const patchEnv = (values) => {
    for (const key of Object.keys(values)) originals[key] ??= env[key];
    Object.assign(env, values);
  };

  it('chế độ log: ghi nội dung thư ra log ở môi trường dev', async () => {
    patchEnv({ MAIL_PROVIDER: 'log', isProd: false, isTest: false });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await sendMail({ to: 'a@b.com', subject: 'Chủ đề', text: 'đường dẫn ?token=abc123' });
    expect(log.mock.calls.flat().join('\n')).toContain('token=abc123');
  });

  it('chế độ log ở production: không in token', async () => {
    patchEnv({ MAIL_PROVIDER: 'log', isProd: true, isTest: false });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await sendMail({ to: 'a@b.com', subject: 'Chủ đề', text: 'đường dẫn ?token=abc123' });
    const out = log.mock.calls.flat().join('\n');
    expect(out).toContain('a@b.com');
    expect(out).not.toContain('abc123');
  });

  it('SMTP thiếu cấu hình hoặc provider lỗi không làm hỏng thao tác gọi', async () => {
    patchEnv({ MAIL_PROVIDER: 'smtp', SMTP_HOST: '' });
    expect(await sendMail({ to: 'a@b.com', subject: 's', text: 't' })).toBe(false);
  });

  it('SMS mock ở production chỉ ghi số đã che, không ghi mã', async () => {
    patchEnv({ SMS_PROVIDER: 'mock', isProd: true, isTest: false });
    const { sendSms } = await import('../src/providers/sms/index.js');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await sendSms({ to: '0912345678', text: 'Ma xac minh la 123456' });
    const out = log.mock.calls.flat().join('\n');
    expect(out).not.toContain('123456');
    expect(out).not.toContain('0912345678');
  });

  it('đăng ký không in mật khẩu ra log', async () => {
    patchEnv({ MAIL_PROVIDER: 'log', isProd: false, isTest: false });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await request(app).post(`${API}/auth/register`).send({
      email: 'log@test.com',
      password: 'MatKhauBiMat123',
      fullName: 'Người Dùng',
      role: 'candidate',
      acceptTerms: true,
    });
    const out = log.mock.calls.flat().join('\n');
    expect(out).toContain('log@test.com');
    expect(out).not.toContain('MatKhauBiMat123');
  });
});

describe('Số điện thoại Việt Nam', () => {
  it('normalizePhone: chấp nhận +84 / 84 / khoảng trắng, từ chối đầu số và độ dài sai', () => {
    expect(normalizePhone('0912345678')).toBe('0912345678');
    expect(normalizePhone('+84 912 345 678')).toBe('0912345678');
    expect(normalizePhone('84912345678')).toBe('0912345678');
    expect(normalizePhone('091.234.5678')).toBe('0912345678');
    expect(normalizePhone('0312345678')).toBe('0312345678');
    for (const bad of ['0212345678', '0112345678', '091234567', '09123456789', 'abcdefghij', '', null, '+84 212 345 678']) {
      expect(normalizePhone(bad), String(bad)).toBeNull();
    }
  });

  it('đăng ký: nhà tuyển dụng bắt buộc có số; ứng viên không bắt buộc; số được chuẩn hóa', async () => {
    const base = { password: 'Password123', fullName: 'Tên', acceptTerms: true };
    const noPhone = await post('/auth/register', null, { ...base, email: 'e1@test.com', role: 'employer', companyName: 'ABC' });
    expect(noPhone.status).toBe(400);
    expect(noPhone.body.error.details[0].field).toBe('phone');

    const bad = await post('/auth/register', null, { ...base, email: 'e2@test.com', role: 'employer', companyName: 'ABC', phone: '0212345678' });
    expect(bad.status).toBe(400);

    const ok = await post('/auth/register', null, {
      ...base, email: 'e3@test.com', role: 'employer', companyName: 'ABC', phone: '+84 912 345 678',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.data.user.phone).toBe('0912345678');

    const candidate = await post('/auth/register', null, { ...base, email: 'c1@test.com', role: 'candidate' });
    expect(candidate.status).toBe(201);
    expect(candidate.body.data.user.phone).toBeNull();
    const blank = await post('/auth/register', null, { ...base, email: 'c2@test.com', role: 'candidate', phone: '' });
    expect(blank.status).toBe(201);
  });

  it('nộp đơn: thiếu số thì PHONE_REQUIRED, nhập số thì lưu vào tài khoản; có rồi thì không hỏi lại', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const candidate = await registerCandidateWithCv(1);
    await User.updateOne({ _id: candidate.id }, { $unset: { phone: 1 } });

    const missing = await post(`/jobs/${job.id}/apply`, candidate, {});
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe('PHONE_REQUIRED');

    const invalid = await post(`/jobs/${job.id}/apply`, candidate, { phone: '12345' });
    expect(invalid.status).toBe(400);

    const ok = await post(`/jobs/${job.id}/apply`, candidate, { phone: '+84 987 654 321' });
    expect(ok.status).toBe(201);
    expect((await User.findById(candidate.id)).phone).toBe('0987654321');

    const second = await createPublishedJob(employer, { title: 'Tin thứ hai' });
    expect((await post(`/jobs/${second.id}/apply`, candidate, {})).status).toBe(201);
  });

  it('PUT /candidates/me lưu số điện thoại vào tài khoản; PUT /auth/phone đổi số thì mất xác minh', async () => {
    const candidate = await registerCandidateWithCv(1);
    await fillGeneral(candidate.id);
    const put = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ phone: '0901112233' });
    expect(put.status).toBe(200);
    expect(put.body.data.phone).toBe('0901112233');
    expect(put.body.data).toHaveProperty('phoneVerified', false);
    expect((await request(app).get(`${API}/candidates/me`).set(candidate.auth)).body.data.phone).toBe('0901112233');

    await User.updateOne({ _id: candidate.id }, { phoneVerified: true });
    const same = await request(app).put(`${API}/auth/phone`).set(candidate.auth).send({ phone: '0901112233' });
    expect(same.body.data.user.phoneVerified).toBe(true);
    const changed = await request(app).put(`${API}/auth/phone`).set(candidate.auth).send({ phone: '0901112244' });
    expect(changed.body.data.user).toMatchObject({ phone: '0901112244', phoneVerified: false });
    expect((await request(app).put(`${API}/auth/phone`).set(candidate.auth).send({ phone: '1' })).status).toBe(400);
  });
});

describe('OTP điện thoại (REQUIRE_PHONE_OTP)', () => {
  beforeAll(() => {
    env.REQUIRE_PHONE_OTP = true;
  });
  afterAll(() => {
    env.REQUIRE_PHONE_OTP = false;
  });

  async function setup() {
    const employer = await registerUser('employer');
    await User.updateOne({ _id: employer.id }, { phoneVerified: true });
    const job = await createPublishedJob(employer);
    const candidate = await registerCandidateWithCv(1);
    return { employer, job, candidate };
  }

  it('chưa xác minh số thì không nộp đơn; gửi mã, nhập đúng mã thì nộp được', async () => {
    const { job, candidate } = await setup();
    const blocked = await post(`/jobs/${job.id}/apply`, candidate, {});
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PHONE_NOT_VERIFIED');

    const sent = await post('/auth/phone/send-otp', candidate);
    expect(sent.status).toBe(200);
    expect(sent.body.data).toMatchObject({ expiresInSeconds: 300 });
    const code = codeFor(candidate.phone);
    expect(code).toMatch(/^\d{6}$/);

    const stored = await VerificationToken.findOne({ userId: candidate.id, type: 'phone' });
    expect(stored.tokenHash).not.toContain(code);
    expect(stored.tokenHash).not.toBe(sha256(code));

    const verified = await post('/auth/phone/verify-otp', candidate, { code });
    expect(verified.status).toBe(200);
    expect((await User.findById(candidate.id)).phoneVerified).toBe(true);
    expect((await post(`/jobs/${job.id}/apply`, candidate, {})).status).toBe(201);
  });

  it('sai mã: đếm số lần thử, quá 5 lần thì khóa mã đó và phải gửi mã mới', async () => {
    const { candidate } = await setup();
    await post('/auth/phone/send-otp', candidate);
    const code = codeFor(candidate.phone);
    const wrong = code === '000000' ? '111111' : '000000';

    const first = await post('/auth/phone/verify-otp', candidate, { code: wrong });
    expect(first.status).toBe(400);
    expect(first.body.error.code).toBe('TOKEN_INVALID');
    expect(first.body.error.message).toContain('4 lần');
    for (let i = 0; i < 4; i += 1) await post('/auth/phone/verify-otp', candidate, { code: wrong });

    const locked = await post('/auth/phone/verify-otp', candidate, { code });
    expect(locked.status).toBe(429);
    expect((await User.findById(candidate.id)).phoneVerified).toBe(false);

    await ageTokens(candidate.id, 'phone');
    expect((await post('/auth/phone/send-otp', candidate)).status).toBe(200);
    const fresh = codeFor(candidate.phone);
    expect((await post('/auth/phone/verify-otp', candidate, { code: fresh })).status).toBe(200);
  });

  it('mã hết hạn sau 5 phút; gửi lại phải chờ 60 giây; mã sai định dạng bị từ chối', async () => {
    const { candidate } = await setup();
    await post('/auth/phone/send-otp', candidate);
    const code = codeFor(candidate.phone);

    const tooSoon = await post('/auth/phone/send-otp', candidate);
    expect(tooSoon.status).toBe(429);

    expect((await post('/auth/phone/verify-otp', candidate, { code: '12ab' })).status).toBe(400);

    await VerificationToken.updateMany({ userId: candidate.id }, { expiresAt: new Date(Date.now() - 1000) });
    const expired = await post('/auth/phone/verify-otp', candidate, { code });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('không có số điện thoại thì không gửi được mã', async () => {
    const candidate = await registerCandidateWithCv(1);
    await User.updateOne({ _id: candidate.id }, { $unset: { phone: 1 } });
    const res = await post('/auth/phone/send-otp', candidate);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PHONE_REQUIRED');
  });

  it('nhà tuyển dụng chưa xác minh số thì không đăng hoặc gửi duyệt tin', async () => {
    const employer = await registerUser('employer');
    const blocked = await post('/jobs', employer, jobBody());
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PHONE_NOT_VERIFIED');
    await post('/auth/phone/send-otp', employer);
    await post('/auth/phone/verify-otp', employer, { code: codeFor(employer.phone) });
    const job = await createJob(employer);
    const submit = await request(app).patch(`${API}/jobs/${job.id}/status`).set(employer.auth).send({ status: 'pending' });
    expect(submit.status).toBe(200);
  });

  it('khi tắt REQUIRE_PHONE_OTP thì không cần mã', async () => {
    env.REQUIRE_PHONE_OTP = false;
    try {
      const employer = await registerUser('employer');
      const job = await createPublishedJob(employer);
      const candidate = await registerCandidateWithCv(1);
      expect((await post(`/jobs/${job.id}/apply`, candidate, {})).status).toBe(201);
    } finally {
      env.REQUIRE_PHONE_OTP = true;
    }
  });
});
