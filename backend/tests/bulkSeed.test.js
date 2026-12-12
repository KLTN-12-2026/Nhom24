// Bộ sinh dữ liệu demo cỡ lớn: kiểm tra hàm thuần, không cần database
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JOB_CATEGORY, JOB_STATUS } from '../src/config/constants.js';
import { env } from '../src/config/env.js';
import { CandidateProfile, Company, Job } from '../src/models/index.js';
import { checkJobContent } from '../src/modules/jobs/autoCheck.js';
import { normalizeCity } from '../src/utils/provinces.js';
import { BLOCKED_NAMES, CATEGORIES } from '../scripts/bulk/catalog.js';
import { generateBulk, isBlockedName, labelsCsv, summarize } from '../scripts/bulk/generate.js';
import { assertSafeTarget, parseBulkArgs } from '../scripts/bulk/bulkSeed.js';

const NOW = new Date('2026-12-11T00:00:00Z');
const OPTIONS = { companies: 60, jobs: 600, candidates: 300, seed: 42, now: NOW };
const data = generateBulk(OPTIONS);

const catalog = JSON.parse(fs.readFileSync(new URL('../src/ai/data/skillAliases.json', import.meta.url), 'utf8'));
const KNOWN_SKILLS = new Set(catalog.map((s) => s.normalized));

describe('sinh dữ liệu demo cỡ lớn', () => {
  it('cùng hạt giống cho cùng kết quả, khác hạt giống cho kết quả khác', () => {
    expect(generateBulk(OPTIONS)).toEqual(data);
    expect(generateBulk({ ...OPTIONS, seed: 7 }).companies[0].company.name).not.toBe(data.companies[0].company.name);
  });

  it('đúng số lượng, email @example.com không trùng, tên công ty và tiêu đề trong một công ty không trùng', () => {
    expect(data.companies).toHaveLength(60);
    expect(data.jobs).toHaveLength(600);
    expect(data.candidates).toHaveLength(300);
    const emails = [...data.companies.map((c) => c.employer.email), ...data.candidates.map((c) => c.email)];
    expect(new Set(emails).size).toBe(emails.length);
    for (const email of emails) expect(email).toMatch(/^bulk\.s42\.(ntd|uv)\d{4}@example\.com$/);
    expect(new Set(data.companies.map((c) => c.company.name)).size).toBe(60);
    expect(new Set(data.jobs.map((j) => `${j.employerEmail}|${j.title}`)).size).toBe(600);
    const pairs = data.applications.map((a) => `${a.candidateEmail}|${a.jobIndex}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it('không có tên trong danh sách chặn, kể cả khi sinh số công ty tối đa', () => {
    for (const name of BLOCKED_NAMES) expect(isBlockedName(`Công ty TNHH ${name}`), name).toBe(true);
    for (const { company } of generateBulk({ ...OPTIONS, companies: 500, jobs: 0, candidates: 0 }).companies) {
      expect(isBlockedName(company.name), company.name).toBe(false);
    }
  });

  it('kỹ năng (cả trong danh mục nguồn) đều nằm trong danh mục kỹ năng', () => {
    const used = [
      ...Object.values(CATEGORIES).flatMap((c) => c.roles.flatMap((r) => [...r.req, ...r.nice])),
      ...data.jobs.flatMap((j) => [...j.requiredSkills, ...j.niceToHaveSkills].map((s) => s.normalized)),
      ...data.candidates.flatMap((c) => c.profile.skills.map((s) => s.normalized)),
    ];
    expect([...new Set(used.filter((s) => !KNOWN_SKILLS.has(s)))]).toEqual([]);
  });

  it('tin hợp lệ với mô hình, qua được bộ kiểm tra nội dung, đa số còn hạn', () => {
    const id = '507f1f77bcf86cd799439011';
    for (const job of data.jobs) {
      expect(JOB_CATEGORY).toContain(job.category);
      expect(JOB_STATUS).toContain(job.status);
      expect(normalizeCity(job.city)).toBe(job.city);
      expect(checkJobContent(job), `${job.title}\n${job.description}`).toEqual([]);
      const doc = new Job({ ...job, companyId: id, employerId: id, deadline: NOW });
      expect(doc.validateSync()?.message).toBeUndefined();
    }
    for (const { company } of data.companies) expect(new Company({ ...company, ownerId: id }).validateSync()?.message).toBeUndefined();
    const s = summarize(data);
    expect(s.openJobs / s.jobs).toBeGreaterThan(0.75);
    expect(s.expiredJobs).toBeGreaterThan(0);
    expect(s.verifiedCompanies).toBeGreaterThan(0);
    expect(s.verifiedCompanies).toBeLessThan(s.companies);
    expect(Object.keys(s.applicationsByStatus).length).toBeGreaterThanOrEqual(6);
  });

  it('hồ sơ nhất quán: kinh nghiệm khớp số năm, học xong trước khi đi làm, tỉ lệ công khai cấu hình được', () => {
    const id = '507f1f77bcf86cd799439011';
    const months = (text) => Number(text.slice(0, 4)) * 12 + Number(text.slice(5)) - 1;
    const thisMonth = NOW.getUTCFullYear() * 12 + NOW.getUTCMonth();
    for (const { profile: p } of data.candidates) {
      expect(new CandidateProfile({ ...p, userId: id }).validateSync()?.message).toBeUndefined();
      const worked = p.experiences.reduce((sum, e) => sum + (e.endDate ? months(e.endDate) : thisMonth) - months(e.startDate), 0);
      expect(worked).toBe(p.totalYearsExperience * 12);
      for (const e of p.educations) expect(e.endYear).toBeGreaterThan(e.startYear);
      const firstDegree = p.educations.at(-1);
      if (p.totalYearsExperience > 0) expect(firstDegree.endYear).toBeLessThanOrEqual(NOW.getUTCFullYear() - p.totalYearsExperience);
    }
    const ratio = (publicRatio) => summarize(generateBulk({ ...OPTIONS, publicRatio })).publicProfiles;
    expect(ratio(0)).toBe(0);
    expect(ratio(1)).toBe(300);
    expect(summarize(data).publicProfiles).toBeLessThan(110);
  });

  it('file đáp án có một dòng cho mỗi ứng viên với ngành chính và kỹ năng', () => {
    const lines = labelsCsv(data.candidates).trim().split('\r\n');
    expect(lines).toHaveLength(301);
    const first = data.candidates[0];
    expect(lines[1]).toContain(first.email);
    expect(lines[1]).toContain(first.profile.primaryField);
    expect(lines[1]).toContain(first.profile.skills.map((s) => s.normalized).join(';'));
  });

  it('an toàn: từ chối production, database từ xa cần --allow-remote-db, cờ lạ hoặc thiếu --bulk bị từ chối', () => {
    expect(() => assertSafeTarget('cluster.example.net', { allowRemoteDb: false })).toThrow('--allow-remote-db');
    expect(() => assertSafeTarget('cluster.example.net', { allowRemoteDb: true })).not.toThrow();
    expect(() => assertSafeTarget('127.0.0.1', { allowRemoteDb: false })).not.toThrow();
    const wasProd = env.isProd;
    env.isProd = true;
    expect(() => assertSafeTarget('localhost', { allowRemoteDb: true })).toThrow('production');
    env.isProd = wasProd;
    expect(() => parseBulkArgs(['--bulk', '--reset'])).toThrow();
    expect(() => parseBulkArgs(['--dry-run'])).toThrow('--bulk');
    expect(() => parseBulkArgs(['--bulk', '--jobs', '-1'])).toThrow();
    expect(parseBulkArgs(['--bulk', '--companies', '5', '--dry-run'])).toMatchObject({ mode: 'bulk', companies: 5, jobs: 600, dryRun: true });
  });
});
