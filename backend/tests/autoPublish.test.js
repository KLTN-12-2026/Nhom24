import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { Company, Job, JobReport, ModerationEvent, Notification, User } from '../src/models/index.js';
import {
  API,
  DAY_MS,
  app,
  clearDb,
  createJob,
  jobBody,
  registerAdmin,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

// v1.27 (mục 7.11): tự đăng tin cho công ty đã xác minh, bộ kiểm tra, hậu kiểm, thao tác admin và thông báo.

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const verify = (employer) => Company.updateOne({ ownerId: employer.id }, { verificationStatus: 'verified' });
const verifiedEmployer = async (n = 1) => {
  const employer = await registerUser('employer', n);
  await verify(employer);
  return employer;
};

// Mỗi tin có từ ngữ riêng để bộ kiểm tra trùng nội dung không can thiệp vào các kịch bản khác
const words = (n) => Array.from({ length: 24 }, (_, i) => `mo${n}ta${i}`).join(' ');
const body = (n, extra = {}) =>
  jobBody({
    title: `Vị trí tuyển dụng riêng số ${n}`,
    description: `Mô tả công việc riêng ${words(n)}`,
    requirements: `Yêu cầu riêng ${words(n + 1000)}`,
    ...extra,
  });
const flaggedBody = (n, extra = {}) => body(n, { description: `Liên hệ 0912345678 để nhận việc ${words(n)}`, ...extra });

const draft = async (employer, n, extra) => {
  const res = await request(app).post(`${API}/jobs`).set(employer.auth).send(body(n, extra));
  expect(res.status).toBe(201);
  return res.body.data;
};
const draftFlagged = async (employer, n) => {
  const res = await request(app).post(`${API}/jobs`).set(employer.auth).send(flaggedBody(n));
  expect(res.status).toBe(201);
  return res.body.data;
};
const patchStatus = (employer, id, status) => request(app).patch(`${API}/jobs/${id}/status`).set(employer.auth).send({ status });
const submit = (employer, id) => patchStatus(employer, id, 'pending');
const edit = (employer, id, fields) => request(app).put(`${API}/jobs/${id}`).set(employer.auth).send(fields);
const review = (admin, id, decision, reviewNote) =>
  request(app).patch(`${API}/admin/jobs/${id}/review`).set(admin.auth).send({ decision, reviewNote });
const report = (user, id) => request(app).post(`${API}/jobs/${id}/report`).set(user.auth).send({ reason: 'scam' });
const notes = (user, filter = {}) => Notification.find({ userId: user.id, ...filter });
const events = (jobId, action) => ModerationEvent.find({ jobId, ...(action && { action }) });
const dbJob = (id) => Job.findById(id);
const settings = (admin, patch) => request(app).patch(`${API}/admin/moderation/settings`).set(admin.auth).send(patch);

describe('điều kiện tự đăng', () => {
  it('công ty đã verified, tin sạch: đăng ngay, ghi nguồn tự đăng, nhật ký và thông báo cho chủ tin', async () => {
    const employer = await verifiedEmployer();
    const job = await draft(employer, 1);
    const res = await submit(employer, job.id);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'published', reviewInfo: null });
    expect(res.body.data.publishedAt).toBeTruthy();
    const stored = await dbJob(job.id);
    expect(stored).toMatchObject({ status: 'published', publishSource: 'auto', autoFlags: [] });
    expect(stored.reviewedHash).toBeTruthy();
    expect(stored.pendingReason).toBeUndefined();

    expect(await events(job.id, 'auto_published')).toHaveLength(1);
    const mine = await notes(employer, { type: 'job_approved' });
    expect(mine).toHaveLength(1);
    expect(mine[0].title).toBe('Tin tuyển dụng đã được đăng');
    expect((await request(app).get(`${API}/jobs`)).body.data.map((j) => j.id)).toContain(job.id);
  });

  it('công ty chưa verified vẫn chờ duyệt, không thông báo thêm, và giữ giới hạn 3 tin mỗi ngày', async () => {
    const employer = await registerUser('employer');
    const ids = [];
    for (let i = 0; i < 4; i += 1) ids.push((await draft(employer, i)).id);
    const first = await submit(employer, ids[0]);

    expect(first.body.data).toMatchObject({ status: 'pending', reviewInfo: { code: 'unverified_company' } });
    expect(await dbJob(ids[0])).toMatchObject({ status: 'pending', pendingReason: 'unverified_company' });
    expect(await notes(employer, { type: { $in: ['job_approved', 'system'] }, title: /duyệt|đăng/ })).toHaveLength(0);

    for (const id of ids.slice(1, 3)) expect((await submit(employer, id)).status).toBe(200);
    const blocked = await submit(employer, ids[3]);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('có dấu hiệu tự động: chờ duyệt, chủ tin chỉ nghe lý do chung chung, admin thấy dấu hiệu', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const job = await draftFlagged(employer, 1);
    const res = await submit(employer, job.id);

    expect(res.body.data.status).toBe('pending');
    expect(res.body.data.reviewInfo.code).toBe('under_review');
    expect(res.body.data.reviewInfo.message).not.toMatch(/điện thoại|dấu hiệu|từ khóa|ngưỡng|tự động/i);
    for (const hidden of ['autoFlags', 'pendingReason', 'publishSource', 'autoCheckedAt', 'reviewedHash']) {
      expect(res.body.data).not.toHaveProperty(hidden);
    }
    const mine = await notes(employer, { type: 'system' });
    expect(mine).toHaveLength(1);
    expect(mine[0].message).not.toMatch(/điện thoại|dấu hiệu|từ khóa|ngưỡng|tự động/i);
    expect(await notes(employer, { type: 'job_approved' })).toHaveLength(0);

    const list = await request(app).get(`${API}/admin/jobs?status=pending`).set(admin.auth);
    expect(list.body.data[0].moderation).toMatchObject({ pendingReason: 'content_flags', flags: ['phone'], source: null });
  });

  it('công ty bị đặt cờ "luôn duyệt tay" thì chờ duyệt dù tin sạch; bỏ cờ thì lại tự đăng', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const company = await Company.findOne({ ownerId: employer.id });

    const flag = await request(app).patch(`${API}/admin/companies/${company.id}/trust`).set(admin.auth).send({ alwaysManualReview: true, note: 'Nghi vấn' });
    expect(flag.status).toBe(200);
    expect(flag.body.data).toMatchObject({ alwaysManualReview: true, manualReviewNote: 'Nghi vấn' });

    const first = await draft(employer, 1);
    expect((await submit(employer, first.id)).body.data.status).toBe('pending');
    expect((await dbJob(first.id)).pendingReason).toBe('company_flagged');

    await request(app).patch(`${API}/admin/companies/${company.id}/trust`).set(admin.auth).send({ alwaysManualReview: false });
    const second = await draft(employer, 2);
    expect((await submit(employer, second.id)).body.data.status).toBe('published');
    expect((await ModerationEvent.find({ companyId: company._id, action: { $in: ['company_flagged', 'company_unflagged'] } })).map((e) => e.action).sort()).toEqual([
      'company_flagged',
      'company_unflagged',
    ]);
  });

  it('cờ công ty không lộ cho chủ công ty, chỉ admin đặt được', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const company = await Company.findOne({ ownerId: employer.id });
    await request(app).patch(`${API}/admin/companies/${company.id}/trust`).set(admin.auth).send({ alwaysManualReview: true });

    const mine = await request(app).get(`${API}/companies/me`).set(employer.auth);
    expect(JSON.stringify(mine.body)).not.toMatch(/alwaysManualReview|manualReview/);
    expect(JSON.stringify((await request(app).get(`${API}/companies/${company.id}`)).body)).not.toMatch(/alwaysManualReview|manualReview/);
    const own = await request(app).patch(`${API}/admin/companies/${company.id}/trust`).set(employer.auth).send({ alwaysManualReview: false });
    expect(own.status).toBe(403);

    const adminList = await request(app).get(`${API}/admin/companies?status=verified`).set(admin.auth);
    expect(adminList.body.data[0]).toMatchObject({ alwaysManualReview: true });
  });

  it('vi phạm trong 30 ngày quá ngưỡng thì chờ duyệt; một lần vẫn được; quá 30 ngày thì không tính; ngưỡng chỉnh được', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();

    // hai tin có dấu hiệu bị admin từ chối: hai vi phạm, ngưỡng mặc định cho phép một
    const bad = [await draftFlagged(employer, 1), await draftFlagged(employer, 2)];
    for (const job of bad) await submit(employer, job.id);
    await review(admin, bad[0].id, 'reject', 'Có số điện thoại');
    const third = await draft(employer, 3);
    expect((await submit(employer, third.id)).body.data.status).toBe('published'); // mới một vi phạm

    await review(admin, bad[1].id, 'reject', 'Có số điện thoại');
    const fourth = await draft(employer, 4);
    expect((await submit(employer, fourth.id)).body.data.status).toBe('pending');
    expect((await dbJob(fourth.id)).pendingReason).toBe('recent_violations');

    // admin nâng ngưỡng: tin sau đó lại tự đăng
    expect((await settings(admin, { maxViolations: 5 })).status).toBe(200);
    const fifth = await draft(employer, 5);
    expect((await submit(employer, fifth.id)).body.data.status).toBe('published');
    await settings(admin, { reset: true });

    // vi phạm cũ hơn cửa sổ thì không tính
    await ModerationEvent.collection.updateMany({ action: 'rejected' }, { $set: { createdAt: new Date(Date.now() - 31 * DAY_MS) } });
    const sixth = await draft(employer, 6);
    expect((await submit(employer, sixth.id)).body.data.status).toBe('published');
  });

  it('công tắc admin: tắt thì mọi tin chờ duyệt (không đụng tin đang đăng), bật lại thì tự đăng', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const live = await draft(employer, 1);
    expect((await submit(employer, live.id)).body.data.status).toBe('published');

    const off = await settings(admin, { enabled: false });
    expect(off.status).toBe(200);
    expect(off.body.data).toMatchObject({ enabled: false, overridden: ['enabled'] });
    expect((await request(app).get(`${API}/admin/moderation/settings`).set(admin.auth)).body.data.enabled).toBe(false);

    const next = await draft(employer, 2);
    expect((await submit(employer, next.id)).body.data.status).toBe('pending');
    expect((await dbJob(next.id)).pendingReason).toBe('auto_publish_off');
    expect((await dbJob(live.id)).status).toBe('published');

    const on = await settings(admin, { enabled: true });
    expect(on.body.data.enabled).toBe(true);
    const again = await draft(employer, 3);
    expect((await submit(employer, again.id)).body.data.status).toBe('published');
  });

  it('cài đặt: mặc định lấy từ biến môi trường, kiểm tra giá trị, về mặc định, chỉ admin', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const view = await request(app).get(`${API}/admin/moderation/settings`).set(admin.auth);
    expect(view.body.data).toMatchObject({
      enabled: env.AUTO_PUBLISH_VERIFIED,
      maxViolations: env.AUTO_PUBLISH_MAX_VIOLATIONS,
      violationDays: env.AUTO_PUBLISH_VIOLATION_DAYS,
      reportThreshold: env.AUTO_PUBLISH_REPORT_THRESHOLD,
      similarity: env.AUTO_PUBLISH_SIMILARITY,
      overridden: [],
    });

    for (const bad of [{}, { maxViolations: -1 }, { reportThreshold: 0 }, { violationDays: 400 }, { similarity: 0.1 }, { enabled: 'yes' }, { maxViolations: 1.5 }]) {
      expect((await settings(admin, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const saved = await settings(admin, { reportThreshold: 2, similarity: 0.9 });
    expect(saved.body.data).toMatchObject({ reportThreshold: 2, similarity: 0.9, maxViolations: env.AUTO_PUBLISH_MAX_VIOLATIONS });
    expect(saved.body.data.overridden.sort()).toEqual(['reportThreshold', 'similarity']);
    const reset = await settings(admin, { reset: true });
    expect(reset.body.data).toMatchObject({ reportThreshold: env.AUTO_PUBLISH_REPORT_THRESHOLD, overridden: [] });
    expect(await ModerationEvent.countDocuments({ action: 'settings_changed' })).toBe(2);

    expect((await request(app).get(`${API}/admin/moderation/settings`).set(employer.auth)).status).toBe(403);
    expect((await request(app).patch(`${API}/admin/moderation/settings`).set(employer.auth).send({ enabled: false })).status).toBe(403);
  });

  it('AUTO_APPROVE_JOBS=true giữ nghĩa cũ nhưng không vượt được cờ "luôn duyệt tay"', async () => {
    env.AUTO_APPROVE_JOBS = true;
    try {
      const employer = await verifiedEmployer();
      const job = await draftFlagged(employer, 1);
      expect((await submit(employer, job.id)).body.data.status).toBe('published'); // chế độ demo: bỏ qua bộ kiểm tra

      await Company.updateOne({ ownerId: employer.id }, { alwaysManualReview: true });
      const next = await draft(employer, 2);
      expect((await submit(employer, next.id)).body.data.status).toBe('pending');
    } finally {
      env.AUTO_APPROVE_JOBS = false;
    }
  });

  it('tin gần trùng tin khác trong 7 ngày bị chờ duyệt, kể cả khi đổi vài dấu câu', async () => {
    const first = await verifiedEmployer(1);
    const second = await verifiedEmployer(2);
    const original = await draft(first, 1);
    expect((await submit(first, original.id)).body.data.status).toBe('published');

    const copy = await request(app)
      .post(`${API}/jobs`)
      .set(second.auth)
      .send(body(1, { title: original.title.toUpperCase().replace('RIÊNG', 'RIÊNG,'), description: `${original.description}.` }));
    const res = await submit(second, copy.body.data.id);
    expect(res.body.data.status).toBe('pending');
    expect((await dbJob(copy.body.data.id)).autoFlags).toContain('duplicate');

    // cùng nội dung nhưng bản gốc đã quá 7 ngày (và bản sao đã bị xóa) thì không còn là trùng
    await Job.deleteOne({ _id: copy.body.data.id });
    await Job.collection.updateOne({ _id: (await dbJob(original.id))._id }, { $set: { createdAt: new Date(Date.now() - 8 * DAY_MS) } });
    const later = await request(app).post(`${API}/jobs`).set(second.auth).send(body(1));
    expect((await submit(second, later.body.data.id)).body.data.status).toBe('published');
  });
});

describe('sửa tin đã đăng', () => {
  const publishedJob = async (employer, n = 1) => {
    const job = await draft(employer, n);
    expect((await submit(employer, job.id)).body.data.status).toBe('published');
    return job;
  };

  it('công ty verified: sửa sạch thì giữ published; sửa thành có dấu hiệu thì về chờ duyệt, có nhật ký và thông báo', async () => {
    const employer = await verifiedEmployer();
    const job = await publishedJob(employer);
    const before = (await dbJob(job.id)).reviewedHash;

    const clean = await edit(employer, job.id, { title: 'Tiêu đề mới sạch sẽ hơn', description: `Nội dung mới ${words(77)}` });
    expect(clean.body.data.status).toBe('published');
    expect((await dbJob(job.id)).reviewedHash).not.toBe(before);
    expect(await events(job.id, 'edited')).toHaveLength(1);

    const dirty = await edit(employer, job.id, { description: `Liên hệ 0912345678 ngay ${words(78)}` });
    expect(dirty.status).toBe(200);
    expect(dirty.body.data.status).toBe('pending');
    expect(dirty.body.data.reviewInfo.code).toBe('under_review');
    expect(await dbJob(job.id)).toMatchObject({ status: 'pending', pendingReason: 'content_flags' });
    expect(await events(job.id, 'edit_to_review')).toHaveLength(1);
    const [event] = await events(job.id, 'edit_to_review');
    expect(event.fields).toContain('description');
    expect(JSON.stringify(event.toObject())).not.toContain('0912345678'); // nhật ký không lưu nội dung
    const mine = await notes(employer, { type: 'system' });
    expect(mine).toHaveLength(1);
    expect(mine[0].message).not.toMatch(/điện thoại|dấu hiệu|từ khóa/i);
    expect((await request(app).get(`${API}/jobs/${job.id}`)).status).toBe(404); // tạm ẩn với công chúng
  });

  it('trường quan trọng: lương, địa điểm, tiêu đề; trường khác (hạn nộp, số lượng) không kích hoạt kiểm tra', async () => {
    const employer = await verifiedEmployer();
    const job = await publishedJob(employer);

    expect((await edit(employer, job.id, { vacancies: 5, deadline: new Date(Date.now() + 40 * DAY_MS).toISOString() })).body.data.status).toBe('published');
    expect(await events(job.id, 'edited')).toHaveLength(0);
    // gửi lại nguyên nội dung cũ không tính là sửa
    expect((await edit(employer, job.id, { title: job.title, description: job.description })).body.data.status).toBe('published');
    expect(await events(job.id, 'edited')).toHaveLength(0);

    const salary = await edit(employer, job.id, { salary: { min: 80000000, max: 120000000, currency: 'VND', negotiable: false } });
    expect(salary.body.data.status).toBe('pending');
    expect((await dbJob(job.id)).autoFlags).toContain('salary_anomaly');

    const other = await publishedJob(employer, 2);
    const city = await edit(employer, other.id, { city: 'Hà Nội' });
    expect(city.body.data.status).toBe('published');
    expect((await events(other.id, 'edited'))[0].fields).toEqual(['city']);
  });

  it('công ty chưa verified sửa trường quan trọng thì về chờ duyệt, sửa trường khác thì không', async () => {
    const employer = await registerUser('employer');
    const admin = await registerAdmin();
    const job = await draft(employer, 1);
    await submit(employer, job.id);
    await review(admin, job.id, 'approve');
    expect((await dbJob(job.id)).status).toBe('published');

    expect((await edit(employer, job.id, { vacancies: 3 })).body.data.status).toBe('published');
    const res = await edit(employer, job.id, { title: 'Tiêu đề được đổi sang cái khác' });
    expect(res.body.data).toMatchObject({ status: 'pending', reviewInfo: { code: 'unverified_company' } });
    expect(await dbJob(job.id)).toMatchObject({ pendingReason: 'unverified_company' });
  });

  it('công ty bị đặt cờ hoặc công tắc tắt: sửa trường quan trọng cũng về chờ duyệt', async () => {
    const employer = await verifiedEmployer();
    const job = await publishedJob(employer);
    await Company.updateOne({ ownerId: employer.id }, { alwaysManualReview: true });
    const res = await edit(employer, job.id, { title: 'Một tiêu đề hoàn toàn mới' });
    expect(res.body.data.status).toBe('pending');
    expect((await dbJob(job.id)).pendingReason).toBe('company_flagged');
  });

  it('tin đang chờ duyệt được sửa: giữ chờ duyệt, làm mới dấu hiệu cho admin', async () => {
    const employer = await verifiedEmployer();
    const job = await draftFlagged(employer, 1);
    await submit(employer, job.id);
    expect((await dbJob(job.id)).autoFlags).toEqual(['phone']);

    const res = await edit(employer, job.id, { description: `Đã bỏ số điện thoại ${words(90)}` });
    expect(res.body.data.status).toBe('pending');
    const stored = await dbJob(job.id);
    expect(stored.autoFlags).toEqual([]);
    expect(stored.status).toBe('pending');
  });

  it('không lách bằng cách đóng tin, sửa rồi mở lại: nội dung quan trọng đổi thì mở lại phải qua kiểm tra', async () => {
    const employer = await verifiedEmployer();
    const job = await publishedJob(employer);

    expect((await patchStatus(employer, job.id, 'closed')).body.data.status).toBe('closed');
    expect((await patchStatus(employer, job.id, 'published')).body.data.status).toBe('published'); // chưa đổi gì: mở lại bình thường

    await patchStatus(employer, job.id, 'closed');
    const sneaky = await edit(employer, job.id, { requirements: 'Đặt cọc 500k, liên hệ 0912 345 678 để nhận việc' });
    expect(sneaky.body.data.status).toBe('closed'); // sửa tin đóng không đổi trạng thái
    const reopen = await patchStatus(employer, job.id, 'published');
    expect(reopen.status).toBe(200);
    expect(reopen.body.data.status).toBe('pending');
    expect((await dbJob(job.id)).autoFlags).toEqual(expect.arrayContaining(['phone', 'scam_keyword']));
    expect((await request(app).get(`${API}/jobs/${job.id}`)).status).toBe(404);
  });
});

describe('hậu kiểm bằng báo cáo', () => {
  const reporters = (count, from = 1) => Promise.all(Array.from({ length: count }, (_, i) => registerUser('candidate', from + i)));

  it('đủ 3 người dùng khác nhau báo cáo thì tin về chờ duyệt, báo admin và chủ tin; chưa đủ thì không', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const [a, b, c] = await reporters(3);
    const job = await draft(employer, 1);
    await submit(employer, job.id);

    expect((await report(a, job.id)).status).toBe(201);
    expect((await report(a, job.id)).status).toBe(409); // cùng một người không tính hai lần
    expect((await report(b, job.id)).status).toBe(201);
    expect((await dbJob(job.id)).status).toBe('published');
    expect(await notes(admin, { type: 'system' })).toHaveLength(0);

    expect((await report(c, job.id)).status).toBe(201);
    expect(await dbJob(job.id)).toMatchObject({ status: 'pending', pendingReason: 'reported' });
    expect((await events(job.id, 'reported_to_review'))[0]).toMatchObject({ actorRole: 'system', reason: 'reported' });

    const adminNotes = await notes(admin, { type: 'system' });
    expect(adminNotes).toHaveLength(1);
    expect(adminNotes[0].link).toBe('/admin/jobs?reason=reported');
    const ownerNotes = await notes(employer, { type: 'system' });
    expect(ownerNotes).toHaveLength(1);
    expect(ownerNotes[0].message).not.toMatch(/báo cáo|người dùng/i);

    const list = await request(app).get(`${API}/admin/jobs?status=pending&reason=reported`).set(admin.auth);
    expect(list.body.data.map((j) => j.id)).toEqual([job.id]);
  });

  it('báo cáo từ tài khoản chưa xác minh email không được tính', async () => {
    const employer = await verifiedEmployer();
    const job = await draft(employer, 1);
    await submit(employer, job.id);
    const [a, b] = await reporters(2);
    const unverified = await registerUser('candidate', 8, { verified: false });
    await report(a, job.id);
    await report(b, job.id);
    expect((await report(unverified, job.id)).status).toBe(201);
    expect((await dbJob(job.id)).status).toBe('published');

    const c = await registerUser('candidate', 9);
    await report(c, job.id); // người thứ ba hợp lệ: a, b, c
    expect((await dbJob(job.id)).status).toBe('pending');
  });

  it('ngưỡng chỉnh được; sau khi admin duyệt lại, báo cáo cũ không đưa tin về chờ duyệt lần nữa', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    await settings(admin, { reportThreshold: 2 });
    const [a, b, c] = await reporters(3);
    const job = await draft(employer, 1);
    await submit(employer, job.id);
    await report(a, job.id);
    expect((await dbJob(job.id)).status).toBe('published');
    await report(b, job.id);
    expect((await dbJob(job.id)).status).toBe('pending');

    expect((await review(admin, job.id, 'approve')).status).toBe(200);
    expect(await dbJob(job.id)).toMatchObject({ status: 'published', publishSource: 'manual' });
    expect((await dbJob(job.id)).pendingReason).toBeUndefined();
    await report(c, job.id); // báo cáo mới sau lần duyệt: mới một người
    expect((await dbJob(job.id)).status).toBe('published');
  });

  it('chủ tin không tự báo cáo; tin không công khai không báo cáo được', async () => {
    const employer = await verifiedEmployer();
    const job = await draft(employer, 1);
    expect((await report(employer, job.id)).status).toBe(404); // còn nháp
    await submit(employer, job.id);
    expect((await report(employer, job.id)).status).toBe(403);
  });
});

describe('thao tác của admin', () => {
  it('gỡ tin đang đăng: về rejected kèm ghi chú, tính là vi phạm, báo chủ tin, có thể đặt cờ công ty', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const job = await draft(employer, 1);
    await submit(employer, job.id);

    const noNote = await request(app).post(`${API}/admin/jobs/${job.id}/takedown`).set(admin.auth).send({});
    expect(noNote.status).toBe(400);
    const res = await request(app).post(`${API}/admin/jobs/${job.id}/takedown`).set(admin.auth).send({ note: 'Yêu cầu chuyển tiền', flagCompany: true });
    expect(res.status).toBe(200);
    expect(await dbJob(job.id)).toMatchObject({ status: 'rejected', reviewNote: 'Yêu cầu chuyển tiền' });
    expect((await Company.findOne({ ownerId: employer.id })).alwaysManualReview).toBe(true);
    expect((await events(job.id, 'removed'))[0]).toMatchObject({ actorRole: 'admin', from: 'published', to: 'rejected' });
    const rejected = await notes(employer, { type: 'job_rejected' });
    expect(rejected).toHaveLength(1);
    expect(rejected[0].message).toContain('Yêu cầu chuyển tiền');
    expect((await request(app).get(`${API}/jobs/${job.id}`)).status).toBe(404);

    const again = await request(app).post(`${API}/admin/jobs/${job.id}/takedown`).set(admin.auth).send({ note: 'Lần hai' });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect((await request(app).post(`${API}/admin/jobs/${job.id}/takedown`).set(employer.auth).send({ note: 'x' })).status).toBe(403);
  });

  it('thu hồi xác minh: về rejected kèm lý do, báo chủ công ty, tin sau đó phải chờ duyệt, tin đang đăng giữ nguyên', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const company = await Company.findOne({ ownerId: employer.id });
    const live = await draft(employer, 1);
    await submit(employer, live.id);

    const res = await request(app).post(`${API}/admin/companies/${company.id}/revoke-verification`).set(admin.auth).send({ reason: 'Giấy phép hết hiệu lực' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ verificationStatus: 'rejected', verificationNote: 'Giấy phép hết hiệu lực', verified: false });
    expect((await notes(employer, { type: 'system' }))[0].message).toContain('Giấy phép hết hiệu lực');
    expect((await dbJob(live.id)).status).toBe('published');
    expect(await ModerationEvent.countDocuments({ companyId: company._id, action: 'verification_revoked' })).toBe(1);

    const next = await draft(employer, 2);
    expect((await submit(employer, next.id)).body.data.status).toBe('pending');
    expect((await dbJob(next.id)).pendingReason).toBe('unverified_company');

    const again = await request(app).post(`${API}/admin/companies/${company.id}/revoke-verification`).set(admin.auth).send({ reason: 'Lần hai' });
    expect(again.status).toBe(422);
    expect((await request(app).post(`${API}/admin/companies/${company.id}/revoke-verification`).set(admin.auth).send({})).status).toBe(400);
    expect((await request(app).post(`${API}/admin/companies/${company.id}/revoke-verification`).set(employer.auth).send({ reason: 'x' })).status).toBe(403);
  });

  it('duyệt tay ghi nguồn, nhật ký; từ chối tính vi phạm; nhật ký xem được qua API và chỉ admin xem', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const job = await draftFlagged(employer, 1);
    await submit(employer, job.id);
    await review(admin, job.id, 'approve');
    expect(await dbJob(job.id)).toMatchObject({ status: 'published', publishSource: 'manual' });
    expect((await dbJob(job.id)).lastReviewedAt).toBeTruthy();

    const log = await request(app).get(`${API}/admin/jobs/${job.id}/events`).set(admin.auth);
    expect(log.status).toBe(200);
    expect(log.body.data.map((e) => e.action)).toEqual(['approved', 'sent_to_review']);
    expect(log.body.data[0]).toMatchObject({ actorRole: 'admin', actor: { fullName: 'Admin' }, from: 'pending', to: 'published' });
    expect(log.body.data[1]).toMatchObject({ actorRole: 'employer', reason: 'content_flags', flags: ['phone'] });
    expect((await request(app).get(`${API}/admin/jobs/${job.id}/events`).set(employer.auth)).status).toBe(403);
    expect((await request(app).get(`${API}/admin/jobs/64b64b64b64b64b64b64b64b/events`).set(admin.auth)).status).toBe(404);
  });

  it('bộ lọc danh sách tin của admin: lý do chờ duyệt, dấu hiệu tự động, nguồn đăng', async () => {
    const verifiedOwner = await verifiedEmployer(1);
    const plainOwner = await registerUser('employer', 2);
    const admin = await registerAdmin();
    const auto = await draft(verifiedOwner, 1);
    const flagged = await draftFlagged(verifiedOwner, 2);
    const waiting = await draft(plainOwner, 3);
    for (const [owner, job] of [[verifiedOwner, auto], [verifiedOwner, flagged], [plainOwner, waiting]]) await submit(owner, job.id);

    const ids = async (query) => (await request(app).get(`${API}/admin/jobs?${query}`).set(admin.auth)).body.data.map((j) => j.id);
    expect(await ids('status=pending')).toHaveLength(2);
    expect(await ids('status=pending&reason=content_flags')).toEqual([flagged.id]);
    expect(await ids('status=pending&reason=unverified_company')).toEqual([waiting.id]);
    expect(await ids('status=pending&flag=phone')).toEqual([flagged.id]);
    expect(await ids('status=pending&flag=email')).toEqual([]);
    expect(await ids('status=published&source=auto')).toEqual([auto.id]);
    expect(await ids('status=published&source=manual')).toEqual([]);

    await review(admin, flagged.id, 'approve');
    expect(await ids('status=published&source=manual')).toEqual([flagged.id]);
    expect((await request(app).get(`${API}/admin/jobs?reason=nope`).set(admin.auth)).status).toBe(400);
    expect((await request(app).get(`${API}/admin/jobs?flag=nope`).set(admin.auth)).status).toBe(400);
    expect((await request(app).get(`${API}/admin/jobs?source=nope`).set(admin.auth)).status).toBe(400);
    expect((await request(app).get(`${API}/admin/jobs`).set(verifiedOwner.auth)).status).toBe(403);
  });

  it('từ chối của admin xóa lý do chờ duyệt và báo chủ tin', async () => {
    const employer = await registerUser('employer');
    const admin = await registerAdmin();
    const job = await draft(employer, 1);
    await submit(employer, job.id);
    await review(admin, job.id, 'reject', 'Thiếu thông tin');
    expect(await dbJob(job.id)).toMatchObject({ status: 'rejected' });
    expect((await dbJob(job.id)).pendingReason).toBeUndefined();
    expect((await events(job.id, 'rejected'))).toHaveLength(1);
    expect(await notes(employer, { type: 'job_rejected' })).toHaveLength(1);
  });
});

describe('không lộ lý do chi tiết ra ngoài', () => {
  it('tin đã đăng không có trường kiểm duyệt ở API công khai, danh sách, chi tiết, tin của tôi', async () => {
    const employer = await verifiedEmployer();
    const job = await draft(employer, 1);
    await submit(employer, job.id);
    await Company.updateOne({ ownerId: employer.id }, { alwaysManualReview: true });
    const hidden = /autoFlags|pendingReason|publishSource|reviewedHash|lastReviewedAt|alwaysManualReview|autoCheckedAt/;

    for (const res of [
      await request(app).get(`${API}/jobs`),
      await request(app).get(`${API}/jobs/${job.id}`),
      await request(app).get(`${API}/employer/jobs`).set(employer.auth),
      await request(app).get(`${API}/jobs/${job.id}`).set(employer.auth),
    ]) {
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toMatch(hidden);
    }
  });
});

describe('người theo dõi chỉ được báo khi tin thật sự được đăng', () => {
  async function follower(employer) {
    const candidate = await registerUser('candidate', 1);
    const company = await Company.findOne({ ownerId: employer.id });
    expect((await request(app).post(`${API}/companies/${company.id}/follow`).set(candidate.auth)).status).toBeLessThan(300);
    return candidate;
  }
  const alertNotes = (user) => notes(user, { type: { $in: ['company_new_job', 'job_alert'] } });

  it('tin tự đăng báo ngay; tin chờ duyệt không báo; báo khi admin duyệt', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const candidate = await follower(employer);

    const flagged = await draftFlagged(employer, 1);
    await submit(employer, flagged.id);
    expect(await alertNotes(candidate)).toHaveLength(0); // đang chờ duyệt

    const clean = await draft(employer, 2);
    await submit(employer, clean.id);
    const afterAuto = await alertNotes(candidate);
    expect(afterAuto).toHaveLength(1);
    expect(afterAuto[0].link).toBe(`/jobs/${clean.id}`);

    await review(admin, flagged.id, 'approve');
    const afterManual = await alertNotes(candidate);
    expect(afterManual.map((n) => n.link).sort()).toEqual([`/jobs/${clean.id}`, `/jobs/${flagged.id}`].sort());
  });

  it('tin sửa về chờ duyệt rồi được duyệt lại không báo lần hai; công ty chưa verified không báo cho tới khi duyệt', async () => {
    const employer = await verifiedEmployer();
    const admin = await registerAdmin();
    const candidate = await follower(employer);
    const job = await draft(employer, 1);
    await submit(employer, job.id);
    await edit(employer, job.id, { description: `Gọi 0912345678 ${words(5)}` });
    expect((await dbJob(job.id)).status).toBe('pending');
    await review(admin, job.id, 'approve');
    expect(await alertNotes(candidate)).toHaveLength(1);

    const plain = await registerUser('employer', 2);
    const plainFollower = await registerUser('candidate', 2);
    const plainCompany = await Company.findOne({ ownerId: plain.id });
    await request(app).post(`${API}/companies/${plainCompany.id}/follow`).set(plainFollower.auth);
    const waiting = await draft(plain, 3);
    await submit(plain, waiting.id);
    expect(await alertNotes(plainFollower)).toHaveLength(0);
    await review(admin, waiting.id, 'approve');
    expect(await alertNotes(plainFollower)).toHaveLength(1);
  });
});
