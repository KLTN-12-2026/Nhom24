import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Company, Job } from '../src/models/index.js';
import { backfillSearchFields } from '../scripts/seed.js';
import { foldText } from '../src/utils/text.js';
import { API, app, clearDb, createPublishedJob, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const jobTitles = async (q) => (await request(app).get(`${API}/jobs`).query({ q })).body.data.map((j) => j.title);
const companyNames = async (q) => (await request(app).get(`${API}/companies`).query({ q })).body.data.map((c) => c.name);

describe('foldText', () => {
  it('bỏ dấu, đ thành d, chữ thường, gộp khoảng trắng', () => {
    expect(foldText('  Kế   toán Trưởng Đà Nẵng ')).toBe('ke toan truong da nang');
    expect(foldText(null)).toBe('');
  });
});

describe('Tìm kiếm không dấu', () => {
  it('GET /jobs?q= khớp "ke toan" với "Kế toán" ở tiêu đề và mô tả, và ngược lại', async () => {
    const e = await registerUser('employer');
    await createPublishedJob(e, { title: 'Kế toán tổng hợp' });
    await createPublishedJob(e, { title: 'Nhân viên hỗ trợ', description: 'Phối hợp cùng phòng kế toán để đối soát' });
    await createPublishedJob(e, { title: 'Lập trình viên' });

    expect((await jobTitles('ke toan')).sort()).toEqual(['Kế toán tổng hợp', 'Nhân viên hỗ trợ']);
    expect(await jobTitles('KẾ TOÁN')).toHaveLength(2);
    expect(await jobTitles('Kế toán')).toHaveLength(2);
    expect(await jobTitles('lap trinh')).toEqual(['Lập trình viên']);
  });

  it('GET /jobs?q= khớp tên công ty không dấu', async () => {
    const e = await registerUser('employer');
    await Company.findOne({ ownerId: e.id }).then((c) => c.set({ name: 'Công ty Đông Phương' }).save());
    await createPublishedJob(e, { title: 'Bất kỳ' });
    expect(await jobTitles('dong phuong')).toEqual(['Bất kỳ']);
    expect(await jobTitles('tay phuong')).toEqual([]);
  });

  it('GET /companies?q= khớp tên và mô tả không dấu, không lộ trường tìm kiếm', async () => {
    const e = await registerUser('employer');
    const company = await Company.findOne({ ownerId: e.id });
    company.set({ name: 'Ngân hàng Việt', description: 'Dịch vụ tài chính cho doanh nghiệp' });
    await company.save();
    await createPublishedJob(e);

    expect(await companyNames('ngan hang')).toEqual(['Ngân hàng Việt']);
    expect(await companyNames('tai chinh')).toEqual(['Ngân hàng Việt']);
    expect(await companyNames('xay dung')).toEqual([]);
    const [item] = (await request(app).get(`${API}/companies`)).body.data;
    expect(item).not.toHaveProperty('nameSearch');
    expect(item).not.toHaveProperty('descriptionSearch');
    const detail = (await request(app).get(`${API}/companies/${company.id}`)).body.data;
    expect(detail).not.toHaveProperty('nameSearch');
    expect(detail.jobs[0]).not.toHaveProperty('titleSearch');
  });

  it('sửa tiêu đề thì trường tìm kiếm cập nhật; backfillSearchFields bù cho dữ liệu cũ', async () => {
    const e = await registerUser('employer');
    const job = await createPublishedJob(e, { title: 'Marketing' });
    await Job.updateOne({ _id: job.id }, { $unset: { titleSearch: 1, descriptionSearch: 1 }, title: 'Chuyên viên Truyền thông' });
    await Company.updateMany({}, { $unset: { nameSearch: 1 } });

    // v1.13: chỉ khớp trên trường không dấu nên dữ liệu cũ chưa có trường này cần backfill mới tìm được
    expect(await jobTitles('truyen thong')).toHaveLength(0);

    expect(await backfillSearchFields()).toEqual({ jobs: 1, companies: 1 });
    expect(await jobTitles('truyen thong')).toHaveLength(1);
    expect((await Job.findById(job.id).select('+titleSearch')).titleSearch).toBe('chuyen vien truyen thong');
  });
});

describe('Tìm kiếm theo từ nguyên vẹn và độ liên quan (v1.13)', () => {
  it('"ke toan" không khớp "kế hoạch", mọi từ phải nguyên vẹn', async () => {
    const e = await registerUser('employer');
    await createPublishedJob(e, { title: 'Chuyên viên kế hoạch', description: 'Lập kế hoạch kinh doanh quý' });
    await createPublishedJob(e, { title: 'Kế toán viên' });
    await createPublishedJob(e, { title: 'Trưởng phòng toang hoang', description: 'Không liên quan' });

    expect(await jobTitles('ke toan')).toEqual(['Kế toán viên']);
    expect((await jobTitles('hoach')).sort()).toEqual(['Chuyên viên kế hoạch']);
    // v1.14: từ CUỐI khớp theo tiền tố ("toan" khớp "toang"), các từ đầu vẫn phải nguyên vẹn
    expect((await jobTitles('toan')).sort()).toEqual(['Kế toán viên', 'Trưởng phòng toang hoang']);
    expect(await jobTitles('kinh')).toEqual(['Chuyên viên kế hoạch']);
    expect(await jobTitles('kin')).toEqual(['Chuyên viên kế hoạch']); // "kin" là tiền tố của "kinh"
    expect(await jobTitles('kin doanh')).toEqual([]); // từ đầu "kin" chưa nguyên vẹn nên không khớp
    expect(await jobTitles('toa ke')).toEqual([]); // "toa" không phải từ nguyên vẹn
  });

  it('v1.14: "dev" khớp "developer" nhưng "ke toan" vẫn không khớp "kế hoạch"', async () => {
    const e = await registerUser('employer');
    await createPublishedJob(e, { title: 'Senior Developer', description: 'Viết code' });
    await createPublishedJob(e, { title: 'Chuyên viên kế hoạch', description: 'Lập kế hoạch' });
    await createPublishedJob(e, { title: 'Nhân viên kế toán', description: 'Sổ sách' });

    expect(await jobTitles('dev')).toEqual(['Senior Developer']);
    expect(await jobTitles('developer')).toEqual(['Senior Developer']);
    expect(await jobTitles('senior dev')).toEqual(['Senior Developer']);
    expect(await jobTitles('sen dev')).toEqual([]); // từ đầu phải nguyên vẹn
    expect(await jobTitles('ke toan')).toEqual(['Nhân viên kế toán']);
    expect(await jobTitles('ke toa')).toEqual(['Nhân viên kế toán']);
  });

  it('xếp theo độ liên quan: tiêu đề > kỹ năng > mô tả; sort khác vẫn dùng được; mặc định khi có q', async () => {
    const e = await registerUser('employer');
    await createPublishedJob(e, { title: 'Nhân viên hỗ trợ', description: 'Dùng excel hằng ngày' });
    await createPublishedJob(e, { title: 'Kế toán', description: 'Sổ sách', requiredSkills: [{ name: 'Word' }] });
    await createPublishedJob(e, { title: 'Phân tích dữ liệu', requiredSkills: [{ name: 'Excel' }] });
    await createPublishedJob(e, { title: 'Chuyên viên Excel nâng cao', requiredSkills: [{ name: 'Word' }] });

    expect(await jobTitles('excel')).toEqual(['Chuyên viên Excel nâng cao', 'Phân tích dữ liệu', 'Nhân viên hỗ trợ']);
    const explicit = await request(app).get(`${API}/jobs`).query({ q: 'excel', sort: 'relevance' });
    expect(explicit.body.data.map((j) => j.title)[0]).toBe('Chuyên viên Excel nâng cao');
    const newest = await request(app).get(`${API}/jobs`).query({ q: 'excel', sort: 'newest' });
    expect(newest.body.data).toHaveLength(3);
    // không có q thì relevance coi như newest, không lỗi
    expect((await request(app).get(`${API}/jobs`).query({ sort: 'relevance' })).status).toBe(200);
  });

  it('cụm từ liền nhau trong tiêu đề xếp trước; phân trang giữ đúng thứ tự và tổng', async () => {
    const e = await registerUser('employer');
    await createPublishedJob(e, { title: 'Toán rời rạc và kế hoạch giảng dạy' });
    await createPublishedJob(e, { title: 'Kế toán trưởng' });
    await createPublishedJob(e, { title: 'Giảng viên kế toán', description: 'x' });
    const page1 = await request(app).get(`${API}/jobs`).query({ q: 'ke toan', limit: 1, page: 1 });
    const page2 = await request(app).get(`${API}/jobs`).query({ q: 'ke toan', limit: 1, page: 2 });
    expect(page1.body.meta.total).toBe(3);
    expect(page1.body.data[0].title).toBe('Kế toán trưởng'); // cụm từ + tiêu đề bắt đầu bằng từ khóa
    expect(page2.body.data[0].title).toBe('Giảng viên kế toán');
  });

  it('GET /companies?q= nguyên vẹn, tên xếp trước mô tả; sort=jobs đổi thứ tự', async () => {
    const a = await registerUser('employer');
    const b = await registerUser('employer', 2);
    await Company.findOne({ ownerId: a.id }).then((c) => c.set({ name: 'Xưởng Gỗ Nam', description: 'Nhà cung cấp ngân hàng thiết bị' }).save());
    await Company.findOne({ ownerId: b.id }).then((c) => c.set({ name: 'Ngân hàng Bắc', description: 'Tài chính' }).save());
    await createPublishedJob(a);
    await createPublishedJob(a, { title: 'Tin thứ hai' });
    await createPublishedJob(b);

    expect(await companyNames('ngan hang')).toEqual(['Ngân hàng Bắc', 'Xưởng Gỗ Nam']);
    const byJobs = await request(app).get(`${API}/companies`).query({ q: 'ngan hang', sort: 'jobs' });
    expect(byJobs.body.data.map((c) => c.name)).toEqual(['Xưởng Gỗ Nam', 'Ngân hàng Bắc']);
    expect(await companyNames('ngan')).toHaveLength(2);
    expect(await companyNames('nga')).toHaveLength(2); // v1.14: từ cuối khớp tiền tố
    expect(await companyNames('ng hang')).toEqual([]); // từ đầu phải nguyên vẹn
    expect((await request(app).get(`${API}/companies`).query({ sort: 'abc' })).status).toBe(400);
  });
});
