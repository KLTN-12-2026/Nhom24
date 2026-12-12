import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JOB_CATEGORY, JOB_CATEGORY_LABEL } from '../src/config/constants.js';
import { Company, Job, User } from '../src/models/index.js';
import { normalizeCity } from '../src/utils/provinces.js';
import { DEMO_DIR, embedSeedData, readDemoJobs, seed } from '../scripts/seed.js';
import { API, app, clearDb, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const demoCompanies = JSON.parse(fs.readFileSync(path.join(DEMO_DIR, 'companies.json'), 'utf8'));
const demoJobs = readDemoJobs();

describe('data/demo: chất lượng dữ liệu nguồn', () => {
  it('19 công ty hư cấu (v1.14: thêm 1 công ty chưa xác minh), mỗi công ty một employer employerN@demo.com / Employer@123, đủ 12 nhóm ngành', () => {
    expect(demoCompanies).toHaveLength(19);
    expect(new Set(demoCompanies.map((c) => c.email)).size).toBe(19);
    expect(new Set(demoCompanies.map((c) => c.company.name)).size).toBe(19);
    for (const c of demoCompanies) {
      expect(c.email).toMatch(/^employer\d+@demo\.com$/);
      expect(c.password).toBe('Employer@123');
      expect(c.role).toBe('employer');
      expect(c.company.description.length).toBeGreaterThan(150);
      expect(c.company.benefits.length).toBeGreaterThanOrEqual(3);
      expect(c.company.tags.length).toBeGreaterThanOrEqual(3);
      expect(c.company.foundedYear).toBeGreaterThan(1990);
    }
    const labels = new Set(Object.values(JOB_CATEGORY_LABEL));
    const industries = new Set(demoCompanies.map((c) => c.company.industry));
    for (const industry of industries) expect(labels.has(industry), industry).toBe(true);
    expect(industries.size).toBeGreaterThanOrEqual(11);
  });

  it('60-70 tin, mô tả/yêu cầu/quyền lợi dài và không lặp giữa các tin, đủ cấp bậc, hình thức, trạng thái', () => {
    expect(demoJobs.length).toBeGreaterThanOrEqual(60);
    expect(demoJobs.length).toBeLessThanOrEqual(70);

    const employers = new Set(demoCompanies.map((c) => c.email));
    expect(new Set(demoJobs.map((j) => `${j.employerEmail}|${j.title}`)).size).toBe(demoJobs.length);
    expect(new Set(demoJobs.map((j) => j.description)).size).toBe(demoJobs.length);
    expect(new Set(demoJobs.map((j) => j.requirements)).size).toBe(demoJobs.length);
    expect(new Set(demoJobs.map((j) => j.howToApply)).size).toBe(demoJobs.length);
    // Mỗi dòng quyền lợi và mỗi đoạn mở đầu mô tả không được dùng chung nguyên văn giữa quá nửa số tin
    const openings = demoJobs.map((j) => j.description.split('\n')[0]);
    expect(new Set(openings).size).toBe(demoJobs.length);

    for (const job of demoJobs) {
      expect(employers.has(job.employerEmail), job.title).toBe(true);
      expect(job.description.length, job.title).toBeGreaterThan(500);
      expect(job.requirements.length, job.title).toBeGreaterThan(200);
      expect(job.benefitList.length, job.title).toBeGreaterThanOrEqual(4);
      expect(job.howToApply.length, job.title).toBeGreaterThan(40);
      expect(JOB_CATEGORY).toContain(job.category);
      expect(job.requiredSkills.length).toBeGreaterThanOrEqual(2);
      if (job.salary.negotiable) {
        expect(job.salary.min).toBeNull();
      } else {
        expect(job.salary.max).toBeGreaterThanOrEqual(job.salary.min);
        expect(job.salary.min).toBeGreaterThanOrEqual(3_000_000); // thực tập sinh thấp nhất
        expect(job.salary.max).toBeLessThanOrEqual(100_000_000);
      }
      expect(job.maxYearsExperience ?? Infinity).toBeGreaterThanOrEqual(job.minYearsExperience);
    }

    const distinct = (field) => new Set(demoJobs.map((j) => j[field]));
    expect(distinct('level')).toEqual(new Set(['intern', 'fresher', 'junior', 'middle', 'senior', 'lead', 'manager']));
    expect(distinct('workMode')).toEqual(new Set(['onsite', 'hybrid', 'remote']));
    expect(distinct('employmentType').size).toBeGreaterThanOrEqual(5);
    expect(distinct('category').size).toBe(13);
    expect(distinct('city').size).toBeGreaterThanOrEqual(10);
    for (const city of distinct('city')) expect(normalizeCity(city), city).toBe(city); // v1.17: đúng tên chuẩn
    expect(demoJobs.some((j) => j.salary.negotiable)).toBe(true);

    const published = demoJobs.filter((j) => j.status === 'published');
    expect(published.length / demoJobs.length).toBeGreaterThan(0.8);
    for (const status of ['pending', 'draft', 'closed']) expect(demoJobs.some((j) => j.status === status), status).toBe(true);
    expect(published.some((j) => j.deadlineInDays < 0)).toBe(true); // đã hết hạn
  });
});

describe('seed --demo', () => {
  it('nạp 19 công ty + employer, 60-70 tin; đăng nhập employer demo được; chạy lại không trùng', async () => {
    const baseline = await seed();
    const first = await seed({ demo: true });
    expect(first.createdUsers).toHaveLength(19);
    expect(first.createdJobs).toHaveLength(demoJobs.length);
    expect(await Company.countDocuments()).toBe((await User.countDocuments({ role: 'employer' })));
    expect(await Company.countDocuments()).toBe(2 + 19 + 1); // +1: công ty chưa xác minh của seedModeration (v1.27)
    expect(await Job.countDocuments()).toBe(baseline.createdJobs.length + demoJobs.length + 4); // +4: tin kiểm duyệt mẫu (v1.27)

    for (const n of [3, 12, 20]) {
      const res = await request(app).post(`${API}/auth/login`).send({ email: `employer${n}@demo.com`, password: 'Employer@123' });
      expect(res.status, `employer${n}`).toBe(200);
      expect(res.body.data.user.role).toBe('employer');
    }

    const again = await seed({ demo: true });
    expect(again.createdUsers).toEqual([]);
    expect(again.createdJobs).toEqual([]);
    expect(await Job.countDocuments()).toBe(baseline.createdJobs.length + demoJobs.length + 4); // +4: tin kiểm duyệt mẫu (v1.27)
  });

  it('kết hợp --reset và --full; --full vẫn rải tin chỉ cho employer của bộ mặc định', async () => {
    await seed({ demo: true });
    await User.create({ email: 'stale@x.com', passwordHash: 'x', fullName: 'Cũ', role: 'candidate' });

    const res = await seed({ reset: true, full: true, demo: true });
    expect(await User.exists({ email: 'stale@x.com' })).toBeNull();
    expect(res.createdJobs.length).toBe(10 + 30 + demoJobs.length);

    const extra = await Job.find({ employerId: (await User.findOne({ email: 'employer1@demo.com' }))._id });
    const demoOwners = new Set(demoCompanies.map((c) => c.email));
    const owners = await User.find({ _id: { $in: (await Job.distinct('employerId')) } });
    expect(owners.filter((u) => !demoOwners.has(u.email) && u.email !== 'employer-unverified@demo.com').map((u) => u.email).sort()).toEqual(['employer1@demo.com', 'employer2@demo.com']);
    expect(extra.length).toBeGreaterThanOrEqual(10);
  });

  it('chế độ mặc định không nạp dữ liệu demo', async () => {
    await seed();
    expect(await User.exists({ email: 'employer3@demo.com' })).toBeNull();
    expect(await Job.countDocuments()).toBeLessThan(30);
  });

  it('API thể hiện đúng dữ liệu demo: nhãn, ngày đăng, thống kê, ngành, công ty, lọc', async () => {
    await seed({ demo: true });
    const list = await request(app).get(`${API}/jobs`).query({ limit: 50 });
    const published = demoJobs.filter((j) => j.status === 'published' && j.deadlineInDays >= 0);
    // tin mặc định (10 tin, một vài pending/draft) cộng tin demo còn hạn
    expect(list.body.meta.total).toBeGreaterThanOrEqual(published.length);

    const labels = list.body.data.flatMap((j) => j.labels);
    for (const label of ['new', 'urgent', 'hot']) expect(labels, label).toContain(label);

    // Mới nhất trước: ngày đăng không tăng dần
    const posted = list.body.data.map((j) => new Date(j.postedAt).getTime());
    expect(posted).toEqual([...posted].sort((a, b) => b - a));

    const stats = (await request(app).get(`${API}/meta/stats`)).body.data;
    expect(stats.openJobs).toBe(list.body.meta.total);
    expect(stats.companies).toBeGreaterThanOrEqual(18);
    expect(stats.industries).toBeGreaterThanOrEqual(13);
    expect(stats.cities).toBeGreaterThanOrEqual(5);

    const industries = (await request(app).get(`${API}/meta/industries`)).body.data;
    expect(industries.reduce((sum, i) => sum + i.jobCount, 0)).toBe(stats.openJobs);

    const companies = await request(app).get(`${API}/companies`).query({ limit: 50 });
    expect(companies.body.meta.total).toBeGreaterThanOrEqual(18);
    const counts = companies.body.data.map((c) => c.openJobsCount);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));

    const remoteSenior = await request(app).get(`${API}/jobs`).query({ workMode: 'remote', level: 'senior' });
    expect(remoteSenior.body.data.every((j) => j.workMode === 'remote' && j.level === 'senior')).toBe(true);
    expect(remoteSenior.body.data.length).toBeGreaterThan(0);

    const detail = await request(app).get(`${API}/jobs/${list.body.data[0].id}`);
    expect(detail.body.data.similarJobs.length).toBeGreaterThan(0);
    expect(detail.body.data.similarJobs.length).toBeLessThanOrEqual(6);
    expect(detail.body.data.benefitList.length).toBeGreaterThanOrEqual(3);
  });

  it('--embed trên dữ liệu demo dùng provider mock, không gọi LLM thật', async () => {
    await seed({ demo: true });
    const stats = await embedSeedData({ batchSize: 25 });
    expect(stats.jobs.failed).toBe(0);
    expect(stats.jobs.embedded).toBe(await Job.countDocuments());
  });
});
