import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { CandidateProfile, User } from '../src/models/index.js';

export const API = '/api/v1';
export const DAY_MS = 24 * 60 * 60 * 1000;

let mongod;

export async function startDb() {
  mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '7.0.14' } }); // khớp MongoDB 7; replica set vì ví dùng transaction (v1.26)
  await connectDB(mongod.getUri('recruitment_ai_test'));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function stopDb() {
  await disconnectDB();
  await mongod?.stop();
}

export const clearDb = () => Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({})));

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/** Số điện thoại hợp lệ, khác nhau theo vai trò và số thứ tự */
export const testPhone = (role, n = 1) => `09${role === 'employer' ? 1 : 2}${String(n).padStart(7, '0')}`;

/**
 * Đăng ký qua API; trả { id, token, email, ... }. Mặc định có số điện thoại và đã xác minh email để không vướng
 * các quy tắc v1.14; truyền `verified: false` để thử tài khoản mới đăng ký.
 */
export async function registerUser(role, n = 1, { verified = true, ...extra } = {}) {
  const body = {
    email: `${role}${n}@test.com`,
    password: 'Password123',
    fullName: `${role} ${n}`,
    role,
    phone: testPhone(role, n),
    acceptTerms: true, // v1.23
    ...(role === 'employer' && { companyName: `Công ty ${n}` }),
    ...extra,
  };
  const res = await request(app).post(`${API}/auth/register`).send(body);
  if (res.status !== 201) throw new Error(`register ${role} lỗi: ${JSON.stringify(res.body)}`);
  const { user, accessToken } = res.body.data;
  if (verified) await User.updateOne({ _id: user.id }, { emailVerified: true, emailVerifiedAt: new Date() });
  return { ...user, emailVerified: verified, token: accessToken, auth: bearer(accessToken) };
}

/** Admin không đăng ký được qua API nên tạo trực tiếp rồi đăng nhập bằng cổng admin (v1.18) */
export async function registerAdmin() {
  const { hashPassword } = await import('../src/utils/hash.js');
  await User.create({
    email: 'admin@test.com',
    passwordHash: await hashPassword('Password123'),
    fullName: 'Admin',
    role: 'admin',
    emailVerified: true,
  });
  const res = await request(app).post(`${API}/auth/admin/login`).send({ email: 'admin@test.com', password: 'Password123' });
  const { user, accessToken } = res.body.data;
  return { ...user, token: accessToken, auth: bearer(accessToken) };
}

/** Candidate đã có CV được phân tích (T2 chưa có upload CV nên gắn thẳng vào hồ sơ) */
export async function registerCandidateWithCv(n = 1) {
  const candidate = await registerUser('candidate', n);
  await CandidateProfile.updateOne(
    { userId: candidate.id },
    {
      headline: 'Lập trình viên Node.js',
      skills: [{ name: 'Node.js', normalized: 'nodejs', type: 'technical', level: 'advanced' }],
      cv: {
        originalName: 'cv.pdf',
        mimeType: 'application/pdf',
        size: 1000,
        uploadedAt: new Date(),
        parseStatus: 'done',
        parsedAt: new Date(),
        aiConfidence: 0.9,
      },
    },
  );
  return candidate;
}

/** Điền đủ mục "Thông tin chung" để PUT /candidates/me sửa được từng ô trong mục này */
export const GENERAL_PROFILE = {
  headline: 'Lập trình viên',
  location: 'Hà Nội',
  dateOfBirth: new Date('2000-05-20'),
  totalYearsExperience: 2,
  highestEducation: 'bachelor',
  primaryField: 'it-software',
  seniority: 'junior',
  about: 'Giới thiệu ngắn',
};
export const fillGeneral = (userId, overrides = {}) =>
  CandidateProfile.updateOne({ userId }, { ...GENERAL_PROFILE, ...overrides });

export const jobBody = (overrides = {}) => ({
  title: 'Backend Developer',
  description: 'Phát triển API cho hệ thống tuyển dụng',
  requirements: 'Thành thạo Node.js và MongoDB',
  category: 'it-software',
  level: 'junior',
  employmentType: 'full-time',
  workMode: 'hybrid',
  city: 'Hồ Chí Minh',
  salary: { min: 15000000, max: 25000000, currency: 'VND', negotiable: false },
  requiredSkills: [{ name: 'Node.js' }, { name: 'MongoDB' }],
  niceToHaveSkills: [{ name: 'Docker' }],
  minYearsExperience: 1,
  minEducation: 'bachelor',
  vacancies: 2,
  deadline: new Date(Date.now() + 30 * DAY_MS).toISOString(),
  ...overrides,
});

export const createJob = async (employer, overrides = {}) => {
  const res = await request(app).post(`${API}/jobs`).set(employer.auth).send(jobBody(overrides));
  if (res.status !== 201) throw new Error(`tạo tin lỗi: ${JSON.stringify(res.body)}`);
  return res.body.data;
};

/**
 * Tạo tin rồi đưa thẳng sang published (bỏ qua bước admin duyệt). Công ty còn 'unverified' được đặt thành 'verified'
 * (chỉ công ty đã xác minh mới xem được ứng viên gợi ý); test cần công ty chưa xác minh thì đặt lại sau khi gọi.
 */
export async function createPublishedJob(employer, overrides = {}) {
  const job = await createJob(employer, overrides);
  const { Company, Job } = await import('../src/models/index.js');
  await Company.updateOne({ ownerId: employer.id, verificationStatus: 'unverified' }, { verificationStatus: 'verified' });
  await Job.updateOne({ _id: job.id }, { status: 'published' });
  return { ...job, status: 'published' };
}

export { app, request };
