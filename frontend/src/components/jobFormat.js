import dayjs from 'dayjs';
import { EDUCATION_LABEL } from '../constants';

export const toMillion = (n) => {
  const v = n / 1e6;
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))).replace('.', ',');
};

export function formatSalary(salary) {
  const { min, max, currency = 'VND', negotiable } = salary || {};
  const hasMin = min != null;
  const hasMax = max != null;
  if (!hasMin && !hasMax) return 'Thỏa thuận';

  let text;
  if (currency === 'VND') {
    if (hasMin && hasMax) text = `${toMillion(min)} - ${toMillion(max)} triệu`;
    else if (hasMin) text = `Từ ${toMillion(min)} triệu`;
    else text = `Đến ${toMillion(max)} triệu`;
  } else {
    const nf = new Intl.NumberFormat('vi-VN');
    if (hasMin && hasMax) text = `${nf.format(min)} - ${nf.format(max)} ${currency}`;
    else text = `${nf.format(hasMin ? min : max)} ${currency}`;
  }
  return negotiable ? `${text} (thỏa thuận)` : text;
}

export const formatMoney = (n, currency = 'VND') =>
  n == null ? '' : `${new Intl.NumberFormat('vi-VN').format(n)} ${currency}`;

export const formatDate = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—');
export const formatDateTime = (d) => (d ? dayjs(d).format('DD/MM/YYYY HH:mm') : '—');
// Dạng ngắn dùng ở nơi hẹp (cột kéo thả, tin nhắn, thống kê): ngày trước, giờ sau, năm bỏ khi rõ ngữ cảnh
export const formatDateTimeShort = (d) => (d ? dayjs(d).format('DD/MM HH:mm') : '—');
export const formatDayMonth = (d) => (d ? dayjs(d).format('DD/MM') : '—');
export const formatTime = (d) => (d ? dayjs(d).format('HH:mm') : '—');

export const isExpired = (deadline) => !!deadline && dayjs(deadline).isBefore(dayjs());

export function deadlineText(deadline) {
  if (!deadline) return '';
  if (isExpired(deadline)) return 'Đã hết hạn';
  const days = dayjs(deadline).endOf('day').diff(dayjs().startOf('day'), 'day');
  if (days <= 0) return 'Hết hạn hôm nay';
  return `Còn ${days} ngày`;
}

// Ngày đăng dạng tương đối: "Hôm nay", "3 ngày trước", quá 30 ngày thì hiện ngày
export function postedText(postedAt) {
  if (!postedAt) return '';
  const days = dayjs().startOf('day').diff(dayjs(postedAt).startOf('day'), 'day');
  if (days <= 0) return 'Đăng hôm nay';
  if (days === 1) return 'Đăng hôm qua';
  if (days <= 30) return `Đăng ${days} ngày trước`;
  return `Đăng ngày ${dayjs(postedAt).format('DD/MM/YYYY')}`;
}

// Kinh nghiệm theo khoảng min-max (max có thể null)
export function experienceText(job) {
  const min = job?.minYearsExperience ?? 0;
  const max = job?.maxYearsExperience;
  if (!min && max == null) return 'Không yêu cầu kinh nghiệm';
  if (max != null && max > min) return `${min}-${max} năm kinh nghiệm`;
  if (!min) return 'Không yêu cầu kinh nghiệm';
  return `Từ ${min} năm kinh nghiệm`;
}

export const educationText = (v) => EDUCATION_LABEL[v] || v || '—';

/** Trả hàm tra tên hiển thị theo `normalized` từ các danh sách skill ({ name, normalized }) */
export function skillNameMap(...lists) {
  const map = new Map();
  lists.flat().forEach((s) => {
    if (s?.normalized && s?.name && !map.has(s.normalized)) map.set(s.normalized, s.name);
  });
  return (normalized) => map.get(normalized) || normalized;
}

export function formatBytes(n) {
  if (!n) return '';
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Hàm đổi `normalized` sang tên hiển thị: ưu tiên result.skillLabels (v1.6), thiếu thì dùng `fallback` rồi chính `normalized` */
export const skillLabeler = (result, fallback) => (k) => result?.skillLabels?.[k] ?? fallback?.(k) ?? k;
