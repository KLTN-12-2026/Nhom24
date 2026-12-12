import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyIdToken } = vi.hoisted(() => ({ verifyIdToken: vi.fn() }));
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = verifyIdToken;
  },
}));

import { PRIVACY } from '../src/config/constants.js';
import { env } from '../src/config/env.js';
import {
  AiToolResult,
  AiUsage,
  Application,
  ApplicationMessage,
  CandidateProfile,
  CareerAdvice,
  Company,
  CompanyFollow,
  Job,
  JobAlert,
  Notification,
  RefreshToken,
  SavedSearch,
  User,
  VerificationToken,
} from '../src/models/index.js';
import { exportLimiter, deleteAccountLimiter } from '../src/middlewares/rateLimit.js';
import { runCleanup } from '../src/modules/privacy/cleanup.js';
import {
  API,
  DAY_MS,
  app,
  bearer,
  clearDb,
  createPublishedJob,
  registerAdmin,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

const PASSWORD = 'Password123';
const CV_MARKER = 'Mã-CV-bí-mật-98765';

beforeAll(async () => {
  await startDb();
  env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
}, 120_000);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  verifyIdToken.mockReset();
});
afterEach(() => vi.restoreAllMocks());

const exportData = (user, body = { password: PASSWORD }) => request(app).post(`${API}/auth/account/export`).set(user.auth).send(body);
const deleteAccount = (user, body) => request(app).post(`${API}/auth/account/delete`).set(user.auth).send(body);
const del = (user, extra = {}) => deleteAccount(user, { confirmEmail: user.email, password: PASSWORD, ...extra });

async function writeUpload(...segments) {
  const file = path.join(env.UPLOAD_DIR, ...segments);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, 'x');
  return { file, stored: segments.join('/') };
}
const exists = (file) => fs.stat(file).then(() => true, () => false);

/** Ứng viên có CV (kèm file thật), ảnh đại diện, đủ loại dữ liệu cá nhân và một đơn ứng tuyển vào tin của employer */
async function populatedCandidate() {
  const employer = await registerUser('employer');
  const candidate = await registerCandidateWithCv(1);
  const job = await createPublishedJob(employer);
  const cv = await writeUpload('cv', candidate.id, `${randomUUID()}.pdf`);
  const avatar = await writeUpload('avatars', `${randomUUID()}.webp`);
  await CandidateProfile.updateOne(
    { userId: candidate.id },
    { about: `Tôi làm Node.js. ${CV_MARKER}`, 'cv.storedPath': cv.stored, 'cv.originalName': 'cv.pdf' },
  );
  await User.updateOne({ _id: candidate.id }, { avatarPath: avatar.stored });

  const applied = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({ coverLetter: `Thư của tôi ${CV_MARKER}` });
  expect(applied.status).toBe(201);
  const applicationId = applied.body.data.id;
  await Application.updateOne({ _id: applicationId }, { employerNote: 'ghi chú nội bộ riêng', rating: 4 });
  await request(app)
    .post(`${API}/applications/${applicationId}/messages`)
    .set(candidate.auth)
    .send({ body: `Xin chào ${CV_MARKER}` });
  await request(app).post(`${API}/applications/${applicationId}/messages`).set(employer.auth).send({ body: 'Chào bạn, mình sẽ liên hệ' });

  await SavedSearch.create({ userId: candidate.id, name: 'Tìm Node', filters: { q: 'node' }, filtersHash: 'h1' });
  await CompanyFollow.create({ userId: candidate.id, companyId: (await Company.findOne({ ownerId: employer.id }))._id });
  await AiToolResult.create({ userId: candidate.id, jobId: job.id, kind: 'cv_review', inputHash: 'h', aiGenerated: false, result: { note: 'kết quả AI' } });
  await CareerAdvice.create({ userId: candidate.id, profileId: (await CandidateProfile.findOne({ userId: candidate.id }))._id, targetRole: 'Dev', targetCategory: 'it-software', result: {} });
  await AiUsage.create({ userId: candidate.id, day: '2026-10-20', count: 2, expiresAt: new Date(Date.now() + DAY_MS) });
  await JobAlert.create({ userId: candidate.id, jobId: job.id, mode: 'instant', status: 'sent', matches: [{ type: 'search', refId: job.id }] });
  await Notification.create({ userId: candidate.id, type: 'system', title: 'a', message: 'b' });
  return { employer, candidate, job, applicationId, cv, avatar };
}

describe('đồng ý Điều khoản và Quyền riêng tư', () => {
  const body = (over = {}) => ({ email: 'moi@test.com', password: PASSWORD, fullName: 'Người Mới', role: 'candidate', ...over });
  const register = (over) => request(app).post(`${API}/auth/register`).send(body(over));

  it('đăng ký thiếu hoặc từ chối acceptTerms thì 400 và không tạo tài khoản', async () => {
    for (const over of [{}, { acceptTerms: false }, { acceptTerms: 'true' }, { acceptTerms: 1 }]) {
      const res = await register(over);
      expect(res.status, JSON.stringify(over)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await User.countDocuments()).toBe(0);
  });

  it('đăng ký có acceptTerms lưu phiên bản và thời điểm, trả trong user', async () => {
    const before = Date.now();
    const res = await register({ acceptTerms: true });
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ termsVersion: PRIVACY.TERMS_VERSION });
    const user = await User.findOne({ email: 'moi@test.com' });
    expect(user.termsVersion).toBe(PRIVACY.TERMS_VERSION);
    expect(user.termsAcceptedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const me = await request(app).get(`${API}/auth/me`).set(bearer(res.body.data.accessToken));
    expect(me.body.data.user.termsVersion).toBe(PRIVACY.TERMS_VERSION);
  });

  describe('Google', () => {
    const credential = 'x'.repeat(40);
    const payload = { sub: 'g-9', email: 'khach.moi@gmail.com', email_verified: true, name: 'Khách Mới', iss: 'https://accounts.google.com', aud: 'test-client.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 3600 };
    const google = (extra = {}) => request(app).post(`${API}/auth/google`).send({ credential, ...extra });
    beforeEach(() => verifyIdToken.mockResolvedValue({ getPayload: () => payload }));

    it('lần đầu không đồng ý: CONSENT_REQUIRED (422), không tạo tài khoản, hồ sơ hay công ty', async () => {
      for (const extra of [{}, { acceptTerms: false }]) {
        const res = await google(extra);
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('CONSENT_REQUIRED');
      }
      expect(await User.countDocuments()).toBe(0);
      expect(await CandidateProfile.countDocuments()).toBe(0);
    });

    it('lần đầu có đồng ý: tạo tài khoản và lưu phiên bản điều khoản; lần sau không cần hỏi lại', async () => {
      const first = await google({ acceptTerms: true });
      expect(first.status).toBe(200);
      expect(first.body.data.user.termsVersion).toBe(PRIVACY.TERMS_VERSION);
      expect((await User.findOne({ googleId: 'g-9' })).termsAcceptedAt).toBeTruthy();
      const again = await google();
      expect(again.status).toBe(200);
      expect(await User.countDocuments()).toBe(1);
    });

    it('tài khoản đã có (đăng ký bằng mật khẩu) nối Google không cần đồng ý lại', async () => {
      await registerUser('candidate', 1, { email: payload.email });
      expect((await google()).status).toBe(200);
    });
  });

  it('POST /auth/accept-terms ghi đồng ý bản hiện hành cho tài khoản cũ', async () => {
    const user = await registerUser('candidate');
    await User.updateOne({ _id: user.id }, { $unset: { termsVersion: '', termsAcceptedAt: '' } });
    expect((await request(app).post(`${API}/auth/accept-terms`)).status).toBe(401);
    const res = await request(app).post(`${API}/auth/accept-terms`).set(user.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.termsVersion).toBe(PRIVACY.TERMS_VERSION);
    expect((await User.findById(user.id)).termsVersion).toBe(PRIVACY.TERMS_VERSION);
  });
});

describe('xuất dữ liệu cá nhân', () => {
  it('phải xác thực lại: thiếu mật khẩu 400, sai mật khẩu 401, chưa đăng nhập 401', async () => {
    const { candidate } = await populatedCandidate();
    expect((await exportData(candidate, {})).status).toBe(400);
    expect((await exportData(candidate, { password: 'SaiMatKhau1' })).status).toBe(401);
    expect((await request(app).post(`${API}/auth/account/export`).send({ password: PASSWORD })).status).toBe(401);
  });

  it('ứng viên: tải tệp JSON đủ hồ sơ, đơn, tìm kiếm, kết quả AI, tin nhắn của mình; không lộ dữ liệu nội bộ', async () => {
    const { candidate, applicationId } = await populatedCandidate();
    const res = await exportData(candidate);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="du-lieu-ca-nhan-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers['cache-control']).toBe('no-store');

    const data = JSON.parse(res.text);
    expect(data.account).toMatchObject({ email: candidate.email, role: 'candidate', loginMethods: { password: true, google: false }, termsVersion: PRIVACY.TERMS_VERSION });
    expect(data.profile.about).toContain(CV_MARKER);
    expect(data.profile.cv).toMatchObject({ originalName: 'cv.pdf' });
    expect(data.applications).toHaveLength(1);
    expect(data.applications[0]).toMatchObject({ id: applicationId, coverLetter: expect.stringContaining(CV_MARKER) });
    expect(data.messages).toHaveLength(1);
    expect(data.messages[0].body).toContain(CV_MARKER);
    expect(data.savedSearches).toHaveLength(1);
    expect(data.followedCompanies).toHaveLength(1);
    expect(data.aiResults).toHaveLength(1);
    expect(data.careerAdvices).toHaveLength(1);
    expect(data.notifications.length).toBeGreaterThan(0);

    const text = res.text;
    for (const secret of ['passwordHash', 'storedPath', 'profileEmbedding', 'ghi chú nội bộ riêng', 'employerNote', '"rating"', 'Chào bạn, mình sẽ liên hệ']) {
      expect(text, secret).not.toContain(secret);
    }
  });

  it('chỉ chứa dữ liệu của chính mình, không chứa dữ liệu người khác', async () => {
    const { candidate } = await populatedCandidate();
    const stranger = await registerCandidateWithCv(7);
    await CandidateProfile.updateOne({ userId: stranger.id }, { about: 'Người lạ rất riêng tư' });
    const text = (await exportData(stranger)).text;
    expect(text).toContain('Người lạ rất riêng tư');
    expect(text).not.toContain(CV_MARKER);
    expect(text).not.toContain(candidate.email);
  });

  it('nhà tuyển dụng: có công ty và tin của mình, không có thông tin ứng viên đã nộp đơn', async () => {
    const { employer, candidate } = await populatedCandidate();
    const text = (await exportData(employer)).text;
    const data = JSON.parse(text);
    expect(data.company.name).toBeTruthy();
    expect(data.jobs).toHaveLength(1);
    expect(data.applications).toBeUndefined();
    expect(text).not.toContain(candidate.email);
    expect(text).not.toContain(CV_MARKER);
    expect(text).not.toContain('storedPath');
  });

  it('tài khoản chỉ có Google phải vừa đăng nhập (REAUTH_REQUIRED), vừa đăng nhập thì tải được', async () => {
    const user = await registerUser('candidate');
    await User.updateOne({ _id: user.id }, { $unset: { passwordHash: '' }, googleId: 'g-1', lastLoginAt: new Date(Date.now() - 3 * 60 * 60 * 1000) });
    const stale = await exportData(user, {});
    expect(stale.status).toBe(403);
    expect(stale.body.error.code).toBe('REAUTH_REQUIRED');
    await User.updateOne({ _id: user.id }, { lastLoginAt: new Date() });
    expect((await exportData(user, {})).status).toBe(200);
  });

  it('giới hạn tần suất: quá PRIVACY.EXPORT_PER_HOUR lần mỗi giờ thì 429', async () => {
    const user = await registerUser('candidate');
    env.isTest = false;
    try {
      for (let i = 0; i < PRIVACY.EXPORT_PER_HOUR; i++) expect((await exportData(user)).status).toBe(200);
      const limited = await exportData(user);
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
    } finally {
      env.isTest = true;
      exportLimiter.resetKey(`u:${user.id}`);
    }
  });
});

describe('xóa tài khoản', () => {
  it('phải gõ lại đúng email và xác thực lại; sai thì không xóa gì', async () => {
    const { candidate } = await populatedCandidate();
    expect((await deleteAccount(candidate, { password: PASSWORD })).status).toBe(400);
    const wrongEmail = await deleteAccount(candidate, { confirmEmail: 'khac@test.com', password: PASSWORD });
    expect(wrongEmail.status).toBe(400);
    expect(wrongEmail.body.error.details[0].field).toBe('confirmEmail');
    expect((await deleteAccount(candidate, { confirmEmail: candidate.email })).status).toBe(400); // thiếu mật khẩu
    expect((await deleteAccount(candidate, { confirmEmail: candidate.email, password: 'SaiMatKhau1' })).status).toBe(401);
    expect((await User.findById(candidate.id)).deletedAt).toBeUndefined();
    expect(await CandidateProfile.countDocuments({ userId: candidate.id })).toBe(1);
    // email không phân biệt hoa thường
    expect((await del(candidate, { confirmEmail: candidate.email.toUpperCase() })).status).toBe(200);
  });

  it('ứng viên: xóa hồ sơ, CV, ảnh, token, dữ liệu AI; ẩn danh tài khoản; đơn cũ còn nhưng đã ẩn danh', async () => {
    const { employer, candidate, job, applicationId, cv, avatar } = await populatedCandidate();
    const profile = await CandidateProfile.findOne({ userId: candidate.id });
    await Application.updateOne({ _id: applicationId }, { 'cvSnapshot.storedPath': cv.stored, 'cvSnapshot.parsedSnapshot': { fullName: 'Chữ ký CV' } });
    const login = await request(app).post(`${API}/auth/login`).send({ email: candidate.email, password: PASSWORD });
    const refreshToken = login.body.data.refreshToken;

    const res = await del(candidate);
    expect(res.status).toBe(200);

    // tài khoản chỉ còn vỏ ẩn danh
    const user = await User.findById(candidate.id).select('+passwordHash');
    expect(user).toMatchObject({ fullName: PRIVACY.DELETED_NAME.candidate, status: 'locked', email: `deleted-${candidate.id}@deleted.invalid` });
    expect(user.deletedAt).toBeInstanceOf(Date);
    for (const f of ['passwordHash', 'googleId', 'phone', 'avatarPath', 'termsVersion']) expect(user[f], f).toBeUndefined();

    // dữ liệu cá nhân và tệp đã xóa
    expect(await CandidateProfile.countDocuments({ userId: candidate.id })).toBe(0);
    for (const M of [AiToolResult, CareerAdvice, SavedSearch, CompanyFollow, JobAlert, Notification, AiUsage, RefreshToken, VerificationToken]) {
      expect(await M.countDocuments({ userId: candidate.id }), M.modelName).toBe(0);
    }
    expect(await exists(cv.file)).toBe(false);
    expect(await exists(avatar.file)).toBe(false);
    expect(profile).toBeTruthy();

    // mọi phiên hết hiệu lực
    expect((await request(app).get(`${API}/auth/me`).set(candidate.auth)).status).toBe(403);
    expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken })).status).toBe(401);
    expect((await request(app).post(`${API}/auth/login`).send({ email: candidate.email, password: PASSWORD })).status).toBe(401);

    // đơn ứng tuyển: còn lại để nhà tuyển dụng có lịch sử, nhưng đã ẩn danh và rút
    const stored = await Application.findById(applicationId);
    expect(stored.status).toBe('withdrawn');
    expect(stored.coverLetter).toBeUndefined();
    expect(stored.cvSnapshot.storedPath).toBeUndefined();
    expect(stored.cvSnapshot.parsedSnapshot).toBeUndefined();
    expect(stored.statusHistory.at(-1)).toMatchObject({ status: 'withdrawn', reason: 'account_deleted' });
    const list = await request(app).get(`${API}/jobs/${job.id}/applications`).set(employer.auth);
    expect(list.status).toBe(200);
    expect(list.body.data[0].candidate).toMatchObject({ fullName: PRIVACY.DELETED_NAME.candidate, email: null, phone: null, deleted: true });
    const detail = await request(app).get(`${API}/applications/${applicationId}`).set(employer.auth);
    expect(detail.status).toBe(200);
    expect(detail.body.data.candidate).toMatchObject({ fullName: PRIVACY.DELETED_NAME.candidate, email: null, phone: null });
    expect(JSON.stringify(detail.body)).not.toContain(CV_MARKER);
    expect((await request(app).get(`${API}/applications/${applicationId}/cv`).set(employer.auth)).status).toBe(404);

    // tin nhắn của ứng viên bị xóa nội dung, tin của nhà tuyển dụng giữ nguyên
    const messages = await ApplicationMessage.find({ applicationId }).sort({ createdAt: 1 }).lean();
    expect(messages.map((m) => m.body)).toEqual([PRIVACY.DELETED_MESSAGE, 'Chào bạn, mình sẽ liên hệ']);
  });

  it('email của tài khoản đã xóa dùng lại để đăng ký mới được', async () => {
    const user = await registerUser('candidate');
    expect((await del(user)).status).toBe(200);
    const again = await request(app)
      .post(`${API}/auth/register`)
      .send({ email: user.email, password: PASSWORD, fullName: 'Người Mới', role: 'candidate', acceptTerms: true });
    expect(again.status).toBe(201);
  });

  it('nhà tuyển dụng: đóng tin, đóng đơn đang xử lý kèm lý do, báo ứng viên, dọn công ty', async () => {
    const employer = await registerUser('employer');
    const [c1, c2, c3] = await Promise.all([1, 2, 3].map((n) => registerCandidateWithCv(n)));
    const job = await createPublishedJob(employer);
    const draft = await createPublishedJob(employer, { title: 'Tin khác' });
    await Job.updateOne({ _id: draft.id }, { status: 'draft' });
    const licence = await writeUpload('private', 'licenses', `${randomUUID()}.pdf`);
    const logo = await writeUpload('logos', `${randomUUID()}.webp`);
    await Company.updateOne(
      { ownerId: employer.id },
      { logoPath: logo.stored, contactEmail: 'hr@congty.vn', taxCode: '0123456789', website: 'https://congty.vn', address: '1 Lê Lợi', verificationStatus: 'verified', 'businessLicense.storedPath': licence.stored },
    );
    const ids = [];
    for (const c of [c1, c2, c3]) {
      const r = await request(app).post(`${API}/jobs/${job.id}/apply`).set(c.auth).send({});
      ids.push(r.body.data.id);
    }
    await Application.updateOne({ _id: ids[1] }, { status: 'interview', interview: { scheduledAt: new Date(Date.now() + DAY_MS), mode: 'online', location: 'Meet', confirmation: 'pending' }, employerNote: 'nội bộ' });
    await Application.updateOne({ _id: ids[2] }, { status: 'hired' });

    const res = await del(employer);
    expect(res.status).toBe(200);

    expect((await Job.findById(job.id)).status).toBe('closed');
    expect((await Job.findById(draft.id)).status).toBe('closed');
    const [a0, a1, a2] = await Promise.all(ids.map((id) => Application.findById(id)));
    expect(a0).toMatchObject({ status: 'rejected', rejectionReason: PRIVACY.EMPLOYER_CLOSED_REASON });
    expect(a1).toMatchObject({ status: 'rejected', rejectionReason: PRIVACY.EMPLOYER_CLOSED_REASON });
    expect(a1.interview.confirmation).toBe('cancelled');
    expect(a1.employerNote).toBeUndefined();
    expect(a2.status).toBe('hired'); // đơn đã kết thúc tốt đẹp giữ nguyên
    expect(await Notification.countDocuments({ userId: c1.id, type: 'application_status' })).toBeGreaterThan(0);

    const company = await Company.findOne({ ownerId: employer.id }).lean();
    expect(company.verificationStatus).toBe('unverified');
    for (const f of ['logoPath', 'contactEmail', 'taxCode', 'website', 'address', 'businessLicense']) expect(company[f], f).toBeUndefined();
    expect(await exists(licence.file)).toBe(false);
    expect(await exists(logo.file)).toBe(false);
    expect((await User.findById(employer.id)).fullName).toBe(PRIVACY.DELETED_NAME.employer);

    // ứng viên vẫn thấy đơn của mình, bị đóng với lý do rõ ràng
    const mine = await request(app).get(`${API}/applications/me`).set(c1.auth);
    expect(JSON.stringify(mine.body)).toContain(PRIVACY.EMPLOYER_CLOSED_REASON);
    // tin đã đóng không còn trong danh sách công khai
    expect((await request(app).get(`${API}/companies`)).body.data).toHaveLength(0);
  });

  it('admin: không xóa được admin cuối cùng; có admin khác thì xóa được', async () => {
    const only = await registerAdmin();
    const blocked = await del(only);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
    expect((await User.findById(only.id)).deletedAt).toBeUndefined();

    await User.create({ email: 'admin2@test.com', passwordHash: 'x', fullName: 'Admin 2', role: 'admin' });
    expect((await del(only)).status).toBe(200);
    const lastOne = await User.findOne({ email: 'admin2@test.com' });
    expect(lastOne.status).toBe('active');
    expect((await request(app).post(`${API}/auth/admin/login`).send({ email: only.email, password: PASSWORD })).status).toBe(401);
  });

  it('admin khóa không đếm là admin còn lại', async () => {
    const only = await registerAdmin();
    await User.create({ email: 'admin3@test.com', passwordHash: 'x', fullName: 'Admin 3', role: 'admin', status: 'locked' });
    expect((await del(only)).status).toBe(403);
  });

  it('không mở khóa lại được tài khoản đã xóa; admin thấy cờ deleted', async () => {
    const admin = await registerAdmin();
    const user = await registerUser('candidate');
    await del(user);
    const patch = await request(app).patch(`${API}/admin/users/${user.id}/status`).set(admin.auth).send({ status: 'active' });
    expect(patch.status).toBe(409);
    const list = await request(app).get(`${API}/admin/users?role=candidate`).set(admin.auth);
    expect(list.body.data.find((u) => u.id === user.id)).toMatchObject({ deleted: true, status: 'locked' });
  });

  it('chạy lại xóa lần hai trên tài khoản đã xóa: bị từ chối, không hỏng dữ liệu', async () => {
    const user = await registerUser('candidate');
    expect((await del(user)).status).toBe(200);
    expect((await del(user)).status).toBe(403); // access token đã vô hiệu
  });

  it('giới hạn tần suất xóa tài khoản chặn dò mật khẩu', async () => {
    const user = await registerUser('candidate');
    env.isTest = false;
    try {
      for (let i = 0; i < PRIVACY.DELETE_PER_HOUR; i++) {
        expect((await deleteAccount(user, { confirmEmail: user.email, password: 'SaiMatKhau1' })).status).toBe(401);
      }
      expect((await deleteAccount(user, { confirmEmail: user.email, password: 'SaiMatKhau1' })).status).toBe(429);
    } finally {
      env.isTest = true;
      deleteAccountLimiter.resetKey(`u:${user.id}`);
    }
  });
});

describe('cho phép nhà tuyển dụng tìm thấy hồ sơ', () => {
  const suggestions = (employer, job) => request(app).get(`${API}/ai/candidates-for-job/${job.id}`).set(employer.auth);

  it('hồ sơ mới mặc định bật; tắt thì biến mất khỏi gợi ý, bật lại thì quay lại; không bao giờ lộ email, số điện thoại', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv(1);
    const job = await createPublishedJob(employer);
    expect((await CandidateProfile.findOne({ userId: candidate.id })).isPublic).toBe(true);

    const on = await suggestions(employer, job);
    expect(on.status).toBe(200);
    expect(on.body.data).toHaveLength(1);
    const json = JSON.stringify(on.body);
    expect(json).not.toContain(candidate.email);
    expect(json).not.toContain(candidate.phone);
    expect(json).not.toContain('avatar');

    const off = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ isPublic: false });
    expect(off.body.data.isPublic).toBe(false);
    expect((await suggestions(employer, job)).body.data).toHaveLength(0);

    await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ isPublic: true });
    expect((await suggestions(employer, job)).body.data).toHaveLength(1);
  });

  it('hồ sơ cũ đã chọn riêng tư giữ nguyên; tài khoản đã xóa không còn trong gợi ý', async () => {
    const employer = await registerUser('employer');
    const priv = await registerCandidateWithCv(1);
    const gone = await registerCandidateWithCv(2);
    await CandidateProfile.updateOne({ userId: priv.id }, { isPublic: false });
    const job = await createPublishedJob(employer);
    expect((await suggestions(employer, job)).body.data).toHaveLength(1);
    await del(gone);
    expect((await suggestions(employer, job)).body.data).toHaveLength(0);
  });
});

describe('dọn dữ liệu hết hạn', () => {
  it('runCleanup xóa token hết hạn, token thu hồi lâu, thông báo và lịch sử báo việc cũ; giữ dữ liệu còn hạn', async () => {
    const registered = await registerUser('candidate');
    const user = { id: new mongoose.Types.ObjectId(registered.id) }; // insert thẳng vào collection nên phải dùng ObjectId thật
    const now = new Date();
    const old = (days) => new Date(now.getTime() - days * DAY_MS);
    const ahead = (days) => new Date(now.getTime() + days * DAY_MS);
    const jobId = randomUUID().replace(/-/g, '').slice(0, 24);

    await RefreshToken.deleteMany({});
    await RefreshToken.collection.insertMany([
      { userId: user.id, tokenHash: 'expired', expiresAt: old(1), createdAt: old(8), updatedAt: old(8) },
      { userId: user.id, tokenHash: 'revoked-long-ago', expiresAt: ahead(5), revokedAt: old(PRIVACY.REVOKED_TOKEN_KEEP_DAYS + 1), createdAt: old(9), updatedAt: old(9) },
      { userId: user.id, tokenHash: 'revoked-recent', expiresAt: ahead(5), revokedAt: old(1), createdAt: old(2), updatedAt: old(2) },
      { userId: user.id, tokenHash: 'active', expiresAt: ahead(5), createdAt: old(1), updatedAt: old(1) },
    ]);
    await Notification.collection.insertMany([
      { userId: user.id, type: 'system', title: 'cũ', message: 'cũ', isRead: true, createdAt: old(PRIVACY.NOTIFICATION_TTL_DAYS + 1), updatedAt: now },
      { userId: user.id, type: 'system', title: 'mới', message: 'mới', isRead: false, createdAt: old(1), updatedAt: now },
    ]);
    await JobAlert.collection.insertOne({ userId: user.id, jobId, mode: 'daily', status: 'sent', matches: [], createdAt: old(PRIVACY.ALERT_TTL_DAYS + 1), updatedAt: now });
    await VerificationToken.collection.insertOne({ userId: user.id, type: 'email', tokenHash: 'v', expiresAt: old(10), purgeAt: old(3), createdAt: old(10), updatedAt: old(10) });

    const removed = await runCleanup(now);
    expect(removed).toMatchObject({ refreshTokens: 2, notifications: 1, jobAlerts: 1, verificationTokens: 1 });
    expect((await RefreshToken.find().lean()).map((t) => t.tokenHash).sort()).toEqual(['active', 'revoked-recent']);
    expect((await Notification.find({ userId: user.id }).lean()).map((n) => n.title)).toEqual(['mới']);
    expect(await runCleanup(now)).toMatchObject({ refreshTokens: 0, notifications: 0, jobAlerts: 0 }); // chạy lại an toàn
  });

  it('chỉ mục TTL đã khai báo cho thông báo, báo việc và thống kê AI', async () => {
    const ttl = async (Model) => (await Model.collection.indexes()).filter((i) => i.expireAfterSeconds !== undefined);
    const notif = await ttl(mongoose.models.Notification);
    expect(notif.some((i) => i.key.createdAt === 1 && i.expireAfterSeconds === PRIVACY.NOTIFICATION_TTL_DAYS * 86400)).toBe(true);
    const alerts = await ttl(mongoose.models.JobAlert);
    expect(alerts.some((i) => i.key.createdAt === 1 && i.expireAfterSeconds === PRIVACY.ALERT_TTL_DAYS * 86400)).toBe(true);
    for (const name of ['AiDailyStat', 'AiUserDaily', 'AiUsage', 'RefreshToken', 'VerificationToken', 'AlertToken']) {
      expect((await ttl(mongoose.models[name])).length, name).toBeGreaterThan(0);
    }
  });
});

describe('không ghi nội dung riêng tư vào log', () => {
  it('chấm CV, thư xin việc, tin nhắn, xuất và xóa tài khoản không in nội dung CV / tin nhắn ra console', async () => {
    const spies = ['log', 'info', 'warn', 'error', 'debug'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { employer, candidate, job, applicationId } = await populatedCandidate();
    await CandidateProfile.updateOne({ userId: candidate.id }, { about: `Tôi làm Node.js. ${CV_MARKER}`, totalYearsExperience: 2 });

    await request(app).post(`${API}/ai/cv-reviews`).set(candidate.auth).send({ jobId: job.id });
    await request(app).post(`${API}/ai/cover-letters`).set(candidate.auth).send({ jobId: job.id });
    await request(app).post(`${API}/applications/${applicationId}/messages`).set(candidate.auth).send({ body: `Tin riêng ${CV_MARKER}` });
    await request(app).get(`${API}/applications/${applicationId}`).set(employer.auth);
    await exportData(candidate);
    await del(candidate);

    const out = spies.flatMap((s) => s.mock.calls.flat()).map(String).join('\n');
    expect(out).not.toContain(CV_MARKER);
    expect(out).not.toContain('Chào bạn, mình sẽ liên hệ');
    expect(out).not.toContain(PASSWORD);
  });
});
