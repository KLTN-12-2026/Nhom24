import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyIdToken } = vi.hoisted(() => ({ verifyIdToken: vi.fn() }));
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = verifyIdToken;
  },
}));

import { env } from '../src/config/env.js';
import { CandidateProfile, Company, User } from '../src/models/index.js';
import { hashPassword } from '../src/utils/hash.js';
import { API, app, clearDb, registerUser, request, startDb, stopDb } from './helpers.js';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const CREDENTIAL = 'x'.repeat(40);

const payload = (over = {}) => ({
  sub: 'g-1',
  email: 'Nguoi.Dung@gmail.com',
  email_verified: true,
  name: 'Người Dùng',
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  exp: Math.floor(Date.now() / 1000) + 3600,
  ...over,
});
const googleReturns = (over) => verifyIdToken.mockResolvedValue({ getPayload: () => payload(over) });
const google = (body = {}) => request(app).post(`${API}/auth/google`).send({ credential: CREDENTIAL, acceptTerms: true, ...body });

beforeAll(async () => {
  await startDb();
  env.GOOGLE_CLIENT_ID = CLIENT_ID;
}, 120_000);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  verifyIdToken.mockReset();
  env.GOOGLE_CLIENT_ID = CLIENT_ID;
});
afterEach(() => {
  env.GOOGLE_CLIENT_ID = CLIENT_ID;
});

describe('POST /auth/google', () => {
  it('tạo ứng viên mới, đã xác minh email, không có mật khẩu', async () => {
    googleReturns();
    const res = await google();
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({
      email: 'nguoi.dung@gmail.com',
      fullName: 'Người Dùng',
      role: 'candidate',
      emailVerified: true,
    });
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeTruthy();
    expect(verifyIdToken).toHaveBeenCalledWith({ idToken: CREDENTIAL, audience: CLIENT_ID });

    const user = await User.findOne({ email: 'nguoi.dung@gmail.com' }).select('+passwordHash');
    expect(user.googleId).toBe('g-1');
    expect(user.passwordHash).toBeUndefined();
    expect(await CandidateProfile.countDocuments({ userId: user._id })).toBe(1);

    const me = await request(app).get(`${API}/auth/me`).set('Authorization', `Bearer ${res.body.data.accessToken}`);
    expect(me.status).toBe(200);
  });

  it('tạo nhà tuyển dụng kèm công ty chưa xác minh khi role=employer', async () => {
    googleReturns();
    const res = await google({ role: 'employer' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('employer');
    const company = await Company.findOne({ ownerId: res.body.data.user.id });
    expect(company.verificationStatus).toBe('unverified');
    expect(res.body.data.user.phone).toBeNull();
  });

  it('từ chối role admin trong body', async () => {
    googleReturns();
    const res = await google({ role: 'admin' });
    expect(res.status).toBe(400);
    expect(await User.countDocuments()).toBe(0);
  });

  it('đăng nhập lại bằng googleId, không tạo thêm tài khoản', async () => {
    googleReturns();
    await google();
    const res = await google({ role: 'employer' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('candidate');
    expect(await User.countDocuments()).toBe(1);
  });

  it('nối googleId vào tài khoản thường, mật khẩu cũ vẫn dùng được khi email đã xác minh', async () => {
    const existing = await registerUser('candidate', 1, { email: 'nguoi.dung@gmail.com' });
    googleReturns();
    const res = await google();
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(existing.id);
    expect((await User.findById(existing.id)).googleId).toBe('g-1');

    const login = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'nguoi.dung@gmail.com', password: 'Password123' });
    expect(login.status).toBe(200);
  });

  it('nối vào tài khoản chưa xác minh email thì xóa mật khẩu cũ và đánh dấu đã xác minh', async () => {
    await registerUser('candidate', 1, { email: 'nguoi.dung@gmail.com', verified: false });
    googleReturns();
    expect((await google()).status).toBe(200);

    const user = await User.findOne({ email: 'nguoi.dung@gmail.com' }).select('+passwordHash');
    expect(user.emailVerified).toBe(true);
    expect(user.passwordHash).toBeUndefined();
  });

  it('từ chối khi email Google chưa xác minh và không tạo tài khoản', async () => {
    googleReturns({ email_verified: false });
    const res = await google();
    expect(res.status).toBe(401);
    expect(await User.countDocuments()).toBe(0);
  });

  it('không nối vào tài khoản có sẵn khi email Google chưa xác minh', async () => {
    await registerUser('candidate', 1, { email: 'nguoi.dung@gmail.com' });
    googleReturns({ email_verified: false });
    expect((await google()).status).toBe(401);
    expect((await User.findOne({ email: 'nguoi.dung@gmail.com' })).googleId).toBeUndefined();
  });

  it('từ chối tài khoản admin và không nối googleId', async () => {
    await User.create({
      email: 'nguoi.dung@gmail.com',
      passwordHash: await hashPassword('Password123'),
      fullName: 'Admin',
      role: 'admin',
    });
    googleReturns();
    const res = await google();
    expect(res.status).toBe(403);
    expect((await User.findOne({ role: 'admin' })).googleId).toBeUndefined();
  });

  it('từ chối tài khoản bị khóa, nói lý do cho đúng chủ tài khoản', async () => {
    const existing = await registerUser('candidate', 1, { email: 'nguoi.dung@gmail.com' });
    await User.updateOne({ _id: existing.id }, { status: 'locked', lockReason: 'Spam tin nhắn' });
    googleReturns();
    const res = await google();
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe('Tài khoản đã bị khóa. Lý do: Spam tin nhắn. Vui lòng liên hệ bộ phận hỗ trợ qua trang Liên hệ.');

    // Email đã nối với tài khoản Google khác: không lộ lý do
    await User.updateOne({ _id: existing.id }, { googleId: 'sub-cua-nguoi-khac' });
    const other = await google();
    expect(other.status).toBe(403);
    expect(other.body.error.message).toBe('Tài khoản đã bị khóa. Vui lòng liên hệ bộ phận hỗ trợ qua trang Liên hệ.');
  });

  it('từ chối khi audience sai', async () => {
    googleReturns({ aud: 'other-client.apps.googleusercontent.com' });
    const res = await google();
    expect(res.status).toBe(401);
    expect(await User.countDocuments()).toBe(0);
  });

  it('từ chối khi issuer sai hoặc token hết hạn', async () => {
    googleReturns({ iss: 'https://evil.example.com' });
    expect((await google()).status).toBe(401);
    googleReturns({ exp: Math.floor(Date.now() / 1000) - 10 });
    expect((await google()).status).toBe(401);
  });

  it('từ chối khi thư viện báo token không hợp lệ, không lộ credential trong lỗi', async () => {
    verifyIdToken.mockRejectedValue(new Error(`Wrong recipient, payload audience != ${CREDENTIAL}`));
    const res = await google();
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toContain(CREDENTIAL);
  });

  it('từ chối khi tài khoản giữ email này đã nối với một Google khác', async () => {
    await registerUser('candidate', 1, { email: 'nguoi.dung@gmail.com' });
    await User.updateOne({ email: 'nguoi.dung@gmail.com' }, { googleId: 'g-other' });
    googleReturns();
    expect((await google()).status).toBe(403);
  });

  it('trả NOT_IMPLEMENTED khi thiếu GOOGLE_CLIENT_ID và các tính năng khác vẫn chạy', async () => {
    env.GOOGLE_CLIENT_ID = '';
    const res = await google();
    expect(res.status).toBe(501);
    expect(res.body.error.code).toBe('NOT_IMPLEMENTED');
    expect(verifyIdToken).not.toHaveBeenCalled();
    expect((await registerUser('candidate', 2)).token).toBeTruthy();
  });

  it('kiểm tra đầu vào', async () => {
    expect((await request(app).post(`${API}/auth/google`).send({})).status).toBe(400);
  });
});

describe('tài khoản chỉ có Google', () => {
  it('đăng nhập bằng mật khẩu trả lỗi rõ ràng; v1.16: đặt mật khẩu lần đầu được (xem accountSecurity.test.js)', async () => {
    googleReturns();
    const first = await google();

    const login = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'nguoi.dung@gmail.com', password: 'Password123' });
    expect(login.status).toBe(401);
    expect(login.body.error.message).toBe('Tài khoản này đăng nhập bằng Google');

    const change = await request(app)
      .patch(`${API}/auth/password`)
      .set('Authorization', `Bearer ${first.body.data.accessToken}`)
      .send({ newPassword: 'Another123' });
    expect(change.status).toBe(200);
  });
});
