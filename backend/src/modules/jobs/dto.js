import { JOB_LABEL } from '../../config/constants.js';
import { toDto } from '../../utils/serialize.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Nhãn Mới / Gấp / Hot của một tin đang tuyển (published và chưa quá hạn); tin khác không có nhãn */
export function jobLabels(job, now = Date.now()) {
  const deadline = new Date(job.deadline).getTime();
  if (job.status !== 'published' || !(deadline >= now)) return [];

  const labels = [];
  const postedAt = new Date(job.publishedAt ?? job.createdAt).getTime();
  if ((job.applicationsCount ?? 0) >= JOB_LABEL.HOT_APPLICATIONS || (job.viewsCount ?? 0) >= JOB_LABEL.HOT_VIEWS) {
    labels.push('hot');
  }
  if (deadline - now < JOB_LABEL.URGENT_DAYS * DAY_MS) labels.push('urgent');
  if (now - postedAt < JOB_LABEL.NEW_DAYS * DAY_MS) labels.push('new');
  return labels;
}

/** Quyền lợi dạng mảng: ưu tiên `benefitList`, tin cũ thì tách `benefits` theo dòng / dấu chấm phẩy */
function benefitItems(job) {
  if (job.benefitList?.length) return job.benefitList;
  return String(job.benefits ?? '')
    .split(/[\n;]+/)
    .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
}

// Lý do chờ duyệt dành cho chủ tin: chung chung, không nêu dấu hiệu hay ngưỡng (CONTRACT 7.11)
const REVIEW_INFO = {
  unverified_company: 'Công ty chưa được xác minh nên tin cần quản trị viên duyệt trước khi hiển thị.',
  under_review: 'Tin đang được quản trị viên xem xét. Bạn sẽ nhận thông báo khi có kết quả.',
};

export const reviewInfoOf = (job) => {
  if (job.status !== 'pending') return null;
  const code = job.pendingReason === 'unverified_company' ? 'unverified_company' : 'under_review';
  return { code, message: REVIEW_INFO[code] };
};

/** Tin tuyển dụng trả về client: thêm `postedAt`, `labels`, `benefitList` (tính ở API) */
export function toJobDto(job) {
  const dto = toDto(job);
  dto.postedAt = dto.publishedAt ?? dto.createdAt ?? null;
  dto.labels = jobLabels(dto);
  dto.benefitList = benefitItems(dto);
  dto.reviewInfo = reviewInfoOf(job); // v1.27
  return dto;
}
