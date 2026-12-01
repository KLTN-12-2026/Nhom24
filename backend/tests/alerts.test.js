import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AlertToken, CompanyFollow, Job, JobAlert, Notification, SavedSearch, User } from '../src/models/index.js';
import { dispatchJob, dispatchPendingJobs, runAlerts, runDailyDigest } from '../src/modules/alerts/dispatcher.js';
import { startScheduler } from '../src/modules/alerts/scheduler.js';
import { mailOutbox } from '../src/providers/mail/index.js';
import { sha256 } from '../src/utils/hash.js';
import { seed } from '../scripts/seed.js';
import {
  API,
  app,
  bearer,
  clearDb,
  createJob,
  createPublishedJob,
  registerAdmin,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  mailOutbox.clear();
});

const companyIdOf = async (employer) => (await request(app).get(`${API}/companies/me`).set(employer.auth)).body.data.id;

/** Đưa tin sang published như khi admin duyệt, nhưng chưa phát thông báo */
const publish = async (job) => {
  await Job.updateOne({ _id: job.id }, { status: 'published', publishedAt: new Date() });
  return job.id;
};

const saveSearch = (candidate, body) => request(app).post(`${API}/candidates/me/saved-searches`).set(candidate.auth).send(body);
const searchBody = (overrides = {}) => ({ name: 'Backend HCM', filters: { q: 'backend', city: 'Hồ Chí Minh' }, ...overrides });
const notificationsOf = (user, type) => Notification.find({ userId: user.id, ...(type && { type }) });
// Thư báo việc mới (loại bỏ thư xác minh email sinh ra lúc đăng ký tài khoản thử)
const alertMails = () => mailOutbox.items.filter((m) => /unsubscribe\?token=/.test(m.text));
const unsubscribeToken = (mail) => mail.text.match(/unsubscribe\?token=([\w-]+)/)[1];

describe('Theo dõi công ty', () => {
  it('theo dõi, gọi lại không lỗi, hiện followedByMe và danh sách công ty đang theo dõi, bỏ theo dõi', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    await createPublishedJob(employer);
    const companyId = await companyIdOf(employer);

    const first = await request(app).post(`${API}/companies/${companyId}/follow`).set(candidate.auth);
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ companyId, following: true });
    expect((await request(app).post(`${API}/companies/${companyId}/follow`).set(candidate.auth)).status).toBe(200);
    expect(await CompanyFollow.countDocuments({ userId: candidate.id })).toBe(1);

    const page = await request(app).get(`${API}/companies/${companyId}`).set(candidate.auth);
    expect(page.body.data.followedByMe).toBe(true);
    expect((await request(app).get(`${API}/companies/${companyId}`)).body.data).not.toHaveProperty('followedByMe');
    const listed = await request(app).get(`${API}/companies`).set(candidate.auth);
    expect(listed.body.data[0]).toMatchObject({ id: companyId, followedByMe: true });

    const mine = await request(app).get(`${API}/candidates/me/followed-companies`).set(candidate.auth);
    expect(mine.body.meta.total).toBe(1);
    expect(mine.body.data[0]).toMatchObject({ id: companyId, followedByMe: true, openJobsCount: 1 });
    expect(mine.body.data[0]).not.toHaveProperty('ownerId');

    const off = await request(app).delete(`${API}/companies/${companyId}/follow`).set(candidate.auth);
    expect(off.body.data).toEqual({ companyId, following: false });
    expect((await request(app).delete(`${API}/companies/${companyId}/follow`).set(candidate.auth)).status).toBe(200);
    expect((await request(app).get(`${API}/candidates/me/followed-companies`).set(candidate.auth)).body.data).toEqual([]);
  });

  it('chỉ ứng viên đăng nhập mới theo dõi; công ty không tồn tại là NOT_FOUND; danh sách của người khác không lộ', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate', 1);
    const other = await registerUser('candidate', 2);
    const companyId = await companyIdOf(employer);

    expect((await request(app).post(`${API}/companies/${companyId}/follow`)).status).toBe(401);
    expect((await request(app).post(`${API}/companies/${companyId}/follow`).set(employer.auth)).status).toBe(403);
    expect((await request(app).post(`${API}/companies/${'a'.repeat(24)}/follow`).set(candidate.auth)).status).toBe(404);
    expect((await request(app).get(`${API}/candidates/me/followed-companies`).set(employer.auth)).status).toBe(403);

    await request(app).post(`${API}/companies/${companyId}/follow`).set(candidate.auth);
    expect((await request(app).get(`${API}/candidates/me/followed-companies`).set(other.auth)).body.data).toEqual([]);
  });

  it('giới hạn 100 công ty mỗi người', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const companyId = await companyIdOf(employer);
    await CompanyFollow.insertMany(
      Array.from({ length: 100 }, (_, i) => ({ userId: candidate.id, companyId: `${i}`.padStart(24, '0') })),
    );
    const res = await request(app).post(`${API}/companies/${companyId}/follow`).set(candidate.auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });
});

describe('Tìm kiếm đã lưu', () => {
  it('tạo, liệt kê (kèm số tin đang khớp), sửa và xóa', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    await createPublishedJob(employer, { title: 'Backend Developer' });
    await createPublishedJob(employer, { title: 'Kế toán', category: 'finance-accounting' });

    const created = await saveSearch(candidate, searchBody());
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      name: 'Backend HCM',
      frequency: 'instant',
      filters: { q: 'backend', city: 'TP. Hồ Chí Minh' }, // thành phố được chuẩn hóa
      openMatchCount: 1,
    });
    expect(created.body.data).not.toHaveProperty('filtersHash');

    const id = created.body.data.id;
    const list = await request(app).get(`${API}/candidates/me/saved-searches`).set(candidate.auth);
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0].id).toBe(id);

    const patched = await request(app)
      .patch(`${API}/candidates/me/saved-searches/${id}`)
      .set(candidate.auth)
      .send({ name: 'Việc kế toán', frequency: 'daily', filters: { category: ['finance-accounting'] } });
    expect(patched.status).toBe(200);
    expect(patched.body.data).toMatchObject({ name: 'Việc kế toán', frequency: 'daily', openMatchCount: 1 });
    expect(patched.body.data.filters).toEqual({ category: ['finance-accounting'] });

    const del = await request(app).delete(`${API}/candidates/me/saved-searches/${id}`).set(candidate.auth);
    expect(del.body.data).toEqual({ id, deleted: true });
    expect(await SavedSearch.countDocuments()).toBe(0);
  });

  it('kiểm tra dữ liệu: bộ lọc rỗng, khóa lạ, giá trị sai, lương ngược, tần suất sai, tên trống', async () => {
    const candidate = await registerUser('candidate');
    const bad = async (body) => (await saveSearch(candidate, body)).status;
    expect(await bad({ name: 'A', filters: {} })).toBe(400);
    expect(await bad({ name: 'A', filters: { q: '   ', category: [] } })).toBe(400);
    expect(await bad({ name: 'A', filters: { sort: 'newest' } })).toBe(400);
    expect(await bad({ name: 'A', filters: { skill: ['react'] } })).toBe(400);
    expect(await bad({ name: 'A', filters: { category: ['khong-co'] } })).toBe(400);
    expect(await bad({ name: 'A', filters: { city: 'Atlantis' } })).toBe(400);
    expect(await bad({ name: 'A', filters: { salaryMin: 30e6, salaryMax: 10e6 } })).toBe(400);
    expect(await bad({ name: 'A', filters: { q: 'x' }, frequency: 'weekly' })).toBe(400);
    expect(await bad({ name: '  ', filters: { q: 'x' } })).toBe(400);
    expect(await bad({ name: 'x'.repeat(81), filters: { q: 'x' } })).toBe(400);
    expect(await SavedSearch.countDocuments()).toBe(0);
  });

  it('tối đa 10 mục và chặn trùng bộ lọc', async () => {
    const candidate = await registerUser('candidate');
    for (let i = 0; i < 10; i += 1) {
      const res = await saveSearch(candidate, { name: `Tìm ${i}`, filters: { q: `tu khoa ${i}` } });
      expect(res.status).toBe(201);
    }
    const eleventh = await saveSearch(candidate, { name: 'Thứ 11', filters: { q: 'khac' } });
    expect(eleventh.status).toBe(409);

    const other = await registerUser('candidate', 2);
    expect((await saveSearch(other, { name: 'A', filters: { q: 'x' } })).status).toBe(201);
    const dup = await saveSearch(other, { name: 'B', filters: { q: 'X' } });
    expect(dup.status).toBe(409);
    // đổi sang bộ lọc trùng khi sửa cũng bị chặn
    const second = await saveSearch(other, { name: 'C', filters: { q: 'y' } });
    const clash = await request(app)
      .patch(`${API}/candidates/me/saved-searches/${second.body.data.id}`)
      .set(other.auth)
      .send({ filters: { q: 'x' } });
    expect(clash.status).toBe(409);
  });

  it('quyền sở hữu: ứng viên khác chỉ nhận NOT_FOUND và không thấy mục của người khác; employer bị chặn', async () => {
    const owner = await registerUser('candidate', 1);
    const stranger = await registerUser('candidate', 2);
    const employer = await registerUser('employer');
    const { body } = await saveSearch(owner, searchBody());
    const id = body.data.id;

    expect((await request(app).get(`${API}/candidates/me/saved-searches`).set(stranger.auth)).body.data).toEqual([]);
    const patch = await request(app).patch(`${API}/candidates/me/saved-searches/${id}`).set(stranger.auth).send({ frequency: 'off' });
    expect(patch.status).toBe(404);
    expect((await request(app).delete(`${API}/candidates/me/saved-searches/${id}`).set(stranger.auth)).status).toBe(404);
    expect((await SavedSearch.findById(id)).frequency).toBe('instant');

    expect((await request(app).get(`${API}/candidates/me/saved-searches`).set(employer.auth)).status).toBe(403);
    expect((await request(app).get(`${API}/candidates/me/saved-searches`)).status).toBe(401);
    expect((await request(app).patch(`${API}/candidates/me/saved-searches/abc`).set(owner.auth).send({ name: 'x' })).status).toBe(400);
  });
});

describe('Bộ phát thông báo', () => {
  async function scene() {
    const employer = await registerUser('employer');
    const follower = await registerUser('candidate', 1);
    const searcher = await registerUser('candidate', 2);
    const bystander = await registerUser('candidate', 3);
    const companyId = await companyIdOf(employer);
    await request(app).post(`${API}/companies/${companyId}/follow`).set(follower.auth);
    await saveSearch(searcher, searchBody({ name: 'Backend ở HCM' }));
    await saveSearch(bystander, { name: 'Kế toán', filters: { category: ['finance-accounting'] } });
    return { employer, follower, searcher, bystander, companyId };
  }

  it('admin duyệt tin: người theo dõi và tìm kiếm khớp nhận thông báo + email, người không khớp thì không', async () => {
    const { employer, follower, searcher, bystander } = await scene();
    const admin = await registerAdmin();
    const job = await createJob(employer);
    await Job.updateOne({ _id: job.id }, { status: 'pending' });

    const res = await request(app).patch(`${API}/admin/jobs/${job.id}/review`).set(admin.auth).send({ decision: 'approve' });
    expect(res.status).toBe(200);

    const followerNotes = await notificationsOf(follower, 'company_new_job');
    expect(followerNotes).toHaveLength(1);
    expect(followerNotes[0]).toMatchObject({ link: `/jobs/${job.id}`, isRead: false });
    const searcherNotes = await notificationsOf(searcher, 'job_alert');
    expect(searcherNotes).toHaveLength(1);
    expect(searcherNotes[0].title).toContain('Backend ở HCM');
    expect(await Notification.countDocuments({ userId: bystander.id, type: { $in: ['job_alert', 'company_new_job'] } })).toBe(0);

    expect(alertMails().map((m) => m.to).sort()).toEqual([follower.email, searcher.email].sort());
    const mail = alertMails().find((m) => m.to === searcher.email);
    expect(mail.subject).toContain('Backend ở HCM');
    expect(mail.text).toContain('Chào candidate 2');
    expect(mail.text).toContain(`/jobs/${job.id}`);
    expect(mail.text).not.toContain(follower.email);
    expect((await Job.findById(job.id)).alertsDispatchedAt).toBeTruthy();
  });

  it('không gửi trùng: chạy lại, quét lại, hai lần song song đều chỉ báo một lần cho mỗi người', async () => {
    const { employer, follower } = await scene();
    const job = await createJob(employer);
    const id = await publish(job);

    await Promise.all([dispatchJob(id), dispatchJob(id), dispatchJob(id)]);
    await dispatchJob(id);
    await dispatchPendingJobs();
    await runAlerts();

    expect(await JobAlert.countDocuments({ jobId: id })).toBe(2); // follower + searcher
    expect(await Notification.countDocuments({ type: { $in: ['job_alert', 'company_new_job'] } })).toBe(2);
    expect(alertMails()).toHaveLength(2);
    expect(await notificationsOf(follower)).toHaveLength(1);
  });

  it('một tin vừa khớp tìm kiếm vừa thuộc công ty đang theo dõi vẫn chỉ báo một lần cho người đó', async () => {
    const { employer, follower } = await scene();
    await saveSearch(follower, { name: 'Backend', filters: { q: 'backend' } });
    const id = await publish(await createJob(employer));
    await dispatchJob(id);

    const rows = await JobAlert.find({ userId: follower.id });
    expect(rows).toHaveLength(1);
    expect(rows[0].matches.map((m) => m.type).sort()).toEqual(['company', 'search']);
    expect(await notificationsOf(follower)).toHaveLength(1);
    expect(alertMails().filter((m) => m.to === follower.email)).toHaveLength(1);
  });

  it('chỉ báo khi tin published và còn hạn; tin nháp, đã báo, quá hạn thì bỏ qua', async () => {
    const { employer } = await scene();
    const draft = await createJob(employer);
    expect((await dispatchJob(draft.id)).skipped).toBe(true);

    const expired = await createJob(employer);
    await Job.updateOne({ _id: expired.id }, { status: 'published', publishedAt: new Date(), deadline: new Date(Date.now() - 1000) });
    expect((await dispatchJob(expired.id)).skipped).toBe(true);
    expect(await JobAlert.countDocuments()).toBe(0);

    // tin đăng đã lâu (ngoài ALERTS_LOOKBACK_HOURS) không bị quét báo hàng loạt
    const old = await createJob(employer);
    await Job.updateOne({ _id: old.id }, { status: 'published', publishedAt: new Date(Date.now() - 10 * 24 * 3600 * 1000) });
    expect((await dispatchPendingJobs()).jobs).toBe(0);
  });

  it('tần suất: off bị bỏ qua; daily chờ thư tổng hợp và thư tổng hợp chỉ gửi một lần', async () => {
    const employer = await registerUser('employer');
    const daily = await registerUser('candidate', 1);
    const off = await registerUser('candidate', 2);
    await saveSearch(daily, searchBody({ frequency: 'daily' }));
    await saveSearch(off, searchBody({ frequency: 'off' }));

    const id = await publish(await createJob(employer));
    const stats = await dispatchJob(id);
    expect(stats).toMatchObject({ created: 1, instant: 0, queued: 1 });
    expect(alertMails()).toHaveLength(0);
    expect(await Notification.countDocuments()).toBe(0);
    expect(await JobAlert.findOne({ userId: daily.id })).toMatchObject({ mode: 'daily', status: 'pending' });

    const digest = await runDailyDigest();
    expect(digest).toMatchObject({ users: 1, alerts: 1, notifications: 1, emails: 1 });
    expect(alertMails()[0].to).toBe(daily.email);
    expect(alertMails()[0].subject).toContain('1 việc làm mới');
    expect(await JobAlert.findOne({ userId: daily.id })).toMatchObject({ status: 'sent' });

    expect(await runDailyDigest()).toMatchObject({ users: 0, emails: 0 });
    expect(alertMails()).toHaveLength(1);
  });

  it('thư tổng hợp bỏ tin đã đóng và gom nhiều tin vào một thư', async () => {
    const employer = await registerUser('employer');
    const daily = await registerUser('candidate');
    await saveSearch(daily, { name: 'Mọi tin HCM', filters: { city: 'Hồ Chí Minh' }, frequency: 'daily' });
    const a = await publish(await createJob(employer, { title: 'Backend A' }));
    const b = await publish(await createJob(employer, { title: 'Backend B' }));
    const closed = await publish(await createJob(employer, { title: 'Backend C' }));
    for (const id of [a, b, closed]) await dispatchJob(id);
    await Job.updateOne({ _id: closed }, { status: 'closed' });

    const digest = await runDailyDigest();
    expect(digest).toMatchObject({ users: 1, emails: 1 });
    expect(alertMails()[0].text).toContain('Backend A');
    expect(alertMails()[0].text).toContain('Backend B');
    expect(alertMails()[0].text).not.toContain('Backend C');
  });

  it('tôn trọng cài đặt tài khoản: tắt email, tắt thông báo trong ứng dụng, tắt từng loại', async () => {
    const { employer, follower, searcher } = await scene();
    const patch = (user, body) => request(app).patch(`${API}/notifications/settings`).set(user.auth).send(body);
    expect((await patch(follower, { email: false })).body.data).toEqual({ inApp: true, email: false, newJobs: true, followedCompanies: true });
    await patch(searcher, { inApp: false });
    const third = await registerUser('candidate', 4);
    await saveSearch(third, searchBody({ name: 'Tắt loại' }));
    await patch(third, { newJobs: false });

    await dispatchJob(await publish(await createJob(employer)));

    expect(await notificationsOf(follower)).toHaveLength(1);
    expect(alertMails().some((m) => m.to === follower.email)).toBe(false);
    expect(await notificationsOf(searcher)).toHaveLength(0);
    expect(alertMails().some((m) => m.to === searcher.email)).toBe(true);
    expect(await JobAlert.countDocuments({ userId: third.id })).toBe(0);
    expect(alertMails().some((m) => m.to === third.email)).toBe(false);
  });

  it('tài khoản bị khóa không nhận thông báo; vượt hạn mức email tức thời thì chuyển vào thư tổng hợp', async () => {
    const employer = await registerUser('employer');
    const locked = await registerUser('candidate', 1);
    const busy = await registerUser('candidate', 2);
    await saveSearch(locked, searchBody());
    await saveSearch(busy, searchBody());
    await User.updateOne({ _id: locked.id }, { status: 'locked' });
    await JobAlert.insertMany(
      Array.from({ length: 10 }, () => ({
        userId: busy.id,
        jobId: String(Math.random()).slice(2, 26).padEnd(24, '0'),
        mode: 'instant',
        status: 'sent',
        matches: [{ type: 'search', refId: busy.id, name: 'x' }],
        emailedAt: new Date(),
      })),
    );

    const id = await publish(await createJob(employer));
    const stats = await dispatchJob(id);
    expect(stats).toMatchObject({ created: 1, instant: 0, queued: 1 });
    expect(alertMails()).toHaveLength(0);
    expect(await JobAlert.findOne({ userId: busy.id, jobId: id })).toMatchObject({ mode: 'daily', status: 'pending' });
    expect(await JobAlert.countDocuments({ userId: locked.id })).toBe(0);
  });

  it('GET /jobs có matchedSavedSearch cho tin đã báo vì tìm kiếm đã lưu (không phải vì theo dõi công ty)', async () => {
    const { employer, follower, searcher } = await scene();
    const job = await createPublishedJob(employer);
    await Job.updateOne({ _id: job.id }, { publishedAt: new Date() });
    await dispatchJob(job.id);

    const flag = async (user) => (await request(app).get(`${API}/jobs`).set(user.auth)).body.data[0].matchedSavedSearch;
    expect(await flag(searcher)).toBe(true);
    expect(await flag(follower)).toBe(false);
    const anonymous = (await request(app).get(`${API}/jobs`)).body.data[0];
    expect(anonymous).not.toHaveProperty('matchedSavedSearch');
  });

  it('runAlerts quét tin mới rồi gửi thư tổng hợp, chạy lại không gửi thêm', async () => {
    const { employer } = await scene();
    const daily = await registerUser('candidate', 9);
    await saveSearch(daily, searchBody({ frequency: 'daily' }));
    await publish(await createJob(employer));

    const first = await runAlerts();
    expect(first.dispatch).toMatchObject({ jobs: 1, created: 3, instant: 2, queued: 1 });
    expect(first.digest).toMatchObject({ users: 1, emails: 1 });
    const mails = alertMails().length;
    const second = await runAlerts();
    expect(second.dispatch.jobs).toBe(0);
    expect(second.digest.users).toBe(0);
    expect(alertMails()).toHaveLength(mails);
  });

  it('lịch chạy tắt theo mặc định (ENABLE_SCHEDULER=false)', () => {
    expect(startScheduler()).toBeNull();
  });
});

describe('Hủy đăng ký bằng token trong email', () => {
  async function receive() {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const companyId = await companyIdOf(employer);
    await request(app).post(`${API}/companies/${companyId}/follow`).set(candidate.auth);
    const search = (await saveSearch(candidate, searchBody())).body.data;
    await dispatchJob(await publish(await createJob(employer)));
    const mail = alertMails().find((m) => m.to === candidate.email);
    const links = [...mail.text.matchAll(/unsubscribe\?token=([\w-]+)/g)].map((m) => m[1]);
    return { employer, candidate, companyId, search, mail, links };
  }
  const unsubscribe = (token) => request(app).post(`${API}/alerts/unsubscribe`).send({ token });

  it('thư có hai liên kết hủy (riêng và toàn bộ); chỉ lưu băm của token', async () => {
    const { links, mail } = await receive();
    expect(links).toHaveLength(2);
    expect(mail.text).not.toMatch(/@/); // không đưa địa chỉ email vào nội dung
    for (const token of links) {
      expect(await AlertToken.exists({ tokenHash: sha256(token) })).toBeTruthy();
      expect(await AlertToken.exists({ tokenHash: token })).toBeNull();
    }
  });

  it('hủy tìm kiếm không cần đăng nhập: đặt tần suất off, dùng lại token vẫn thành công, không lộ email', async () => {
    const { links, search, candidate } = await receive();
    const res = await unsubscribe(links[0]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ scope: 'search', name: search.name, applied: true });
    expect(JSON.stringify(res.body)).not.toContain(candidate.email);
    expect((await SavedSearch.findById(search.id)).frequency).toBe('off');
    expect((await unsubscribe(links[0])).status).toBe(200);
  });

  it('thư của công ty đang theo dõi: token bỏ theo dõi đúng công ty đó', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const companyId = await companyIdOf(employer);
    await request(app).post(`${API}/companies/${companyId}/follow`).set(candidate.auth);
    await dispatchJob(await publish(await createJob(employer)));
    const token = unsubscribeToken(alertMails()[0]);

    const res = await unsubscribe(token);
    expect(res.body.data).toMatchObject({ scope: 'company', applied: true });
    expect(await CompanyFollow.countDocuments({ userId: candidate.id })).toBe(0);
  });

  it('token "toàn bộ" tắt email thông báo nhưng giữ thông báo trong ứng dụng', async () => {
    const { links, candidate, employer } = await receive();
    const res = await unsubscribe(links[1]);
    expect(res.body.data.scope).toBe('all');
    const settings = await request(app).get(`${API}/notifications/settings`).set(candidate.auth);
    expect(settings.body.data).toEqual({ inApp: true, email: false, newJobs: true, followedCompanies: true });

    mailOutbox.clear();
    await dispatchJob(await publish(await createJob(employer, { title: 'Backend khác' })));
    expect(alertMails()).toHaveLength(0);
    expect(await Notification.countDocuments({ userId: candidate.id, title: /./ })).toBe(2);
  });

  it('token chỉ tác động tới dữ liệu của chủ token', async () => {
    const { links, search } = await receive();
    const other = await registerUser('candidate', 2);
    const mine = (await saveSearch(other, { name: 'Của tôi', filters: { q: 'abc' } })).body.data;
    await unsubscribe(links[0]);
    expect((await SavedSearch.findById(mine.id)).frequency).toBe('instant');
    expect((await SavedSearch.findById(search.id)).frequency).toBe('off');
  });

  it('token sai, thiếu hoặc hết hạn bị từ chối', async () => {
    const { links } = await receive();
    const bad = await unsubscribe('x'.repeat(43));
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('TOKEN_INVALID');
    expect((await request(app).post(`${API}/alerts/unsubscribe`).send({})).status).toBe(400);
    expect((await unsubscribe('ngan')).status).toBe(400);

    await AlertToken.updateOne({ tokenHash: sha256(links[0]) }, { expiresAt: new Date(Date.now() - 1000) });
    const expired = await unsubscribe(links[0]);
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
  });
});

describe('Cài đặt thông báo', () => {
  it('mặc định bật hết; sửa từng phần; kiểm tra dữ liệu; tài khoản cũ không có trường vẫn được coi là bật', async () => {
    const candidate = await registerUser('candidate');
    const get = () => request(app).get(`${API}/notifications/settings`).set(candidate.auth);
    expect((await get()).body.data).toEqual({ inApp: true, email: true, newJobs: true, followedCompanies: true });

    const res = await request(app).patch(`${API}/notifications/settings`).set(candidate.auth).send({ newJobs: false });
    expect(res.body.data).toEqual({ inApp: true, email: true, newJobs: false, followedCompanies: true });
    expect((await get()).body.data.newJobs).toBe(false);

    const patch = (body) => request(app).patch(`${API}/notifications/settings`).set(candidate.auth).send(body);
    expect((await patch({})).status).toBe(400);
    expect((await patch({ email: 'no' })).status).toBe(400);
    expect((await patch({ role: 'admin' })).status).toBe(400);
    expect((await request(app).get(`${API}/notifications/settings`)).status).toBe(401);

    await User.collection.updateOne({ _id: (await User.findOne({ email: candidate.email }))._id }, { $unset: { notificationSettings: '' } });
    expect((await get()).body.data).toEqual({ inApp: true, email: true, newJobs: true, followedCompanies: true });
  });

  it('cài đặt của mỗi người tách biệt', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    await request(app).patch(`${API}/notifications/settings`).set(a.auth).send({ email: false });
    expect((await request(app).get(`${API}/notifications/settings`).set(b.auth)).body.data.email).toBe(true);
  });
});

describe('Dữ liệu mẫu', () => {
  it('seed thêm theo dõi và tìm kiếm đã lưu cho candidate1..3, chạy lại không trùng, --reset và --full chạy được', async () => {
    const first = await seed();
    expect(first.engagement.follows).toBeGreaterThanOrEqual(3);
    expect(first.engagement.searches).toBeGreaterThanOrEqual(5);
    const counts = async () => [await CompanyFollow.countDocuments(), await SavedSearch.countDocuments()];
    const before = await counts();

    const again = await seed();
    expect(again.engagement).toEqual({ follows: 0, searches: 0 });
    expect(await counts()).toEqual(before);

    const reset = await seed({ reset: true });
    expect(reset.engagement.searches).toBe(first.engagement.searches);
    expect(await counts()).toEqual(before);
    expect((await seed({ full: true })).engagement).toEqual({ follows: 0, searches: 0 });

    const login = await request(app).post(`${API}/auth/login`).send({ email: 'candidate1@demo.com', password: 'Candidate@123' });
    expect(login.status).toBe(200);
    const list = await request(app).get(`${API}/candidates/me/saved-searches`).set(bearer(login.body.data.accessToken));
    expect(list.body.data).toHaveLength(2);
  });
});
