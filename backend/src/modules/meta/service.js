import fs from 'node:fs';
import path from 'node:path';
import { ENUMS, JOB_CATEGORY_LABEL, LIMITS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { isDbUp } from '../../config/db.js';
import { Job } from '../../models/index.js';
import { canonicalOrSame, PROVINCES } from '../../utils/provinces.js';
import { openJobFilter } from '../jobs/service.js';

const MAX_SUGGESTIONS = 15;
const ALIASES_FILE = path.join(env.backendDir, 'src/ai/data/skillAliases.json');

let skillNames = null;

/**
 * skillAliases.json thuộc task T5 và hợp đồng chưa chốt cấu trúc. Hỗ trợ hai dạng:
 *  - { "react": ["reactjs", "react.js"], ... }  (khóa là tên chuẩn)
 *  - [ { "normalized": "react", "name": "React", "aliases": [...] }, ... ]
 * Thiếu file thì trả danh sách rỗng, không làm hỏng server.
 */
function loadSkillNames() {
  if (skillNames) return skillNames;
  try {
    const raw = JSON.parse(fs.readFileSync(ALIASES_FILE, 'utf8'));
    const entries = Array.isArray(raw)
      ? raw.map((e) => ({ name: e.name || e.normalized, aliases: e.aliases || [] }))
      : Object.entries(raw).map(([name, aliases]) => ({
          name,
          aliases: Array.isArray(aliases) ? aliases : [],
        }));
    skillNames = entries
      .filter((e) => e.name)
      .map((e) => ({ name: e.name, search: [e.name, ...e.aliases].map((s) => String(s).toLowerCase()) }));
  } catch {
    return []; // không cache để lần sau thấy file khi T5 đã thêm vào
  }
  return skillNames;
}

export function suggestSkills(q = '') {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const starts = [];
  const contains = [];
  for (const skill of loadSkillNames()) {
    if (skill.search.some((s) => s.startsWith(needle))) starts.push(skill.name);
    else if (skill.search.some((s) => s.includes(needle))) contains.push(skill.name);
  }
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS);
}

export const getEnums = () => ({
  ...ENUMS,
  limits: {
    maxCvSizeMb: env.MAX_CV_SIZE_MB,
    maxLogoSizeMb: env.MAX_LOGO_SIZE_MB,
    // v1.14
    maxLicenseSizeMb: env.MAX_LICENSE_SIZE_MB,
    requirePhoneOtp: env.REQUIRE_PHONE_OTP,
    phoneVerifyProvider: env.PHONE_VERIFY_PROVIDER === 'firebase' ? 'firebase' : 'otp',
    applicationsPerDay: LIMITS.APPLICATIONS_PER_DAY,
    unverifiedJobSubmissionsPerDay: LIMITS.UNVERIFIED_JOB_SUBMISSIONS_PER_DAY,
  },
});

const viCollator = new Intl.Collator('vi');

/** Số tin đang tuyển theo tên chuẩn của thành phố (tên cũ/viết tắt gộp về tên chuẩn); tên không nhận ra được giữ nguyên */
async function openJobCountsByCity() {
  const rows = await Job.aggregate([{ $match: openJobFilter() }, { $group: { _id: '$city', jobCount: { $sum: 1 } } }]);
  const counts = new Map();
  for (const { _id, jobCount } of rows) {
    const city = canonicalOrSame(String(_id ?? '').trim());
    if (city) counts.set(city, (counts.get(city) ?? 0) + jobCount);
  }
  return counts;
}

/** Thành phố duy nhất (sắp xếp theo tiếng Việt) của các tin đang tuyển, đúng tập tin mà GET /jobs hiển thị */
export async function listCities() {
  return [...(await openJobCountsByCity()).keys()].sort(viCollator.compare);
}

/** Danh sách đầy đủ 34 tỉnh/thành và lựa chọn "Làm việc từ xa / Toàn quốc" kèm số tin đang tuyển (v1.17) */
export async function listProvinces() {
  const counts = await openJobCountsByCity();
  return PROVINCES.map(({ code, name, nameSearch, group, popular }) => ({
    code,
    name,
    nameSearch,
    group,
    popular: Boolean(popular),
    jobCount: counts.get(name) ?? 0,
  }));
}

/** Ngành (JOB_CATEGORY) có tin đang tuyển kèm số tin, nhiều tin nhất trước. `name` là tên hiển thị tiếng Việt */
export async function listIndustries() {
  const rows = await Job.aggregate([
    { $match: openJobFilter() },
    { $group: { _id: '$category', jobCount: { $sum: 1 } } },
  ]);
  return rows
    .map(({ _id, jobCount }) => ({ category: _id, name: JOB_CATEGORY_LABEL[_id] ?? _id, jobCount }))
    .sort((a, b) => b.jobCount - a.jobCount || viCollator.compare(a.name, b.name));
}

/** Số liệu tổng quan cho trang chủ: tin đang tuyển, công ty đang tuyển, ngành và thành phố có tin */
export async function getStats() {
  const open = openJobFilter();
  const [openJobs, companyIds, industries, cities] = await Promise.all([
    Job.countDocuments(open),
    Job.distinct('companyId', open),
    Job.distinct('category', open),
    listCities(),
  ]);
  return { openJobs, companies: companyIds.length, industries: industries.length, cities: cities.length };
}

export const getHealth = () => ({
  status: 'ok',
  db: isDbUp() ? 'up' : 'down',
  time: new Date().toISOString(),
});
