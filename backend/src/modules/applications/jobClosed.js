import { env } from '../../config/env.js';
import { Application, Company, Job, Notification, User } from '../../models/index.js';
import { sendMail } from '../../providers/mail/index.js';
import { settingsOf } from '../alerts/service.js';
import { createNotification } from '../notifications/service.js';

// Đơn còn đang xử lý: chưa trúng tuyển, chưa bị từ chối, ứng viên chưa rút
const ACTIVE_STATUS = ['submitted', 'viewed', 'shortlisted', 'interview', 'offered'];

const KEPT = 'Đơn ứng tuyển của bạn vẫn được lưu, bạn theo dõi trạng thái trong đơn.';

const EVENT_TEXT = {
  closed: { title: 'Tin bạn ứng tuyển đã đóng', reason: 'Nhà tuyển dụng đã đóng tin này.' },
  expired: { title: 'Tin bạn ứng tuyển đã hết hạn', reason: 'Tin đã hết hạn nhận đơn.' },
  removed: { title: 'Tin bạn ứng tuyển đã bị gỡ', reason: 'Quản trị viên đã gỡ tin này.' },
  rejected: { title: 'Tin bạn ứng tuyển đã ngừng hiển thị', reason: 'Tin không được duyệt lại sau khi kiểm duyệt.' },
};

const clientUrl = (path) => `${env.CLIENT_URL.replace(/\/$/, '')}${path}`;

function closedEmail({ candidateName, jobTitle, companyName, applicationId, event }) {
  const { title, reason } = EVENT_TEXT[event];
  const text = [
    `Chào ${candidateName},`,
    '',
    `Tin tuyển dụng vị trí "${jobTitle}" của ${companyName} mà bạn đã ứng tuyển không còn mở.`,
    `Lý do: ${reason}`,
    KEPT,
    '',
    `Xem đơn ứng tuyển: ${clientUrl(`/candidate/applications?app=${applicationId}`)}`,
    '',
    '--',
    'Thư tự động từ nền tảng tuyển dụng.',
    `Quản lý thông báo: ${clientUrl('/account')}`,
  ].join('\n');
  return { subject: `${title}: ${jobTitle} - ${companyName}`, text };
}

/**
 * Báo ứng viên có đơn đang xử lý rằng tin đã đóng; `event`: closed | expired | removed | rejected.
 * Mỗi đơn chỉ được báo đóng tin một lần, dù sau đó tin bị đóng tiếp, mở lại hay tác vụ nền chạy lại.
 * Riêng `removed` (gỡ vì vi phạm) là cảnh báo an toàn: vẫn gửi dù đã báo đóng / hết hạn, chỉ không lặp lại chính nó.
 */
export async function notifyJobClosed(jobId, event) {
  const job = await Job.findById(jobId).select('title companyId');
  if (!job) return 0;
  const applications = await Application.find({ jobId: job._id, status: { $in: ACTIVE_STATUS } }).select('candidateId');
  if (!applications.length) return 0;
  const company = await Company.findById(job.companyId).select('name');
  const companyName = company?.name ?? 'Nhà tuyển dụng';
  const { title, reason } = EVENT_TEXT[event];
  let sent = 0;

  for (const application of applications) {
    const key = {
      userId: application.candidateId,
      'meta.applicationId': application.id,
      'meta.event': 'job_closed',
      ...(event === 'removed' && { 'meta.closedAs': 'removed' }),
    };
    if (await Notification.exists(key)) continue;
    const made = await createNotification({
      userId: application.candidateId,
      type: 'application_status',
      title,
      message: `Vị trí "${job.title}" tại ${companyName}: ${reason} ${KEPT}`,
      link: `/candidate/applications?app=${application.id}`,
      meta: { applicationId: application.id, jobId: String(job._id), event: 'job_closed', closedAs: event },
    });
    if (!made) continue;
    sent += 1;
    const candidate = await User.findById(application.candidateId).select('email fullName status notificationSettings');
    if (!candidate?.email || candidate.status !== 'active' || !settingsOf(candidate).email) continue;
    const mail = closedEmail({ candidateName: candidate.fullName, jobTitle: job.title, companyName, applicationId: application.id, event });
    await sendMail({ to: candidate.email, ...mail });
  }
  return sent;
}

/** Gọi sau khi tin vừa đóng / bị gỡ. Lỗi không làm hỏng thao tác chính; test thì đợi xong để kết quả xác định. */
export async function triggerJobClosed(jobId, event) {
  const run = notifyJobClosed(jobId, event).catch((err) => {
    if (!env.isTest) console.error(`[job-closed] không báo được tin ${jobId}: ${err.message}`);
  });
  if (env.isTest) await run;
}

/**
 * Tin hết hạn không đổi trạng thái nên được quét định kỳ. Chỉ xét tin vừa hết hạn trong ALERTS_LOOKBACK_HOURS để
 * lần chạy đầu không báo dồn các tin cũ.
 */
export async function notifyExpiredJobs() {
  const now = Date.now();
  const since = new Date(now - env.ALERTS_LOOKBACK_HOURS * 60 * 60 * 1000);
  const jobs = await Job.find({ status: 'published', deadline: { $gte: since, $lt: new Date(now) } }).select('_id');
  let sent = 0;
  for (const { _id } of jobs) sent += await notifyJobClosed(_id, 'expired');
  return sent;
}
