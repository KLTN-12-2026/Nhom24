import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Company, Job } from '../src/models/index.js';
import { JOB_LABEL } from '../src/config/constants.js';
import { API, DAY_MS, app, clearDb, createJob, jobBody, createPublishedJob, registerAdmin, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const inDays = (n) => new Date(Date.now() + n * DAY_MS).toISOString();
const agoDays = (n) => new Date(Date.now() - n * DAY_MS);
const titles = async (query) => (await request(app).get(`${API}/jobs`).query(query)).body.data.map((j) => j.title);

/** Tạo tin published rồi đặt ngày đăng / số liệu trực tiếp trong DB */
async function publish(employer, overrides = {}, patch = {}) {
  const job = await createPublishedJob(employer, overrides);
  if (Object.keys(patch).length) await Job.updateOne({ _id: job.id }, patch);
  return job;
}

describe('GET /jobs: bộ lọc kiểu trang tuyển dụng', () => {
  it('lọc khoảng lương (giao với [salaryMin, salaryMax]), tin thỏa thuận không lọt vào khi có lọc lương', async () => {
    const e = await registerUser('employer');
    await publish(e, { title: 'Thấp', salary: { min: 8000000, max: 12000000 } });
    await publish(e, { title: 'Vừa', salary: { min: 15000000, max: 25000000 } });
    await publish(e, { title: 'Cao', salary: { min: 40000000, max: 60000000 } });
    await publish(e, { title: 'Thỏa thuận', salary: { negotiable: true } });

    expect((await titles({ salaryMin: 20000000, salaryMax: 45000000 })).sort()).toEqual(['Cao', 'Vừa']);
    expect(await titles({ salaryMax: 10000000 })).toEqual(['Thấp']);
    expect((await titles({ salaryMin: 0 })).sort()).toEqual(['Cao', 'Thấp', 'Vừa']);
    expect((await request(app).get(`${API}/jobs`).query({ salaryMin: 50, salaryMax: 10 })).status).toBe(400);
  });

  it('lọc kinh nghiệm theo số năm tối thiểu mà tin yêu cầu', async () => {
    const e = await registerUser('employer');
    await publish(e, { title: 'Không yêu cầu', minYearsExperience: 0 });
    await publish(e, { title: 'Hai năm', minYearsExperience: 2, maxYearsExperience: 4 });
    await publish(e, { title: 'Sáu năm', minYearsExperience: 6 });

    expect(await titles({ experienceMax: 0 })).toEqual(['Không yêu cầu']);
    expect(await titles({ experienceMin: 1, experienceMax: 3 })).toEqual(['Hai năm']);
    expect(await titles({ experienceMin: 5 })).toEqual(['Sáu năm']);
  });

  it('lọc nhiều cấp bậc / hình thức làm việc / hợp đồng / ngành cùng lúc, có cấp manager', async () => {
    const e = await registerUser('employer');
    await publish(e, { title: 'A', level: 'manager', workMode: 'onsite', employmentType: 'full-time' });
    await publish(e, { title: 'B', level: 'intern', workMode: 'remote', employmentType: 'internship', category: 'design' });
    await publish(e, { title: 'C', level: 'senior', workMode: 'hybrid', employmentType: 'contract', category: 'sales' });

    expect(await titles({ level: 'manager' })).toEqual(['A']);
    expect((await titles({ level: ['intern', 'senior'] })).sort()).toEqual(['B', 'C']);
    expect((await titles({ workMode: ['remote', 'hybrid'] })).sort()).toEqual(['B', 'C']);
    expect(await titles({ employmentType: 'internship' })).toEqual(['B']);
    expect((await titles({ category: ['design', 'sales'] })).sort()).toEqual(['B', 'C']);
    expect((await request(app).get(`${API}/jobs`).query({ level: 'ceo' })).status).toBe(400);
  });

  it('lọc ngày đăng 24h / 7d / 30d (tin cũ chưa có publishedAt tính theo createdAt)', async () => {
    const e = await registerUser('employer');
    await publish(e, { title: 'Hôm nay' }, { publishedAt: agoDays(0.2) });
    await publish(e, { title: 'Tuần này' }, { publishedAt: agoDays(5) });
    await publish(e, { title: 'Tháng này' }, { publishedAt: agoDays(20) });
    await publish(e, { title: 'Quá cũ' }, { publishedAt: agoDays(90) });
    await publish(e, { title: 'Tin cũ không publishedAt' }); // createdAt = bây giờ

    expect((await titles({ postedWithin: '24h' })).sort()).toEqual(['Hôm nay', 'Tin cũ không publishedAt']);
    expect((await titles({ postedWithin: '7d' })).sort()).toEqual(['Hôm nay', 'Tin cũ không publishedAt', 'Tuần này']);
    expect(await titles({ postedWithin: '30d' })).toHaveLength(4);
    expect(await titles({})).toHaveLength(5);
    expect((await request(app).get(`${API}/jobs`).query({ postedWithin: '1y' })).status).toBe(400);
  });

  it('từ khóa khớp một phần tiêu đề, kỹ năng, mô tả và tên công ty; nhiều từ phải cùng khớp', async () => {
    const e1 = await registerUser('employer', 1);
    const e2 = await registerUser('employer', 2);
    await request(app).put(`${API}/companies/me`).set(e2.auth).send({ name: 'Cầu Vồng Studio' });
    await publish(e1, { title: 'Senior Developer Node.js', requiredSkills: [{ name: 'Node.js' }] });
    await publish(e1, { title: 'Kế toán tổng hợp', category: 'finance-accounting', requiredSkills: [{ name: 'MISA' }] });
    await publish(e2, { title: 'Nhân viên thiết kế', category: 'design', requiredSkills: [{ name: 'Figma' }] });

    expect(await titles({ q: 'developer' })).toEqual(['Senior Developer Node.js']);
    expect(await titles({ q: 'misa' })).toEqual(['Kế toán tổng hợp']);
    expect(await titles({ q: 'cầu vồng' })).toEqual(['Nhân viên thiết kế']);
    expect(await titles({ q: 'senior node' })).toEqual(['Senior Developer Node.js']);
    expect(await titles({ q: 'senior figma' })).toEqual([]);
    expect(await titles({ q: 'c++ (' })).toEqual([]); // ký tự regex không làm lỗi
  });

  it('sắp xếp mới nhất theo ngày đăng, lương cao và hạn gần; phân trang giữ đúng tổng', async () => {
    const e = await registerUser('employer');
    await publish(e, { title: 'Cũ nhưng lương cao', salary: { min: 1, max: 90 }, deadline: inDays(40) }, { publishedAt: agoDays(10) });
    await publish(e, { title: 'Mới', salary: { min: 1, max: 20 }, deadline: inDays(30) }, { publishedAt: agoDays(1) });
    await publish(e, { title: 'Hạn gần', salary: { min: 1, max: 50 }, deadline: inDays(2) }, { publishedAt: agoDays(5) });

    expect(await titles({ sort: 'newest' })).toEqual(['Mới', 'Hạn gần', 'Cũ nhưng lương cao']);
    expect(await titles({ sort: 'salary' })).toEqual(['Cũ nhưng lương cao', 'Hạn gần', 'Mới']);
    expect(await titles({ sort: 'deadline' })).toEqual(['Hạn gần', 'Mới', 'Cũ nhưng lương cao']);

    const page = await request(app).get(`${API}/jobs`).query({ sort: 'salary', limit: 2, page: 2 });
    expect(page.body.data.map((j) => j.title)).toEqual(['Mới']);
    expect(page.body.meta).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });
});

describe('nhãn Mới / Gấp / Hot và các trường tính ở API', () => {
  it('Mới khi đăng chưa quá 3 ngày, Gấp khi hạn còn dưới 7 ngày, Hot theo số đơn hoặc lượt xem', async () => {
    const e = await registerUser('employer');
    const fresh = await publish(e, { title: 'Mới', deadline: inDays(30) }, { publishedAt: agoDays(1) });
    const urgent = await publish(e, { title: 'Gấp', deadline: inDays(3) }, { publishedAt: agoDays(10) });
    const hotApps = await publish(e, { title: 'Hot đơn', deadline: inDays(30) }, { publishedAt: agoDays(10), applicationsCount: JOB_LABEL.HOT_APPLICATIONS });
    const hotViews = await publish(e, { title: 'Hot xem', deadline: inDays(30) }, { publishedAt: agoDays(10), viewsCount: JOB_LABEL.HOT_VIEWS });
    const plain = await publish(e, { title: 'Thường', deadline: inDays(30) }, { publishedAt: agoDays(10) });
    const all = await publish(e, { title: 'Đủ cả ba', deadline: inDays(2) }, { publishedAt: agoDays(0.5), applicationsCount: 99 });

    const labelsOf = async () => {
      const res = await request(app).get(`${API}/jobs`).query({ limit: 50 });
      return Object.fromEntries(res.body.data.map((j) => [j.title, j.labels]));
    };
    const labels = await labelsOf();
    expect(labels['Mới']).toEqual(['new']);
    expect(labels['Gấp']).toEqual(['urgent']);
    expect(labels['Hot đơn']).toEqual(['hot']);
    expect(labels['Hot xem']).toEqual(['hot']);
    expect(labels['Thường']).toEqual([]);
    expect([...labels['Đủ cả ba']].sort()).toEqual(['hot', 'new', 'urgent']);
    expect([fresh, urgent, hotApps, hotViews, plain, all]).toHaveLength(6);
  });

  it('trả postedAt, benefitList (suy ra từ benefits cho tin cũ), maxYearsExperience, và tin không published không có nhãn', async () => {
    const e = await registerUser('employer');
    const job = await createJob(e, {
      title: 'Có mảng quyền lợi',
      benefitList: ['Thưởng tháng 13', 'Bảo hiểm sức khỏe'],
      howToApply: 'Nộp CV qua hệ thống',
      minYearsExperience: 1,
      maxYearsExperience: 3,
    });
    expect(job).toMatchObject({ benefitList: ['Thưởng tháng 13', 'Bảo hiểm sức khỏe'], howToApply: 'Nộp CV qua hệ thống', maxYearsExperience: 3 });
    expect(job.labels).toEqual([]); // draft
    expect(job.postedAt).toBeTruthy();

    const legacy = await publish(e, { title: 'Tin cũ', benefits: '- Thưởng Tết\n- Du lịch hằng năm' });
    const res = await request(app).get(`${API}/jobs/${legacy.id}`);
    expect(res.body.data.benefitList).toEqual(['Thưởng Tết', 'Du lịch hằng năm']);
  });

  it('kinh nghiệm tối đa nhỏ hơn tối thiểu bị từ chối khi tạo tin', async () => {
    const e = await registerUser('employer');
    const res = await request(app)
      .post(`${API}/jobs`)
      .set(e.auth)
      .send(jobBody({ minYearsExperience: 5, maxYearsExperience: 2 }));
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('maxYearsExperience');
  });

  it('ngày đăng ghi nhận lúc published lần đầu (employer tự duyệt hoặc admin duyệt), mở lại tin không đổi ngày', async () => {
    const e = await registerUser('employer');
    const admin = await registerAdmin();
    const job = await createJob(e);
    await request(app).patch(`${API}/jobs/${job.id}/status`).set(e.auth).send({ status: 'pending' });
    expect((await Job.findById(job.id)).publishedAt).toBeUndefined();

    await request(app).patch(`${API}/admin/jobs/${job.id}/review`).set(admin.auth).send({ decision: 'approve' });
    const first = (await Job.findById(job.id)).publishedAt;
    expect(first).toBeInstanceOf(Date);

    await request(app).patch(`${API}/jobs/${job.id}/status`).set(e.auth).send({ status: 'closed' });
    await request(app).patch(`${API}/jobs/${job.id}/status`).set(e.auth).send({ status: 'published' });
    expect((await Job.findById(job.id)).publishedAt).toEqual(first);
  });
});

describe('GET /jobs/:id: tin tương tự và lượt xem', () => {
  it('trả tối đa 6 tin tương tự cùng ngành hoặc chung kỹ năng, xếp theo độ giống, bỏ tin chính nó và tin không mở', async () => {
    const e = await registerUser('employer');
    const main = await publish(e, {
      title: 'Chính', city: 'Hà Nội', level: 'junior',
      requiredSkills: [{ name: 'React' }, { name: 'TypeScript' }],
    });
    const best = await publish(e, { title: 'Giống nhất', city: 'Hà Nội', level: 'junior', requiredSkills: [{ name: 'React' }, { name: 'TypeScript' }] });
    const sameSkillOtherCategory = await publish(e, { title: 'Chung skill khác ngành', category: 'design', requiredSkills: [{ name: 'React' }] });
    await publish(e, { title: 'Khác ngành khác skill', category: 'sales', requiredSkills: [{ name: 'Đàm phán' }] });
    await publish(e, { title: 'Đã hết hạn', deadline: inDays(30) }, { deadline: agoDays(1) });
    await Job.updateOne({ _id: (await createJob(e, { title: 'Nháp cùng ngành' })).id }, { status: 'draft' });
    for (let i = 0; i < 8; i += 1) await publish(e, { title: `Cùng ngành ${i}`, requiredSkills: [{ name: 'Vue' }] });

    const res = await request(app).get(`${API}/jobs/${main.id}`);
    const similar = res.body.data.similarJobs;
    expect(similar).toHaveLength(6);
    expect(similar[0].id).toBe(best.id);
    const ids = similar.map((j) => j.id);
    expect(ids).not.toContain(main.id);
    const everyTitle = similar.map((j) => j.title);
    expect(everyTitle).not.toContain('Đã hết hạn');
    expect(everyTitle).not.toContain('Nháp cùng ngành');
    expect(everyTitle).not.toContain('Khác ngành khác skill');
    expect(ids).toContain(sameSkillOtherCategory.id); // chung kỹ năng nên đứng trước các tin chỉ cùng ngành
    expect(similar[0].company.name).toBe('Công ty 1');
    expect(similar[0]).toHaveProperty('labels');
  });

  it('khách tăng viewsCount, chủ tin và admin xem thì không; chi tiết kèm openJobsCount của công ty', async () => {
    const e = await registerUser('employer');
    const admin = await registerAdmin();
    const job = await publish(e, { title: 'Một' });
    await publish(e, { title: 'Hai' });

    const guest = await request(app).get(`${API}/jobs/${job.id}`);
    expect(guest.body.data.viewsCount).toBe(1);
    expect(guest.body.data.company.openJobsCount).toBe(2);
    await request(app).get(`${API}/jobs/${job.id}`).set(e.auth);
    await request(app).get(`${API}/jobs/${job.id}`).set(admin.auth);
    expect((await Job.findById(job.id)).viewsCount).toBe(1);
  });
});

describe('GET /companies', () => {
  async function setupCompanies() {
    const a = await registerUser('employer', 1);
    const b = await registerUser('employer', 2);
    const c = await registerUser('employer', 3);
    await registerUser('employer', 4); // không có tin: không xuất hiện
    await request(app).put(`${API}/companies/me`).set(a.auth).send({ name: 'An Phát', industry: 'Phần mềm', city: 'Hà Nội' });
    await request(app).put(`${API}/companies/me`).set(b.auth).send({ name: 'Bình Minh', industry: 'Marketing', city: 'Hồ Chí Minh' });
    await request(app).put(`${API}/companies/me`).set(c.auth).send({ name: 'Cát Tường', industry: 'Phần mềm', city: 'Hồ Chí Minh', description: 'Chuyên làm ứng dụng bán lẻ' });
    await publish(a, { title: 'A1' });
    await publish(b, { title: 'B1' });
    await publish(b, { title: 'B2' });
    await publish(b, { title: 'B3' });
    await publish(c, { title: 'C1' });
    await publish(c, { title: 'C2' });
    await publish(c, { title: 'C hết hạn' }, { deadline: agoDays(1) });
    return { a, b, c };
  }

  it('công khai, chỉ công ty đang tuyển, nhiều tin nhất trước, kèm openJobsCount và không lộ ownerId', async () => {
    await setupCompanies();
    const res = await request(app).get(`${API}/companies`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((c) => [c.name, c.openJobsCount])).toEqual([['Bình Minh', 3], ['Cát Tường', 2], ['An Phát', 1]]);
    expect(res.body.data[0]).not.toHaveProperty('ownerId');
    expect(res.body.data[0].id).toBeTruthy();
    expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 3, totalPages: 1 });
  });

  it('lọc ngành, thành phố, từ khóa và phân trang', async () => {
    await setupCompanies();
    const names = async (query) => (await request(app).get(`${API}/companies`).query(query)).body.data.map((c) => c.name);

    expect(await names({ industry: 'phần mềm' })).toEqual(['Cát Tường', 'An Phát']);
    expect(await names({ city: 'hồ chí minh' })).toEqual(['Bình Minh', 'Cát Tường']);
    expect(await names({ q: 'bán lẻ' })).toEqual(['Cát Tường']); // khớp mô tả
    expect(await names({ q: 'bình' })).toEqual(['Bình Minh']);
    expect(await names({ industry: 'Phần mềm', city: 'Hà Nội' })).toEqual(['An Phát']);
    expect(await names({ industry: '', city: '' })).toHaveLength(3);

    const page2 = await request(app).get(`${API}/companies`).query({ limit: 2, page: 2 });
    expect(page2.body.data.map((c) => c.name)).toEqual(['An Phát']);
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect((await request(app).get(`${API}/companies`).query({ page: 0 })).status).toBe(400);
  });

  it('GET /companies/:id có openJobsCount; employer cập nhật năm thành lập, phúc lợi, thẻ công nghệ', async () => {
    const { a } = await setupCompanies();
    const put = await request(app)
      .put(`${API}/companies/me`)
      .set(a.auth)
      .send({ foundedYear: 2014, benefits: ['Thưởng tháng 13', 'Du lịch hằng năm'], tags: ['Java', 'AWS'] });
    expect(put.status).toBe(200);
    expect(put.body.data).toMatchObject({ foundedYear: 2014, benefits: ['Thưởng tháng 13', 'Du lịch hằng năm'], tags: ['Java', 'AWS'] });

    const company = await Company.findOne({ name: 'An Phát' });
    const pub = await request(app).get(`${API}/companies/${company.id}`);
    expect(pub.body.data).toMatchObject({ openJobsCount: 1, foundedYear: 2014, tags: ['Java', 'AWS'] });
    expect(pub.body.data.jobs[0]).toHaveProperty('labels');

    const bad = await request(app).put(`${API}/companies/me`).set(a.auth).send({ foundedYear: 3000 });
    expect(bad.status).toBe(400);
  });
});

describe('GET /meta/stats và /meta/industries', () => {
  it('thống kê tin đang tuyển, công ty, ngành, thành phố; ngành kèm số tin (nhiều nhất trước)', async () => {
    const e1 = await registerUser('employer', 1);
    const e2 = await registerUser('employer', 2);
    await registerUser('employer', 3); // công ty không có tin
    await publish(e1, { title: '1', city: 'Hà Nội', category: 'it-software' });
    await publish(e1, { title: '2', city: 'Hà Nội', category: 'it-software' });
    await publish(e2, { title: '3', city: 'Đà Nẵng', category: 'design' });
    await publish(e2, { title: 'Hết hạn', city: 'Cần Thơ', category: 'sales' }, { deadline: agoDays(1) });
    await createJob(e2, { title: 'Nháp', city: 'Huế', category: 'sales' });

    const stats = await request(app).get(`${API}/meta/stats`);
    expect(stats.status).toBe(200);
    expect(stats.body.data).toEqual({ openJobs: 3, companies: 2, industries: 2, cities: 2 });

    const industries = await request(app).get(`${API}/meta/industries`);
    expect(industries.body.data).toEqual([
      { category: 'it-software', name: 'Phần mềm', jobCount: 2 },
      { category: 'design', name: 'Thiết kế', jobCount: 1 },
    ]);
  });

  it('CSDL trống: các số bằng 0 và danh sách ngành rỗng', async () => {
    expect((await request(app).get(`${API}/meta/stats`)).body.data).toEqual({ openJobs: 0, companies: 0, industries: 0, cities: 0 });
    expect((await request(app).get(`${API}/meta/industries`)).body.data).toEqual([]);
  });
});
