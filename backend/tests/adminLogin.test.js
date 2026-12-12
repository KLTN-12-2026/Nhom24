import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../src/middlewares/error.js';
import { adminLoginLimiter, adminLoginLimiterOptions, createLimiter } from '../src/middlewares/rateLimit.js';
import { validate } from '../src/middlewares/validate.js';
import * as controller from '../src/modules/auth/controller.js';
import authRoutes from '../src/modules/auth/route.js';
import { loginSchema } from '../src/modules/auth/validation.js';
import { RefreshToken, User } from '../src/models/index.js';
import { API, app, bearer, clearDb, registerAdmin, registerUser, request, startDb, stopDb } from './helpers.js';

const ADMIN = { email: 'admin@test.com', password: 'Password123' };
const MESSAGE = 'Email hoặc mật khẩu không đúng';

const adminLogin = (body) => request(app).post(`${API}/auth/admin/login`).send(body);
const userLogin = (body) => request(app).post(`${API}/auth/login`).send(body);

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);
afterEach(() => vi.restoreAllMocks());

const expectInvalid = (res) => {
  expect(res.status).toBe(401);
  expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  expect(res.body.error.message).toBe(MESSAGE);
  expect(res.body.error.details).toBeUndefined();
};

describe('POST /auth/admin/login', () => {
  it('admin đăng nhập đúng: nhận user + token, token dùng được ở /admin và refresh được', async () => {
    await registerAdmin();
    const res = await adminLogin(ADMIN);

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: ADMIN.email, role: 'admin' });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    const { accessToken, refreshToken } = res.body.data;
    expect((await request(app).get(`${API}/admin/users`).set(bearer(accessToken))).status).toBe(200);
    expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken })).status).toBe(200);
    expect((await User.findOne({ email: ADMIN.email })).lastLoginAt).toBeInstanceOf(Date);
  });

  it('logout dùng chung cơ chế cũ: refresh token bị thu hồi', async () => {
    await registerAdmin();
    const { accessToken, refreshToken } = (await adminLogin(ADMIN)).body.data;
    const out = await request(app).post(`${API}/auth/logout`).set(bearer(accessToken)).send({ refreshToken });
    expect(out.status).toBe(200);
    expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken })).status).toBe(401);
  });

  it('người thường (ứng viên, nhà tuyển dụng) bị từ chối, kể cả khi mật khẩu đúng', async () => {
    await registerUser('candidate');
    await registerUser('employer');
    expectInvalid(await adminLogin({ email: 'candidate1@test.com', password: 'Password123' }));
    expectInvalid(await adminLogin({ email: 'employer1@test.com', password: 'Password123' }));
  });

  it('thông báo lỗi giống hệt nhau: sai email, sai mật khẩu, không phải admin, admin bị khóa', async () => {
    await registerAdmin();
    await registerUser('candidate');
    const { passwordHash } = await User.findOne({ email: ADMIN.email }).select('+passwordHash');
    await User.create({ email: 'locked-admin@test.com', passwordHash, fullName: 'Admin khóa', role: 'admin', status: 'locked' });

    const bodies = [];
    for (const body of [
      { email: 'khong-co@test.com', password: 'Password123' },
      { email: ADMIN.email, password: 'Sai12345' },
      { email: 'candidate1@test.com', password: 'Password123' },
      { email: 'candidate1@test.com', password: 'Sai12345' },
      { email: 'locked-admin@test.com', password: 'Password123' },
    ]) {
      const res = await adminLogin(body);
      expectInvalid(res);
      bodies.push(res.body);
    }
    for (const b of bodies) expect(b).toEqual(bodies[0]);
  });

  it('tài khoản chỉ có Google không lộ chuyện đó qua cổng admin', async () => {
    await User.create({ email: 'g@test.com', fullName: 'G', role: 'candidate', googleId: 'sub-1' });
    expectInvalid(await adminLogin({ email: 'g@test.com', password: 'Password123' }));
  });

  it('thời gian phản hồi không lộ email có tồn tại hay không (cùng một lần so bcrypt)', async () => {
    await registerAdmin();
    const median = async (body) => {
      const times = [];
      for (let i = 0; i < 5; i++) {
        const t = process.hrtime.bigint();
        await adminLogin(body);
        times.push(Number(process.hrtime.bigint() - t) / 1e6);
      }
      return times.sort((a, b) => a - b)[2];
    };
    await adminLogin(ADMIN); // khởi động bcrypt và băm giả
    const existing = await median({ email: ADMIN.email, password: 'Sai12345' });
    const missing = await median({ email: 'khong-co@test.com', password: 'Sai12345' });
    // Nếu bỏ qua bcrypt cho email không tồn tại thì missing chỉ vài ms, còn existing hàng chục ms
    expect(missing).toBeGreaterThan(existing * 0.5);
  });

  it('thiếu hoặc sai định dạng dữ liệu -> VALIDATION_ERROR; chặn NoSQL injection', async () => {
    expect((await adminLogin({ email: 'khong-phai-email', password: 'x' })).body.error.code).toBe('VALIDATION_ERROR');
    expect((await adminLogin({ email: ADMIN.email })).body.error.code).toBe('VALIDATION_ERROR');
    expect((await adminLogin({ email: { $gt: '' }, password: { $gt: '' } })).status).toBe(400);
  });

  it('ghi log mỗi lần thành công và thất bại, không bao giờ ghi mật khẩu', async () => {
    await registerAdmin();
    await registerUser('candidate');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});

    await adminLogin(ADMIN);
    await adminLogin({ email: ADMIN.email, password: 'MatKhauSai999' });
    await adminLogin({ email: 'khong-co@test.com', password: 'MatKhauSai999' });
    await adminLogin({ email: 'candidate1@test.com', password: 'Password123' });

    const lines = info.mock.calls.map((c) => c.join(' ')).filter((l) => l.startsWith('[admin-login]'));
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/^\[admin-login\] success email=admin@test\.com ip=/);
    expect(lines[1]).toMatch(/failure email=admin@test\.com .*reason=wrong_password/);
    expect(lines[2]).toMatch(/failure email=khong-co@test\.com .*reason=unknown_email/);
    expect(lines[3]).toMatch(/failure email=candidate1@test\.com .*reason=not_admin/);
    for (const l of lines) {
      expect(l).not.toContain('MatKhauSai999');
      expect(l).not.toContain('Password123');
    }
  });

  it('rate limit riêng: 5 lần / 15 phút / IP, chặt hơn đăng nhập thường (10 lần)', async () => {
    expect(adminLoginLimiterOptions).toMatchObject({ limit: 5, windowMs: 15 * 60 * 1000 });

    // Tuyến thật có gắn bộ giới hạn
    const layer = authRoutes.stack.find((l) => l.route?.path === '/admin/login');
    expect(layer.route.stack.map((s) => s.handle)).toContain(adminLoginLimiter);

    // Bật lại bộ giới hạn (bị tắt khi test) với đúng cấu hình và đúng handler của tuyến
    await registerAdmin();
    const mini = express();
    mini.use(express.json());
    mini.post(
      '/admin/login',
      createLimiter({ ...adminLoginLimiterOptions, skip: () => false }),
      validate({ body: loginSchema }),
      controller.adminLogin,
    );
    mini.use(errorHandler);
    const hit = () => request(mini).post('/admin/login').send({ email: ADMIN.email, password: 'Sai12345' });

    for (let i = 0; i < 5; i++) expect((await hit()).status).toBe(401);
    const blocked = await hit();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('POST /auth/login không cho admin', () => {
  it('admin đúng mật khẩu vẫn bị từ chối bằng đúng lỗi và thông báo', async () => {
    await registerAdmin();
    expectInvalid(await userLogin(ADMIN));
  });

  it('lỗi của admin giống hệt lỗi sai mật khẩu và sai email của người thường', async () => {
    await registerAdmin();
    await registerUser('candidate');
    const adminRes = await userLogin(ADMIN);
    const wrongPassword = await userLogin({ email: 'candidate1@test.com', password: 'Sai12345' });
    const unknown = await userLogin({ email: 'khong-co@test.com', password: 'Password123' });
    expect(adminRes.status).toBe(wrongPassword.status);
    expect(adminRes.body).toEqual(wrongPassword.body);
    expect(adminRes.body).toEqual(unknown.body);
  });

  it('không cấp refresh token cho admin ở cổng người dùng', async () => {
    await registerAdmin();
    const before = await RefreshToken.countDocuments();
    await userLogin(ADMIN);
    expect(await RefreshToken.countDocuments()).toBe(before);
  });

  it('người thường vẫn đăng nhập bình thường', async () => {
    await registerUser('candidate');
    const res = await userLogin({ email: 'candidate1@test.com', password: 'Password123' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('candidate');
  });
});
