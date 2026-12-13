import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CandidateProfile, Job, User } from '../src/models/index.js';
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
  fillGeneral,
  GENERAL_PROFILE,
  testPhone,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

describe('GET/PUT /candidates/me', () => {
  it('lấy hồ sơ: không lộ embedding và storedPath', async () => {
    const candidate = await registerCandidateWithCv();
    await CandidateProfile.updateOne(
      { userId: candidate.id },
      { 'cv.storedPath': '/secret/cv.pdf', profileEmbedding: [0.1, 0.2] },
    );
    const res = await request(app).get(`${API}/candidates/me`).set(candidate.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.headline).toBe('Lập trình viên Node.js');
    expect(res.body.data.cv).not.toHaveProperty('storedPath');
    expect(res.body.data).not.toHaveProperty('profileEmbedding');
  });

  it('cập nhật hồ sơ: chuẩn hóa skill, đổi isPublic, bỏ qua trường bị cấm (cv, savedJobIds)', async () => {
    const candidate = await registerUser('candidate');
    await fillGeneral(candidate.id);
    const res = await request(app)
      .put(`${API}/candidates/me`)
      .set(candidate.auth)
      .send({
        headline: 'Fullstack Developer',
        location: 'Hà Nội',
        targetCategory: 'it-software',
        skills: [
          { name: 'ReactJS', type: 'technical', level: 'advanced' },
          { name: 'react.js' }, // trùng sau chuẩn hóa
          { name: 'Git', type: 'tool' },
        ],
        experiences: [{ company: 'ABC', title: 'Dev', startDate: '2022-03', endDate: null, isCurrent: true, technologies: ['react'] }],
        educations: [{ school: 'ĐH Bách Khoa', degree: 'bachelor', startYear: 2018, endYear: 2022 }],
        totalYearsExperience: 2.5,
        isPublic: true,
        cv: { parseStatus: 'done' },
        savedJobIds: ['64b7f0f0f0f0f0f0f0f0f0f0'],
      });

    expect(res.status).toBe(200);
    const profile = res.body.data;
    expect(profile).toMatchObject({ headline: 'Fullstack Developer', isPublic: true, totalYearsExperience: 2.5 });
    expect(profile.skills.map((s) => s.normalized)).toEqual(['react', 'git']);
    expect(profile.skills[0].level).toBe('advanced');
    expect(profile.skills[1].level).toBe('unknown');
    expect(profile.experiences[0]).toMatchObject({ startDate: '2022-03', isCurrent: true });
    expect(profile.cv.parseStatus).toBe('none'); // không cho ghi đè cv qua API này
    expect(profile.savedJobIds).toEqual([]);
    expect(profile).not.toHaveProperty('profileEmbedding');
  });

  it('null xóa giá trị; dữ liệu sai thì VALIDATION_ERROR và không đổi gì', async () => {
    const candidate = await registerUser('candidate');
    await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ targetRole: 'Cũ', targetCategory: 'it-software' });
    const cleared = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ targetRole: null, targetCategory: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data).not.toHaveProperty('targetRole');
    expect(cleared.body.data).not.toHaveProperty('targetCategory');

    const bad = await request(app)
      .put(`${API}/candidates/me`)
      .set(candidate.auth)
      .send({ headline: 'Mới', seniority: 'guru', experiences: [{ startDate: '03/2022' }], totalYearsExperience: -1 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    expect(bad.body.error.details.map((d) => d.field)).toEqual(
      expect.arrayContaining(['seniority', 'experiences.0.startDate', 'totalYearsExperience']),
    );
    expect((await CandidateProfile.findOne({ userId: candidate.id })).headline).toBeUndefined();
  });

  it('đổi họ tên: lưu vào tài khoản; trống, null hoặc quá dài thì VALIDATION_ERROR và giữ tên cũ', async () => {
    const candidate = await registerUser('candidate');
    await fillGeneral(candidate.id);
    const res = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ fullName: '  Trần Thị Bình  ' });
    expect(res.status).toBe(200);
    expect(res.body.data.fullName).toBe('Trần Thị Bình');
    const me = await request(app).get(`${API}/auth/me`).set(candidate.auth);
    expect(me.body.data.user.fullName).toBe('Trần Thị Bình');

    for (const fullName of ['   ', null, 'a'.repeat(101)]) {
      const bad = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ fullName });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details.map((d) => d.field)).toContain('fullName');
    }

    // Không gửi fullName thì tên giữ nguyên
    const other = await request(app).put(`${API}/candidates/me`).set(candidate.auth).send({ headline: 'Mới' });
    expect(other.body.data.fullName).toBe('Trần Thị Bình');
  });
});

describe('mục "Thông tin chung" phải đủ ô khi lưu', () => {
  const full = {
    ...GENERAL_PROFILE,
    dateOfBirth: '2000-05-20',
    fullName: 'Trần Thị Bình',
    phone: '0912345678',
  };
  // Tài khoản chưa có số điện thoại và hồ sơ trống
  const blankCandidate = async () => {
    const candidate = await registerUser('candidate');
    await User.updateOne({ _id: candidate.id }, { $unset: { phone: '' } });
    return candidate;
  };
  const save = (candidate, body) => request(app).put(`${API}/candidates/me`).set(candidate.auth).send(body);
  const fieldsOf = (res) => res.body.error.details.map((d) => d.field);

  it('thiếu từng ô thì 400 kèm đúng trường, không ghi gì', async () => {
    const candidate = await blankCandidate();
    // fullName luôn có sẵn ở tài khoản nên thiếu nghĩa là gửi null
    for (const field of Object.keys(full)) {
      const body = { ...full };
      if (field === 'fullName') body.fullName = null;
      else delete body[field];
      const res = await save(candidate, body);
      expect(res.status, field).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(fieldsOf(res), field).toEqual([field]);
    }
    expect((await CandidateProfile.findOne({ userId: candidate.id })).headline).toBeUndefined();
    expect((await User.findById(candidate.id)).phone).toBeUndefined();
  });

  it('ô chữ chỉ có khoảng trắng bị coi là thiếu; thông báo bằng tiếng Việt', async () => {
    const candidate = await blankCandidate();
    const res = await save(candidate, { ...full, headline: '   ', location: '  ', about: ' ' });
    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['headline', 'location', 'about']);
    expect(res.body.error.details[1].message).toBe('Vui lòng nhập nơi ở');
  });

  it('lưu đủ thì thành công (0 năm kinh nghiệm hợp lệ, ô ngoài mục này để trống được); sau đó sửa từng ô được', async () => {
    const candidate = await blankCandidate();
    const res = await save(candidate, { ...full, totalYearsExperience: 0, targetRole: null, skills: [] });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ phone: '0912345678', totalYearsExperience: 0 });
    expect((await save(candidate, { headline: 'Mới' })).status).toBe(200);
    const cleared = await save(candidate, { headline: null });
    expect(cleared.status).toBe(400);
    expect(fieldsOf(cleared)).toEqual(['headline']);
  });

  it('số điện thoại đã xác minh ở tài khoản được tính là đã có', async () => {
    const candidate = await registerUser('candidate');
    await User.updateOne({ _id: candidate.id }, { phone: testPhone('candidate', 1), phoneVerified: true });
    const { phone, ...body } = full;
    const res = await save(candidate, body);
    expect(res.status).toBe(200);
    expect(res.body.data.phoneVerified).toBe(true);
  });

  it('số điện thoại sai định dạng và ngày sinh ngoài khoảng bị từ chối', async () => {
    const candidate = await blankCandidate();
    for (const phone of ['12345', '0212345678', '09123456789']) {
      const res = await save(candidate, { ...full, phone });
      expect(res.status, phone).toBe(400);
      expect(fieldsOf(res)).toEqual(['phone']);
    }
    const yearsAgo = (n) => `${new Date().getUTCFullYear() - n}-01-01`;
    for (const dateOfBirth of [yearsAgo(-1), yearsAgo(10), yearsAgo(90), 'abc']) {
      const res = await save(candidate, { ...full, dateOfBirth });
      expect(res.status, dateOfBirth).toBe(400);
      expect(fieldsOf(res)).toEqual(['dateOfBirth']);
    }
    expect((await save(candidate, { ...full, dateOfBirth: yearsAgo(30) })).status).toBe(200);
  });

  it('"Thông tin chung" đang thiếu: lưu riêng từng mục khác và bật/tắt công khai vẫn thành công', async () => {
    const candidate = await blankCandidate();
    // đúng payload mà từng tab gửi (frontend/src/pages/candidate/profileMapper.js)
    const sections = {
      goal: { targetRole: 'Backend', targetCategory: null, expectedSalary: null },
      skills: { skills: [{ name: 'Git' }] },
      experience: { experiences: [{ company: 'ABC', title: 'Dev' }] },
      education: { educations: [{ school: 'ĐH Bách Khoa' }], certifications: [], languages: [] },
    };
    for (const [section, body] of Object.entries(sections)) {
      expect((await save(candidate, body)).status, section).toBe(200);
    }
    expect((await save(candidate, { isPublic: true })).status).toBe(200);
    expect((await request(app).get(`${API}/candidates/me`).set(candidate.auth)).status).toBe(200);
  });

  it('hồ sơ thiếu ô vẫn nộp đơn được', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerCandidateWithCv();
    const job = await createPublishedJob(employer);
    const res = await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({});
    expect(res.status).toBe(201);
  });
});

describe('saved-jobs', () => {
  it('lưu, liệt kê (phân trang), lưu trùng không nhân đôi, bỏ lưu', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const a = await createPublishedJob(employer, { title: 'A' });
    const b = await createPublishedJob(employer, { title: 'B' });

    for (const job of [a, b, a]) {
      const res = await request(app).post(`${API}/candidates/me/saved-jobs/${job.id}`).set(candidate.auth);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ jobId: job.id, saved: true });
    }
    const list = await request(app).get(`${API}/candidates/me/saved-jobs`).set(candidate.auth);
    expect(list.body.data.map((j) => j.title)).toEqual(['B', 'A']);
    expect(list.body.data[0]).toMatchObject({ savedByMe: true, company: { name: 'Công ty 1' } });
    expect(list.body.meta.total).toBe(2);

    const page = await request(app).get(`${API}/candidates/me/saved-jobs`).query({ limit: 1, page: 2 }).set(candidate.auth);
    expect(page.body.data.map((j) => j.title)).toEqual(['A']);

    const removed = await request(app).delete(`${API}/candidates/me/saved-jobs/${a.id}`).set(candidate.auth);
    expect(removed.body.data).toEqual({ jobId: a.id, saved: false });
    expect((await request(app).get(`${API}/candidates/me/saved-jobs`).set(candidate.auth)).body.meta.total).toBe(1);
  });

  it('tin không tồn tại: 404; tin chưa published: JOB_NOT_OPEN; tin bị xóa thì biến mất khỏi danh sách', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const job = await createPublishedJob(employer);
    const post = (id) => request(app).post(`${API}/candidates/me/saved-jobs/${id}`).set(candidate.auth);

    expect((await post('64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
    await post(job.id);

    await Job.updateOne({ _id: job.id }, { status: 'draft' });
    expect((await post(job.id)).body.error.code).toBe('JOB_NOT_OPEN');
    expect((await request(app).get(`${API}/candidates/me/saved-jobs`).set(candidate.auth)).body.data).toEqual([]);

    await request(app).delete(`${API}/jobs/${job.id}`).set(employer.auth);
    const profile = await CandidateProfile.findOne({ userId: candidate.id });
    expect(profile.savedJobIds).toHaveLength(0);
  });
});
