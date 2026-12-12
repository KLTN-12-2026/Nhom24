import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { User } from '../src/models/index.js';
import {
  API,
  app,
  bearer,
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

const ID = '64b7f0f0f0f0f0f0f0f0f0f0';

// [method, path, body]: tách theo vai trò duy nhất được phép
const CANDIDATE_ONLY = [
  ['get', '/candidates/me'],
  ['put', '/candidates/me', {}],
  ['get', '/candidates/me/saved-jobs'],
  ['post', `/candidates/me/saved-jobs/${ID}`],
  ['delete', `/candidates/me/saved-jobs/${ID}`],
  ['post', `/jobs/${ID}/apply`, {}],
  ['get', '/applications/me'],
  ['patch', `/applications/${ID}/withdraw`],
];
const EMPLOYER_ONLY = [
  ['get', '/companies/me'],
  ['put', '/companies/me', {}],
  ['post', '/jobs', {}],
  ['put', `/jobs/${ID}`, {}],
  ['patch', `/jobs/${ID}/status`, { status: 'closed' }],
  ['delete', `/jobs/${ID}`],
  ['get', '/employer/jobs'],
  ['get', '/employer/stats'],
  ['get', `/jobs/${ID}/applications`],
  ['patch', `/applications/${ID}/status`, { status: 'viewed' }],
];
const ADMIN_ONLY = [
  ['get', '/admin/users'],
  ['patch', `/admin/users/${ID}/status`, { status: 'locked' }],
  ['get', '/admin/jobs'],
  ['patch', `/admin/jobs/${ID}/review`, { decision: 'approve' }],
  ['get', '/admin/stats'],
];
const ANY_LOGGED_IN = [
  ['get', '/notifications'],
  ['patch', '/notifications/read-all'],
  ['patch', `/notifications/${ID}/read`],
];

const call = (token, [method, path, body]) => {
  const req = request(app)[method](`${API}${path}`);
  if (token) req.set(bearer(token));
  return body ? req.send(body) : req;
};

describe('Phân quyền theo vai trò', () => {
  it('không có token: mọi endpoint cần đăng nhập trả 401 UNAUTHORIZED', async () => {
    for (const endpoint of [...CANDIDATE_ONLY, ...EMPLOYER_ONLY, ...ADMIN_ONLY, ...ANY_LOGGED_IN]) {
      const res = await call(null, endpoint);
      expect(res.status, `${endpoint[0]} ${endpoint[1]}`).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('sai vai trò: 403 FORBIDDEN', async () => {
    const candidate = await registerCandidateWithCv();
    const employer = await registerUser('employer');
    const admin = await registerAdmin();

    const matrix = [
      [CANDIDATE_ONLY, [employer, admin]],
      [EMPLOYER_ONLY, [candidate, admin]],
      [ADMIN_ONLY, [candidate, employer]],
    ];
    for (const [endpoints, forbiddenUsers] of matrix) {
      for (const endpoint of endpoints) {
        for (const user of forbiddenUsers) {
          const res = await call(user.token, endpoint);
          expect(res.status, `${user.role} ${endpoint[0]} ${endpoint[1]}`).toBe(403);
          expect(res.body.error.code).toBe('FORBIDDEN');
        }
      }
    }
  });

  it('mọi vai trò đã đăng nhập dùng được /notifications', async () => {
    for (const user of [await registerCandidateWithCv(), await registerUser('employer'), await registerAdmin()]) {
      const res = await call(user.token, ['get', '/notifications']);
      expect(res.status).toBe(200);
      expect(res.body.meta).toMatchObject({ unreadCount: 0, total: 0 });
    }
  });

  it('route public không cần token', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    expect((await request(app).get(`${API}/jobs`)).status).toBe(200);
    expect((await request(app).get(`${API}/jobs/${job.id}`)).status).toBe(200);
    expect((await request(app).get(`${API}/companies/${job.companyId}`)).status).toBe(200);
  });

  it('tài khoản bị khóa: bị chặn ngay cả khi token còn hạn', async () => {
    const employer = await registerUser('employer');
    await User.updateOne({ _id: employer.id }, { status: 'locked' });
    const res = await request(app).get(`${API}/employer/jobs`).set(employer.auth);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('Quyền sở hữu', () => {
  it('employer chỉ thao tác tin của mình (sửa, đổi trạng thái, xóa, xem đơn)', async () => {
    const owner = await registerUser('employer', 1);
    const intruder = await registerUser('employer', 2);
    const job = await createJob(owner);

    const attempts = [
      request(app).put(`${API}/jobs/${job.id}`).set(intruder.auth).send({ title: 'x' }),
      request(app).patch(`${API}/jobs/${job.id}/status`).set(intruder.auth).send({ status: 'pending' }),
      request(app).delete(`${API}/jobs/${job.id}`).set(intruder.auth),
      request(app).get(`${API}/jobs/${job.id}/applications`).set(intruder.auth),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('thông báo là của riêng từng người: không đọc được thông báo của người khác', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer);
    await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});

    const mine = await request(app).get(`${API}/notifications`).set(employer.auth);
    expect(mine.body.data).toHaveLength(1);
    const id = mine.body.data[0].id;

    expect((await request(app).patch(`${API}/notifications/${id}/read`).set(candidate.auth)).status).toBe(404);
    expect((await request(app).get(`${API}/notifications`).set(candidate.auth)).body.data).toEqual([]);
    expect((await request(app).patch(`${API}/notifications/${id}/read`).set(employer.auth)).body.data.isRead).toBe(true);
  });
});
