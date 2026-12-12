import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyIdToken } = vi.hoisted(() => ({ verifyIdToken: vi.fn() }));
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = verifyIdToken;
  },
}));

import { env } from '../src/config/env.js';
import { RefreshToken, User, VerificationToken } from '../src/models/index.js';
import { mailOutbox } from '../src/providers/mail/index.js';
import { sha256 } from '../src/utils/hash.js';
import { API, app, bearer, clearDb, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(async () => {
  await startDb();
  env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
}, 120_000);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  mailOutbox.clear();
});
afterEach(() => {
  env.isTest = true;
});

const forgot = (email) => request(app).post(`${API}/auth/forgot-password`).send({ email });
const reset = (token, password = 'MatKhauMoi456') => request(app).post(`${API}/auth/reset-password`).send({ token, password });
const login = (email, password) => request(app).post(`${API}/auth/login`).send({ email, password });
const tokenFor = (email) => mailOutbox.last((m) => m.to === email)?.text.match(/reset-password\?token=([\w-]+)/)?.[1];
const ageResetTokens = (ms) =>
  VerificationToken.collection.updateMany({ type: 'password_reset' }, { $set: { createdAt: new Date(Date.now() - ms) } });

const googleOnlyUser = async () => {
  verifyIdToken.mockResolvedValue({
    getPayload: () => ({
      sub: 'g-1',
      email: 'nguoi.dung@gmail.com',
      email_verified: true,
      name: 'Người Dùng',
      iss: 'https://accounts.google.com',
      aud: env.GOOGLE_CLIENT_ID,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  });
  const res = await request(app).post(`${API}/auth/google`).send({ credential: 'x'.repeat(40), acceptTerms: true });
  expect(res.status).toBe(200);
  return { ...res.body.data.user, auth: bearer(res.body.data.accessToken) };
};

describe('POST /auth/forgot-password', () => {
  it('email có và không có tài khoản trả cùng một phản hồi; chỉ email có tài khoản nhận thư', async () => {
    const user = await registerUser('candidate');
    mailOutbox.clear();

    const known = await forgot(user.email);
    const unknown = await forgot('khong-co@test.com');
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);

    expect(mailOutbox.items).toHaveLength(1);
    const mail = mailOutbox.last();
    expect(mail.to).toBe(user.email);
    expect(mail.subject).toContain('Đặt lại mật khẩu');
    expect(mail.text).toContain(`${env.CLIENT_URL}/reset-password?token=`);
  });

  it('token ngẫu nhiên, lưu dạng băm, hạn 1 giờ', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const token = tokenFor(user.email);
    expect(token.length).toBeGreaterThanOrEqual(40);

    const stored = await VerificationToken.findOne({ userId: user.id, type: 'password_reset' });
    expect(stored.tokenHash).toBe(sha256(token));
    expect(stored.tokenHash).not.toBe(token);
    const ttl = stored.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(59 * 60_000);
    expect(ttl).toBeLessThanOrEqual(60 * 60_000);
  });

  it('email sai định dạng -> VALIDATION_ERROR; email viết hoa vẫn tìm đúng tài khoản', async () => {
    expect((await forgot('khong-phai-email')).status).toBe(400);
    const user = await registerUser('candidate');
    mailOutbox.clear();
    await forgot(user.email.toUpperCase());
    expect(tokenFor(user.email)).toBeTruthy();
  });

  it('yêu cầu lặp trong 60 giây không gửi thêm thư; sau đó token mới thay token cũ', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const first = tokenFor(user.email);
    const again = await forgot(user.email);
    expect(again.status).toBe(200);
    expect(mailOutbox.items.filter((m) => m.to === user.email && m.subject.includes('Đặt lại'))).toHaveLength(1);

    await ageResetTokens(61_000);
    await forgot(user.email);
    const second = tokenFor(user.email);
    expect(second).not.toBe(first);
    expect((await reset(first)).body.error.code).toBe('TOKEN_INVALID');
    expect((await reset(second)).status).toBe(200);
  });

  it('tài khoản bị khóa không nhận thư nhưng phản hồi vẫn giống', async () => {
    const user = await registerUser('candidate');
    await User.updateOne({ _id: user.id }, { status: 'locked' });
    mailOutbox.clear();
    const res = await forgot(user.email);
    expect(res.status).toBe(200);
    expect(mailOutbox.items).toHaveLength(0);
  });

  it('giới hạn tần suất theo email và theo IP (bật lại ngoài môi trường test)', async () => {
    env.isTest = false;
    const email = 'gioi-han@test.com';
    for (let i = 0; i < 3; i += 1) expect((await forgot(email)).status).toBe(200);
    const blocked = await forgot(email);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    // email khác chưa bị chặn theo email, cho tới khi IP vượt 10 lần / giờ (đã dùng 4 lần ở trên)
    for (let i = 0; i < 6; i += 1) expect((await forgot(`khac${i}@test.com`)).status).toBe(200);
    const ipBlocked = await forgot('khac-nua@test.com');
    expect(ipBlocked.status).toBe(429);
    expect(ipBlocked.body.error.message).toContain('đặt lại mật khẩu');
  });
});

describe('POST /auth/reset-password', () => {
  it('đặt mật khẩu mới: đăng nhập được bằng mật khẩu mới, mật khẩu cũ không còn', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const res = await reset(tokenFor(user.email));
    expect(res.status).toBe(200);
    expect(res.body.data.message).toContain('Đã đặt lại mật khẩu');

    expect((await login(user.email, 'MatKhauMoi456')).status).toBe(200);
    expect((await login(user.email, 'Password123')).status).toBe(401);
  });

  it('thu hồi mọi refresh token (đăng xuất khỏi mọi thiết bị)', async () => {
    const user = await registerUser('candidate');
    const a = (await login(user.email, 'Password123')).body.data;
    const b = (await login(user.email, 'Password123')).body.data;
    await forgot(user.email);
    await reset(tokenFor(user.email));

    for (const t of [a.refreshToken, b.refreshToken]) {
      const res = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: t });
      expect(res.status).toBe(401);
    }
    expect(await RefreshToken.countDocuments({ userId: user.id, revokedAt: { $exists: false } })).toBe(0);
  });

  it('đánh dấu emailVerified=true nếu chưa xác minh', async () => {
    const user = await registerUser('candidate', 1, { verified: false });
    await forgot(user.email);
    await reset(tokenFor(user.email));
    const stored = await User.findById(user.id);
    expect(stored.emailVerified).toBe(true);
    expect(stored.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it('token đã dùng -> TOKEN_INVALID, dùng lại không đổi được mật khẩu', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const token = tokenFor(user.email);
    expect((await reset(token, 'MatKhauMoi456')).status).toBe(200);

    const again = await reset(token, 'KeXauMuonDoi789');
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('TOKEN_INVALID');
    expect(again.body.error.message).toContain('đã được sử dụng');
    expect((await login(user.email, 'MatKhauMoi456')).status).toBe(200);
  });

  it('hai request song song cùng token: chỉ một request thành công', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const token = tokenFor(user.email);
    const results = await Promise.all([reset(token, 'MatKhauMoi456'), reset(token, 'MatKhauMoi789')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('token hết hạn -> TOKEN_EXPIRED; token sai -> TOKEN_INVALID', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const token = tokenFor(user.email);
    await VerificationToken.updateOne({ userId: user.id, type: 'password_reset' }, { expiresAt: new Date(Date.now() - 1000) });

    const expired = await reset(token);
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
    expect(expired.body.error.message).toContain('hết hạn');
    expect((await login(user.email, 'Password123')).status).toBe(200); // mật khẩu cũ giữ nguyên

    const wrong = await reset('token-khong-ton-tai-0123456789');
    expect(wrong.body.error.code).toBe('TOKEN_INVALID');
    expect((await reset('ngan')).status).toBe(400); // quá ngắn: VALIDATION_ERROR
  });

  it('token xác minh email không dùng được để đặt lại mật khẩu', async () => {
    const user = await registerUser('candidate', 1, { verified: false });
    const emailToken = mailOutbox.last((m) => m.to === user.email).text.match(/token=([\w-]+)/)[1];
    const res = await reset(emailToken);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });

  it('mật khẩu mới phải theo quy tắc hiện có và không tiêu hao token', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const token = tokenFor(user.email);
    for (const bad of ['ngan1', 'khongcoso', '12345678']) {
      const res = await reset(token, bad);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details[0].field).toBe('password');
    }
    expect((await reset(token)).status).toBe(200);
  });

  it('tài khoản bị khóa không đặt lại được', async () => {
    const user = await registerUser('candidate');
    await forgot(user.email);
    const token = tokenFor(user.email);
    await User.updateOne({ _id: user.id }, { status: 'locked' });
    const res = await reset(token);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    // token chưa bị tiêu hao, mật khẩu cũ giữ nguyên
    expect(await VerificationToken.countDocuments({ userId: user.id, type: 'password_reset', consumedAt: { $ne: null } })).toBe(0);
  });

  it('tài khoản chỉ có Google đặt mật khẩu lần đầu bằng luồng này', async () => {
    const google = await googleOnlyUser();
    expect((await login(google.email, 'MatKhauMoi456')).status).toBe(401);
    await forgot(google.email);
    expect((await reset(tokenFor(google.email))).status).toBe(200);
    expect((await login(google.email, 'MatKhauMoi456')).status).toBe(200);
  });

  it('giới hạn tần suất đặt lại theo IP (bật lại ngoài môi trường test)', async () => {
    env.isTest = false;
    for (let i = 0; i < 30; i += 1) expect((await reset('token-khong-ton-tai-0123456789')).status).toBe(400);
    expect((await reset('token-khong-ton-tai-0123456789')).status).toBe(429);
  });
});

describe('GET /auth/account và POST /auth/logout-all', () => {
  it('trả các cách đăng nhập đang có', async () => {
    const user = await registerUser('candidate');
    const res = await request(app).get(`${API}/auth/account`).set(user.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: user.email, fullName: user.fullName, role: 'candidate' });
    expect(res.body.data.loginMethods).toEqual({ password: true, google: false });

    const google = await googleOnlyUser();
    const g = await request(app).get(`${API}/auth/account`).set(google.auth);
    expect(g.body.data.loginMethods).toEqual({ password: false, google: true });
    expect(g.body.data.recentLogin).toBe(true);
    expect(JSON.stringify(g.body)).not.toContain('passwordHash');
  });

  it('cần đăng nhập', async () => {
    expect((await request(app).get(`${API}/auth/account`)).status).toBe(401);
    expect((await request(app).post(`${API}/auth/logout-all`)).status).toBe(401);
  });

  it('logout-all thu hồi mọi refresh token của mình, không đụng người khác', async () => {
    const user = await registerUser('candidate');
    const other = await registerUser('candidate', 2);
    const a = (await login(user.email, 'Password123')).body.data;
    const b = (await login(user.email, 'Password123')).body.data;
    const o = (await login(other.email, 'Password123')).body.data;

    const res = await request(app).post(`${API}/auth/logout-all`).set(bearer(a.accessToken));
    expect(res.status).toBe(200);
    for (const t of [a.refreshToken, b.refreshToken]) {
      expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken: t })).status).toBe(401);
    }
    expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken: o.refreshToken })).status).toBe(200);
  });
});

describe('PATCH /auth/password (v1.16)', () => {
  const change = (user, body) => request(app).patch(`${API}/auth/password`).set(user.auth).send(body);

  it('đổi mật khẩu cần mật khẩu hiện tại đúng', async () => {
    const user = await registerUser('candidate');
    const missing = await change(user, { newPassword: 'MatKhauMoi456' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details[0].field).toBe('currentPassword');

    expect((await change(user, { currentPassword: 'Sai12345', newPassword: 'MatKhauMoi456' })).status).toBe(401);
    expect((await change(user, { currentPassword: 'Password123', newPassword: 'Password123' })).status).toBe(400);
    expect((await change(user, { currentPassword: 'Password123', newPassword: 'MatKhauMoi456' })).status).toBe(200);
    expect((await login(user.email, 'MatKhauMoi456')).status).toBe(200);
  });

  it('tài khoản chỉ có Google đặt mật khẩu không cần mật khẩu cũ khi vừa đăng nhập; sau đó đăng nhập bằng cả hai', async () => {
    const google = await googleOnlyUser();
    const weak = await change(google, { newPassword: 'khongcoso' });
    expect(weak.status).toBe(400);

    const res = await change(google, { newPassword: 'MatKhauMoi456' });
    expect(res.status).toBe(200);
    expect(res.body.data.message).toContain('Đặt mật khẩu');
    expect((await login(google.email, 'MatKhauMoi456')).status).toBe(200);

    const account = await request(app).get(`${API}/auth/account`).set(bearer((await login(google.email, 'MatKhauMoi456')).body.data.accessToken));
    expect(account.body.data.loginMethods).toEqual({ password: true, google: true });
    // đã có mật khẩu thì lần sau phải nhập mật khẩu hiện tại
    expect((await change(google, { newPassword: 'MatKhauKhac789' })).status).toBe(400);
  });

  it('tài khoản chỉ có Google đăng nhập đã lâu -> REAUTH_REQUIRED, không đặt được mật khẩu', async () => {
    const google = await googleOnlyUser();
    await User.updateOne({ _id: google.id }, { lastLoginAt: new Date(Date.now() - 11 * 60_000) });
    const info = await request(app).get(`${API}/auth/account`).set(google.auth);
    expect(info.body.data.recentLogin).toBe(false);

    const res = await change(google, { newPassword: 'MatKhauMoi456' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('REAUTH_REQUIRED');
    expect((await login(google.email, 'MatKhauMoi456')).status).toBe(401);
  });

  it('đổi mật khẩu thu hồi mọi refresh token', async () => {
    const user = await registerUser('candidate');
    const session = (await login(user.email, 'Password123')).body.data;
    await change(user, { currentPassword: 'Password123', newPassword: 'MatKhauMoi456' });
    const res = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: session.refreshToken });
    expect(res.status).toBe(401);
  });
});
