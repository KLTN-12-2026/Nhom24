import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { Application, Company, Job, Notification } from '../src/models/index.js';
import {
  API,
  DAY_MS,
  app,
  clearDb,
  createJob,
  createPublishedJob,
  jobBody,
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

describe('POST /jobs', () => {
  it('employer tạo tin: status draft, chuẩn hóa skill, gắn công ty, không lộ embedding', async () => {
    const employer = await registerUser('employer');
    const res = await request(app)
      .post(`${API}/jobs`)
      .set(employer.auth)
      .send(jobBody({ requiredSkills: [{ name: 'Node.js' }, { name: 'nodejs' }, { name: 'ReactJS' }] }));

    expect(res.status).toBe(201);
    const job = res.body.data;
    expect(job).toMatchObject({ status: 'draft', employerId: employer.id, viewsCount: 0, applicationsCount: 0 });
    expect(job.id).toBe(job._id);
    // "Node.js" và "nodejs" cùng về nodejs nên bị gộp
    expect(job.requiredSkills).toEqual([
      { name: 'Node.js', normalized: 'nodejs' },
      { name: 'ReactJS', normalized: 'react' },
    ]);
    expect(job.company.name).toBe('Công ty 1');
    expect(job).not.toHaveProperty('embedding');
  });

  it('thiếu trường bắt buộc, enum sai, deadline quá khứ, lương min > max: VALIDATION_ERROR', async () => {
    const employer = await registerUser('employer');
    const post = (body) => request(app).post(`${API}/jobs`).set(employer.auth).send(body);

    const missing = await post({ title: 'Chỉ có tiêu đề' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');
    expect(missing.body.error.details.map((d) => d.field)).toEqual(
      expect.arrayContaining(['description', 'requirements', 'category', 'requiredSkills', 'deadline']),
    );

    expect((await post(jobBody({ level: 'god' }))).body.error.details[0].field).toBe('level');
    expect((await post(jobBody({ requiredSkills: [] }))).body.error.details[0].field).toBe('requiredSkills');
    expect(
      (await post(jobBody({ deadline: new Date(Date.now() - DAY_MS).toISOString() }))).body.error.details[0].field,
    ).toBe('deadline');
    expect(
      (await post(jobBody({ salary: { min: 30, max: 10, negotiable: false } }))).body.error.code,
    ).toBe('VALIDATION_ERROR');
  });

  it('lương thương lượng cho phép bỏ trống min/max', async () => {
    const employer = await registerUser('employer');
    const res = await request(app)
      .post(`${API}/jobs`)
      .set(employer.auth)
      .send(jobBody({ salary: { negotiable: true } }));
    expect(res.status).toBe(201);
    expect(res.body.data.salary).toMatchObject({ negotiable: true, min: null, max: null });
  });
});

describe('GET /jobs (public)', () => {
  it('chỉ trả tin published và chưa quá hạn, kèm phân trang theo hợp đồng', async () => {
    const employer = await registerUser('employer');
    await createPublishedJob(employer, { title: 'Tin đang mở' });
    await createJob(employer, { title: 'Tin nháp' });
    const expired = await createPublishedJob(employer, { title: 'Tin hết hạn' });
    await Job.updateOne({ _id: expired.id }, { deadline: new Date(Date.now() - DAY_MS) });

    const res = await request(app).get(`${API}/jobs`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((j) => j.title)).toEqual(['Tin đang mở']);
    expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
    expect(res.body.data[0].company.name).toBe('Công ty 1');
  });

  it('lọc theo category, city, level, workMode, salaryMin, skill (lặp được) và từ khóa q', async () => {
    const employer = await registerUser('employer');
    await createPublishedJob(employer, { title: 'Backend NodeJS', city: 'Hà Nội', salary: { min: 10, max: 20000000 } });
    await createPublishedJob(employer, {
      title: 'Designer Figma',
      category: 'design',
      level: 'senior',
      workMode: 'remote',
      city: 'Đà Nẵng',
      salary: { min: 30000000, max: 50000000 },
      requiredSkills: [{ name: 'Figma' }],
      description: 'Thiết kế giao diện sản phẩm',
    });
    const titles = async (query) =>
      (await request(app).get(`${API}/jobs`).query(query)).body.data.map((j) => j.title);

    expect(await titles({ category: 'design' })).toEqual(['Designer Figma']);
    expect(await titles({ city: 'hà nội' })).toEqual(['Backend NodeJS']);
    expect(await titles({ level: 'senior' })).toEqual(['Designer Figma']);
    expect(await titles({ workMode: 'remote' })).toEqual(['Designer Figma']);
    expect(await titles({ salaryMin: 40000000 })).toEqual(['Designer Figma']);
    expect(await titles({ skill: 'node.js' })).toEqual(['Backend NodeJS']); // qua alias
    expect((await titles({ skill: ['figma', 'nodejs'] })).sort()).toEqual(['Backend NodeJS', 'Designer Figma']);
    expect(await titles({ q: 'Figma' })).toEqual(['Designer Figma']);
    expect(await titles({ category: '', city: '' })).toHaveLength(2); // rỗng = không lọc
  });

  it('sắp xếp theo salary và deadline, phân trang và giới hạn limit tối đa 50', async () => {
    const employer = await registerUser('employer');
    await createPublishedJob(employer, {
      title: 'A',
      salary: { min: 1, max: 10 },
      deadline: new Date(Date.now() + 5 * DAY_MS).toISOString(),
    });
    await createPublishedJob(employer, {
      title: 'B',
      salary: { min: 1, max: 99 },
      deadline: new Date(Date.now() + 50 * DAY_MS).toISOString(),
    });
    const titles = async (query) => (await request(app).get(`${API}/jobs`).query(query)).body.data.map((j) => j.title);

    expect(await titles({ sort: 'salary' })).toEqual(['B', 'A']);
    expect(await titles({ sort: 'deadline' })).toEqual(['A', 'B']);

    const page2 = await request(app).get(`${API}/jobs`).query({ limit: 1, page: 2, sort: 'salary' });
    expect(page2.body.data.map((j) => j.title)).toEqual(['A']);
    expect(page2.body.meta).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });

    expect((await request(app).get(`${API}/jobs`).query({ limit: 500 })).body.meta.limit).toBe(50);
    expect((await request(app).get(`${API}/jobs`).query({ sort: 'random' })).status).toBe(400);
  });

  it('candidate đăng nhập thấy savedByMe và appliedByMe, khách thì không có hai trường này', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const saved = await createPublishedJob(employer, { title: 'Đã lưu' });
    const applied = await createPublishedJob(employer, { title: 'Đã ứng tuyển' });
    await request(app).post(`${API}/candidates/me/saved-jobs/${saved.id}`).set(candidate.auth);
    await request(app).post(`${API}/jobs/${applied.id}/apply`).set(candidate.auth).send({});

    const res = await request(app).get(`${API}/jobs`).set(candidate.auth);
    const byTitle = Object.fromEntries(res.body.data.map((j) => [j.title, j]));
    expect(byTitle['Đã lưu']).toMatchObject({ savedByMe: true, appliedByMe: false });
    expect(byTitle['Đã ứng tuyển']).toMatchObject({ savedByMe: false, appliedByMe: true });

    const guest = await request(app).get(`${API}/jobs`);
    expect(guest.body.data[0]).not.toHaveProperty('savedByMe');
  });
});

describe('GET /jobs/:id', () => {
  it('khách xem tin published và viewsCount tăng; chủ tin xem không tính lượt', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);

    const first = await request(app).get(`${API}/jobs/${job.id}`);
    expect(first.status).toBe(200);
    expect(first.body.data.viewsCount).toBe(1);
    expect(first.body.data.company.name).toBe('Công ty 1');
    expect(first.body.data.company).not.toHaveProperty('ownerId');
    expect(first.body.data).not.toHaveProperty('embedding');

    await request(app).get(`${API}/jobs/${job.id}`).set(employer.auth);
    expect((await Job.findById(job.id)).viewsCount).toBe(1);
  });

  it('tin chưa published: khách và employer khác nhận 404, chủ tin và admin xem được', async () => {
    const owner = await registerUser('employer', 1);
    const other = await registerUser('employer', 2);
    const admin = await registerAdmin();
    const draft = await createJob(owner);
    const url = `${API}/jobs/${draft.id}`;

    expect((await request(app).get(url)).status).toBe(404);
    expect((await request(app).get(url).set(other.auth)).status).toBe(404);
    expect((await request(app).get(url).set(owner.auth)).status).toBe(200);
    expect((await request(app).get(url).set(admin.auth)).status).toBe(200);
  });

  it('ID sai định dạng: 400, ID không tồn tại: 404', async () => {
    expect((await request(app).get(`${API}/jobs/abc`)).status).toBe(400);
    const res = await request(app).get(`${API}/jobs/64b7f0f0f0f0f0f0f0f0f0f0`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('PUT /jobs/:id', () => {
  it('chủ tin (công ty đã xác minh) sửa được, giữ nguyên status published và chuẩn hóa lại skill', async () => {
    const employer = await registerUser('employer');
    await Company.updateOne({ ownerId: employer.id }, { verificationStatus: 'verified' }); // v1.27: công ty chưa verified sửa nội dung quan trọng thì về chờ duyệt
    const job = await createPublishedJob(employer);

    const res = await request(app)
      .put(`${API}/jobs/${job.id}`)
      .set(employer.auth)
      .send({ title: 'Senior Backend', requiredSkills: [{ name: 'Golang' }] });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ title: 'Senior Backend', status: 'published' });
    expect(res.body.data.requiredSkills).toEqual([{ name: 'Golang', normalized: 'go' }]);
  });

  it('employer khác bị FORBIDDEN, không đổi dữ liệu', async () => {
    const owner = await registerUser('employer', 1);
    const other = await registerUser('employer', 2);
    const job = await createPublishedJob(owner);

    const res = await request(app).put(`${API}/jobs/${job.id}`).set(other.auth).send({ title: 'Chiếm tin' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect((await Job.findById(job.id)).title).toBe('Backend Developer');
  });
});

describe('PATCH /jobs/:id/status (employer)', () => {
  const patch = (employer, id, status) =>
    request(app).patch(`${API}/jobs/${id}/status`).set(employer.auth).send({ status });
  let originalAutoApprove;
  beforeAll(() => {
    originalAutoApprove = env.AUTO_APPROVE_JOBS;
  });
  afterEach(() => {
    env.AUTO_APPROVE_JOBS = originalAutoApprove;
  });

  it('draft -> pending khi AUTO_APPROVE_JOBS=false', async () => {
    const employer = await registerUser('employer');
    const job = await createJob(employer);
    const res = await patch(employer, job.id, 'pending');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('pending');
  });

  it('draft -> published ngay khi AUTO_APPROVE_JOBS=true', async () => {
    env.AUTO_APPROVE_JOBS = true;
    const employer = await registerUser('employer');
    await Company.updateOne({ ownerId: employer.id }, { verificationStatus: 'verified' });
    const job = await createJob(employer);
    expect((await patch(employer, job.id, 'pending')).body.data.status).toBe('published');
  });

  it('v1.14: công ty chưa verified không được tự duyệt dù AUTO_APPROVE_JOBS=true', async () => {
    env.AUTO_APPROVE_JOBS = true;
    const employer = await registerUser('employer');
    const job = await createJob(employer);
    expect((await patch(employer, job.id, 'pending')).body.data.status).toBe('pending');
  });

  it('published <-> closed; mở lại tin đã quá hạn thì INVALID_STATUS_TRANSITION', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);

    expect((await patch(employer, job.id, 'closed')).body.data.status).toBe('closed');
    expect((await patch(employer, job.id, 'published')).body.data.status).toBe('published');

    await patch(employer, job.id, 'closed');
    await Job.updateOne({ _id: job.id }, { deadline: new Date(Date.now() - DAY_MS) });
    const reopen = await patch(employer, job.id, 'published');
    expect(reopen.status).toBe(422);
    expect(reopen.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('rejected -> draft được; các bước nhảy cóc bị chặn (employer không tự duyệt)', async () => {
    const employer = await registerUser('employer');
    const job = await createJob(employer);

    for (const status of ['published', 'closed', 'rejected']) {
      const res = await patch(employer, job.id, status);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    }

    await Job.updateOne({ _id: job.id }, { status: 'rejected' });
    expect((await patch(employer, job.id, 'draft')).body.data.status).toBe('draft');

    await Job.updateOne({ _id: job.id }, { status: 'pending' });
    expect((await patch(employer, job.id, 'published')).status).toBe(422); // pending chờ admin
  });

  it('status ngoài enum: VALIDATION_ERROR', async () => {
    const employer = await registerUser('employer');
    const job = await createJob(employer);
    expect((await patch(employer, job.id, 'archived')).body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('DELETE /jobs/:id', () => {
  it('xóa được tin chưa có đơn; tin đã có đơn thì CONFLICT và vẫn còn', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const empty = await createJob(employer, { title: 'Chưa có đơn' });
    const busy = await createPublishedJob(employer, { title: 'Đã có đơn' });
    await request(app).post(`${API}/jobs/${busy.id}/apply`).set(candidate.auth).send({});

    expect((await request(app).delete(`${API}/jobs/${empty.id}`).set(employer.auth)).status).toBe(200);
    expect(await Job.exists({ _id: empty.id })).toBeNull();

    const res = await request(app).delete(`${API}/jobs/${busy.id}`).set(employer.auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(await Job.exists({ _id: busy.id })).not.toBeNull();
  });
});

describe('GET /employer/jobs', () => {
  it('chỉ trả tin của mình, lọc theo status, kèm applicationsCount', async () => {
    const mine = await registerUser('employer', 1);
    const other = await registerUser('employer', 2);
    const candidate = await registerCandidateWithCv();
    const published = await createPublishedJob(mine, { title: 'Của tôi - published' });
    await createJob(mine, { title: 'Của tôi - draft' });
    await createPublishedJob(other, { title: 'Của người khác' });
    await request(app).post(`${API}/jobs/${published.id}/apply`).set(candidate.auth).send({});

    const all = await request(app).get(`${API}/employer/jobs`).set(mine.auth);
    expect(all.body.meta.total).toBe(2);

    const only = await request(app).get(`${API}/employer/jobs`).query({ status: 'published' }).set(mine.auth);
    expect(only.body.data.map((j) => j.title)).toEqual(['Của tôi - published']);
    expect(only.body.data[0].applicationsCount).toBe(1);
  });
});

describe('Admin duyệt tin (PATCH /admin/jobs/:id/review)', () => {
  it('approve: published + thông báo job_approved cho employer', async () => {
    const employer = await registerUser('employer');
    const admin = await registerAdmin();
    const job = await createJob(employer);
    await request(app).patch(`${API}/jobs/${job.id}/status`).set(employer.auth).send({ status: 'pending' });

    const queue = await request(app).get(`${API}/admin/jobs`).set(admin.auth); // mặc định status=pending
    expect(queue.body.data.map((j) => j.id)).toEqual([job.id]);
    expect(queue.body.data[0].employer.email).toBe('employer1@test.com');

    const res = await request(app)
      .patch(`${API}/admin/jobs/${job.id}/review`)
      .set(admin.auth)
      .send({ decision: 'approve' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('published');
    expect(await Notification.findOne({ userId: employer.id, type: 'job_approved' })).not.toBeNull();
  });

  it('reject: rejected + reviewNote + thông báo job_rejected; duyệt lại tin không còn pending bị chặn', async () => {
    const employer = await registerUser('employer');
    const admin = await registerAdmin();
    const job = await createJob(employer);
    await request(app).patch(`${API}/jobs/${job.id}/status`).set(employer.auth).send({ status: 'pending' });

    const res = await request(app)
      .patch(`${API}/admin/jobs/${job.id}/review`)
      .set(admin.auth)
      .send({ decision: 'reject', reviewNote: 'Thiếu mức lương' });
    expect(res.body.data).toMatchObject({ status: 'rejected', reviewNote: 'Thiếu mức lương' });
    const note = await Notification.findOne({ userId: employer.id, type: 'job_rejected' });
    expect(note.message).toContain('Thiếu mức lương');

    const again = await request(app)
      .patch(`${API}/admin/jobs/${job.id}/review`)
      .set(admin.auth)
      .send({ decision: 'approve' });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(await Application.countDocuments()).toBe(0);
  });
});
