import { describe, expect, it } from 'vitest';
import {
  buildBreadcrumbList,
  buildJobPosting,
  buildOrganization,
  buildWebSite,
  isJobOpen,
} from '../../frontend/src/seo/structuredData.js';

// Hàm thuần của frontend (không React, không axios) nên kiểm thử được ngay trong bộ test backend.

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-10-20T08:00:00Z');
const origin = 'https://viec.example.vn';

const job = (overrides = {}) => ({
  id: 'j1',
  title: 'Backend Developer',
  description: 'Phát triển API\nViết test tự động & tài liệu',
  requirements: 'Thành thạo Node.js',
  benefitList: ['Bảo hiểm đầy đủ', 'Thưởng tháng 13'],
  status: 'published',
  employmentType: 'full-time',
  workMode: 'hybrid',
  city: 'Hà Nội',
  address: '1 Đường Mẫu',
  salary: { min: 15_000_000, max: 25_000_000, currency: 'VND', negotiable: false },
  requiredSkills: [{ name: 'Node.js' }, { name: 'MongoDB' }],
  minYearsExperience: 2,
  vacancies: 3,
  postedAt: new Date(NOW - 2 * DAY).toISOString(),
  deadline: new Date(NOW + 10 * DAY).toISOString(),
  company: { id: 'c1', name: 'Công ty ABC' },
  ...overrides,
});

describe('JobPosting JSON-LD (CONTRACT 8.10, v1.24)', () => {
  it('tin còn hạn có đủ trường bắt buộc của Google', () => {
    const ld = buildJobPosting(job(), { origin, now: NOW, logoUrl: 'https://api.example.vn/media/logos/a.webp' });
    expect(ld['@type']).toBe('JobPosting');
    expect(ld.title).toBe('Backend Developer');
    expect(ld.datePosted).toBe(new Date(NOW - 2 * DAY).toISOString());
    expect(ld.validThrough).toBe(new Date(NOW + 10 * DAY).toISOString());
    expect(ld.employmentType).toBe('FULL_TIME');
    expect(ld.hiringOrganization).toMatchObject({ name: 'Công ty ABC', sameAs: `${origin}/companies/c1` });
    expect(ld.jobLocation.address).toMatchObject({ addressLocality: 'Hà Nội', addressCountry: 'VN' });
    expect(ld.baseSalary).toMatchObject({ currency: 'VND', value: { minValue: 15_000_000, maxValue: 25_000_000, unitText: 'MONTH' } });
    expect(ld.url).toBe(`${origin}/jobs/j1`);
    expect(ld.skills).toBe('Node.js, MongoDB');
    expect(ld.totalJobOpenings).toBe(3);
    expect(JSON.stringify(ld)).not.toContain('undefined');
  });

  it('tin hết hạn không có JSON-LD', () => {
    expect(buildJobPosting(job({ deadline: new Date(NOW - 1000).toISOString() }), { origin, now: NOW })).toBeNull();
    expect(isJobOpen(job({ deadline: new Date(NOW - DAY).toISOString() }), NOW)).toBe(false);
  });

  it('tin đã đóng, nháp, chờ duyệt, bị từ chối không có JSON-LD dù còn hạn', () => {
    for (const status of ['closed', 'draft', 'pending', 'rejected']) {
      expect(buildJobPosting(job({ status }), { origin, now: NOW })).toBeNull();
    }
  });

  it('thiếu hạn nộp hoặc dữ liệu rỗng thì không có JSON-LD', () => {
    expect(buildJobPosting(job({ deadline: null }), { origin, now: NOW })).toBeNull();
    expect(buildJobPosting(null, { origin, now: NOW })).toBeNull();
    expect(buildJobPosting(job({ deadline: 'không phải ngày' }), { origin, now: NOW })).toBeNull();
  });

  it('hạn đúng lúc này vẫn còn hiệu lực, một mili giây sau thì hết', () => {
    expect(isJobOpen(job({ deadline: new Date(NOW).toISOString() }), NOW)).toBe(true);
    expect(isJobOpen(job({ deadline: new Date(NOW).toISOString() }), NOW + 1)).toBe(false);
  });

  it('lương thỏa thuận hoặc không có thì bỏ baseSalary', () => {
    expect(buildJobPosting(job({ salary: { negotiable: true, min: 1, max: 2 } }), { origin, now: NOW })).not.toHaveProperty('baseSalary');
    expect(buildJobPosting(job({ salary: {} }), { origin, now: NOW })).not.toHaveProperty('baseSalary');
    const onlyMax = buildJobPosting(job({ salary: { max: 30_000_000 } }), { origin, now: NOW });
    expect(onlyMax.baseSalary.value).toEqual({ '@type': 'QuantitativeValue', maxValue: 30_000_000, unitText: 'MONTH' });
  });

  it('làm việc từ xa: TELECOMMUTE và không có địa điểm cụ thể khi chọn "Toàn quốc"', () => {
    const ld = buildJobPosting(job({ workMode: 'remote', city: 'Làm việc từ xa / Toàn quốc' }), { origin, now: NOW });
    expect(ld.jobLocationType).toBe('TELECOMMUTE');
    expect(ld.applicantLocationRequirements).toMatchObject({ name: 'VN' });
    expect(ld).not.toHaveProperty('jobLocation');
  });

  it('mô tả được thoát HTML nên nội dung người dùng không chèn được thẻ', () => {
    const ld = buildJobPosting(job({ description: '<script>alert(1)</script>\nDòng hai' }), { origin, now: NOW });
    expect(ld.description).not.toContain('<script>');
    expect(ld.description).toContain('&lt;script&gt;');
    expect(ld.description).toContain('<p>Dòng hai</p>');
  });

  it('loại hợp đồng được ánh xạ đúng', () => {
    const type = (employmentType) => buildJobPosting(job({ employmentType }), { origin, now: NOW }).employmentType;
    expect(type('part-time')).toBe('PART_TIME');
    expect(type('internship')).toBe('INTERN');
    expect(type('contract')).toBe('CONTRACTOR');
    expect(type('freelance')).toBe('CONTRACTOR');
  });
});

describe('BreadcrumbList, Organization, WebSite', () => {
  it('BreadcrumbList đánh số từ 1 và mục cuối dùng địa chỉ hiện tại', () => {
    const ld = buildBreadcrumbList(
      [{ label: 'Trang chủ', to: '/' }, { label: 'Việc làm', to: '/jobs' }, { label: 'Backend Developer' }],
      { origin, currentUrl: `${origin}/jobs/j1` },
    );
    expect(ld['@type']).toBe('BreadcrumbList');
    expect(ld.itemListElement.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(ld.itemListElement[1].item).toBe(`${origin}/jobs`);
    expect(ld.itemListElement[2].item).toBe(`${origin}/jobs/j1`);
  });

  it('BreadcrumbList cần ít nhất hai mục', () => {
    expect(buildBreadcrumbList([{ label: 'Trang chủ', to: '/' }], { origin })).toBeNull();
    expect(buildBreadcrumbList(undefined, { origin })).toBeNull();
  });

  it('Organization và WebSite', () => {
    const org = buildOrganization({ id: 'c1', name: 'Công ty ABC', city: 'Đà Nẵng', website: 'https://abc.example' }, { origin });
    expect(org).toMatchObject({ '@type': 'Organization', name: 'Công ty ABC', url: `${origin}/companies/c1` });
    expect(buildOrganization({}, { origin })).toBeNull();
    const site = buildWebSite({ origin });
    expect(site.potentialAction.target.urlTemplate).toBe(`${origin}/jobs?q={search_term_string}`);
  });
});
