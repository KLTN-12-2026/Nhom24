import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_CV_RAW, setMockResponder } from '../src/ai/providers/mock.js';
import { env } from '../src/config/env.js';
import { Application, CandidateProfile, User } from '../src/models/index.js';
import { buildDocx, buildPdf } from './aiFixtures.js';
import {
  API,
  app,
  clearDb,
  createPublishedJob,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CV_TEXT =
  'Nguyen Van An - Fullstack Developer. Kinh nghiem 2 nam xay dung ung dung web voi React va Node.js tai cong ty ABC. ' +
  'Tot nghiep dai hoc Bach Khoa chuyen nganh khoa hoc may tinh. Thanh thao MongoDB, Docker va lam viec nhom.';

beforeAll(startDb, 120_000);
afterAll(async () => {
  await stopDb();
  fs.rmSync(env.UPLOAD_DIR, { recursive: true, force: true });
});
beforeEach(clearDb);
afterEach(() => {
  setMockResponder(null);
  env.LLM_PROVIDER = 'mock';
});

const upload = (candidate, buffer = buildPdf(CV_TEXT), { filename = 'cv.pdf', contentType = PDF, query } = {}) =>
  request(app)
    .post(`${API}/candidates/me/cv`)
    .query(query ?? {})
    .set(candidate.auth)
    .attach('cv', buffer, { filename, contentType });

const profileOf = (candidate) => CandidateProfile.findOne({ userId: candidate.id }).select('+profileEmbedding');
const fileOf = (profile) => path.join(env.UPLOAD_DIR, profile.cv.storedPath);
const breakAi = () => {
  env.LLM_PROVIDER = 'gemini'; // LLM_API_KEY rỗng trong test nên trả AI_UNAVAILABLE ngay, không gọi mạng
};

describe('POST /candidates/me/cv', () => {
  it('PDF: phân tích, điền hồ sơ, lưu embedding, không lộ storedPath', async () => {
    const candidate = await registerUser('candidate');
    const res = await upload(candidate);

    expect(res.status).toBe(200);
    const { cv, parsed } = res.body.data;
    expect(cv).toMatchObject({
      originalName: 'cv.pdf',
      mimeType: PDF,
      parseStatus: 'done',
      aiConfidence: 0.9,
    });
    expect(cv).not.toHaveProperty('storedPath');
    expect(parsed.skills.map((s) => s.normalized)).toEqual(expect.arrayContaining(['react', 'nodejs']));

    const profile = await profileOf(candidate);
    expect(profile.location).toBe('Hồ Chí Minh');
    expect(profile.about).toContain('fullstack');
    expect(profile.skills.length).toBeGreaterThan(0);
    expect(profile.totalYearsExperience).toBe(2.5);
    expect(profile.highestEducation).toBe('bachelor');
    expect(profile.cv.storedPath).toMatch(new RegExp(`^cv/${candidate.id}/[0-9a-f-]+\\.pdf$`));
    expect(fs.existsSync(fileOf(profile))).toBe(true);
    expect(profile.profileEmbedding).toHaveLength(env.EMBEDDING_DIM);
    expect(profile.embeddingHash).toBeTruthy();
  });

  it('DOCX cũng được phân tích', async () => {
    const candidate = await registerUser('candidate');
    const res = await upload(candidate, await buildDocx(CV_TEXT), { filename: 'cv.docx', contentType: DOCX });
    expect(res.status).toBe(200);
    expect(res.body.data.cv).toMatchObject({ originalName: 'cv.docx', parseStatus: 'done' });
  });

  it('chỉ điền trường trống; overwrite=true thì ghi đè bằng kết quả AI', async () => {
    const candidate = await registerUser('candidate');
    await CandidateProfile.updateOne(
      { userId: candidate.id },
      { about: 'Giới thiệu của tôi', skills: [{ name: 'Rust', normalized: 'rust', type: 'technical' }] },
    );

    await upload(candidate);
    let profile = await profileOf(candidate);
    expect(profile.about).toBe('Giới thiệu của tôi');
    expect(profile.skills.map((s) => s.normalized)).toEqual(['rust']);
    expect(profile.location).toBe('Hồ Chí Minh'); // trường trống thì được điền

    await upload(candidate, buildPdf(CV_TEXT), { query: { overwrite: 'true' } });
    profile = await profileOf(candidate);
    expect(profile.about).toContain('fullstack');
    expect(profile.skills.map((s) => s.normalized)).toContain('react');
    expect(profile.skills.map((s) => s.normalized)).not.toContain('rust');
  });

  it('AI không đọc được trường nào thì overwrite không xóa dữ liệu hiện có của trường đó', async () => {
    const candidate = await registerUser('candidate');
    await CandidateProfile.updateOne({ userId: candidate.id }, { location: 'Đà Nẵng' });
    setMockResponder(async () => ({ ...MOCK_CV_RAW, location: null }));

    await upload(candidate, buildPdf(CV_TEXT), { query: { overwrite: 'true' } });
    expect((await profileOf(candidate)).location).toBe('Đà Nẵng');
  });

  it('điền số điện thoại vào tài khoản và ngày sinh vào hồ sơ; chỉ thay khi overwrite, giữ số đã xác minh', async () => {
    const candidate = await registerUser('candidate');
    const me = async () => (await request(app).get(`${API}/candidates/me`).set(candidate.auth)).body.data;
    const reply = (phone, dateOfBirth) => setMockResponder(async () => ({ ...MOCK_CV_RAW, phone, dateOfBirth }));
    await User.updateOne({ _id: candidate.id }, { $unset: { phone: '' }, phoneVerified: false });

    reply('+84 912 345 678', '15/03/2001');
    await upload(candidate);
    expect(await me()).toMatchObject({ phone: '0912345678', dateOfBirth: '2001-03-15T00:00:00.000Z' });

    reply('0987.654.321', '2000-01-02');
    await upload(candidate);
    expect(await me()).toMatchObject({ phone: '0912345678', dateOfBirth: '2001-03-15T00:00:00.000Z' });

    await request(app).post(`${API}/candidates/me/cv/apply-parsed`).set(candidate.auth).send({ overwrite: true });
    expect(await me()).toMatchObject({ phone: '0987654321', dateOfBirth: '2000-01-02T00:00:00.000Z' });

    await User.updateOne({ _id: candidate.id }, { phoneVerified: true });
    reply('0912345678', null);
    await upload(candidate, buildPdf(CV_TEXT), { query: { overwrite: 'true' } });
    expect(await me()).toMatchObject({ phone: '0987654321', phoneVerified: true, dateOfBirth: '2000-01-02T00:00:00.000Z' });
  });

  it('upload CV mới thay CV cũ: xóa file cũ nếu không có đơn nào tham chiếu', async () => {
    const candidate = await registerUser('candidate');
    await upload(candidate);
    const first = fileOf(await profileOf(candidate));

    expect((await upload(candidate, buildPdf(`${CV_TEXT} Ban moi.`))).status).toBe(200);
    const second = fileOf(await profileOf(candidate));
    expect(second).not.toBe(first);
    expect(fs.existsSync(first)).toBe(false);
    expect(fs.existsSync(second)).toBe(true);
  });

  it('upload CV mới giữ lại file cũ nếu còn đơn ứng tuyển tham chiếu', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const job = await createPublishedJob(employer);
    await upload(candidate);
    const first = fileOf(await profileOf(candidate));
    expect((await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({})).status).toBe(201);

    await upload(candidate, buildPdf(`${CV_TEXT} Ban moi.`));
    expect(fs.existsSync(first)).toBe(true);
    const application = await Application.findOne({ candidateId: candidate.id });
    expect(path.join(env.UPLOAD_DIR, application.cvSnapshot.storedPath)).toBe(first);
  });

  it('thiếu file: VALIDATION_ERROR', async () => {
    const candidate = await registerUser('candidate');
    const res = await request(app).post(`${API}/candidates/me/cv`).set(candidate.auth);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('sai loại file: UNSUPPORTED_FILE_TYPE', async () => {
    const candidate = await registerUser('candidate');
    const res = await upload(candidate, Buffer.from('hello'), { filename: 'cv.txt', contentType: 'text/plain' });
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
  });

  it('file quá lớn: FILE_TOO_LARGE', async () => {
    const candidate = await registerUser('candidate');
    const big = Buffer.concat([buildPdf(CV_TEXT), Buffer.alloc(env.MAX_CV_SIZE_MB * 1024 * 1024)]);
    const res = await upload(candidate, big);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('CV ít chữ: CV_UNREADABLE, ghi parseStatus=failed và xóa file', async () => {
    const candidate = await registerUser('candidate');
    const res = await upload(candidate, buildPdf('Qua ngan'));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CV_UNREADABLE');

    const profile = await profileOf(candidate);
    expect(profile.cv.parseStatus).toBe('failed');
    expect(profile.cv.parseError).toBeTruthy();
    expect(profile.cv.storedPath).toBeUndefined();
    expect(fs.readdirSync(path.join(env.UPLOAD_DIR, 'cv', candidate.id))).toHaveLength(0);
  });

  it('file PDF hỏng: CV_UNREADABLE', async () => {
    const candidate = await registerUser('candidate');
    const res = await upload(candidate, Buffer.from('%PDF-1.4 không phải PDF thật'));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CV_UNREADABLE');
  });

  it('LLM trả JSON sai: AI_PARSE_FAILED', async () => {
    const candidate = await registerUser('candidate');
    setMockResponder(async () => []);
    const res = await upload(candidate);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('AI_PARSE_FAILED');
    expect((await profileOf(candidate)).cv.parseStatus).toBe('failed');
  });

  it('AI lỗi: AI_UNAVAILABLE, giữ file để phân tích lại; reparse sau khi AI phục hồi thì thành công', async () => {
    const candidate = await registerUser('candidate');
    breakAi();
    const res = await upload(candidate);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AI_UNAVAILABLE');

    let profile = await profileOf(candidate);
    expect(profile.cv).toMatchObject({ parseStatus: 'failed' });
    expect(fs.existsSync(fileOf(profile))).toBe(true);

    env.LLM_PROVIDER = 'mock';
    const again = await request(app).post(`${API}/candidates/me/cv/reparse`).set(candidate.auth);
    expect(again.status).toBe(200);
    expect(again.body.data.cv.parseStatus).toBe('done');
    profile = await profileOf(candidate);
    expect(profile.cv.parseError).toBeUndefined();
    expect(profile.profileEmbedding).toHaveLength(env.EMBEDDING_DIM);
  });

  it('đã có CV phân tích xong mà CV mới lỗi: giữ CV cũ (vẫn ứng tuyển được) và xóa file mới', async () => {
    const candidate = await registerUser('candidate');
    await upload(candidate);
    const before = await profileOf(candidate);

    const res = await upload(candidate, buildPdf('Qua ngan'));
    expect(res.status).toBe(422);
    const after = await profileOf(candidate);
    expect(after.cv.parseStatus).toBe('done');
    expect(after.cv.storedPath).toBe(before.cv.storedPath);
    expect(fs.readdirSync(path.join(env.UPLOAD_DIR, 'cv', candidate.id))).toHaveLength(1);
  });

  it('employer bị chặn, chưa đăng nhập bị 401', async () => {
    const employer = await registerUser('employer');
    expect((await upload(employer)).status).toBe(403);
    expect((await request(app).post(`${API}/candidates/me/cv`)).status).toBe(401);
  });
});

describe('POST /candidates/me/cv/reparse', () => {
  it('chưa có CV: CV_REQUIRED', async () => {
    const candidate = await registerUser('candidate');
    const res = await request(app).post(`${API}/candidates/me/cv/reparse`).set(candidate.auth);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CV_REQUIRED');
  });

  it('phân tích lại; overwrite=true (nút "Dùng kết quả AI") ghi đè hồ sơ đã sửa', async () => {
    const candidate = await registerUser('candidate');
    await upload(candidate);
    await CandidateProfile.updateOne({ userId: candidate.id }, { location: 'Hà Nội' });

    let res = await request(app).post(`${API}/candidates/me/cv/reparse`).set(candidate.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.parsed.location).toBe('Hồ Chí Minh');
    expect((await profileOf(candidate)).location).toBe('Hà Nội');

    res = await request(app).post(`${API}/candidates/me/cv/reparse`).set(candidate.auth).send({ overwrite: true });
    expect(res.status).toBe(200);
    expect((await profileOf(candidate)).location).toBe('Hồ Chí Minh');
  });

  it('reparse lỗi AI khi CV cũ đã phân tích xong thì giữ parseStatus=done', async () => {
    const candidate = await registerUser('candidate');
    await upload(candidate);
    breakAi();
    const res = await request(app).post(`${API}/candidates/me/cv/reparse`).set(candidate.auth);
    expect(res.status).toBe(503);
    expect((await profileOf(candidate)).cv.parseStatus).toBe('done');
  });
});

describe('DELETE /candidates/me/cv', () => {
  it('xóa dữ liệu cv và file', async () => {
    const candidate = await registerUser('candidate');
    await upload(candidate);
    const file = fileOf(await profileOf(candidate));

    const res = await request(app).delete(`${API}/candidates/me/cv`).set(candidate.auth);
    expect(res.status).toBe(200);
    const profile = await profileOf(candidate);
    expect(profile.cv.parseStatus).toBe('none');
    expect(profile.cv.originalName).toBeUndefined();
    expect(fs.existsSync(file)).toBe(false);

    const again = await request(app).delete(`${API}/candidates/me/cv`).set(candidate.auth);
    expect(again.status).toBe(404);
  });

  it('giữ file nếu còn đơn ứng tuyển tham chiếu', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const job = await createPublishedJob(employer);
    await upload(candidate);
    const file = fileOf(await profileOf(candidate));
    await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});

    expect((await request(app).delete(`${API}/candidates/me/cv`).set(candidate.auth)).status).toBe(200);
    expect(fs.existsSync(file)).toBe(true);

    // và employer vẫn tải được CV của đơn
    const application = await Application.findOne({ candidateId: candidate.id });
    const dl = await request(app).get(`${API}/applications/${application.id}/cv`).set(employer.auth);
    expect(dl.status).toBe(200);
  });

  it('xóa CV rồi không còn ứng tuyển được: CV_REQUIRED', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const job = await createPublishedJob(employer);
    await upload(candidate);
    await request(app).delete(`${API}/candidates/me/cv`).set(candidate.auth);
    const res = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    expect(res.body.error.code).toBe('CV_REQUIRED');
  });
});

describe('GET /candidates/me/cv/download', () => {
  it('tải đúng file CV của mình', async () => {
    const candidate = await registerUser('candidate');
    const pdf = buildPdf(CV_TEXT);
    await upload(candidate, pdf);

    const res = await request(app)
      .get(`${API}/candidates/me/cv/download`)
      .set(candidate.auth)
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('cv.pdf');
    expect(Buffer.compare(res.body, pdf)).toBe(0);
  });

  it('chưa có CV: 404; employer: 403', async () => {
    const candidate = await registerUser('candidate');
    const employer = await registerUser('employer');
    expect((await request(app).get(`${API}/candidates/me/cv/download`).set(candidate.auth)).status).toBe(404);
    expect((await request(app).get(`${API}/candidates/me/cv/download`).set(employer.auth)).status).toBe(403);
  });
});

describe('giới hạn AI_RATE_LIMIT_PER_HOUR cho upload CV', () => {
  it('POST /candidates/me/cv và reparse bị RATE_LIMITED khi vượt hạn mức', async () => {
    const candidate = await registerUser('candidate');
    env.isTest = false; // aiLimiter bỏ qua khi chạy test; bật lại để kiểm tra việc gắn middleware
    const burst = env.AI_BURST_PER_MINUTE;
    env.AI_BURST_PER_MINUTE = 1000; // v1.23: ở đây chỉ thử hạn mức theo giờ, hạn mức bùng nổ có test riêng (aiBudget.test.js)
    try {
      for (let i = 0; i < env.AI_RATE_LIMIT_PER_HOUR; i++) {
        const res = await request(app).post(`${API}/candidates/me/cv/reparse`).set(candidate.auth);
        expect(res.status).toBe(422); // CV_REQUIRED, vẫn tính vào hạn mức
      }
      const limited = await request(app).post(`${API}/candidates/me/cv`).set(candidate.auth);
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
    } finally {
      env.isTest = true;
      env.AI_BURST_PER_MINUTE = burst;
    }
  });
});
