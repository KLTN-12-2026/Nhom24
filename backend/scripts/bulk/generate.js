// Sinh dữ liệu demo cỡ lớn, hư cấu. Hàm thuần: không đụng database, không gọi mạng hay AI.
// Cùng tham số (gồm `seed` và `now`) cho cùng kết quả. Thời điểm đăng / hạn nộp là số ngày tương đối so với lúc nạp.
import { getSkillDisplayName, getSkillInfo } from '../../src/ai/cvParser/normalize.js';
import { JOB_CATEGORY_LABEL } from '../../src/config/constants.js';
import { foldText } from '../../src/utils/text.js';
import {
  BENEFITS,
  BLOCKED_NAMES,
  CATEGORIES,
  CITY_WEIGHTS,
  FAMILY_NAMES,
  GIVEN_NAMES,
  MIDDLE_NAMES,
  NAME_FIRST,
  NAME_SECOND,
  SCHOOLS,
} from './catalog.js';

export const DEFAULTS = { companies: 60, jobs: 600, candidates: 300, seed: 42, publicRatio: 0.2 };

/** Bộ sinh số giả ngẫu nhiên mulberry32 */
function makeRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  /** Chọn theo trọng số: danh sách [giá trị, trọng số] */
  const weighted = (pairs) => {
    let roll = next() * pairs.reduce((sum, [, w]) => sum + w, 0);
    return (pairs.find(([, w]) => (roll -= w) < 0) ?? pairs.at(-1))[0];
  };
  const sample = (list, count) => {
    const pool = [...list];
    return Array.from({ length: Math.min(count, pool.length) }, () => pool.splice(Math.floor(next() * pool.length), 1)[0]);
  };
  return { next, int, pick, weighted, sample, chance: (p) => next() < p };
}

const CATEGORY_PAIRS = Object.entries(CATEGORIES).map(([key, c]) => [key, c.weight]);
const pad = (n, width = 4) => String(n).padStart(width, '0');

// ---------- Tên công ty ----------

const blocked = BLOCKED_NAMES.map((name) => foldText(name));

/** Tên có dính thương hiệu thật không. Chuỗi ngắn ("LG", "ACB") chỉ tính khi đứng thành một từ riêng. */
export function isBlockedName(name) {
  const folded = ` ${foldText(name)} `;
  const squashed = folded.replace(/ /g, '');
  return blocked.some((b) => (b.length <= 4 ? folded.includes(` ${b} `) : folded.includes(b) || squashed.includes(b.replace(/ /g, ''))));
}

function companyName(r, category, used) {
  for (let attempt = 0; ; attempt += 1) {
    const form = r.weighted([['Công ty TNHH', 55], ['Công ty Cổ phần', 45]]);
    const core = `${r.pick(NAME_FIRST)} ${r.pick(NAME_SECOND)}`;
    const name = `${form} ${r.pick(CATEGORIES[category].suffixes)} ${core}${attempt > 50 ? ` ${used.size}` : ''}`;
    const key = foldText(core + (attempt > 50 ? used.size : ''));
    if (!used.has(key) && !isBlockedName(name)) {
      used.add(key);
      return name;
    }
  }
}

const STREETS = ['Hoa Sữa', 'Bằng Lăng', 'Phượng Vĩ', 'Ban Mai', 'Trúc Xanh', 'Hướng Dương'];

function buildCompanies(r, count, seed) {
  const used = new Set();
  const order = Object.keys(CATEGORIES);
  return Array.from({ length: count }, (_, i) => {
    // Đủ nhiều công ty thì mỗi ngành có ít nhất một
    const category = i < order.length ? order[i] : r.weighted(CATEGORY_PAIRS);
    const city = r.weighted(CITY_WEIGHTS);
    const size = r.weighted([['1-10', 10], ['11-50', 35], ['51-200', 33], ['201-500', 15], ['500+', 7]]);
    const name = companyName(r, category, used);
    const { activity } = CATEGORIES[category];
    const foundedYear = r.int(2005, 2023);
    return {
      category,
      employer: { email: `bulk.s${seed}.ntd${pad(i + 1)}@example.com`, fullName: personName(r) },
      company: {
        name,
        industry: JOB_CATEGORY_LABEL[category],
        size,
        city,
        address: `Số ${r.int(1, 199)} đường ${r.pick(STREETS)}, ${city}`,
        foundedYear,
        description: `${name} thành lập năm ${foundedYear} tại ${city}, chuyên ${activity}. Đội ngũ đề cao tinh thần trách nhiệm, làm việc minh bạch và tạo điều kiện để nhân viên phát triển lâu dài. (Doanh nghiệp hư cấu, dữ liệu demo.)`,
        benefits: r.sample(BENEFITS, 4),
        tags: r.sample(CATEGORIES[category].roles.flatMap((x) => x.req), 6)
          .filter((s, j, all) => all.indexOf(s) === j)
          .map(getSkillDisplayName),
        verificationStatus: r.chance(0.65) ? 'verified' : 'unverified',
      },
    };
  });
}

// ---------- Tin tuyển dụng ----------

const LEVELS = {
  intern: { weight: 7, years: [0, 0], pay: [3, 6] },
  fresher: { weight: 14, years: [0, 1], pay: [7, 11] },
  junior: { weight: 31, years: [1, 2], pay: [10, 17] },
  middle: { weight: 28, years: [2, 4], pay: [15, 27] },
  senior: { weight: 13, years: [5, 7], pay: [25, 45] },
  lead: { weight: 4, years: [6, 9], pay: [35, 60] },
  manager: { weight: 3, years: [6, 10], pay: [35, 65] },
};
const LEVEL_PAIRS = Object.entries(LEVELS).map(([key, l]) => [key, l.weight]);

const titleOf = (level, role) =>
  ({
    intern: `Thực tập sinh ${role.t.replace(/^(Nhân viên|Chuyên viên) /, '')}`,
    fresher: `${role.t} (mới tốt nghiệp)`,
    junior: role.t,
    middle: role.t,
    senior: `${role.t} cấp cao`,
    lead: `Trưởng nhóm ${role.d}`,
    manager: `Trưởng phòng ${role.d}`,
  })[level];

const toSkills = (keys) => keys.map((normalized) => ({ name: getSkillDisplayName(normalized), normalized }));

const OPENINGS = [
  (c, t) => `${c} đang cần thêm ${t} cho đội ngũ tại đây.`,
  (c, t) => `Do mở rộng hoạt động, ${c} tuyển vị trí ${t}.`,
  (c, t) => `Nếu bạn muốn làm việc trong một môi trường rõ ràng và được học hỏi, vị trí ${t} tại ${c} dành cho bạn.`,
  (c, t) => `${c} tìm đồng đội mới đảm nhận vị trí ${t}.`,
];
const CLOSINGS = [
  'Bạn sẽ làm việc cùng một nhóm nhỏ, được trao đổi thẳng thắn và có người hỗ trợ khi cần.',
  'Công việc được phân theo kế hoạch tuần, có buổi nhìn lại để cùng cải thiện.',
  'Chúng tôi ưu tiên người chủ động, chịu khó tìm hiểu và giữ đúng cam kết.',
  'Kết quả công việc được ghi nhận định kỳ, làm cơ sở cho việc điều chỉnh lương.',
];

function salaryFor(r, level, category, employmentType) {
  if (r.chance(0.15)) return { min: null, max: null, currency: 'VND', negotiable: true };
  const [low, high] = LEVELS[level].pay;
  const factor = CATEGORIES[category].pay * (employmentType === 'part-time' ? 0.5 : 1);
  const min = Math.max(2, Math.round(low * factor * (0.9 + r.next() * 0.2)));
  const max = Math.max(min + 2, Math.round(high * factor * (0.9 + r.next() * 0.2)));
  return { min: min * 1e6, max: Math.min(max, level === 'intern' ? 12 : max) * 1e6, currency: 'VND', negotiable: false };
}

function buildJob(r, owner, category, usedTitles) {
  const role = r.pick(CATEGORIES[category].roles);
  const drawn = r.weighted(LEVEL_PAIRS);
  // Vai trò cần người đã có tay nghề không tuyển thực tập hay người mới
  const level = role.experienced && (drawn === 'intern' || drawn === 'fresher') ? 'junior' : drawn;
  const baseTitle = titleOf(level, role);
  let title = baseTitle;
  for (let n = 2; usedTitles.has(title); n += 1) title = `${baseTitle} (đợt ${n})`;
  usedTitles.add(title);

  const employmentType = level === 'intern' ? 'internship' : r.weighted([['full-time', 90], ['contract', 6], ['part-time', 4]]);
  const isIt = category.startsWith('it-') || category === 'design';
  const workMode = r.weighted(isIt ? [['onsite', 45], ['hybrid', 40], ['remote', 15]] : [['onsite', 85], ['hybrid', 15]]);
  const required = r.sample(role.req, r.int(3, role.req.length));
  const nice = r.sample(role.nice.filter((s) => !required.includes(s)), r.int(2, 3));
  const [minYears, maxYears] = LEVELS[level].years;
  const minEducation = level === 'manager' ? 'bachelor' : role.edu;
  const { name, city, address } = owner.company;

  const tasks = r.sample(role.tasks, r.int(3, 5));
  if (level === 'lead' || level === 'manager') tasks.unshift(`Phân công, kèm cặp và đánh giá thành viên phòng ${role.d}`);
  const description = [
    r.pick(OPENINGS)(name, title),
    '',
    'Công việc chính:',
    ...tasks.map((t) => `- ${t}`),
    '',
    r.pick(CLOSINGS),
  ].join('\n');
  const requirements = [
    minYears ? `- Có từ ${minYears} năm kinh nghiệm ở vị trí tương đương` : '- Chấp nhận người mới, sinh viên năm cuối có thể ứng tuyển',
    `- Sử dụng được: ${required.map(getSkillDisplayName).join(', ')}`,
    `- Ưu tiên biết thêm: ${nice.map(getSkillDisplayName).join(', ')}`,
    `- ${r.pick(['Cẩn thận, giữ đúng thời hạn', 'Giao tiếp rõ ràng, phối hợp tốt với đồng đội', 'Chủ động đề xuất và chịu trách nhiệm với việc được giao', 'Ham học hỏi, tiếp nhận góp ý tích cực'])}`,
  ].join('\n');

  // Phần lớn còn hạn; hết hạn thì lùi ít nhất 10 ngày để tác vụ nền không coi là "vừa hết hạn" mà báo dồn
  const expired = r.chance(0.12);
  const deadlineInDays = expired ? -r.int(10, 45) : r.int(7, 75);
  const postedDaysAgo = expired ? r.int(-deadlineInDays + 10, -deadlineInDays + 40) : r.int(1, 45);

  return {
    employerEmail: owner.employer.email,
    title,
    description,
    requirements,
    benefitList: r.sample(BENEFITS, r.int(3, 5)),
    category,
    level,
    employmentType,
    workMode,
    city,
    address,
    salary: salaryFor(r, level, category, employmentType),
    requiredSkills: toSkills(required),
    niceToHaveSkills: toSkills(nice),
    minYearsExperience: minYears,
    maxYearsExperience: maxYears || null,
    minEducation,
    vacancies: r.weighted([[1, 60], [2, 25], [3, 10], [5, 5]]),
    status: r.chance(0.05) ? 'closed' : 'published',
    postedDaysAgo,
    deadlineInDays,
    viewsCount: r.int(5, 900),
  };
}

const SUPPORT_CATEGORIES = ['sales', 'finance-accounting', 'hr-admin', 'marketing', 'it-software'];

function buildJobs(r, companies, count) {
  const usedTitles = new Map(companies.map((c) => [c.employer.email, new Set()]));
  // Công ty lớn đăng nhiều tin hơn
  const weights = companies.map((c) => [c, { '1-10': 1, '11-50': 2, '51-200': 3, '201-500': 4, '500+': 6 }[c.company.size]]);
  return Array.from({ length: count }, (_, i) => {
    const owner = i < companies.length ? companies[i] : r.weighted(weights);
    const category = r.chance(0.82) ? owner.category : r.pick(SUPPORT_CATEGORIES);
    return buildJob(r, owner, category, usedTitles.get(owner.employer.email));
  });
}

// ---------- Ứng viên ----------

function personName(r) {
  return `${r.weighted(FAMILY_NAMES)} ${r.pick(MIDDLE_NAMES)} ${r.pick(GIVEN_NAMES)}`;
}

const monthText = (monthIndex) => `${Math.floor(monthIndex / 12)}-${String((monthIndex % 12) + 1).padStart(2, '0')}`;

const skillEntry = (r, normalized) => ({
  name: getSkillDisplayName(normalized),
  normalized,
  type: getSkillInfo(normalized)?.type ?? 'technical',
  level: r.weighted([['intermediate', 55], ['advanced', 25], ['beginner', 20]]),
});

const CANDIDATE_LEVEL_PAIRS = [['intern', 8], ['fresher', 18], ['junior', 30], ['middle', 28], ['senior', 12], ['lead', 3], ['manager', 1]];
const CANDIDATE_YEARS = { intern: [0, 0], fresher: [0, 1], junior: [1, 2], middle: [3, 4], senior: [5, 8], lead: [7, 10], manager: [8, 12] };

function buildCandidate(r, i, { seed, publicRatio, now, employersByCategory }) {
  const category = r.weighted(CATEGORY_PAIRS);
  const role = r.pick(CATEGORIES[category].roles);
  const seniority = r.weighted(CANDIDATE_LEVEL_PAIRS);
  const years = r.int(...CANDIDATE_YEARS[seniority]);
  const thisMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();

  const degree = role.edu === 'high_school' && r.chance(0.5) ? 'college' : role.edu === 'college' && r.chance(0.45) ? 'bachelor' : role.edu;
  const highestEducation = years >= 5 && degree === 'bachelor' && r.chance(0.15) ? 'master' : degree;
  // Sinh viên đang học thì tốt nghiệp năm sau; người đi làm tốt nghiệp trước khi bắt đầu đi làm
  const endYear = seniority === 'intern' ? now.getUTCFullYear() + 1 : now.getUTCFullYear() - years - r.int(0, 1);
  const studyYears = { high_school: 3, college: 3, bachelor: 4 }[degree];
  const school = degree === 'high_school' ? `Trường THPT ${r.pick(['Hoa Sữa', 'Ban Mai', 'Trúc Xanh'])} (demo)` : r.pick(SCHOOLS[degree]);
  const major = degree === 'high_school' ? undefined : CATEGORIES[category].major;
  const educations = [{ school, degree, major, startYear: endYear - studyYears, endYear }];
  if (highestEducation === 'master') {
    educations.unshift({ school: r.pick(SCHOOLS.bachelor), degree: 'master', major, startYear: endYear + 1, endYear: endYear + 3 > now.getUTCFullYear() ? now.getUTCFullYear() : endYear + 3 });
  }

  const skills = [
    ...r.sample(role.req, r.int(Math.max(2, role.req.length - 1), role.req.length)),
    ...r.sample(role.nice, r.int(1, 3)),
    ...r.sample(['communication', 'teamwork', 'problem solving', 'time management'], r.int(1, 2)),
  ].filter((s, j, all) => all.indexOf(s) === j);

  // Chia tổng số tháng kinh nghiệm thành các chặng nối tiếp, chặng cuối đang làm
  const months = years * 12;
  const stints = months === 0 ? 0 : Math.min(r.int(1, 3), Math.ceil(years / 2));
  const experiences = [];
  let start = thisMonth - months;
  for (let k = 0; k < stints; k += 1) {
    const last = k === stints - 1;
    const end = last ? thisMonth : start + Math.floor(months / stints);
    const pool = employersByCategory.get(category) ?? employersByCategory.get('*');
    experiences.unshift({
      company: pool.length ? r.pick(pool) : `Công ty ${r.pick(NAME_FIRST)} ${r.pick(NAME_SECOND)} (demo)`,
      title: role.t,
      startDate: monthText(start),
      ...(!last && { endDate: monthText(end) }),
      isCurrent: last,
      description: `${r.sample(role.tasks, 2).join('. ')}.`,
      technologies: r.sample(role.req, 3).map(getSkillDisplayName),
    });
    start = end;
  }

  const english = r.chance(0.55);
  const headline = years ? `${role.t} · ${years} năm kinh nghiệm` : `${seniority === 'intern' ? 'Sinh viên' : 'Mới tốt nghiệp'} · định hướng ${role.t}`;
  const [low, high] = LEVELS[seniority].pay;
  return {
    email: `bulk.s${seed}.uv${pad(i + 1)}@example.com`,
    fullName: personName(r),
    profile: {
      headline,
      about: years
        ? `Có ${years} năm làm việc ở mảng ${JOB_CATEGORY_LABEL[category]}, quen với ${skills.slice(0, 3).map(getSkillDisplayName).join(', ')}. Mong muốn một công việc ổn định và có cơ hội học thêm.`
        : `Đang tìm cơ hội đầu tiên ở mảng ${JOB_CATEGORY_LABEL[category]}, đã tự học ${skills.slice(0, 3).map(getSkillDisplayName).join(', ')}.`,
      location: r.weighted(CITY_WEIGHTS),
      dateOfBirth: new Date(Date.UTC(endYear - studyYears - 18, r.int(0, 11), r.int(1, 28))),
      targetRole: role.t,
      targetCategory: category,
      primaryField: category,
      seniority,
      totalYearsExperience: years,
      highestEducation,
      expectedSalary: { min: Math.round(low * CATEGORIES[category].pay) * 1e6, max: Math.round(high * CATEGORIES[category].pay) * 1e6, currency: 'VND' },
      skills: skills.map((s) => skillEntry(r, s)),
      experiences,
      educations,
      languages: english ? [{ name: 'Tiếng Anh', level: r.pick(['Giao tiếp cơ bản', 'Đọc hiểu tài liệu', 'Giao tiếp tốt']) }] : [],
      isPublic: r.chance(publicRatio),
    },
  };
}

// ---------- Đơn ứng tuyển ----------

const PATHS = [
  [['submitted'], 35],
  [['submitted', 'viewed'], 22],
  [['submitted', 'viewed', 'shortlisted'], 14],
  [['submitted', 'viewed', 'shortlisted', 'interview'], 10],
  [['submitted', 'viewed', 'shortlisted', 'interview', 'offered'], 4],
  [['submitted', 'viewed', 'shortlisted', 'interview', 'offered', 'hired'], 3],
  [['submitted', 'viewed', 'rejected'], 9],
  [['submitted', 'viewed', 'withdrawn'], 3],
];

function buildApplications(r, candidates, jobs) {
  const byCategory = new Map();
  jobs.forEach((job, index) => {
    if (job.status !== 'published') return;
    if (!byCategory.has(job.category)) byCategory.set(job.category, []);
    byCategory.get(job.category).push(index);
  });
  return candidates.flatMap((candidate) => {
    const pool = byCategory.get(candidate.profile.primaryField);
    if (!pool || !r.chance(0.6)) return [];
    return r.sample(pool, r.int(1, 4)).map((jobIndex) => {
      const job = jobs[jobIndex];
      // Nộp sau ngày đăng và trước hạn
      const earliest = Math.max(0, -job.deadlineInDays);
      return { candidateEmail: candidate.email, jobIndex, path: r.weighted(PATHS), ageDays: r.int(earliest, Math.max(earliest, job.postedDaysAgo)) };
    });
  });
}

// ---------- Tổng ----------

export function generateBulk(options = {}) {
  const { companies: companyCount, jobs: jobCount, candidates: candidateCount, seed, publicRatio, now } = { ...DEFAULTS, now: new Date(), ...options };
  const r = makeRandom(seed);
  const companies = buildCompanies(r, companyCount, seed);
  const jobs = companies.length ? buildJobs(r, companies, jobCount) : [];

  const employersByCategory = new Map([['*', companies.map((c) => c.company.name)]]);
  for (const c of companies) employersByCategory.set(c.category, [...(employersByCategory.get(c.category) ?? []), c.company.name]);
  const candidates = Array.from({ length: candidateCount }, (_, i) => buildCandidate(r, i, { seed, publicRatio, now, employersByCategory }));

  return { companies, jobs, candidates, applications: buildApplications(r, candidates, jobs) };
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Đáp án cho từng ứng viên, để đối chiếu với điểm so khớp (có BOM để Excel đọc đúng tiếng Việt) */
export function labelsCsv(candidates) {
  const header = ['email', 'ho_ten', 'nganh_chinh', 'vi_tri_muc_tieu', 'cap_bac', 'so_nam_kinh_nghiem', 'hoc_van', 'ky_nang', 'cong_khai'];
  const rows = candidates.map(({ email, fullName, profile: p }) => [
    email, fullName, p.primaryField, p.targetRole, p.seniority, p.totalYearsExperience, p.highestEducation, p.skills.map((s) => s.normalized).join(';'), p.isPublic,
  ]);
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

const countBy = (list, keyOf) => list.reduce((out, item) => ({ ...out, [keyOf(item)]: (out[keyOf(item)] ?? 0) + 1 }), {});

export function summarize({ companies, jobs, candidates, applications }) {
  return {
    companies: companies.length,
    verifiedCompanies: companies.filter((c) => c.company.verificationStatus === 'verified').length,
    cities: countBy(companies, (c) => c.company.city),
    jobs: jobs.length,
    openJobs: jobs.filter((j) => j.status === 'published' && j.deadlineInDays > 0).length,
    expiredJobs: jobs.filter((j) => j.status === 'published' && j.deadlineInDays < 0).length,
    closedJobs: jobs.filter((j) => j.status === 'closed').length,
    jobsByCategory: countBy(jobs, (j) => j.category),
    candidates: candidates.length,
    publicProfiles: candidates.filter((c) => c.profile.isPublic).length,
    applications: applications.length,
    applicationsByStatus: countBy(applications, (a) => a.path.at(-1)),
  };
}
