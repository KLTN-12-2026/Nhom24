import { LIMITS } from '../../config/constants.js';
import { Job, JobReport } from '../../models/index.js';
import { isEmployerLocked } from '../../models/job.js';
import { ApiError } from '../../utils/ApiError.js';
import { toDto } from '../../utils/serialize.js';
import { sendToReviewIfReported } from './moderation.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** POST /jobs/:id/report: người đã đăng nhập báo cáo một tin, mỗi người một lần cho mỗi tin */
export async function createReport(user, jobId, { reason, detail }) {
  const job = await Job.findById(jobId).select('employerId status');
  // Chỉ báo cáo được tin người dùng thường xem được. Một câu chung cho mọi trường hợp để không lộ tin nào đang tồn tại.
  if (!job || job.status !== 'published' || (await isEmployerLocked(job.employerId))) {
    throw new ApiError('NOT_FOUND', 'Tin tuyển dụng không tồn tại hoặc không còn hiển thị nên không thể báo cáo');
  }
  if (String(job.employerId) === user.id) {
    throw new ApiError('FORBIDDEN', 'Bạn không thể báo cáo tin tuyển dụng của chính mình');
  }
  const recent = await JobReport.countDocuments({
    reporterId: user.id,
    createdAt: { $gte: new Date(Date.now() - DAY_MS) },
  });
  if (recent >= LIMITS.REPORTS_PER_DAY) {
    throw new ApiError('RATE_LIMITED', `Bạn chỉ có thể gửi tối đa ${LIMITS.REPORTS_PER_DAY} báo cáo mỗi ngày`);
  }
  try {
    const report = await JobReport.create({ jobId: job._id, reporterId: user.id, reason, detail: detail || undefined });
    await sendToReviewIfReported(job._id); // v1.27: đủ người báo cáo khác nhau thì tin về chờ duyệt
    return toDto(report);
  } catch (err) {
    if (err.code === 11000) throw new ApiError('CONFLICT', 'Bạn đã báo cáo tin này rồi, chúng tôi sẽ xem xét sớm');
    throw err;
  }
}
