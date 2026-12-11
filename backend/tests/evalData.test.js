import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EDUCATION, JOB_CATEGORY, LEVEL } from '../src/config/constants.js';

const EVAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/eval');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(EVAL, p), 'utf8'));

const profiles = readJson('profiles.json');
const extraJobs = readJson('jobs_extra.json');
const seedCount = readJson('../jobs/seed_jobs.json').length;
const jobIds = new Set([
  ...Array.from({ length: seedCount }, (_, i) => `J${String(i + 1).padStart(2, '0')}`),
  ...extraJobs.map((j) => j.evalId),
]);
const gold = fs.readFileSync(path.join(EVAL, 'gold.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(','));

describe('bộ dữ liệu đánh giá data/eval', () => {
  it('có 15 hồ sơ và 30 tin bổ sung, id không trùng', () => {
    expect(profiles).toHaveLength(15);
    expect(extraJobs).toHaveLength(30);
    expect(new Set(profiles.map((p) => p.id)).size).toBe(15);
    expect(jobIds.size).toBe(seedCount + 30);
  });

  it('hồ sơ và tin dùng đúng enum', () => {
    for (const p of profiles) {
      expect(JOB_CATEGORY).toContain(p.primaryField);
      expect(LEVEL).toContain(p.seniority);
      expect(EDUCATION).toContain(p.highestEducation);
    }
    for (const j of extraJobs) {
      expect(JOB_CATEGORY).toContain(j.category);
      expect(LEVEL).toContain(j.level);
      expect(EDUCATION).toContain(j.minEducation);
      expect(j.requiredSkills.length).toBeGreaterThan(0);
    }
  });

  it('gold.csv tham chiếu hồ sơ/tin có thật, nhãn 0-3, mỗi hồ sơ có ít nhất một tin nhãn >= 2', () => {
    const ids = new Set(profiles.map((p) => p.id));
    const seen = new Set();
    for (const [p, j, r] of gold) {
      expect(ids.has(p)).toBe(true);
      expect(jobIds.has(j)).toBe(true);
      expect([0, 1, 2, 3]).toContain(Number(r));
      expect(seen.has(`${p}|${j}`)).toBe(false);
      seen.add(`${p}|${j}`);
    }
    for (const id of ids) expect(gold.some(([p, , r]) => p === id && Number(r) >= 2)).toBe(true);
  });

  it('5 CV mẫu có đáp án và đủ độ dài để parse', () => {
    for (let i = 1; i <= 5; i++) {
      const id = `cv_0${i}`;
      expect(fs.readFileSync(path.join(EVAL, 'cvs', `${id}.txt`), 'utf8').length).toBeGreaterThan(100);
      const truth = readJson(`cvs/${id}.truth.json`);
      expect(truth.skills.length).toBeGreaterThan(0);
      expect(EDUCATION).toContain(truth.highestEducation);
    }
  });
});
