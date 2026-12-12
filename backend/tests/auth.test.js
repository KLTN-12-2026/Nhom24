import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { auth } from '../src/middlewares/auth.js';
import { errorHandler } from '../src/middlewares/error.js';
import { role } from '../src/middlewares/role.js';
import { CandidateProfile, Company, RefreshToken, User } from '../src/models/index.js';

const API = '/api/v1';
const candidateBody = {
  email: 'Candidate@Demo.com',
  password: 'Candidate123',
  fullName: 'Nguyễn Văn A',
  role: 'candidate',
  acceptTerms: true, // v1.23
};
const employerBody = {
  email: 'employer@demo.com',
  password: 'Employer123',
  fullName: 'Trần Thị B',
  role: 'employer',
  companyName: 'Công ty ABC',
  phone: '0901234567',
  acceptTerms: true,
};

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '7.0.14' } }); // khớp MongoDB 7; replica set vì ví dùng transaction (v1.26)
  await connectDB(mongod.getUri('recruitment_ai_test'));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}, 120_000);

afterAll(async () => {
  await disconnectDB();
  await mongod?.stop();
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({})));
});

const register = (body) => request(app).post(`${API}/auth/register`).send(body);
const bearer = (token) => ({ Authorization: `Bearer ${token}` });

describe('POST /auth/register', () => {
  it('đăng ký candidate: trả user + token, tạo candidateProfile, không lộ passwordHash', async () => {
    const res = await register(candidateBody);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const { user, accessToken, refreshToken } = res.body.data;
    expect(user).toMatchObject({
      email: 'candidate@demo.com',
      fullName: 'Nguyễn Văn A',
      role: 'candidate',
      status: 'active',
    });
    expect(user.passwordHash).toBeUndefined();
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();
    expect(await CandidateProfile.countDocuments({ userId: user.id })).toBe(1);
  });

  it('đăng ký employer: tạo company rỗng theo companyName', async () => {
    const res = await register(employerBody);

    expect(res.status).toBe(201);
    const company = await Company.findOne({ ownerId: res.body.data.user.id });
    expect(company.name).toBe('Công ty ABC');
  });

  it('lưu refresh token dưới dạng băm, không lưu bản gốc', async () => {
    const res = await register(candidateBody);
    const stored = await RefreshToken.findOne({ userId: res.body.data.user.id });

    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.tokenHash).not.toBe(res.body.data.refreshToken);
  });

  it('employer thiếu companyName -> VALIDATION_ERROR', async () => {
    const { companyName, ...body } = employerBody;
    const res = await register(body);

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('companyName');
  });

  it('không cho tự đăng ký role admin', async () => {
    const res = await register({ ...candidateBody, role: 'admin' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('role');
  });

  it.each([
    ['quá ngắn', 'abc123'],
    ['không có số', 'abcdefghij'],
    ['không có chữ', '1234567890'],
  ])('mật khẩu %s -> VALIDATION_ERROR', async (_, password) => {
    const res = await register({ ...candidateBody, password });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('password');
  });

  it('email sai định dạng -> VALIDATION_ERROR', async () => {
    const res = await register({ ...candidateBody, email: 'khong-phai-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('email');
  });

  it('email trùng (không phân biệt hoa thường) -> CONFLICT 409', async () => {
    await register(candidateBody);
    const res = await register({ ...candidateBody, email: 'CANDIDATE@demo.com' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });
});

describe('POST /auth/login', () => {
  beforeEach(async () => {
    await register(candidateBody);
  });

  it('đăng nhập đúng -> user + token, cập nhật lastLoginAt', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'candidate@demo.com', password: 'Candidate123' });

    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeTruthy();
    expect(res.body.data.user.role).toBe('candidate');
    const user = await User.findOne({ email: 'candidate@demo.com' });
    expect(user.lastLoginAt).toBeInstanceOf(Date);
  });

  it('sai mật khẩu -> INVALID_CREDENTIALS 401', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'candidate@demo.com', password: 'Sai12345' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('email không tồn tại -> cùng lỗi với sai mật khẩu', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'khong-co@demo.com', password: 'Candidate123' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(res.body.error.message).toBe('Email hoặc mật khẩu không đúng');
  });

  it('tài khoản bị khóa -> FORBIDDEN 403', async () => {
    await User.updateOne({ email: 'candidate@demo.com' }, { status: 'locked' });
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'candidate@demo.com', password: 'Candidate123' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('chặn NoSQL injection qua toán tử $ trong body', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: { $gt: '' }, password: { $gt: '' } });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /auth/refresh', () => {
  it('xoay vòng token: token mới dùng được, token cũ bị từ chối và thu hồi cả phiên', async () => {
    const { refreshToken: oldToken } = (await register(candidateBody)).body.data;

    const res = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: oldToken });
    expect(res.status).toBe(200);
    const { accessToken, refreshToken: newToken } = res.body.data;
    expect(accessToken).toBeTruthy();
    expect(newToken).not.toBe(oldToken);

    // dùng lại token cũ -> 401 và token mới cũng bị thu hồi
    const reuse = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: oldToken });
    expect(reuse.status).toBe(401);
    const afterReuse = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: newToken });
    expect(afterReuse.status).toBe(401);
  });

  it('token rác -> UNAUTHORIZED', async () => {
    const res = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: 'rac' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('thiếu refreshToken -> VALIDATION_ERROR', async () => {
    const res = await request(app).post(`${API}/auth/refresh`).send({});
    expect(res.status).toBe(400);
  });

  it('tài khoản bị khóa không refresh được', async () => {
    const { user, refreshToken } = (await register(candidateBody)).body.data;
    await User.updateOne({ _id: user.id }, { status: 'locked' });

    const res = await request(app).post(`${API}/auth/refresh`).send({ refreshToken });
    expect(res.status).toBe(403);
  });
});

describe('POST /auth/logout', () => {
  it('thu hồi refresh token: sau đó không refresh được nữa', async () => {
    const { accessToken, refreshToken } = (await register(candidateBody)).body.data;

    const res = await request(app)
      .post(`${API}/auth/logout`)
      .set(bearer(accessToken))
      .send({ refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.data.message).toBeTruthy();

    const after = await request(app).post(`${API}/auth/refresh`).send({ refreshToken });
    expect(after.status).toBe(401);
  });

  it('không có access token -> UNAUTHORIZED', async () => {
    const res = await request(app).post(`${API}/auth/logout`).send({ refreshToken: 'x' });
    expect(res.status).toBe(401);
  });
});

describe('GET /auth/me', () => {
  it('candidate nhận profileId', async () => {
    const { user, accessToken } = (await register(candidateBody)).body.data;
    const res = await request(app).get(`${API}/auth/me`).set(bearer(accessToken));

    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
    expect(res.body.data.profileId).toBeTruthy();
    expect(res.body.data.companyId).toBeUndefined();
  });

  it('employer nhận companyId', async () => {
    const { accessToken } = (await register(employerBody)).body.data;
    const res = await request(app).get(`${API}/auth/me`).set(bearer(accessToken));

    expect(res.body.data.companyId).toBeTruthy();
    expect(res.body.data.profileId).toBeUndefined();
  });

  it('thiếu token -> UNAUTHORIZED', async () => {
    const res = await request(app).get(`${API}/auth/me`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('token sai -> UNAUTHORIZED', async () => {
    const res = await request(app).get(`${API}/auth/me`).set(bearer('token.gia.mao'));
    expect(res.status).toBe(401);
  });

  it('refresh token không dùng được làm access token', async () => {
    const { refreshToken } = (await register(candidateBody)).body.data;
    const res = await request(app).get(`${API}/auth/me`).set(bearer(refreshToken));
    expect(res.status).toBe(401);
  });

  it('tài khoản bị khóa giữa chừng -> FORBIDDEN dù access token còn hạn', async () => {
    const { user, accessToken } = (await register(candidateBody)).body.data;
    await User.updateOne({ _id: user.id }, { status: 'locked' });

    const res = await request(app).get(`${API}/auth/me`).set(bearer(accessToken));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('PATCH /auth/password', () => {
  it('đổi mật khẩu: đăng nhập được bằng mật khẩu mới, refresh token cũ bị thu hồi', async () => {
    const { accessToken, refreshToken } = (await register(candidateBody)).body.data;

    const res = await request(app)
      .patch(`${API}/auth/password`)
      .set(bearer(accessToken))
      .send({ currentPassword: 'Candidate123', newPassword: 'MatKhauMoi456' });
    expect(res.status).toBe(200);

    const oldLogin = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'candidate@demo.com', password: 'Candidate123' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'candidate@demo.com', password: 'MatKhauMoi456' });
    expect(newLogin.status).toBe(200);

    const refreshOld = await request(app).post(`${API}/auth/refresh`).send({ refreshToken });
    expect(refreshOld.status).toBe(401);
  });

  it('sai mật khẩu hiện tại -> UNAUTHORIZED', async () => {
    const { accessToken } = (await register(candidateBody)).body.data;
    const res = await request(app)
      .patch(`${API}/auth/password`)
      .set(bearer(accessToken))
      .send({ currentPassword: 'SaiRoi123', newPassword: 'MatKhauMoi456' });
    expect(res.status).toBe(401);
  });

  it('mật khẩu mới yếu -> VALIDATION_ERROR', async () => {
    const { accessToken } = (await register(candidateBody)).body.data;
    const res = await request(app)
      .patch(`${API}/auth/password`)
      .set(bearer(accessToken))
      .send({ currentPassword: 'Candidate123', newPassword: 'yeu' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('newPassword');
  });
});

describe('middleware role (kiểm tra sai quyền)', () => {
  const guarded = express();
  guarded.get('/admin-only', auth, role('admin'), (req, res) => res.json({ success: true }));
  guarded.use(errorHandler);

  it('candidate gọi route của admin -> FORBIDDEN 403', async () => {
    const { accessToken } = (await register(candidateBody)).body.data;
    const res = await request(guarded).get('/admin-only').set(bearer(accessToken));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('admin được vào', async () => {
    const { user } = (await register(candidateBody)).body.data;
    await User.updateOne({ _id: user.id }, { role: 'admin' });
    const login = await request(app)
      .post(`${API}/auth/admin/login`)
      .send({ email: 'candidate@demo.com', password: 'Candidate123' });

    const res = await request(guarded).get('/admin-only').set(bearer(login.body.data.accessToken));
    expect(res.status).toBe(200);
  });
});

describe('meta, health và lỗi chung', () => {
  it('GET /health -> ok, db up', async () => {
    const res = await request(app).get(`${API}/health`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', db: 'up' });
    expect(new Date(res.body.data.time).toString()).not.toBe('Invalid Date');
  });

  it('GET /meta/enums trả đủ 12 enum của hợp đồng', async () => {
    const res = await request(app).get(`${API}/meta/enums`);
    expect(res.status).toBe(200);
    const { limits, ...enums } = res.body.data;
    expect(Object.keys(enums)).toHaveLength(12);
    expect(limits).toMatchObject({ maxCvSizeMb: expect.any(Number), maxLogoSizeMb: expect.any(Number), maxLicenseSizeMb: expect.any(Number) });
    expect(res.body.data.ROLES).toEqual(['candidate', 'employer', 'admin']);
    expect(res.body.data.EDUCATION[3]).toBe('bachelor');
  });

  it('GET /meta/skills không lỗi khi chưa có skillAliases.json', async () => {
    const res = await request(app).get(`${API}/meta/skills`).query({ q: 're' });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeLessThanOrEqual(15);
  });

  it('đường dẫn không tồn tại -> NOT_FOUND theo định dạng lỗi chung', async () => {
    const res = await request(app).get(`${API}/khong-co`);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
  });

  it('JSON hỏng -> VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
