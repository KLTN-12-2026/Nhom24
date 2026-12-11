import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITEMAP } from '../src/config/constants.js';
import { env } from '../src/config/env.js';
import { CandidateProfile, Company, Job, User } from '../src/models/index.js';
import {
  API,
  DAY_MS,
  app,
  clearDb,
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
afterEach(() => vi.restoreAllMocks());

const AVATAR = 'avatars/3f2b8c1e-5d44-4a8e-9b1c-1a2b3c4d5e6f.webp';
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

describe('GET /sitemap.xml và /robots.txt (CONTRACT 8.10, v1.24)', () => {
  it('sitemap chỉ có trang tĩnh, cẩm nang, công ty đang tuyển và tin còn hạn', async () => {
    const employer = await registerUser('employer');
    const open = await createPublishedJob(employer, { title: 'Tin còn hạn' });
    const expired = await createPublishedJob(employer, { title: 'Tin hết hạn' });
    const draft = await createPublishedJob(employer, { title: 'Tin nháp' });
    const closed = await createPublishedJob(employer, { title: 'Tin đã đóng' });
    await Job.updateOne({ _id: expired.id }, { deadline: new Date(Date.now() - DAY_MS) });
    await Job.updateOne({ _id: draft.id }, { status: 'draft' });
    await Job.updateOne({ _id: closed.id }, { status: 'closed' });
    const company = await Company.findOne({ ownerId: employer.id });

    const res = await request(app).get('/sitemap.xml');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/xml/);
    expect(res.headers['cache-control']).toMatch(/max-age=\d+/);
    const urls = locs(res.text);
    const base = (env.SITE_URL || env.CLIENT_URL).replace(/\/+$/, '');

    expect(urls).toContain(`${base}/`);
    for (const p of SITEMAP.STATIC_PATHS) expect(urls).toContain(base + p);
    for (const slug of SITEMAP.GUIDE_SLUGS) expect(urls).toContain(`${base}/guides/${slug}`);
    expect(urls).toContain(`${base}/jobs/${open.id}`);
    expect(urls).toContain(`${base}/companies/${company.id}`);
    for (const gone of [expired, draft, closed]) expect(urls).not.toContain(`${base}/jobs/${gone.id}`);
    expect(res.text).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}T/);
    expect(res.text).not.toMatch(/\/(admin|api|candidate|employer|account)\b/);
  });

  it('công ty không còn tin đang tuyển thì không có trong sitemap', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    await Job.updateOne({ _id: job.id }, { deadline: new Date(Date.now() - DAY_MS) });
    const company = await Company.findOne({ ownerId: employer.id });
    const urls = locs((await request(app).get('/sitemap.xml')).text);
    expect(urls.some((u) => u.includes(`/companies/${company.id}`))).toBe(false);
  });

  it('danh sách slug cẩm nang trùng với nội dung frontend', () => {
    const dir = path.join(env.backendDir, '..', 'frontend', 'src', 'content', 'guides');
    const slugs = fs
      .readdirSync(dir)
      .filter((f) => f !== 'index.js')
      .map((f) => fs.readFileSync(path.join(dir, f), 'utf8').match(/slug:\s*'([^']+)'/)?.[1])
      .filter(Boolean);
    expect([...slugs].sort()).toEqual([...SITEMAP.GUIDE_SLUGS].sort());
  });

  it('lỗi CSDL trả 503 chứ không làm sập server', async () => {
    vi.spyOn(Job, 'find').mockImplementation(() => {
      throw new Error('db down');
    });
    const res = await request(app).get('/sitemap.xml');
    expect(res.status).toBe(503);
    expect((await request(app).get('/robots.txt')).status).toBe(200);
  });

  it('robots.txt chặn khu riêng, cho phép phần còn lại và trỏ tới sitemap', async () => {
    const res = await request(app).get('/robots.txt');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toMatch(/^User-agent: \*$/m);
    expect(res.text).toMatch(/^Allow: \/$/m);
    for (const p of ['/admin', '/api', '/candidate', '/employer']) expect(res.text).toContain(`Disallow: ${p}\n`);
    expect(res.text).toMatch(/^Sitemap: https?:\/\/.+\/sitemap\.xml$/m);
  });

  it('SITE_URL ghi đè CLIENT_URL và dấu / cuối bị bỏ', async () => {
    const saved = env.SITE_URL;
    env.SITE_URL = 'https://viec.example.vn/';
    try {
      expect((await request(app).get('/robots.txt')).text).toContain('Sitemap: https://viec.example.vn/sitemap.xml');
      expect(locs((await request(app).get('/sitemap.xml')).text)[0]).toBe('https://viec.example.vn/');
    } finally {
      env.SITE_URL = saved;
    }
  });
});

describe('Quyền xem ảnh đại diện của ứng viên (CONTRACT 8.14, v1.24)', () => {
  async function setup() {
    const employer = await registerUser('employer', 1);
    const other = await registerUser('employer', 2);
    const candidate = await registerCandidateWithCv(1);
    await User.updateOne({ _id: candidate.id }, { avatarPath: AVATAR });
    await CandidateProfile.updateOne({ userId: candidate.id }, { isPublic: true });
    const job = await createPublishedJob(employer);
    return { employer, other, candidate, job };
  }
  const apply = (candidate, job) => request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});

  it('chưa nộp đơn: không lộ trong gợi ý ứng viên', async () => {
    const { employer, job } = await setup();
    const res = await request(app).get(`${API}/ai/candidates-for-job/${job.id}`).set(employer.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toContain('avatars/');
    expect(res.body.data[0]).not.toHaveProperty('avatarPath');
  });

  it('sau khi nộp đơn: chủ tin thấy ở danh sách đơn và chi tiết đơn', async () => {
    const { employer, candidate, job } = await setup();
    const applied = await apply(candidate, job);
    expect(applied.status).toBe(201);

    const list = await request(app).get(`${API}/jobs/${job.id}/applications`).set(employer.auth);
    expect(list.body.data[0].candidate.avatarPath).toBe(AVATAR);

    const detail = await request(app).get(`${API}/applications/${applied.body.data.id}`).set(employer.auth);
    expect(detail.body.data.candidate.avatarPath).toBe(AVATAR);
  });

  it('ứng viên không có ảnh thì avatarPath là null', async () => {
    const { employer, candidate, job } = await setup();
    await User.updateOne({ _id: candidate.id }, { $unset: { avatarPath: 1 } });
    await apply(candidate, job);
    const list = await request(app).get(`${API}/jobs/${job.id}/applications`).set(employer.auth);
    expect(list.body.data[0].candidate.avatarPath).toBeNull();
  });

  it('nhà tuyển dụng khác không xem được đơn; đơn của ứng viên không lộ đường dẫn ảnh cho các bên khác', async () => {
    const { employer, other, candidate, job } = await setup();
    const applied = await apply(candidate, job);
    const id = applied.body.data.id;

    expect((await request(app).get(`${API}/applications/${id}`).set(other.auth)).status).toBe(403);
    expect((await request(app).get(`${API}/jobs/${job.id}/applications`).set(other.auth)).status).toBe(403);

    // Ứng viên xem đơn của mình qua các API dành cho ứng viên: không có khối candidate
    const mine = await request(app).get(`${API}/applications/me`).set(candidate.auth);
    expect(JSON.stringify(mine.body)).not.toContain('avatars/3f2b8c1e');
    const own = await request(app).get(`${API}/applications/${id}`).set(candidate.auth);
    expect(own.body.data).not.toHaveProperty('candidate');

    // Các nơi công khai và gợi ý không trả ảnh đại diện
    for (const url of [`${API}/jobs/${job.id}`, `${API}/companies/${job.companyId}`, `${API}/jobs`]) {
      expect(JSON.stringify((await request(app).get(url)).body)).not.toContain('avatars/3f2b8c1e');
    }
    const suggest = await request(app).get(`${API}/ai/candidates-for-job/${job.id}`).set(employer.auth);
    expect(JSON.stringify(suggest.body)).not.toContain('avatars/3f2b8c1e');
  });

  it('tài khoản đã xóa: avatarPath là null', async () => {
    const { employer, candidate, job } = await setup();
    await apply(candidate, job);
    await User.updateOne({ _id: candidate.id }, { deletedAt: new Date(), status: 'locked' });
    const list = await request(app).get(`${API}/jobs/${job.id}/applications`).set(employer.auth);
    expect(list.body.data[0].candidate.avatarPath).toBeNull();
  });
});
