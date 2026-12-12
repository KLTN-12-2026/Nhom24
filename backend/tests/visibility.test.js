import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Application, Company, Job, JobAlert } from '../src/models/index.js';
import { dispatchJob } from '../src/modules/alerts/dispatcher.js';
import {
  API,
  app,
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

const get = (path, user) => {
  const req = request(app).get(`${API}${path}`);
  return user ? req.set(user.auth) : req;
};
const post = (path, user, body) => request(app).post(`${API}${path}`).set(user.auth).send(body);
const setStatus = (admin, user, status) =>
  request(app).patch(`${API}/admin/users/${user.id}/status`).set(admin.auth).send({ status });
const ids = (res) => res.body.data.map((x) => x.id);
const verify = (employer, verificationStatus = 'verified') =>
  Company.updateOne({ ownerId: employer.id }, { verificationStatus });

describe('C1: tin của nhà tuyển dụng bị khóa', () => {
  /** Nhà tuyển dụng sắp bị khóa (1) và một nhà tuyển dụng bình thường (2), mỗi bên một tin đang đăng */
  async function setup() {
    const admin = await registerAdmin();
    const locked = await registerUser('employer', 1);
    const other = await registerUser('employer', 2);
    const candidate = await registerCandidateWithCv();
    const hidden = await createPublishedJob(locked);
    const visible = await createPublishedJob(other, { title: 'Node.js Developer' });
    const { companyId } = await Job.findById(hidden.id).lean();
    expect((await post(`/candidates/me/saved-jobs/${hidden.id}`, candidate)).status).toBe(200);
    return { admin, locked, other, candidate, hidden, visible, companyId: String(companyId) };
  }

  /** Mọi nơi công khai: trả về tin `hidden` có đang xuất hiện hay không */
  async function surfaces({ candidate, hidden, visible, companyId }) {
    const list = await get('/jobs');
    const search = await get('/jobs?q=backend');
    const similar = await get(`/jobs/${visible.id}`);
    const companyPage = await get(`/companies/${companyId}`);
    const companies = await get('/companies');
    const stats = await get('/meta/stats');
    const sitemap = await request(app).get('/sitemap.xml');
    const recommendations = await get('/ai/recommendations', candidate);
    const saved = await get('/candidates/me/saved-jobs', candidate);
    return {
      list: ids(list).includes(hidden.id),
      listTotal: list.body.meta.total,
      search: ids(search).includes(hidden.id),
      detail: (await get(`/jobs/${hidden.id}`)).status,
      detailCandidate: (await get(`/jobs/${hidden.id}`, candidate)).status,
      similar: similar.body.data.similarJobs.map((j) => j.id).includes(hidden.id),
      companyJobs: companyPage.body.data.jobs.length,
      companyListed: ids(companies).includes(companyId),
      openJobs: stats.body.data.openJobs,
      sitemap: sitemap.text.includes(`/jobs/${hidden.id}`),
      recommended: recommendations.body.data.map((r) => r.job.id).includes(hidden.id),
      match: (await get(`/ai/match/${hidden.id}`, candidate)).status,
      saved: ids(saved).includes(hidden.id),
    };
  }

  const SHOWN = {
    list: true,
    listTotal: 2,
    search: true,
    detail: 200,
    detailCandidate: 200,
    similar: true,
    companyJobs: 1,
    companyListed: true,
    openJobs: 2,
    sitemap: true,
    recommended: true,
    match: 200,
    saved: true,
  };
  const HIDDEN = {
    list: false,
    listTotal: 1,
    search: false,
    detail: 404,
    detailCandidate: 404,
    similar: false,
    companyJobs: 0,
    companyListed: false,
    openJobs: 1,
    sitemap: false,
    recommended: false,
    match: 404,
    saved: false,
  };

  it('khóa thì ẩn ở mọi nơi công khai, mở khóa thì trở lại, dữ liệu tin giữ nguyên', async () => {
    const ctx = await setup();
    expect(await surfaces(ctx)).toEqual(SHOWN);
    const before = await Job.findById(ctx.hidden.id).select('status deadline').lean();

    expect((await setStatus(ctx.admin, ctx.locked, 'locked')).status).toBe(200);
    expect(await surfaces(ctx)).toEqual(HIDDEN);
    expect(await Job.findById(ctx.hidden.id).select('status deadline').lean()).toEqual(before);
    // Admin vẫn thấy tin trong danh sách quản trị và mở được chi tiết
    expect(ids(await get('/admin/jobs?status=published', ctx.admin))).toContain(ctx.hidden.id);
    expect((await get(`/jobs/${ctx.hidden.id}`, ctx.admin)).status).toBe(200);

    expect((await setStatus(ctx.admin, ctx.locked, 'active')).status).toBe(200);
    expect(await surfaces(ctx)).toEqual(SHOWN);
  });

  it('không nhận đơn mới và không lưu thêm; đơn không được tạo', async () => {
    const ctx = await setup();
    const newcomer = await registerCandidateWithCv(2);
    await setStatus(ctx.admin, ctx.locked, 'locked');

    const apply = await post(`/jobs/${ctx.hidden.id}/apply`, newcomer, {});
    expect(apply.status).toBe(422);
    expect(apply.body.error).toMatchObject({ code: 'JOB_NOT_OPEN' });
    expect(apply.body.error.message).toContain('tạm ngưng nhận hồ sơ');
    expect(await Application.countDocuments()).toBe(0);
    expect((await post(`/candidates/me/saved-jobs/${ctx.hidden.id}`, newcomer)).status).toBe(404);

    await setStatus(ctx.admin, ctx.locked, 'active');
    expect((await post(`/jobs/${ctx.hidden.id}/apply`, newcomer, {})).status).toBe(201);
  });

  it('không phát thông báo việc mới; mở khóa thì phát được', async () => {
    const ctx = await setup();
    await post(`/companies/${ctx.companyId}/follow`, ctx.candidate);
    await Job.updateOne({ _id: ctx.hidden.id }, { $unset: { alertsDispatchedAt: '' } });
    await setStatus(ctx.admin, ctx.locked, 'locked');

    expect(await dispatchJob(ctx.hidden.id)).toMatchObject({ skipped: true });
    expect(await JobAlert.countDocuments()).toBe(0);

    await setStatus(ctx.admin, ctx.locked, 'active');
    expect(await dispatchJob(ctx.hidden.id)).toMatchObject({ skipped: false, created: 1 });
  });
});

describe('C2: ai được xem hồ sơ ứng viên công khai', () => {
  const suggestions = (employer, job) => get(`/ai/candidates-for-job/${job.id}`, employer);

  it('công ty chưa xác minh, đang chờ hoặc bị từ chối: FORBIDDEN, không lộ tên', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    await registerCandidateWithCv();

    for (const status of ['unverified', 'pending', 'rejected']) {
      await verify(employer, status);
      const res = await suggestions(employer, job);
      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('xác minh');
      expect(JSON.stringify(res.body)).not.toContain('candidate 1');
    }
  });

  it('đã xác minh nhưng tin không ở trạng thái đang đăng: FORBIDDEN', async () => {
    const employer = await registerUser('employer');
    await verify(employer);
    const job = await createJob(employer); // draft
    await registerCandidateWithCv();

    for (const status of ['draft', 'pending', 'rejected', 'closed']) {
      await Job.updateOne({ _id: job.id }, { status });
      const res = await suggestions(employer, job);
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toContain('candidate 1');
    }
  });

  it('đã xác minh và tin đang đăng: xem được gợi ý, không kèm email / số điện thoại', async () => {
    const employer = await registerUser('employer');
    await verify(employer);
    const job = await createPublishedJob(employer);
    const candidate = await registerCandidateWithCv();

    const res = await suggestions(employer, job);
    expect(res.status).toBe(200);
    expect(res.body.data.map((c) => c.fullName)).toEqual(['candidate 1']);
    const json = JSON.stringify(res.body.data);
    expect(json).not.toContain(candidate.email);
    expect(json).not.toContain(candidate.phone);
  });

  it('đơn nộp vào tin của mình vẫn xem được', async () => {
    const employer = await registerUser('employer');
    await verify(employer);
    const job = await createPublishedJob(employer);
    const candidate = await registerCandidateWithCv();
    const applied = await post(`/jobs/${job.id}/apply`, candidate, {});
    expect(applied.status).toBe(201);

    const detail = await get(`/applications/${applied.body.data.id}`, employer);
    expect(detail.status).toBe(200);
    expect(detail.body.data.candidate).toMatchObject({ fullName: 'candidate 1', email: candidate.email });
    expect((await get(`/jobs/${job.id}/applications`, employer)).body.data).toHaveLength(1);
  });
});
