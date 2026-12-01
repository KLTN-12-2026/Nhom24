import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { Application, CandidateProfile, Job, Notification } from '../src/models/index.js';
import {
  API,
  DAY_MS,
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

const apply = (candidate, jobId, body = {}) =>
  request(app).post(`${API}/jobs/${jobId}/apply`).set(candidate.auth).send(body);
const setStatus = (employer, id, status, extra = {}) =>
  request(app).patch(`${API}/applications/${id}/status`).set(employer.auth).send({ status, ...extra });

async function setup() {
  const employer = await registerUser('employer');
  const candidate = await registerCandidateWithCv();
  const job = await createPublishedJob(employer);
  return { employer, candidate, job };
}

describe('POST /jobs/:jobId/apply', () => {
  it('nộp đơn thành công: submitted, có matchScore thật, có snapshot CV, tăng applicationsCount, báo employer', async () => {
    const { employer, candidate, job } = await setup();
    const res = await apply(candidate, job.id, { coverLetter: 'Em rất mong được làm việc' });

    expect(res.status).toBe(201);
    const app1 = res.body.data;
    expect(app1).toMatchObject({
      jobId: job.id,
      candidateId: candidate.id,
      status: 'submitted',
      coverLetter: 'Em rất mong được làm việc',
    });
    expect(app1.matchScore).toBeGreaterThanOrEqual(0);
    expect(app1.matchScore).toBeLessThanOrEqual(100);
    expect(app1.matchBreakdown).toMatchObject({ totalScore: app1.matchScore });
    expect(app1.statusHistory).toHaveLength(1);
    expect(app1.statusHistory[0]).toMatchObject({ status: 'submitted', changedBy: candidate.id });
    expect(app1.cvSnapshot).toMatchObject({ originalName: 'cv.pdf', parseStatus: 'done' });
    expect(app1.cvSnapshot.parsedSnapshot.skills[0].normalized).toBe('nodejs');
    expect(app1.cvSnapshot).not.toHaveProperty('storedPath');

    expect((await Job.findById(job.id)).applicationsCount).toBe(1);
    const note = await Notification.findOne({ userId: employer.id, type: 'new_application' });
    expect(note.link).toBe(`/employer/applications/${app1.id}`);
  });

  it('chưa có CV đã phân tích: CV_REQUIRED', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const job = await createPublishedJob(employer);

    let res = await apply(candidate, job.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CV_REQUIRED');

    await CandidateProfile.updateOne({ userId: candidate.id }, { 'cv.parseStatus': 'processing' });
    res = await apply(candidate, job.id);
    expect(res.body.error.code).toBe('CV_REQUIRED');
  });

  it('tin draft, closed hoặc quá hạn: JOB_NOT_OPEN', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const draft = await createJob(employer);
    const closed = await createPublishedJob(employer);
    await Job.updateOne({ _id: closed.id }, { status: 'closed' });
    const expired = await createPublishedJob(employer);
    await Job.updateOne({ _id: expired.id }, { deadline: new Date(Date.now() - DAY_MS) });

    for (const job of [draft, closed, expired]) {
      const res = await apply(candidate, job.id);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('JOB_NOT_OPEN');
    }
    expect(await Application.countDocuments()).toBe(0);
  });

  it('nộp lần hai: DUPLICATE_APPLICATION (409), kể cả sau khi đã rút đơn', async () => {
    const { candidate, job } = await setup();
    const first = await apply(candidate, job.id);

    const dup = await apply(candidate, job.id);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_APPLICATION');

    await request(app).patch(`${API}/applications/${first.body.data.id}/withdraw`).set(candidate.auth);
    expect((await apply(candidate, job.id)).body.error.code).toBe('DUPLICATE_APPLICATION');
    expect((await Job.findById(job.id)).applicationsCount).toBe(1);
  });

  it('hai request song song: chỉ một đơn được tạo', async () => {
    const { candidate, job } = await setup();
    const results = await Promise.all([apply(candidate, job.id), apply(candidate, job.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await Application.countDocuments()).toBe(1);
  });

  it('tin không tồn tại: 404', async () => {
    const candidate = await registerCandidateWithCv();
    expect((await apply(candidate, '64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
  });
});

describe('GET /applications/me và rút đơn', () => {
  it('trả đơn của mình kèm tóm tắt tin + công ty, lọc status, không lộ ghi chú nội bộ', async () => {
    const { employer, candidate, job } = await setup();
    const other = await registerCandidateWithCv(2);
    const created = await apply(candidate, job.id);
    await apply(other, job.id);
    await setStatus(employer, created.body.data.id, 'shortlisted', { employerNote: 'Ứng viên tiềm năng' });

    const res = await request(app).get(`${API}/applications/me`).set(candidate.auth);
    expect(res.body.meta.total).toBe(1);
    const item = res.body.data[0];
    expect(item).toMatchObject({ status: 'shortlisted', job: { title: 'Backend Developer', company: { name: 'Công ty 1' } } });
    expect(item).not.toHaveProperty('employerNote');
    expect(item).not.toHaveProperty('cvSnapshot');

    const filtered = await request(app).get(`${API}/applications/me`).query({ status: 'rejected' }).set(candidate.auth);
    expect(filtered.body.data).toEqual([]);
  });

  it('rút đơn khi submitted/viewed/shortlisted/interview/offered; từ hired trở đi thì INVALID_STATUS_TRANSITION (v1.20)', async () => {
    const { employer, candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;

    await setStatus(employer, id, 'shortlisted');
    await setStatus(employer, id, 'interview');
    await setStatus(employer, id, 'hired');
    const blocked = await request(app).patch(`${API}/applications/${id}/withdraw`).set(candidate.auth);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const job2 = await createPublishedJob(employer, { title: 'Tin khác' });
    const id2 = (await apply(candidate, job2.id)).body.data.id;
    const ok = await request(app).patch(`${API}/applications/${id2}/withdraw`).set(candidate.auth);
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('withdrawn');

    const again = await request(app).patch(`${API}/applications/${id2}/withdraw`).set(candidate.auth);
    expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('không rút được đơn của người khác: FORBIDDEN', async () => {
    const { candidate, job } = await setup();
    const stranger = await registerCandidateWithCv(2);
    const id = (await apply(candidate, job.id)).body.data.id;
    const res = await request(app).patch(`${API}/applications/${id}/withdraw`).set(stranger.auth);
    expect(res.status).toBe(403);
    expect((await Application.findById(id)).status).toBe('submitted');
  });
});

describe('PATCH /applications/:id/status (chuyển trạng thái)', () => {
  it('đi hết đường submitted -> viewed -> shortlisted -> interview -> hired, ghi lịch sử và báo ứng viên', async () => {
    const { employer, candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;

    for (const status of ['viewed', 'shortlisted', 'interview', 'hired']) {
      const res = await setStatus(employer, id, status);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe(status);
    }
    const saved = await Application.findById(id);
    expect(saved.statusHistory.map((h) => h.status)).toEqual(['submitted', 'viewed', 'shortlisted', 'interview', 'hired']);
    expect(await Notification.countDocuments({ userId: candidate.id, type: 'application_status' })).toBe(4);
  });

  it('lưu employerNote kèm theo', async () => {
    const { employer, candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;
    const res = await setStatus(employer, id, 'rejected', { employerNote: 'Thiếu kinh nghiệm' });
    expect(res.body.data).toMatchObject({ status: 'rejected', employerNote: 'Thiếu kinh nghiệm' });
  });

  it.each([
    ['submitted', 'offered'], // v1.20: phải qua phỏng vấn
    ['submitted', 'hired'],
    ['submitted', 'submitted'],
    ['submitted', 'withdrawn'], // chỉ ứng viên được rút
    ['viewed', 'hired'],
    ['shortlisted', 'offered'],
    ['shortlisted', 'hired'],
    ['offered', 'interview'],
    ['offered', 'viewed'],
    ['interview', 'shortlisted'],
    ['hired', 'rejected'],
    ['rejected', 'shortlisted'],
    ['withdrawn', 'viewed'],
  ])('%s -> %s: INVALID_STATUS_TRANSITION', async (from, to) => {
    const { employer, candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;
    await Application.updateOne({ _id: id }, { status: from });

    const res = await setStatus(employer, id, to);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect((await Application.findById(id)).status).toBe(from);
  });

  it('status ngoài enum: VALIDATION_ERROR', async () => {
    const { employer, candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;
    expect((await setStatus(employer, id, 'accepted')).body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /jobs/:jobId/applications (employer)', () => {
  it('xếp theo điểm giảm dần (đơn chưa có điểm cuối), lọc minScore/status, lộ email cho employer', async () => {
    const { employer, job } = await setup();
    const scores = [50, 90, null];
    const ids = [];
    for (const [i, score] of scores.entries()) {
      const candidate = await registerCandidateWithCv(10 + i);
      const id = (await apply(candidate, job.id)).body.data.id;
      // apply đã chấm điểm thật; ghi đè để kiểm soát thứ tự (null = đơn chưa có điểm)
      await Application.updateOne({ _id: id }, score === null ? { $unset: { matchScore: 1 } } : { matchScore: score });
      ids.push(id);
    }

    const res = await request(app).get(`${API}/jobs/${job.id}/applications`).set(employer.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.map((a) => a.id)).toEqual([ids[1], ids[0], ids[2]]);
    expect(res.body.meta.total).toBe(3);
    expect(res.body.data[0].candidate).toMatchObject({ email: 'candidate11@test.com' });
    expect(res.body.data[0]).not.toHaveProperty('cvSnapshot');

    const high = await request(app).get(`${API}/jobs/${job.id}/applications`).query({ minScore: 60 }).set(employer.auth);
    expect(high.body.data.map((a) => a.id)).toEqual([ids[1]]);

    await Application.updateOne({ _id: ids[2] }, { status: 'rejected' });
    const rejected = await request(app).get(`${API}/jobs/${job.id}/applications`).query({ status: 'rejected' }).set(employer.auth);
    expect(rejected.body.data.map((a) => a.id)).toEqual([ids[2]]);

    const newest = await request(app).get(`${API}/jobs/${job.id}/applications`).query({ sort: 'newest' }).set(employer.auth);
    expect(newest.body.data.map((a) => a.id)).toEqual([ids[2], ids[1], ids[0]]);
  });

  it('employer không phải chủ tin: FORBIDDEN', async () => {
    const { candidate, job } = await setup();
    const other = await registerUser('employer', 2);
    await apply(candidate, job.id);
    const res = await request(app).get(`${API}/jobs/${job.id}/applications`).set(other.auth);
    expect(res.status).toBe(403);
  });
});

describe('GET /applications/:id', () => {
  it('employer mở lần đầu: tự chuyển submitted -> viewed và báo ứng viên; có CV đã phân tích và ứng viên', async () => {
    const { employer, candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;

    const res = await request(app).get(`${API}/applications/${id}`).set(employer.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'viewed',
      job: { title: 'Backend Developer' },
      candidate: { email: 'candidate1@test.com', fullName: 'candidate 1' },
    });
    expect(res.body.data.cvSnapshot.parsedSnapshot.skills).toHaveLength(1);
    expect(res.body.data).toHaveProperty('matchResult');
    expect(res.body.data.statusHistory.map((h) => h.status)).toEqual(['submitted', 'viewed']);
    expect(await Notification.countDocuments({ userId: candidate.id, type: 'application_status' })).toBe(1);

    // Mở lại không đổi gì thêm
    await request(app).get(`${API}/applications/${id}`).set(employer.auth);
    expect((await Application.findById(id)).statusHistory).toHaveLength(2);
  });

  it('candidate chủ đơn xem được, không tự chuyển trạng thái và không thấy ghi chú nội bộ', async () => {
    const { employer, candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;
    await setStatus(employer, id, 'viewed', { employerNote: 'Bí mật' });

    const res = await request(app).get(`${API}/applications/${id}`).set(candidate.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty('employerNote');
    expect(res.body.data).not.toHaveProperty('candidate');
  });

  it('người ngoài (candidate khác, employer khác): FORBIDDEN', async () => {
    const { candidate, job } = await setup();
    const id = (await apply(candidate, job.id)).body.data.id;
    const stranger = await registerCandidateWithCv(2);
    const otherEmployer = await registerUser('employer', 2);

    expect((await request(app).get(`${API}/applications/${id}`).set(stranger.auth)).status).toBe(403);
    const res = await request(app).get(`${API}/applications/${id}`).set(otherEmployer.auth);
    expect(res.status).toBe(403);
    expect((await Application.findById(id)).status).toBe('submitted'); // không bị tự chuyển
  });
});

describe('GET /applications/:id/cv', () => {
  it('stream file CV cho chủ đơn và employer chủ tin; người ngoài bị chặn; đường dẫn ngoài UPLOAD_DIR bị từ chối', async () => {
    const { employer, candidate, job } = await setup();
    const dir = path.join(env.UPLOAD_DIR, 'cv', candidate.id);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'test-cv.pdf');
    fs.writeFileSync(file, '%PDF-1.4 noi dung CV');

    try {
      await CandidateProfile.updateOne({ userId: candidate.id }, { 'cv.storedPath': file });
      const id = (await apply(candidate, job.id)).body.data.id;

      for (const user of [candidate, employer]) {
        const res = await request(app).get(`${API}/applications/${id}/cv`).set(user.auth);
        expect(res.status).toBe(200);
        expect(res.headers['content-disposition']).toContain('cv.pdf');
        expect(res.body.toString()).toContain('%PDF-1.4');
      }

      const stranger = await registerCandidateWithCv(2);
      expect((await request(app).get(`${API}/applications/${id}/cv`).set(stranger.auth)).status).toBe(403);

      await Application.updateOne({ _id: id }, { 'cvSnapshot.storedPath': path.join(env.backendDir, 'package.json') });
      expect((await request(app).get(`${API}/applications/${id}/cv`).set(employer.auth)).status).toBe(404);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
