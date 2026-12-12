import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { Application, Company } from '../src/models/index.js';
import {
  API,
  app,
  clearDb,
  createJob,
  createPublishedJob,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

// PNG 128x128 (v1.22: ảnh nhỏ hơn 64px bị từ chối, logo được mã hóa lại thành WEBP)
const PNG = await sharp({ create: { width: 128, height: 128, channels: 3, background: '#0f766e' } }).png().toBuffer();

describe('GET/PUT /companies/me', () => {
  it('lấy và cập nhật hồ sơ công ty', async () => {
    const employer = await registerUser('employer');
    const get = await request(app).get(`${API}/companies/me`).set(employer.auth);
    expect(get.body.data).toMatchObject({ name: 'Công ty 1' });
    expect(get.body.data).not.toHaveProperty('ownerId');

    const put = await request(app)
      .put(`${API}/companies/me`)
      .set(employer.auth)
      .send({ name: 'ACME', size: '51-200', city: 'Hà Nội', contactEmail: 'hr@acme.vn', industry: 'Phần mềm' });
    expect(put.status).toBe(200);
    expect(put.body.data).toMatchObject({ name: 'ACME', size: '51-200', city: 'Hà Nội' });
  });

  it('dữ liệu sai: VALIDATION_ERROR', async () => {
    const employer = await registerUser('employer');
    const res = await request(app).put(`${API}/companies/me`).set(employer.auth).send({ size: '9999', contactEmail: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual(['contactEmail', 'size']);
  });
});

describe('POST /companies/me/logo', () => {
  it('tải logo png, thay logo mới thì xóa file cũ; file không phải ảnh bị từ chối', async () => {
    const employer = await registerUser('employer');
    const upload = (buf, name, type) =>
      request(app).post(`${API}/companies/me/logo`).set(employer.auth).attach('logo', buf, { filename: name, contentType: type });

    try {
      const first = await upload(PNG, 'logo.png', 'image/png');
      expect(first.status).toBe(200);
      const logoPath = first.body.data.logoPath;
      expect(logoPath).toMatch(/^logos\/[0-9a-f-]+\.webp$/);
      expect(fs.existsSync(path.join(env.UPLOAD_DIR, logoPath))).toBe(true);

      const second = await upload(PNG, 'logo2.png', 'image/png');
      expect(second.body.data.logoPath).not.toBe(logoPath);
      expect(fs.existsSync(path.join(env.UPLOAD_DIR, logoPath))).toBe(false);

      const served = await request(app).get(`${API}/companies/${first.body.data.id}/logo`); // public, không cần token
      expect(served.status).toBe(200);
      expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(served.headers['content-type']).toContain('image/webp');
      expect(served.headers['x-content-type-options']).toBe('nosniff');

      const bad = await upload(Buffer.from('MZ'), 'virus.exe', 'application/octet-stream');
      expect(bad.status).toBe(415);
      expect(bad.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

      const none = await request(app).post(`${API}/companies/me/logo`).set(employer.auth);
      expect(none.body.error.code).toBe('VALIDATION_ERROR');
    } finally {
      const company = await Company.findOne({ ownerId: employer.id });
      if (company?.logoPath) fs.rmSync(path.join(env.UPLOAD_DIR, company.logoPath), { force: true });
    }
  });
});

describe('GET /companies/:id/logo', () => {
  it('404 khi chưa có logo hoặc công ty không tồn tại; logoPath trỏ ra ngoài thư mục logos bị từ chối', async () => {
    const employer = await registerUser('employer');
    const company = await Company.findOne({ ownerId: employer.id });
    const get = (id) => request(app).get(`${API}/companies/${id}/logo`);

    expect((await get(company.id)).status).toBe(404);
    expect((await get('64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
    expect((await get('abc')).status).toBe(400);

    for (const logoPath of ['../package.json', 'cv/../../package.json', path.join(env.backendDir, 'package.json')]) {
      await Company.updateOne({ _id: company.id }, { logoPath });
      expect((await get(company.id)).status, logoPath).toBe(404);
    }
  });
});

describe('GET /companies/:id (public)', () => {
  it('trả công ty kèm các tin đang tuyển, không có tin nháp', async () => {
    const employer = await registerUser('employer');
    const open = await createPublishedJob(employer, { title: 'Đang tuyển' });
    await createJob(employer, { title: 'Nháp' });

    const res = await request(app).get(`${API}/companies/${open.companyId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Công ty 1');
    expect(res.body.data.jobs.map((j) => j.title)).toEqual(['Đang tuyển']);
    expect((await request(app).get(`${API}/companies/64b7f0f0f0f0f0f0f0f0f0f0`)).status).toBe(404);
  });
});

describe('GET /employer/stats', () => {
  it('đếm tin theo trạng thái, đơn theo trạng thái, 30 ngày gần nhất và top tin', async () => {
    const employer = await registerUser('employer');
    const other = await registerUser('employer', 2);
    const busy = await createPublishedJob(employer, { title: 'Nhiều đơn' });
    await createPublishedJob(employer, { title: 'Ít đơn' });
    await createJob(employer, { title: 'Nháp' });
    const foreign = await createPublishedJob(other, { title: 'Của người khác' });

    for (const n of [1, 2]) {
      const c = await registerCandidateWithCv(n);
      await request(app).post(`${API}/jobs/${busy.id}/apply`).set(c.auth).send({});
    }
    const outsider = await registerCandidateWithCv(3);
    await request(app).post(`${API}/jobs/${foreign.id}/apply`).set(outsider.auth).send({});
    await Application.updateOne({ jobId: busy.id }, { status: 'shortlisted' });

    const res = await request(app).get(`${API}/employer/stats`).set(employer.auth);
    expect(res.status).toBe(200);
    const stats = res.body.data;
    expect(stats.jobsByStatus).toEqual({ draft: 1, pending: 0, published: 2, closed: 0, rejected: 0 });
    expect(stats.totalApplications).toBe(2);
    expect(stats.applicationsByStatus).toMatchObject({ submitted: 1, shortlisted: 1, hired: 0 });
    expect(stats.applicationsLast30Days).toHaveLength(30);
    expect(stats.applicationsLast30Days.at(-1)).toEqual({
      date: new Date().toISOString().slice(0, 10),
      count: 2,
    });
    expect(stats.topJobs).toEqual([{ jobId: busy.id, title: 'Nhiều đơn', applicationsCount: 2 }]);
    expect(stats.expiringJobs).toEqual([]);
    expect(stats.recentApplications).toHaveLength(2);
    expect(stats.recentApplications[0]).toMatchObject({ jobId: busy.id, jobTitle: 'Nhiều đơn' });
    expect(stats.recentApplications[0].candidateName).toMatch(/^candidate /);
    expect(JSON.stringify(stats)).not.toContain('outsider');
  });

  it('expiringJobs: chỉ tin đang tuyển còn dưới 7 ngày, gần hạn nhất trước', async () => {
    const employer = await registerUser('employer');
    const soon = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
    await createPublishedJob(employer, { title: 'Còn 5 ngày', deadline: soon(5) });
    await createPublishedJob(employer, { title: 'Còn 2 ngày', deadline: soon(2) });
    await createPublishedJob(employer, { title: 'Còn 20 ngày', deadline: soon(20) });
    await createJob(employer, { title: 'Nháp sắp hạn', deadline: soon(1) });

    const { expiringJobs } = (await request(app).get(`${API}/employer/stats`).set(employer.auth)).body.data;
    expect(expiringJobs.map((j) => j.title)).toEqual(['Còn 2 ngày', 'Còn 5 ngày']);
  });
});
