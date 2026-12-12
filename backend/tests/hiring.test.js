import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '../src/config/constants.js';
import { Application, ApplicationMessage, JobReport, Notification } from '../src/models/index.js';
import { mailOutbox } from '../src/providers/mail/index.js';
import { containsExternalContact } from '../src/modules/applications/messages.js';
import {
  API,
  DAY_MS,
  app,
  clearDb,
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
beforeEach(async () => {
  await clearDb();
  mailOutbox.clear();
});

const SECRET_NOTE = 'GHI_CHU_NOI_BO_BI_MAT_QWERTY';

const apply = (candidate, jobId, body = {}) => request(app).post(`${API}/jobs/${jobId}/apply`).set(candidate.auth).send(body);
const setStatus = (employer, id, status, extra = {}) =>
  request(app).patch(`${API}/applications/${id}/status`).set(employer.auth).send({ status, ...extra });
const get = (who, path) => request(app).get(`${API}${path}`).set(who.auth);
const inDays = (days, hour = 3) => new Date(Date.now() + days * DAY_MS + hour * 3600 * 1000).toISOString();
const interviewBody = (overrides = {}) => ({
  scheduledAt: inDays(3),
  durationMinutes: 45,
  mode: 'onsite',
  location: '12 Nguyễn Huệ, Quận 1',
  message: 'Mang theo CCCD',
  ...overrides,
});

async function setup() {
  const employer = await registerUser('employer');
  const candidate = await registerCandidateWithCv(1);
  const job = await createPublishedJob(employer);
  const id = (await apply(candidate, job.id)).body.data.id;
  return { employer, candidate, job, id };
}

/** Đưa đơn tới `interview` kèm lịch */
async function atInterview(ctx, overrides) {
  const res = await setStatus(ctx.employer, ctx.id, 'interview', { interview: interviewBody(overrides) });
  expect(res.status).toBe(200);
  return res.body.data;
}

/** Mọi khóa trong một cây JSON, để chắc chắn dữ liệu nội bộ không lọt ra */
const keysOf = (value, out = new Set()) => {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysOf(v, out);
    }
  }
  return out;
};

describe('1. Quy trình trạng thái', () => {
  it('đi hết submitted -> viewed -> shortlisted -> interview -> offered -> hired, lịch sử ghi từ đâu sang đâu, ai làm', async () => {
    const { employer, id } = await setup();
    for (const status of ['viewed', 'shortlisted', 'interview', 'offered', 'hired']) {
      const res = await setStatus(employer, id, status);
      expect(res.status, status).toBe(200);
      expect(res.body.data.status).toBe(status);
    }
    const saved = await Application.findById(id);
    expect(saved.statusHistory.map((h) => [h.from ?? null, h.status])).toEqual([
      [null, 'submitted'],
      ['submitted', 'viewed'],
      ['viewed', 'shortlisted'],
      ['shortlisted', 'interview'],
      ['interview', 'offered'],
      ['offered', 'hired'],
    ]);
    expect(saved.statusHistory.map((h) => h.actorRole)).toEqual(['candidate', 'employer', 'employer', 'employer', 'employer', 'employer']);
    expect(saved.statusHistory.every((h) => h.changedAt instanceof Date && h.changedBy)).toBe(true);

    const detail = await get(employer, `/applications/${id}`);
    expect(detail.body.data.statusHistory.at(-1)).toMatchObject({ from: 'offered', status: 'hired', changedByName: employer.fullName });
  });

  it('cho nhảy tới trước: submitted -> interview, viewed -> interview; interview -> hired (client cũ) vẫn chạy', async () => {
    const a = await setup();
    expect((await setStatus(a.employer, a.id, 'interview')).status).toBe(200);
    expect((await setStatus(a.employer, a.id, 'hired')).status).toBe(200);

    const employer = await registerUser('employer', 2);
    const job = await createPublishedJob(employer, { title: 'Tin khác' });
    const candidate = await registerCandidateWithCv(2);
    const id = (await apply(candidate, job.id)).body.data.id;
    await setStatus(employer, id, 'viewed');
    expect((await setStatus(employer, id, 'interview')).status).toBe(200);
  });

  it.each([
    ['viewed', 'submitted'],
    ['shortlisted', 'viewed'],
    ['interview', 'shortlisted'],
    ['interview', 'viewed'],
    ['offered', 'interview'],
    ['hired', 'offered'],
    ['rejected', 'viewed'],
    ['submitted', 'offered'],
    ['viewed', 'hired'],
    ['shortlisted', 'offered'],
    ['hired', 'rejected'],
    ['withdrawn', 'interview'],
  ])('chặn %s -> %s', async (from, to) => {
    const { employer, id } = await setup();
    await Application.updateOne({ _id: id }, { status: from });
    const res = await setStatus(employer, id, to);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect((await Application.findById(id)).status).toBe(from);
  });

  it('GET /meta/enums có offered, vẫn đúng 12 enum', async () => {
    const res = await request(app).get(`${API}/meta/enums`);
    const { limits, ...enums } = res.body.data;
    expect(Object.keys(enums)).toHaveLength(12);
    expect(enums.APPLICATION_STATUS).toContain('offered');
    expect(enums.NOTIFICATION_TYPE).toEqual(expect.arrayContaining(['interview', 'application_message']));
  });

  it('chuyển offered: ứng viên được báo; thống kê employer có khóa offered', async () => {
    const { employer, candidate, id } = await setup();
    await atInterview({ employer, id });
    await setStatus(employer, id, 'offered');
    const [latest] = (await get(candidate, '/notifications')).body.data;
    expect(latest).toMatchObject({ type: 'application_status', title: 'Bạn nhận được đề nghị làm việc' });
    const stats = await get(employer, '/employer/stats');
    expect(stats.body.data.applicationsByStatus.offered).toBe(1);
  });

  it('từ chối kèm lý do: ứng viên thấy lý do ở đơn, lịch sử và thông báo; lý do chỉ hợp lệ khi từ chối', async () => {
    const { employer, candidate, id } = await setup();
    const bad = await setStatus(employer, id, 'viewed', { rejectionReason: 'Không phù hợp' });
    expect(bad.status).toBe(400);
    const long = await setStatus(employer, id, 'rejected', { rejectionReason: 'x'.repeat(501) });
    expect(long.status).toBe(400);

    const ok = await setStatus(employer, id, 'rejected', { rejectionReason: 'Chúng tôi cần người có kinh nghiệm Docker' });
    expect(ok.status).toBe(200);
    const mine = (await get(candidate, '/applications/me')).body.data[0];
    expect(mine.rejectionReason).toBe('Chúng tôi cần người có kinh nghiệm Docker');
    const detail = (await get(candidate, `/applications/${id}`)).body.data;
    expect(detail.statusHistory.at(-1)).toMatchObject({ status: 'rejected', reason: 'Chúng tôi cần người có kinh nghiệm Docker' });
    const [note] = (await get(candidate, '/notifications')).body.data;
    expect(note.message).toContain('Lý do: Chúng tôi cần người có kinh nghiệm Docker');
  });

  it('chỉ chủ tin đổi được trạng thái', async () => {
    const { id } = await setup();
    const other = await registerUser('employer', 2);
    expect((await setStatus(other, id, 'viewed')).status).toBe(403);
  });
});

describe('2. Ghi chú nội bộ và đánh giá sao', () => {
  const review = (who, id, body) => request(app).patch(`${API}/applications/${id}/review`).set(who.auth).send(body);

  it('nhà tuyển dụng chấm sao và ghi chú, sửa, xóa', async () => {
    const { employer, id } = await setup();
    let res = await review(employer, id, { rating: 4, note: SECRET_NOTE });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ rating: 4, employerNote: SECRET_NOTE });
    expect(res.body.data.reviewedAt).toBeTruthy();

    res = await review(employer, id, { rating: 2 });
    expect(res.body.data).toMatchObject({ rating: 2, employerNote: SECRET_NOTE });
    res = await review(employer, id, { rating: null, note: '' });
    expect(res.body.data.rating).toBeUndefined();
    expect(res.body.data.employerNote).toBeUndefined();
  });

  it.each([[{ rating: 0 }], [{ rating: 6 }], [{ rating: 2.5 }], [{ rating: 'cao' }], [{}], [{ note: 'x'.repeat(2001) }]])(
    'dữ liệu sai bị từ chối: %j',
    async (body) => {
      const { employer, id } = await setup();
      const res = await review(employer, id, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    },
  );

  it('ứng viên và nhà tuyển dụng khác không chấm / ghi chú được', async () => {
    const { candidate, id } = await setup();
    const other = await registerUser('employer', 2);
    expect((await review(candidate, id, { rating: 5 })).status).toBe(403);
    expect((await review(other, id, { rating: 5 })).status).toBe(403);
    expect((await Application.findById(id)).rating).toBeUndefined();
  });

  it('ứng viên KHÔNG BAO GIỜ thấy sao hoặc ghi chú ở bất kỳ endpoint nào', async () => {
    const ctx = await setup();
    const { employer, candidate, id } = ctx;
    // ghi chú qua cả hai đường: review và đổi trạng thái (employerNote cũ)
    await review(employer, id, { rating: 5, note: SECRET_NOTE });
    await setStatus(employer, id, 'viewed', { employerNote: `${SECRET_NOTE} (qua đổi trạng thái)` });
    await atInterview(ctx);
    await request(app).post(`${API}/applications/${id}/messages`).set(employer.auth).send({ body: 'Chào bạn' });

    // một đơn thứ hai để thử rút đơn
    const job2 = await createPublishedJob(employer, { title: 'Tin thứ hai' });
    const id2 = (await apply(candidate, job2.id)).body.data.id;
    await review(employer, id2, { rating: 3, note: SECRET_NOTE });

    const responses = [
      await get(candidate, '/applications/me'),
      await get(candidate, '/applications/me?status=interview'),
      await get(candidate, `/applications/${id}`),
      await get(candidate, `/applications/${id}/messages`),
      await get(candidate, '/interviews/upcoming'),
      await get(candidate, '/notifications'),
      await request(app).patch(`${API}/applications/${id}/interview/respond`).set(candidate.auth).send({ response: 'confirm' }),
      await request(app).patch(`${API}/applications/${id2}/withdraw`).set(candidate.auth),
    ];
    for (const res of responses) {
      expect(res.status).toBeLessThan(300);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(SECRET_NOTE);
      const keys = keysOf(res.body);
      for (const forbidden of ['rating', 'employerNote', 'reviewedAt']) expect(keys.has(forbidden), `${forbidden} trong ${JSON.stringify(res.body).slice(0, 80)}`).toBe(false);
    }
    // email gửi ứng viên cũng không chứa ghi chú
    expect(mailOutbox.items.some((m) => m.text.includes(SECRET_NOTE))).toBe(false);
    // đối chứng: nhà tuyển dụng vẫn thấy
    expect((await get(employer, `/applications/${id}`)).body.data).toMatchObject({ rating: 5 });
  });

  it('lọc theo sao và sắp xếp theo sao; statusCounts không bị bộ lọc thu hẹp', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const ids = [];
    for (let n = 1; n <= 4; n++) {
      const c = await registerCandidateWithCv(n);
      ids.push((await apply(c, job.id)).body.data.id);
    }
    await review(employer, ids[0], { rating: 5 });
    await review(employer, ids[1], { rating: 2 });
    await review(employer, ids[2], { rating: 4 });
    await setStatus(employer, ids[3], 'rejected');

    const byRating = await get(employer, `/jobs/${job.id}/applications?sort=rating`);
    expect(byRating.body.data.map((a) => a.rating)).toEqual([5, 4, 2, undefined]);
    expect(byRating.body.data[0].messages).toEqual({ total: 0, unread: 0, lastAt: null });

    const filtered = await get(employer, `/jobs/${job.id}/applications?minRating=4`);
    expect(filtered.body.data.map((a) => a.rating).sort()).toEqual([4, 5]);
    expect(filtered.body.meta.total).toBe(2);
    expect(filtered.body.meta.statusCounts).toMatchObject({ submitted: 3, rejected: 1, offered: 0 });

    const both = await get(employer, `/jobs/${job.id}/applications?status=rejected&minRating=4`);
    expect(both.body.data).toEqual([]);
    expect(both.body.meta.statusCounts.submitted).toBe(3);

    expect((await get(employer, `/jobs/${job.id}/applications?minRating=9`)).status).toBe(400);
    expect((await get(employer, `/jobs/${job.id}/applications?sort=lung-tung`)).status).toBe(400);
  });
});

describe('3. Lịch phỏng vấn', () => {
  const putInterview = (who, id, body) => request(app).put(`${API}/applications/${id}/interview`).set(who.auth).send(body);
  const respond = (who, id, body) => request(app).patch(`${API}/applications/${id}/interview/respond`).set(who.auth).send(body);

  it('chuyển sang interview kèm lịch: lưu lịch, báo trong ứng dụng và gửi email cho ứng viên', async () => {
    const ctx = await setup();
    const app1 = await atInterview(ctx);
    expect(app1.interview).toMatchObject({
      mode: 'onsite',
      location: '12 Nguyễn Huệ, Quận 1',
      durationMinutes: 45,
      confirmation: 'pending',
      rescheduleCount: 0,
      message: 'Mang theo CCCD',
    });

    const [note] = (await get(ctx.candidate, '/notifications')).body.data;
    expect(note).toMatchObject({ type: 'interview', title: 'Bạn được mời phỏng vấn', link: `/candidate/applications?app=${ctx.id}` });
    const mail = mailOutbox.last((m) => m.to === ctx.candidate.email);
    expect(mail.subject).toBe('Lời mời phỏng vấn: Backend Developer - Công ty 1');
    expect(mail.text).toContain('12 Nguyễn Huệ, Quận 1');
    expect(mail.text).toContain('Mang theo CCCD');
    expect(mail.text).toContain(`/candidate/applications?app=${ctx.id}`);

    const mine = (await get(ctx.candidate, '/applications/me')).body.data[0];
    expect(mine.interview).toMatchObject({ mode: 'onsite', confirmation: 'pending' });
  });

  it('thiếu lịch vẫn chuyển được (tương thích client cũ), ứng viên nhận thông báo chung', async () => {
    const { employer, candidate, id } = await setup();
    mailOutbox.clear(); // bỏ thư xác minh lúc đăng ký
    const res = await setStatus(employer, id, 'interview');
    expect(res.status).toBe(200);
    expect(res.body.data.interview).toBeUndefined();
    expect((await get(candidate, '/notifications')).body.data[0].type).toBe('application_status');
    expect(mailOutbox.items).toHaveLength(0);
  });

  it.each([
    ['thời gian trong quá khứ', { scheduledAt: new Date(Date.now() - 3600_000).toISOString() }],
    ['thời gian quá xa', { scheduledAt: inDays(400) }],
    ['thời gian sai định dạng', { scheduledAt: 'ngày mai' }],
    ['online mà không có link', { mode: 'online', location: 'Google Meet' }],
    ['hình thức lạ', { mode: 'phone' }],
    ['thiếu địa điểm', { location: '' }],
    ['thời lượng quá ngắn', { durationMinutes: 5 }],
    ['lời nhắn quá dài', { message: 'x'.repeat(1001) }],
  ])('từ chối lịch không hợp lệ: %s', async (_, overrides) => {
    const { employer, id } = await setup();
    const res = await setStatus(employer, id, 'interview', { interview: interviewBody(overrides) });
    expect(res.status).toBe(400);
    expect((await Application.findById(id)).status).toBe('submitted');
  });

  it('online với link hợp lệ được chấp nhận; lịch chỉ đi kèm trạng thái interview', async () => {
    const { employer, id } = await setup();
    const bad = await setStatus(employer, id, 'viewed', { interview: interviewBody() });
    expect(bad.status).toBe(400);
    const ok = await setStatus(employer, id, 'interview', { interview: interviewBody({ mode: 'online', location: 'https://meet.example.com/abc' }) });
    expect(ok.status).toBe(200);
    expect(ok.body.data.interview.mode).toBe('online');
  });

  it('đổi lịch (PUT): ghi đè, về pending, tăng rescheduleCount, gửi lại thư; chỉ khi đang ở interview', async () => {
    const ctx = await setup();
    const early = await putInterview(ctx.employer, ctx.id, interviewBody());
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    await atInterview(ctx);
    await respond(ctx.candidate, ctx.id, { response: 'confirm' });
    mailOutbox.clear();

    const res = await putInterview(ctx.employer, ctx.id, interviewBody({ scheduledAt: inDays(5), location: 'Phòng họp 3' }));
    expect(res.status).toBe(200);
    expect(res.body.data.interview).toMatchObject({ confirmation: 'pending', rescheduleCount: 1, location: 'Phòng họp 3' });
    expect(res.body.data.interview.respondedAt).toBeUndefined();
    expect(mailOutbox.last((m) => m.to === ctx.candidate.email).subject).toMatch(/^Lịch phỏng vấn đã thay đổi/);
    const [note] = (await get(ctx.candidate, '/notifications')).body.data;
    expect(note.title).toBe('Lịch phỏng vấn đã thay đổi');
  });

  it('chỉ chủ tin đặt lịch; ứng viên không đặt được', async () => {
    const ctx = await setup();
    await atInterview(ctx);
    const other = await registerUser('employer', 2);
    expect((await putInterview(other, ctx.id, interviewBody())).status).toBe(403);
    expect((await putInterview(ctx.candidate, ctx.id, interviewBody())).status).toBe(403);
  });

  it('ứng viên xác nhận: employer thấy trạng thái và nhận thông báo', async () => {
    const ctx = await setup();
    await atInterview(ctx);
    const res = await respond(ctx.candidate, ctx.id, { response: 'confirm' });
    expect(res.status).toBe(200);
    expect(res.body.data.interview).toMatchObject({ confirmation: 'confirmed' });

    const detail = (await get(ctx.employer, `/applications/${ctx.id}`)).body.data;
    expect(detail.interview).toMatchObject({ confirmation: 'confirmed' });
    expect(detail.interview.respondedAt).toBeTruthy();
    const [note] = (await get(ctx.employer, '/notifications')).body.data;
    expect(note).toMatchObject({ type: 'interview', title: 'Ứng viên đã xác nhận lịch phỏng vấn', link: `/employer/applications/${ctx.id}` });
    const list = (await get(ctx.employer, `/jobs/${ctx.job.id}/applications`)).body.data[0];
    expect(list.interview.confirmation).toBe('confirmed');
  });

  it('ứng viên đề nghị đổi giờ: cần proposedAt trong tương lai; xác nhận lại thì xóa đề nghị cũ', async () => {
    const ctx = await setup();
    await atInterview(ctx);
    expect((await respond(ctx.candidate, ctx.id, { response: 'reschedule' })).status).toBe(400);
    expect((await respond(ctx.candidate, ctx.id, { response: 'reschedule', proposedAt: new Date(Date.now() - 1000).toISOString() })).status).toBe(400);
    expect((await respond(ctx.candidate, ctx.id, { response: 'maybe' })).status).toBe(400);

    const proposedAt = inDays(4);
    const res = await respond(ctx.candidate, ctx.id, { response: 'reschedule', proposedAt, note: 'Chiều đó em có lịch thi' });
    expect(res.status).toBe(200);
    const employerView = (await get(ctx.employer, `/applications/${ctx.id}`)).body.data;
    expect(employerView.interview).toMatchObject({ confirmation: 'reschedule_requested', responseNote: 'Chiều đó em có lịch thi' });
    expect(new Date(employerView.interview.proposedAt).toISOString()).toBe(proposedAt);
    expect((await get(ctx.employer, '/notifications')).body.data[0].title).toBe('Ứng viên đề nghị đổi giờ phỏng vấn');

    await respond(ctx.candidate, ctx.id, { response: 'confirm' });
    const after = (await get(ctx.employer, `/applications/${ctx.id}`)).body.data.interview;
    expect(after.confirmation).toBe('confirmed');
    expect(after.proposedAt).toBeUndefined();
    expect(after.responseNote).toBeUndefined();
  });

  it('phản hồi: người ngoài, nhà tuyển dụng, đơn chưa có lịch, lịch đã qua', async () => {
    const ctx = await setup();
    const stranger = await registerCandidateWithCv(2);
    expect((await respond(ctx.candidate, ctx.id, { response: 'confirm' })).status).toBe(422); // chưa ở interview
    await setStatus(ctx.employer, ctx.id, 'interview'); // không kèm lịch
    expect((await respond(ctx.candidate, ctx.id, { response: 'confirm' })).status).toBe(422);

    await putInterview(ctx.employer, ctx.id, interviewBody());
    expect((await respond(stranger, ctx.id, { response: 'confirm' })).status).toBe(403);
    expect((await respond(ctx.employer, ctx.id, { response: 'confirm' })).status).toBe(403);

    await Application.updateOne({ _id: ctx.id }, { 'interview.scheduledAt': new Date(Date.now() - 3600_000) });
    const past = await respond(ctx.candidate, ctx.id, { response: 'confirm' });
    expect(past.status).toBe(409);
  });

  it('GET /interviews/upcoming: đúng người, đúng thứ tự, bỏ lịch đã qua / đã hủy / đơn không còn ở interview', async () => {
    const employer = await registerUser('employer');
    const other = await registerUser('employer', 2);
    const candidate = await registerCandidateWithCv(1);
    const jobs = [];
    for (const title of ['A', 'B', 'C', 'D', 'E']) jobs.push(await createPublishedJob(employer, { title }));
    const otherJob = await createPublishedJob(other, { title: 'Của người khác' });
    const ids = [];
    for (const job of jobs) ids.push((await apply(candidate, job.id)).body.data.id);
    const otherId = (await apply(candidate, otherJob.id)).body.data.id;

    await setStatus(employer, ids[0], 'interview', { interview: interviewBody({ scheduledAt: inDays(5) }) }); // A: xa nhất
    await setStatus(employer, ids[1], 'interview', { interview: interviewBody({ scheduledAt: inDays(1) }) }); // B: gần nhất
    await setStatus(employer, ids[2], 'interview', { interview: interviewBody({ scheduledAt: inDays(2) }) }); // C: sẽ bị từ chối
    await setStatus(employer, ids[3], 'interview', { interview: interviewBody({ scheduledAt: inDays(3) }) }); // D: sẽ qua giờ
    await setStatus(employer, ids[3], 'offered'); // D: sang offered nên bỏ khỏi lịch
    await setStatus(other, otherId, 'interview', { interview: interviewBody({ scheduledAt: inDays(1, 1) }) });
    await setStatus(employer, ids[2], 'rejected');
    await Application.updateOne({ _id: ids[4] }, { status: 'interview', interview: { scheduledAt: new Date(Date.now() - 3600_000), mode: 'onsite', location: 'Quá khứ', confirmation: 'pending' } });

    const mine = await get(candidate, '/interviews/upcoming');
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((i) => i.jobTitle)).toEqual(['Của người khác', 'B', 'A']);
    expect(mine.body.data[0]).toMatchObject({ companyName: 'Công ty 2', confirmation: 'pending' });
    expect(mine.body.data[0]).not.toHaveProperty('candidateName');

    const theirs = await get(employer, '/interviews/upcoming');
    expect(theirs.body.data.map((i) => i.jobTitle)).toEqual(['B', 'A']);
    expect(theirs.body.data[0]).toMatchObject({ candidateName: candidate.fullName, applicationId: ids[1] });
    expect((await get(employer, '/interviews/upcoming?limit=1')).body.data).toHaveLength(1);

    const stranger = await registerCandidateWithCv(2);
    expect((await get(stranger, '/interviews/upcoming')).body.data).toEqual([]);
    expect((await get(await registerAdmin(), '/interviews/upcoming')).status).toBe(403);
    expect((await request(app).get(`${API}/interviews/upcoming`)).status).toBe(401);
  });

  it('rút đơn khi đang phỏng vấn: hủy lịch, báo nhà tuyển dụng; từ chối cũng hủy lịch', async () => {
    const ctx = await setup();
    await atInterview(ctx);
    const res = await request(app).patch(`${API}/applications/${ctx.id}/withdraw`).set(ctx.candidate.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.interview.confirmation).toBe('cancelled');
    expect((await get(ctx.employer, '/interviews/upcoming')).body.data).toEqual([]);
    const [note] = (await get(ctx.employer, '/notifications')).body.data;
    expect(note.title).toBe('Ứng viên đã rút đơn');

    const ctx2 = await setup2();
    await atInterview(ctx2);
    const rejected = await setStatus(ctx2.employer, ctx2.id, 'rejected');
    expect(rejected.body.data.interview.confirmation).toBe('cancelled');
  });
});

async function setup2() {
  const employer = await registerUser('employer', 2);
  const candidate = await registerCandidateWithCv(2);
  const job = await createPublishedJob(employer);
  const id = (await apply(candidate, job.id)).body.data.id;
  return { employer, candidate, job, id };
}

describe('4. Tin nhắn trong hồ sơ', () => {
  const send = (who, id, body) => request(app).post(`${API}/applications/${id}/messages`).set(who.auth).send({ body });
  const read = (who, id) => request(app).patch(`${API}/applications/${id}/messages/read`).set(who.auth);

  it('trao đổi hai chiều, thứ tự thời gian, đếm chưa đọc, đánh dấu đã đọc', async () => {
    const { employer, candidate, id } = await setup();
    expect((await send(candidate, id, 'Em chào anh chị ạ')).status).toBe(201);
    expect((await send(employer, id, 'Chào bạn, bạn rảnh thứ Hai chứ?')).status).toBe(201);
    expect((await send(candidate, id, 'Dạ em rảnh ạ')).status).toBe(201);

    const asEmployer = await get(employer, `/applications/${id}/messages`);
    expect(asEmployer.body.data.map((m) => [m.senderRole, m.mine])).toEqual([
      ['candidate', false],
      ['employer', true],
      ['candidate', false],
    ]);
    expect(asEmployer.body.meta).toMatchObject({ total: 3, unreadCount: 2, hasMore: false, canSend: true });
    expect(asEmployer.body.data[0]).not.toHaveProperty('senderId');

    const asCandidate = await get(candidate, `/applications/${id}/messages`);
    expect(asCandidate.body.meta.unreadCount).toBe(1);
    // GET không tự đánh dấu đã đọc
    expect((await get(candidate, `/applications/${id}/messages`)).body.meta.unreadCount).toBe(1);

    expect((await read(candidate, id)).body.data.updatedCount).toBe(1);
    expect((await get(candidate, `/applications/${id}/messages`)).body.meta.unreadCount).toBe(0);
    expect((await get(employer, `/applications/${id}/messages`)).body.meta.unreadCount).toBe(2); // tin của chính mình không ảnh hưởng

    const withStats = (await get(candidate, '/applications/me')).body.data[0];
    expect(withStats.messages).toMatchObject({ total: 3, unread: 0 });
    const employerList = (await get(employer, `/jobs/${(await Application.findById(id)).jobId}/applications`)).body.data[0];
    expect(employerList.messages).toMatchObject({ total: 3, unread: 2 });
  });

  it('chỉ hai bên của đơn đọc / gửi được; admin và khách bị chặn', async () => {
    const { employer, candidate, id } = await setup();
    await send(candidate, id, 'Xin chào');
    const strangerCandidate = await registerCandidateWithCv(2);
    const strangerEmployer = await registerUser('employer', 2);
    const admin = await registerAdmin();

    for (const intruder of [strangerCandidate, strangerEmployer]) {
      expect((await get(intruder, `/applications/${id}/messages`)).status).toBe(403);
      expect((await send(intruder, id, 'Tôi xen vào')).status).toBe(403);
      expect((await read(intruder, id)).status).toBe(403);
    }
    expect((await get(admin, `/applications/${id}/messages`)).status).toBe(403);
    expect((await send(admin, id, 'x')).status).toBe(403);
    expect((await request(app).get(`${API}/applications/${id}/messages`)).status).toBe(401);
    expect((await request(app).post(`${API}/applications/${id}/messages`).send({ body: 'x' })).status).toBe(401);
    expect((await get(employer, '/applications/000000000000000000000000/messages')).status).toBe(404);
    expect(await ApplicationMessage.countDocuments()).toBe(1);
  });

  it('giới hạn độ dài và nội dung rỗng', async () => {
    const { employer, id } = await setup();
    expect((await send(employer, id, '')).status).toBe(400);
    expect((await send(employer, id, '    ')).status).toBe(400);
    expect((await send(employer, id, 'x'.repeat(LIMITS.MESSAGE_MAX + 1))).status).toBe(400);
    expect((await send(employer, id, 'x'.repeat(LIMITS.MESSAGE_MAX))).status).toBe(201);
    const res = await request(app).post(`${API}/applications/${id}/messages`).set(employer.auth).send({});
    expect(res.status).toBe(400);
  });

  it('phân trang theo before / hasMore', async () => {
    const { employer, id } = await setup();
    await ApplicationMessage.insertMany(
      Array.from({ length: 5 }, (_, i) => ({ applicationId: id, senderId: employer.id, senderRole: 'employer', body: `tin ${i + 1}` })),
    );
    const first = await get(employer, `/applications/${id}/messages?limit=2`);
    expect(first.body.data.map((m) => m.body)).toEqual(['tin 4', 'tin 5']);
    expect(first.body.meta).toMatchObject({ hasMore: true, total: 5 });
    const older = await get(employer, `/applications/${id}/messages?limit=2&before=${first.body.data[0].id}`);
    expect(older.body.data.map((m) => m.body)).toEqual(['tin 2', 'tin 3']);
    const oldest = await get(employer, `/applications/${id}/messages?limit=2&before=${older.body.data[0].id}`);
    expect(oldest.body.data.map((m) => m.body)).toEqual(['tin 1']);
    expect(oldest.body.meta.hasMore).toBe(false);
  });

  it.each([
    'Xem CV của em ở https://example.com/cv',
    'Em có portfolio tại www.minhanh.dev',
    'Xem thêm tại minhanh.com nhé',
    'Liên hệ em qua zalo 0912345678',
    'Số của em: 091 234 5678',
    'SĐT 0912.345.678',
    'Gọi +84 912 345 678 giúp em',
    'Email em là minhanh@gmail.com',
  ])('tin đầu của ứng viên chưa được trả lời bị chặn: %s', async (body) => {
    const { candidate, id } = await setup();
    const res = await send(candidate, id, body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('body');
    expect(await ApplicationMessage.countDocuments()).toBe(0);
  });

  it('nội dung thường vẫn gửi được (mức lương, tên công nghệ, ngày giờ)', async () => {
    for (const ok of [
      'Mức lương mong muốn của em là 15.000.000 đồng',
      'Em từng dùng Node.js, ASP.NET và Vue.js ạ',
      'Em rảnh 14/10/2026 lúc 9h30',
      'Em có 3 năm kinh nghiệm, GPA 3.45',
      'Lương 20 000 000',
    ]) {
      expect(containsExternalContact(ok), ok).toBe(false);
    }
    const { candidate, id } = await setup();
    expect((await send(candidate, id, 'Mức lương mong muốn của em là 15.000.000 đồng, em dùng Node.js')).status).toBe(201);
  });

  it('nhà tuyển dụng trả lời rồi thì ứng viên gửi link và số điện thoại được; nhà tuyển dụng luôn gửi được link', async () => {
    const { employer, candidate, id } = await setup();
    expect((await send(employer, id, 'Link họp: https://meet.example.com/xyz, gọi 0988777666 nếu cần')).status).toBe(201);
    expect((await send(candidate, id, 'Dạ em vào link rồi, số em 0912345678')).status).toBe(201);
  });

  it(`ứng viên chỉ gửi tối đa ${LIMITS.CANDIDATE_MESSAGES_BEFORE_REPLY} tin khi nhà tuyển dụng chưa trả lời`, async () => {
    const { employer, candidate, id } = await setup();
    for (let i = 1; i <= LIMITS.CANDIDATE_MESSAGES_BEFORE_REPLY; i++) expect((await send(candidate, id, `Tin số ${i}`)).status).toBe(201);
    const blocked = await send(candidate, id, 'Tin nữa ạ');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    await send(employer, id, 'Chào bạn');
    expect((await send(candidate, id, 'Dạ cảm ơn anh chị')).status).toBe(201);
  });

  it(`mỗi người tối đa ${LIMITS.MESSAGES_PER_WINDOW} tin / ${LIMITS.MESSAGE_WINDOW_MINUTES} phút cho một đơn`, async () => {
    const { employer, candidate, id } = await setup();
    for (let i = 1; i <= LIMITS.MESSAGES_PER_WINDOW; i++) expect((await send(employer, id, `Tin ${i}`)).status).toBe(201);
    const blocked = await send(employer, id, 'Tin quá giới hạn');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect((await send(candidate, id, 'Bên kia vẫn gửi được')).status).toBe(201);
    // hết cửa sổ thời gian thì gửi lại được
    await ApplicationMessage.updateMany({ senderId: employer.id }, { createdAt: new Date(Date.now() - 11 * 60 * 1000) }, { overwriteImmutable: true });
    expect((await send(employer, id, 'Đã qua cửa sổ')).status).toBe(201);
  });

  it('luồng đóng khi đơn bị từ chối hoặc đã rút; vẫn đọc được', async () => {
    const ctx = await setup();
    await send(ctx.employer, ctx.id, 'Chào bạn');
    await setStatus(ctx.employer, ctx.id, 'rejected');
    for (const who of [ctx.employer, ctx.candidate]) {
      const res = await send(who, ctx.id, 'Nhắn thêm');
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    }
    const history = await get(ctx.candidate, `/applications/${ctx.id}/messages`);
    expect(history.body.data).toHaveLength(1);
    expect(history.body.meta.canSend).toBe(false);

    const ctx2 = await setup2();
    await request(app).patch(`${API}/applications/${ctx2.id}/withdraw`).set(ctx2.candidate.auth);
    expect((await send(ctx2.candidate, ctx2.id, 'Em rút rồi')).status).toBe(409);
  });

  it('thông báo tin nhắn: gộp khi chưa đọc, không chép nội dung, hết khi đã đọc', async () => {
    const { employer, candidate, id } = await setup();
    await send(candidate, id, 'Tin bí mật thứ nhất');
    await send(candidate, id, 'Tin bí mật thứ hai');
    const notes = await Notification.find({ userId: employer.id, type: 'application_message' });
    expect(notes).toHaveLength(1);
    expect(notes[0].meta.count).toBe(2);
    expect(notes[0].message).toContain('2 tin nhắn mới');
    expect(JSON.stringify(notes[0])).not.toContain('bí mật');
    expect(notes[0].link).toBe(`/employer/applications/${id}`);

    await send(employer, id, 'Chào bạn');
    const toCandidate = await Notification.findOne({ userId: candidate.id, type: 'application_message' });
    expect(toCandidate.link).toBe(`/candidate/applications?app=${id}&tab=messages`);

    await read(employer, id);
    expect(await Notification.countDocuments({ userId: employer.id, type: 'application_message', isRead: false })).toBe(0);
  });

  it('mẫu phản hồi: 5 mẫu đã điền tên, vị trí, công ty; chỉ nhà tuyển dụng của đơn dùng được', async () => {
    const { employer, candidate, id } = await setup();
    const res = await get(employer, `/applications/${id}/message-templates`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((t) => t.purpose).sort()).toEqual(['info', 'interview', 'offer', 'reject', 'thanks']);
    for (const t of res.body.data) {
      expect(t.body).not.toMatch(/\{(candidate|job|company)\}/);
      expect(t.body.length).toBeLessThan(1000);
    }
    const thanks = res.body.data.find((t) => t.id === 'thanks');
    expect(thanks.body).toContain(candidate.fullName);
    expect(thanks.body).toContain('Backend Developer');
    expect(thanks.body).toContain('Công ty 1');
    expect(res.body.data.find((t) => t.id === 'reject').body.length).toBeLessThanOrEqual(500); // dùng được làm lý do từ chối

    expect((await get(candidate, `/applications/${id}/message-templates`)).status).toBe(403);
    expect((await get(await registerUser('employer', 2), `/applications/${id}/message-templates`)).status).toBe(403);
  });

  it('admin đọc được tin nhắn chỉ khi tin có báo cáo đang chờ xử lý, và không thấy email / điện thoại', async () => {
    const { employer, candidate, job, id } = await setup();
    await send(candidate, id, 'Xin chào');
    await send(employer, id, 'Gọi cho tôi số 0988777666 nhé');
    const admin = await registerAdmin();

    const denied = await get(admin, `/admin/applications/${id}/messages`);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    const reporter = await registerCandidateWithCv(2);
    const report = await JobReport.create({ jobId: job.id, reporterId: reporter.id, reason: 'scam', detail: 'Nghi lừa đảo' });
    const res = await get(admin, `/admin/applications/${id}/messages`);
    expect(res.status).toBe(200);
    expect(res.body.data.application).toMatchObject({ id, jobTitle: 'Backend Developer', candidateName: candidate.fullName, companyName: 'Công ty 1' });
    expect(res.body.data.messages.map((m) => m.body)).toEqual(['Xin chào', 'Gọi cho tôi số 0988777666 nhé']);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(candidate.email);
    expect(text).not.toContain('"phone"');

    expect((await get(employer, `/admin/applications/${id}/messages`)).status).toBe(403);
    expect((await get(candidate, `/admin/applications/${id}/messages`)).status).toBe(403);

    await JobReport.updateOne({ _id: report._id }, { status: 'dismissed' });
    expect((await get(admin, `/admin/applications/${id}/messages`)).status).toBe(403);
    expect((await get(admin, '/admin/applications/000000000000000000000000/messages')).status).toBe(404);
  });
});
