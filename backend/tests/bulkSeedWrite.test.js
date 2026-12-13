// Ghi dữ liệu demo cỡ lớn (bản nhỏ) vào MongoDB tạm của test
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Application, CandidateProfile, Company, Job, Notification, User } from '../src/models/index.js';
import { generateBulk } from '../scripts/bulk/generate.js';
import { embedBulk, writeBulk } from '../scripts/bulk/bulkSeed.js';
import { API, app, clearDb, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(async () => {
  await startDb();
  await clearDb();
}, 120_000);
afterAll(stopDb);

const data = generateBulk({ companies: 5, jobs: 30, candidates: 20, seed: 9, publicRatio: 0.5 });
const PASSWORD = 'Mat-khau-thu-123';

const counts = async () => ({
  users: await User.countDocuments(),
  companies: await Company.countDocuments(),
  jobs: await Job.countDocuments(),
  profiles: await CandidateProfile.countDocuments(),
  applications: await Application.countDocuments(),
});

describe('writeBulk', () => {
  it('chỉ thêm, chạy lại không trùng, không đụng dữ liệu có sẵn, không gửi thông báo, không tính embedding', async () => {
    const mine = await registerUser('candidate');
    const before = await User.findById(mine.id).lean();

    const created = await writeBulk(data, { password: PASSWORD });
    expect(created).toEqual({ companies: 5, jobs: 30, candidates: 20, applications: data.applications.length });
    const after = await counts();
    expect(after).toMatchObject({ users: 26, companies: 5, jobs: 30, applications: data.applications.length });

    expect(await writeBulk(data, { password: PASSWORD })).toEqual({ companies: 0, jobs: 0, candidates: 0, applications: 0 });
    expect(await counts()).toEqual(after);
    expect((await User.findById(mine.id).lean()).updatedAt).toEqual(before.updatedAt);

    expect(await Notification.countDocuments()).toBe(0);
    expect(await Job.countDocuments({ alertsDispatchedAt: null })).toBe(0);
    expect(await Job.countDocuments({ embeddingHash: { $ne: null } })).toBe(0);
    const total = (await Job.find().lean()).reduce((sum, j) => sum + j.applicationsCount, 0);
    expect(total).toBe(data.applications.length);
    const old = await Job.findOne().sort({ createdAt: 1 }).lean();
    expect(Date.now() - old.createdAt.getTime()).toBeGreaterThan(24 * 60 * 60 * 1000);
  });

  it('đăng nhập được, nhà tuyển dụng xem được đơn, ứng viên thấy đơn của mình', async () => {
    const application = await Application.findOne().lean();
    const job = await Job.findById(application.jobId).lean();
    const login = async (id) => {
      const { email } = await User.findById(id);
      const res = await request(app).post(`${API}/auth/login`).send({ email, password: PASSWORD });
      expect(res.status).toBe(200);
      return { Authorization: `Bearer ${res.body.data.accessToken}` };
    };
    const employer = await request(app).get(`${API}/applications/${application._id}`).set(await login(job.employerId));
    expect(employer.status).toBe(200);
    const mine = await request(app).get(`${API}/applications/me`).set(await login(application.candidateId));
    expect(mine.status).toBe(200);
    expect(mine.body.data.length).toBeGreaterThan(0);
  });

  it('embedBulk tôn trọng giới hạn số lượng và lần sau chỉ tính phần còn thiếu', async () => {
    const embedded = () => Job.countDocuments({ embeddingHash: { $ne: null } });
    const had = await embedded(); // test trên có thể đã tính bù một tin khi mở đơn
    expect((await embedBulk({ limit: 12, log: () => {} })).done).toBe(12);
    expect(await embedded()).toBe(had + 12);
    await embedBulk({ limit: 5000, log: () => {} });
    expect((await embedBulk({ limit: 5000, log: () => {} })).done).toBe(0);
  });
});
