import dayjs from 'dayjs';

// Chuyển đổi giữa hồ sơ từ API (GET/PUT /candidates/me) và giá trị biểu mẫu antd

const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const nz = (v) => (blank(v) ? null : typeof v === 'string' ? v.trim() : v);
const monthIn = (s) => (s ? dayjs(`${s}-01`) : null);
const monthOut = (d) => (d ? d.format('YYYY-MM') : null);

// Ô trên biểu mẫu của từng tab; mỗi tab lưu riêng phần của mình.
// `general` đồng bộ với GENERAL_REQUIRED ở backend/src/modules/candidates/service.js
export const TAB_FIELDS = {
  general: [
    'fullName', 'headline', 'location', 'phone', 'dateOfBirth',
    'totalYearsExperience', 'highestEducation', 'primaryField', 'seniority', 'about',
  ],
  goal: ['targetRole', 'targetCategory', 'expectedMin', 'expectedMax'],
  skills: ['skills'],
  experience: ['experiences'],
  education: ['educations', 'certifications', 'languages'],
};

// Khóa gửi lên API trùng tên ô, trừ hai ô lương gộp thành expectedSalary
const PAYLOAD_KEYS = { ...TAB_FIELDS, goal: ['targetRole', 'targetCategory', 'expectedSalary'] };

const pick = (source, keys) => Object.fromEntries(keys.map((k) => [k, source[k]]));

/** Phần payload của một tab */
export const toTabPayload = (values, tab) => pick(toPayload(values), PAYLOAD_KEYS[tab]);

/** Giá trị biểu mẫu của một tab lấy từ hồ sơ server */
export const toTabFormValues = (profile, tab) => pick(toFormValues(profile), TAB_FIELDS[tab]);

export function toFormValues(p) {
  return {
    fullName: p.fullName,
    headline: p.headline,
    phone: p.phone,
    location: p.location,
    about: p.about,
    dateOfBirth: p.dateOfBirth ? dayjs(p.dateOfBirth) : null,
    targetRole: p.targetRole,
    targetCategory: p.targetCategory,
    expectedMin: p.expectedSalary?.min,
    expectedMax: p.expectedSalary?.max,
    totalYearsExperience: p.totalYearsExperience,
    highestEducation: p.highestEducation,
    primaryField: p.primaryField,
    seniority: p.seniority,
    skills: (p.skills || []).map(({ name, type, level }) => ({ name, type, level })),
    experiences: (p.experiences || []).map((e) => ({
      company: e.company,
      title: e.title,
      startDate: monthIn(e.startDate),
      endDate: monthIn(e.endDate),
      isCurrent: !!e.isCurrent,
      description: e.description,
      technologies: e.technologies || [],
    })),
    educations: (p.educations || []).map((e) => ({
      school: e.school,
      degree: e.degree,
      major: e.major,
      startYear: e.startYear,
      endYear: e.endYear,
      gpa: e.gpa,
    })),
    certifications: (p.certifications || []).map((c) => ({ name: c.name, issuer: c.issuer, year: c.year })),
    languages: (p.languages || []).map((l) => ({ name: l.name, level: l.level })),
  };
}

// Giá trị trống gửi `null` để backend xóa trường (CONTRACT 8.2 / validation: null = xóa giá trị)
export function toPayload(v) {
  const hasSalary = !blank(v.expectedMin) || !blank(v.expectedMax);
  return {
    // họ tên lưu ở tài khoản và không xóa được; trống thì không gửi (biểu mẫu đã bắt buộc nhập)
    fullName: nz(v.fullName) ?? undefined,
    headline: nz(v.headline),
    // số điện thoại lưu ở tài khoản; trống thì không gửi (backend bỏ qua chuỗi rỗng)
    phone: nz(v.phone) ?? undefined,
    location: nz(v.location),
    about: nz(v.about),
    // chỉ gửi ngày, tránh lệch một ngày do múi giờ
    dateOfBirth: v.dateOfBirth ? v.dateOfBirth.format('YYYY-MM-DD') : null,
    targetRole: nz(v.targetRole),
    targetCategory: nz(v.targetCategory),
    expectedSalary: hasSalary ? { min: nz(v.expectedMin), max: nz(v.expectedMax), currency: 'VND' } : null,
    totalYearsExperience: nz(v.totalYearsExperience),
    highestEducation: nz(v.highestEducation),
    primaryField: nz(v.primaryField),
    seniority: nz(v.seniority),
    skills: (v.skills || [])
      .filter((s) => !blank(s?.name))
      .map((s) => ({ name: s.name.trim(), type: nz(s.type), level: nz(s.level) })),
    experiences: (v.experiences || [])
      .filter((e) => e && (!blank(e.company) || !blank(e.title)))
      .map((e) => ({
        company: nz(e.company),
        title: nz(e.title),
        startDate: monthOut(e.startDate),
        endDate: e.isCurrent ? null : monthOut(e.endDate),
        isCurrent: !!e.isCurrent,
        description: nz(e.description),
        technologies: (e.technologies || []).map((t) => t.trim()).filter(Boolean),
      })),
    educations: (v.educations || [])
      .filter((e) => e && !blank(e.school))
      .map((e) => ({
        school: nz(e.school),
        degree: nz(e.degree),
        major: nz(e.major),
        startYear: nz(e.startYear),
        endYear: nz(e.endYear),
        gpa: nz(e.gpa),
      })),
    certifications: (v.certifications || [])
      .filter((c) => c && !blank(c.name))
      .map((c) => ({ name: c.name.trim(), issuer: nz(c.issuer), year: nz(c.year) })),
    languages: (v.languages || [])
      .filter((l) => l && !blank(l.name))
      .map((l) => ({ name: l.name.trim(), level: nz(l.level) })),
  };
}
