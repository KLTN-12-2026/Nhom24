import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getSkillDisplayName, scoreMatch } from '../src/ai/index.js';
import { computeMatch } from '../src/ai/matcher/scoreMatch.js';
import { MOCK_MATCH_EXPLANATION, setMockResponder } from '../src/ai/providers/mock.js';
import { env } from '../src/config/env.js';
import { Application, CandidateProfile, Job } from '../src/models/index.js';
import { buildPdf } from './aiFixtures.js';
import {
  API,
  app,
  clearDb,
  createPublishedJob,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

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

const uploadCv = (candidate, query = {}) =>
  request(app)
    .post(`${API}/candidates/me/cv`)
    .query(query)
    .set(candidate.auth)
    .attach('cv', buildPdf(CV_TEXT), { filename: 'cv.pdf', contentType: 'application/pdf' });

describe('1. MatchResult.skillLabels', () => {
  const profile = {
    headline: 'Dev',
    skills: [
      { name: 'ReactJS', normalized: 'react', type: 'technical' },
      { name: 'zzztool', normalized: 'zzztool', type: 'tool' },
    ],
    totalYearsExperience: 1,
    highestEducation: 'bachelor',
  };
  const job = {
    title: 'FE',
    requiredSkills: [{ normalized: 'react' }, { normalized: 'typescript' }],
    niceToHaveSkills: [{ normalized: 'docker' }, { normalized: 'qqqskill' }],
  };

  it('tên hiển thị lấy từ từ điển, không có thì viết hoa chữ đầu', () => {
    expect(getSkillDisplayName('react')).toBe('React');
    expect(getSkillDisplayName('typescript')).toBe('TypeScript');
    expect(getSkillDisplayName('qqqskill')).toBe('Qqqskill');
  });

  it('có nhãn cho mọi skill trong matched/missing/extra', () => {
    const r = computeMatch({ profile, job });
    const keys = [...r.matchedSkills, ...r.missingRequiredSkills, ...r.missingNiceToHave, ...r.extraSkills];
    expect(keys).toEqual(expect.arrayContaining(['react', 'typescript', 'docker', 'qqqskill', 'zzztool']));
    expect(Object.keys(r.skillLabels).sort()).toEqual([...new Set(keys)].sort());
    expect(r.skillLabels).toMatchObject({
      react: 'React',
      typescript: 'TypeScript',
      qqqskill: 'Qqqskill',
      zzztool: 'Zzztool',
    });
  });

  it('câu mẫu dùng tên hiển thị', async () => {
    const r = await scoreMatch({ profile, job, withExplanation: false });
    expect(r.explanation).toContain('React');
    expect(r.explanation).toContain('TypeScript');
    expect(r.explanation).not.toContain('typescript');
  });

  it('explanation do LLM: dữ liệu gửi LLM dùng tên hiển thị', async () => {
    let prompt = '';
    setMockResponder(async ({ prompt: p }) => {
      prompt = p;
      return { ...MOCK_MATCH_EXPLANATION };
    });
    const r = await scoreMatch({ profile, job, withExplanation: true });
    expect(r.explanation).toBe(MOCK_MATCH_EXPLANATION.explanation);
    expect(prompt).toContain('TypeScript');
    expect(prompt).not.toContain('"typescript"');
  });

  it('GET /ai/match/:jobId trả skillLabels', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const published = await createPublishedJob(employer);
    const res = await request(app).get(`${API}/ai/match/${published.id}`).set(candidate.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.skillLabels).toMatchObject({ nodejs: 'Node.js', mongodb: 'MongoDB' });
  });
});

describe('2. /ai/recommendations: savedByMe, appliedByMe, niceToHaveSkills', () => {
  it('mỗi tin có cờ lưu/ứng tuyển và skill ưu tiên', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const saved = await createPublishedJob(employer, { title: 'Tin đã lưu' });
    const other = await createPublishedJob(employer, { title: 'Tin khác' });
    await request(app).post(`${API}/candidates/me/saved-jobs/${saved.id}`).set(candidate.auth);

    const res = await request(app).get(`${API}/ai/recommendations`).set(candidate.auth);
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.data.map(({ job }) => [job.id, job]));
    expect(byId[saved.id]).toMatchObject({ savedByMe: true, appliedByMe: false });
    expect(byId[other.id]).toMatchObject({ savedByMe: false, appliedByMe: false });
    expect(byId[saved.id].niceToHaveSkills.map((s) => s.normalized)).toEqual(['docker']);
  });
});

describe('3. cv.parsed, GET /cv/parsed, POST /cv/apply-parsed', () => {
  it('upload lưu parsed nhưng GET /candidates/me không trả', async () => {
    const candidate = await registerUser('candidate');
    expect((await uploadCv(candidate)).status).toBe(200);

    const me = await request(app).get(`${API}/candidates/me`).set(candidate.auth);
    expect(me.body.data.cv).not.toHaveProperty('parsed');
    expect(me.body.data.cv).not.toHaveProperty('storedPath');
    const stored = await CandidateProfile.findOne({ userId: candidate.id }).select('+cv.parsed');
    expect(stored.cv.parsed.skills.length).toBeGreaterThan(0);
  });

  it('GET /cv/parsed trả kết quả đã lưu, không gọi LLM', async () => {
    const candidate = await registerUser('candidate');
    const uploaded = await uploadCv(candidate);
    let llmCalls = 0;
    setMockResponder(async () => {
      llmCalls++;
      return {};
    });
    const res = await request(app).get(`${API}/candidates/me/cv/parsed`).set(candidate.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.parsed).toEqual(uploaded.body.data.parsed);
    expect(res.body.data.cv).toMatchObject({ parseStatus: 'done' });
    expect(res.body.data.cv).not.toHaveProperty('parsed');
    expect(llmCalls).toBe(0);
  });

  it('chưa có kết quả đã lưu -> CV_REQUIRED', async () => {
    const candidate = await registerCandidateWithCv(); // CV gắn thẳng, không có parsed
    const calls = [
      request(app).get(`${API}/candidates/me/cv/parsed`),
      request(app).post(`${API}/candidates/me/cv/apply-parsed`).send({}),
    ];
    for (const call of calls) {
      const res = await call.set(candidate.auth);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('CV_REQUIRED');
    }
  });

  it('chỉ candidate được gọi', async () => {
    const employer = await registerUser('employer');
    const res = await request(app).get(`${API}/candidates/me/cv/parsed`).set(employer.auth);
    expect(res.status).toBe(403);
  });

  it('apply-parsed: điền trường trống, overwrite ghi đè, tính lại embedding, không gọi LLM', async () => {
    const candidate = await registerUser('candidate');
    await uploadCv(candidate);
    // Hồ sơ thiếu ô: sửa thẳng DB vì mục "Thông tin chung" không cho lưu thiếu
    await CandidateProfile.updateOne({ userId: candidate.id }, { about: 'Giới thiệu do tôi viết', $unset: { location: '' } });
    await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ skills: [{ name: 'Excel', type: 'tool' }] });

    let llmCalls = 0;
    setMockResponder(async () => {
      llmCalls++;
      return {};
    });

    let res = await request(app).post(`${API}/candidates/me/cv/apply-parsed`).set(candidate.auth).send({});
    expect(res.status).toBe(200);
    let profile = await CandidateProfile.findOne({ userId: candidate.id });
    expect(profile.about).toBe('Giới thiệu do tôi viết'); // không ghi đè trường đã có
    expect(profile.location).toBe('Hồ Chí Minh'); // trường trống được điền
    expect(profile.skills.map((s) => s.normalized)).toEqual(['excel']);

    const hashBefore = profile.embeddingHash;
    res = await request(app)
      .post(`${API}/candidates/me/cv/apply-parsed`)
      .set(candidate.auth)
      .send({ overwrite: true });
    expect(res.status).toBe(200);
    expect(res.body.data.parsed.skills.length).toBeGreaterThan(0);
    expect(res.body.data.cv).not.toHaveProperty('parsed');
    profile = await CandidateProfile.findOne({ userId: candidate.id }).select('+profileEmbedding');
    expect(profile.about).toContain('fullstack');
    expect(profile.skills.map((s) => s.normalized)).toEqual(expect.arrayContaining(['react', 'nodejs']));
    expect(profile.embeddingHash).not.toBe(hashBefore);
    expect(profile.profileEmbedding).toHaveLength(env.EMBEDDING_DIM);
    expect(llmCalls).toBe(0);
  });

  it('xóa CV thì xóa luôn parsed', async () => {
    const candidate = await registerUser('candidate');
    await uploadCv(candidate);
    await request(app).delete(`${API}/candidates/me/cv`).set(candidate.auth);
    const stored = await CandidateProfile.findOne({ userId: candidate.id }).select('+cv.parsed');
    expect(stored.cv.parsed).toBeUndefined();
    const res = await request(app).get(`${API}/candidates/me/cv/parsed`).set(candidate.auth);
    expect(res.status).toBe(422);
  });

  it('đơn ứng tuyển không sao chép parsed vào cvSnapshot', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    await uploadCv(candidate);
    const published = await createPublishedJob(employer);
    const applied = await request(app).post(`${API}/jobs/${published.id}/apply`).set(candidate.auth).send({});
    expect(applied.status).toBe(201);
    const doc = await Application.findById(applied.body.data.id);
    expect(doc.cvSnapshot.parsed).toBeUndefined();
  });
});

describe('4. GET /meta/cities', () => {
  it('thành phố duy nhất, sắp xếp, chỉ tin đang published', async () => {
    const employer = await registerUser('employer');
    await createPublishedJob(employer, { city: 'Hồ Chí Minh' });
    await createPublishedJob(employer, { city: 'Hồ Chí Minh' });
    await createPublishedJob(employer, { city: 'Đà Nẵng' });
    await createPublishedJob(employer, { city: 'Hà Nội' });
    const closed = await createPublishedJob(employer, { city: 'Cần Thơ' });
    await Job.updateOne({ _id: closed.id }, { status: 'closed' });
    const draft = await createPublishedJob(employer, { city: 'Huế' });
    await Job.updateOne({ _id: draft.id }, { status: 'draft' });
    const expired = await createPublishedJob(employer, { city: 'Nghệ An' });
    await Job.updateOne({ _id: expired.id }, { deadline: new Date(Date.now() - 86_400_000) });

    const res = await request(app).get(`${API}/meta/cities`); // public
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(['Đà Nẵng', 'Hà Nội', 'TP. Hồ Chí Minh']);
  });

  it('chưa có tin thì trả mảng rỗng', async () => {
    const res = await request(app).get(`${API}/meta/cities`);
    expect(res.body.data).toEqual([]);
  });
});

describe('5. GET /companies/:id', () => {
  it('tin kèm tóm tắt công ty, mọi object có id', async () => {
    const employer = await registerUser('employer');
    const published = await createPublishedJob(employer);
    const me = await request(app).get(`${API}/companies/me`).set(employer.auth);
    const res = await request(app).get(`${API}/companies/${me.body.data.id}`);
    expect(res.status).toBe(200);
    const company = res.body.data;
    expect(company.id).toBe(me.body.data.id);
    expect(company).not.toHaveProperty('ownerId');
    expect(company.jobs).toHaveLength(1);
    expect(company.jobs[0]).toMatchObject({
      id: published.id,
      company: { id: company.id, name: company.name },
    });
    expect(company.jobs[0]).not.toHaveProperty('embedding');
  });

  it('không có tin published thì jobs rỗng', async () => {
    const employer = await registerUser('employer');
    const me = await request(app).get(`${API}/companies/me`).set(employer.auth);
    const res = await request(app).get(`${API}/companies/${me.body.data.id}`);
    expect(res.body.data.jobs).toEqual([]);
  });
});

describe('6. GET /meta/enums limits', () => {
  it('limits lấy từ env', async () => {
    const res = await request(app).get(`${API}/meta/enums`);
    expect(res.body.data.limits).toMatchObject({
      maxCvSizeMb: env.MAX_CV_SIZE_MB,
      maxLogoSizeMb: env.MAX_LOGO_SIZE_MB,
      maxLicenseSizeMb: env.MAX_LICENSE_SIZE_MB, // v1.14
      requirePhoneOtp: env.REQUIRE_PHONE_OTP,
    });
    expect(res.body.data.ROLES).toEqual(['candidate', 'employer', 'admin']); // enum cũ giữ nguyên
  });
});
