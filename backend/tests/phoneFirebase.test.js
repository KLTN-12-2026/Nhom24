import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { User, VerificationToken } from '../src/models/index.js';
import { API, app, clearDb, registerUser, request, startDb, stopDb } from './helpers.js';

// firebase-admin được giả lập: test không gọi mạng và không cần khóa dịch vụ
const verifyFirebaseIdToken = vi.hoisted(() => vi.fn());
vi.mock('../src/providers/phoneVerify/firebase.js', () => ({ verifyFirebaseIdToken }));

beforeAll(startDb, 120_000);
afterAll(stopDb);

const saved = { PHONE_VERIFY_PROVIDER: env.PHONE_VERIFY_PROVIDER, PHONE_SMS_PER_HOUR: env.PHONE_SMS_PER_HOUR, PHONE_SMS_PER_DAY: env.PHONE_SMS_PER_DAY };
beforeEach(async () => {
  await clearDb();
  verifyFirebaseIdToken.mockReset();
  Object.assign(env, { PHONE_VERIFY_PROVIDER: 'firebase', PHONE_SMS_PER_HOUR: 3, PHONE_SMS_PER_DAY: 8 });
});
afterEach(() => Object.assign(env, saved));

const TOKEN = 'a'.repeat(40);
const post = (path, user, body = {}) => request(app).post(`${API}${path}`).set(user.auth).send(body);
const start = (user) => post('/auth/phone/firebase/start', user);
const verify = (user, idToken = TOKEN) => post('/auth/phone/firebase/verify', user, { idToken });
const claims = (over = {}) => ({ phone_number: '+84912345678', auth_time: Math.floor(Date.now() / 1000), sign_in_provider: 'phone', ...over });
const stored = (user) => User.findById(user.id);
/** Lùi thời điểm các lần xin gửi để vượt thời gian chờ (createdAt là immutable nên ghi thẳng bằng driver) */
const age = (userId, ms = 61_000) =>
  mongoose.connection.collection('verificationTokens').updateMany({ userId: new mongoose.Types.ObjectId(userId) }, [
    { $set: { createdAt: { $subtract: ['$createdAt', ms] } } },
  ]);

async function candidateWithPhone(phone = '0912345678') {
  const user = await registerUser('candidate');
  await request(app).put(`${API}/auth/phone`).set(user.auth).send({ phone });
  return user;
}

describe('Xác minh số điện thoại bằng Firebase: nhận ID token', () => {
  it('token hợp lệ, số khớp (+84 và 0): đánh dấu đã xác minh', async () => {
    const user = await candidateWithPhone();
    verifyFirebaseIdToken.mockResolvedValue(claims());
    const res = await verify(user);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ verified: true, alreadyVerified: false });
    const doc = await stored(user);
    expect(doc.phoneVerified).toBe(true);
    expect(doc.phoneVerifiedAt).toBeInstanceOf(Date);
    expect((await request(app).get(`${API}/auth/me`).set(user.auth)).body.data.user.phoneVerified).toBe(true);
  });

  it('token sai hoặc hết hạn: không đánh dấu', async () => {
    const user = await candidateWithPhone();
    const { ApiError } = await import('../src/utils/ApiError.js');
    verifyFirebaseIdToken.mockRejectedValue(new ApiError('TOKEN_INVALID', 'Mã xác minh không hợp lệ'));
    expect((await verify(user)).status).toBe(400);
    verifyFirebaseIdToken.mockRejectedValue(new ApiError('TOKEN_EXPIRED', 'Phiên xác minh đã hết hạn'));
    expect((await verify(user)).body.error.code).toBe('TOKEN_EXPIRED');
    // token còn hợp lệ về chữ ký nhưng đã cũ, hoặc không phải đăng nhập bằng SMS
    verifyFirebaseIdToken.mockResolvedValue(claims({ auth_time: Math.floor(Date.now() / 1000) - 3600 }));
    expect((await verify(user)).body.error.code).toBe('TOKEN_EXPIRED');
    verifyFirebaseIdToken.mockResolvedValue(claims({ sign_in_provider: 'password' }));
    expect((await verify(user)).body.error.code).toBe('TOKEN_EXPIRED');
    expect((await post('/auth/phone/firebase/verify', user, { idToken: 'ngan' })).status).toBe(400);
    expect((await stored(user)).phoneVerified).toBe(false);
  });

  it('số trong token không khớp số tài khoản: từ chối', async () => {
    const user = await candidateWithPhone();
    verifyFirebaseIdToken.mockResolvedValue(claims({ phone_number: '+84987654321' }));
    const res = await verify(user);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
    verifyFirebaseIdToken.mockResolvedValue(claims({ phone_number: undefined }));
    expect((await verify(user)).status).toBe(400);
    expect((await stored(user)).phoneVerified).toBe(false);
  });

  it('đã xác minh thì không đổi gì, kể cả không gọi Firebase', async () => {
    const user = await candidateWithPhone();
    const at = new Date('2026-01-01T00:00:00Z');
    await User.updateOne({ _id: user.id }, { phoneVerified: true, phoneVerifiedAt: at });
    const res = await verify(user);
    expect(res.body.data).toMatchObject({ verified: true, alreadyVerified: true });
    expect(verifyFirebaseIdToken).not.toHaveBeenCalled();
    expect((await stored(user)).phoneVerifiedAt).toEqual(at);
    expect((await start(user)).body.data.alreadyVerified).toBe(true);
    expect(await VerificationToken.countDocuments({ userId: user.id, type: 'phone' })).toBe(0);
  });

  it('đổi số thì mất xác minh; số trong token cũ không xác minh được số mới', async () => {
    const user = await candidateWithPhone();
    verifyFirebaseIdToken.mockResolvedValue(claims());
    await verify(user);
    await request(app).put(`${API}/auth/phone`).set(user.auth).send({ phone: '0987654321' });
    expect((await stored(user)).phoneVerified).toBe(false);
    expect((await verify(user)).status).toBe(400); // token vẫn là số cũ
    expect((await stored(user)).phoneVerified).toBe(false);
  });

  it('chưa có số: PHONE_REQUIRED; cần đăng nhập; chế độ otp thì endpoint Firebase không dùng được', async () => {
    const user = await registerUser('candidate');
    await User.updateOne({ _id: user.id }, { $unset: { phone: 1 } });
    expect((await start(user)).body.error.code).toBe('PHONE_REQUIRED');
    expect((await request(app).post(`${API}/auth/phone/firebase/start`)).status).toBe(401);
    env.PHONE_VERIFY_PROVIDER = 'otp';
    expect((await start(user)).status).toBe(501);
    expect((await verify(user)).status).toBe(501);
  });

  it('chế độ firebase: endpoint gửi mã OTP cũ bị tắt', async () => {
    const user = await candidateWithPhone();
    expect((await post('/auth/phone/send-otp', user)).status).toBe(501);
    expect((await post('/auth/phone/verify-otp', user, { code: '123456' })).status).toBe(501);
  });

  it('/meta/enums cho giao diện biết đang dùng Firebase', async () => {
    const res = await request(app).get(`${API}/meta/enums`);
    expect(res.body.data.limits.phoneVerifyProvider).toBe('firebase');
  });
});

describe('Giới hạn tần suất xin gửi SMS', () => {
  it('gửi lại quá nhanh: 429; sau thời gian chờ thì được', async () => {
    const user = await candidateWithPhone();
    const first = await start(user);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ phone: '0912345678', resendAfterSeconds: 60 });
    const again = await start(user);
    expect(again.status).toBe(429);
    expect(again.body.error.message).toMatch(/chờ \d+ giây/);
    await age(user.id);
    expect((await start(user)).status).toBe(200);
  });

  it('tối đa mỗi giờ theo tài khoản; tài khoản khác không bị ảnh hưởng', async () => {
    const user = await candidateWithPhone();
    for (let i = 0; i < 3; i += 1) {
      expect((await start(user)).status).toBe(200);
      await age(user.id);
    }
    const blocked = await start(user);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toContain('một giờ');
    const other = await registerUser('candidate', 2);
    await request(app).put(`${API}/auth/phone`).set(other.auth).send({ phone: '0987654321' });
    expect((await start(other)).status).toBe(200);
  });

  it('tối đa mỗi ngày theo tài khoản', async () => {
    env.PHONE_SMS_PER_HOUR = 100;
    env.PHONE_SMS_PER_DAY = 2;
    const user = await candidateWithPhone();
    for (let i = 0; i < 2; i += 1) {
      expect((await start(user)).status).toBe(200);
      await age(user.id);
    }
    const blocked = await start(user);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toContain('trong ngày');
  });
});
