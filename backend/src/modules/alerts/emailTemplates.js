import { env } from '../../config/env.js';

const clientUrl = (path) => `${env.CLIENT_URL.replace(/\/$/, '')}${path}`;

export const unsubscribeUrl = (token) => clientUrl(`/unsubscribe?token=${token}`);
export const jobUrl = (job) => clientUrl(`/jobs/${job.id ?? job._id}`);

const million = (n) => `${Number((n / 1e6).toFixed(1))} triệu`;

/** Mức lương ngắn gọn cho thư; không có số liệu thì "Thỏa thuận" */
export function salaryText(salary) {
  if (!salary || salary.negotiable || (salary.min == null && salary.max == null)) return 'Thỏa thuận';
  if (salary.min != null && salary.max != null) return `${million(salary.min)} - ${million(salary.max)}`;
  return salary.min != null ? `Từ ${million(salary.min)}` : `Đến ${million(salary.max)}`;
}

const jobLines = (job, companyName) => [
  `${job.title} - ${companyName}`,
  `Địa điểm: ${job.city}. Mức lương: ${salaryText(job.salary)}.`,
  `Xem tin: ${jobUrl(job)}`,
];

const footer = (lines) => ['', '--', ...lines, `Quản lý thông báo: ${clientUrl('/account')}`];

/**
 * Thư báo một tin mới. `reason`: { type: 'search' | 'company', name }.
 * `links`: { specific, all } là URL hủy đăng ký riêng cho lý do nhận thư và URL tắt toàn bộ email thông báo.
 */
export function instantAlertEmail({ user, job, companyName, reason, links }) {
  const isSearch = reason.type === 'search';
  const subject = isSearch
    ? `Việc làm mới khớp "${reason.name}": ${job.title}`
    : `${companyName} vừa đăng tin tuyển dụng: ${job.title}`;
  const intro = isSearch
    ? `Có một tin mới khớp tìm kiếm đã lưu "${reason.name}" của bạn.`
    : `${companyName}, công ty bạn đang theo dõi, vừa đăng một tin mới.`;
  const text = [
    `Chào ${user.fullName},`,
    '',
    intro,
    '',
    ...jobLines(job, companyName),
    ...footer([
      isSearch ? `Tắt báo cho tìm kiếm này: ${links.specific}` : `Bỏ theo dõi ${companyName}: ${links.specific}`,
      `Tắt toàn bộ email thông báo việc làm: ${links.all}`,
    ]),
  ].join('\n');
  return { subject, text };
}

/** Thư tổng hợp hằng ngày; `items`: [{ job, companyName }] */
export function digestEmail({ user, items, totalCount, allUrl }) {
  const subject = `${totalCount} việc làm mới phù hợp với bạn`;
  const extra = totalCount > items.length ? [`... và ${totalCount - items.length} tin khác: ${clientUrl('/jobs')}`] : [];
  const text = [
    `Chào ${user.fullName},`,
    '',
    `Có ${totalCount} tin mới từ các tìm kiếm đã lưu và công ty bạn theo dõi:`,
    '',
    ...items.flatMap(({ job, companyName }) => [...jobLines(job, companyName), '']),
    ...extra,
    ...footer([`Tắt toàn bộ email thông báo việc làm: ${allUrl}`, `Quản lý tìm kiếm đã lưu: ${clientUrl('/candidate/saved-searches')}`]),
  ].join('\n');
  return { subject, text };
}
