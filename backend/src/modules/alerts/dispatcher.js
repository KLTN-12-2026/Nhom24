import { ALERTS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { Company, CompanyFollow, Job, JobAlert, SavedSearch, User } from '../../models/index.js';
import { isEmployerLocked } from '../../models/job.js';
import { sendMail } from '../../providers/mail/index.js';
import { buildListFilter } from '../jobs/service.js';
import { createNotification } from '../notifications/service.js';
import { notifyExpiredJobs } from '../applications/jobClosed.js';
import { digestEmail, instantAlertEmail, unsubscribeUrl } from './emailTemplates.js';
import { issueUnsubscribeToken, settingsOf } from './service.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const ENUM_FILTERS = ['category', 'level', 'employmentType', 'workMode'];

const log = (message) => {
  if (!env.isTest) console.log(`[alerts] ${message}`);
};

/** Loại nhanh các tìm kiếm chắc chắn không khớp, đỡ một truy vấn cho mỗi tìm kiếm */
const quickReject = (filters, job) => ENUM_FILTERS.some((key) => filters[key]?.length && !filters[key].includes(job[key]));

/** Tin có khớp bộ lọc đã lưu không: dùng đúng bộ lọc của GET /jobs để danh sách và thông báo luôn nhất quán */
async function searchMatches(search, job) {
  if (quickReject(search.filters, job)) return false;
  const { filter } = await buildListFilter(search.filters);
  return Boolean(await Job.exists({ ...filter, _id: job._id }));
}

/** Thu các lý do nhận thông báo của tin: Map userId -> matches[] (mỗi lý do có cờ `instant`) */
async function collectRecipients(job, company) {
  const recipients = new Map();
  const add = (userId, match, instant) => {
    const key = String(userId);
    recipients.set(key, [...(recipients.get(key) ?? []), { ...match, instant }]);
  };

  const follows = await CompanyFollow.find({ companyId: job.companyId }).select('userId').lean();
  for (const f of follows) add(f.userId, { type: 'company', refId: company._id, name: company.name }, true);

  for await (const search of SavedSearch.find({ frequency: { $ne: 'off' } }).lean().cursor()) {
    if (await searchMatches(search, job)) {
      add(search.userId, { type: 'search', refId: search._id, name: search.name }, search.frequency === 'instant');
    }
  }
  return recipients;
}

async function emailsSentToday(userId) {
  return JobAlert.countDocuments({ userId, emailedAt: { $gte: new Date(Date.now() - DAY_MS) } });
}

async function deliverInstant({ user, settings, job, company, row }) {
  const search = row.matches.find((m) => m.type === 'search');
  const primary = search ?? row.matches[0];
  const isSearch = primary.type === 'search';
  let notified = 0;
  let emailed = 0;

  if (settings.inApp) {
    const made = await createNotification({
      userId: user._id,
      type: isSearch ? 'job_alert' : 'company_new_job',
      title: isSearch ? `Việc làm mới khớp "${primary.name}"` : `${company.name} vừa đăng tin mới`,
      message: `${job.title} tại ${company.name}, ${job.city}.`,
      link: `/jobs/${job._id}`,
      meta: { jobId: String(job._id), companyId: String(company._id) },
    });
    if (made) notified = 1;
  }
  if (settings.email) {
    const specific = await issueUnsubscribeToken({
      userId: user._id,
      scope: primary.type,
      refId: primary.refId,
      name: primary.name,
    });
    const all = await issueUnsubscribeToken({ userId: user._id, scope: 'all', name: 'Email thông báo việc làm' });
    const { subject, text } = instantAlertEmail({
      user,
      job,
      companyName: company.name,
      reason: primary,
      links: { specific: unsubscribeUrl(specific), all: unsubscribeUrl(all) },
    });
    if (await sendMail({ to: user.email, subject, text })) {
      await JobAlert.updateOne({ _id: row._id }, { emailedAt: new Date() });
      emailed = 1;
    }
  }
  return { notified, emailed };
}

/**
 * Báo một tin vừa được duyệt/đăng cho người theo dõi công ty và các tìm kiếm đã lưu khớp.
 * Không gửi trùng: mỗi (người nhận, tin) chỉ chèn được một dòng jobAlerts nhờ unique index; chèn thất bại vì trùng
 * nghĩa là đã có lần xử lý trước (hoặc tiến trình khác) lo việc đó.
 */
export async function dispatchJob(jobId) {
  const stats = { jobId: String(jobId), skipped: false, matched: 0, created: 0, instant: 0, queued: 0, notifications: 0, emails: 0 };
  const job = await Job.findById(jobId);
  if (!job || job.status !== 'published' || job.deadline.getTime() < Date.now() || job.alertsDispatchedAt) {
    return { ...stats, skipped: true };
  }
  const company = await Company.findById(job.companyId);
  // Chủ tin bị khóa: không báo, để trống alertsDispatchedAt cho vòng quét sau khi mở khóa
  if (!company || (await isEmployerLocked(job.employerId))) return { ...stats, skipped: true };

  const recipients = await collectRecipients(job, company);
  stats.matched = recipients.size;
  const users = await User.find({ _id: { $in: [...recipients.keys()] }, role: 'candidate', status: 'active' })
    .select('email fullName notificationSettings')
    .lean();
  const alertedSearchIds = new Set();

  for (const user of users) {
    const settings = settingsOf(user);
    // Tôn trọng công tắc: tắt loại nào thì bỏ lý do thuộc loại đó
    const reasons = recipients.get(String(user._id)).filter((m) => (m.type === 'search' ? settings.newJobs : settings.followedCompanies));
    if (!reasons.length) continue;
    const instant = reasons.some((m) => m.instant);
    const matches = reasons.map(({ type, refId, name }) => ({ type, refId, name }));

    let row;
    try {
      row = await JobAlert.create({
        userId: user._id,
        jobId: job._id,
        matches,
        mode: instant ? 'instant' : 'daily',
        status: instant ? 'sent' : 'pending',
        sentAt: instant ? new Date() : undefined,
      });
    } catch (err) {
      if (err.code === 11000) continue; // đã báo tin này cho người này rồi
      throw err;
    }
    stats.created += 1;
    matches.filter((m) => m.type === 'search').forEach((m) => alertedSearchIds.add(String(m.refId)));

    if (!instant) {
      stats.queued += 1;
      continue;
    }
    if ((await emailsSentToday(user._id)) >= ALERTS.MAX_EMAILS_PER_DAY) {
      // Quá hạn mức email tức thời trong ngày: gom vào thư tổng hợp
      await JobAlert.updateOne({ _id: row._id }, { mode: 'daily', status: 'pending', $unset: { sentAt: '' } });
      stats.queued += 1;
      continue;
    }
    const { notified, emailed } = await deliverInstant({ user, settings, job, company, row });
    stats.instant += 1;
    stats.notifications += notified;
    stats.emails += emailed;
  }

  if (alertedSearchIds.size) {
    await SavedSearch.updateMany({ _id: { $in: [...alertedSearchIds] } }, { lastAlertAt: new Date() });
  }
  await Job.updateOne({ _id: job._id }, { alertsDispatchedAt: new Date() });
  return stats;
}

/** Gọi sau khi một tin được duyệt/đăng. Lỗi không bao giờ làm hỏng thao tác chính; test thì đợi xong để kết quả xác định. */
export async function triggerJobAlerts(jobId) {
  const run = dispatchJob(jobId).catch((err) => {
    if (!env.isTest) console.error(`[alerts] không báo được tin ${jobId}: ${err.message}`);
  });
  if (env.isTest) await run;
}

/** Quét tin published gần đây mà chưa được xử lý (đăng bằng đường khác, hoặc lúc tiến trình đang tắt) */
export async function dispatchPendingJobs() {
  // Cùng nhịp quét: báo người đã nộp đơn về tin vừa hết hạn (lỗi không chặn báo việc mới)
  await notifyExpiredJobs().catch((err) => {
    if (!env.isTest) console.error(`[job-closed] không quét được tin hết hạn: ${err.message}`);
  });
  const since = new Date(Date.now() - env.ALERTS_LOOKBACK_HOURS * HOUR_MS);
  const jobs = await Job.find({
    status: 'published',
    deadline: { $gte: new Date() },
    publishedAt: { $gte: since },
    alertsDispatchedAt: null,
  })
    .sort({ publishedAt: 1 })
    .limit(ALERTS.BATCH_JOBS)
    .select('_id');

  const total = { jobs: jobs.length, matched: 0, created: 0, instant: 0, queued: 0, notifications: 0, emails: 0 };
  for (const { _id } of jobs) {
    const s = await dispatchJob(_id);
    for (const key of ['matched', 'created', 'instant', 'queued', 'notifications', 'emails']) total[key] += s[key];
  }
  return total;
}

/** Thư tổng hợp: mỗi người một thông báo và một thư cho các dòng `pending`. Mỗi dòng được giành quyền xử lý bằng cập nhật nguyên tử. */
export async function runDailyDigest() {
  const stats = { users: 0, alerts: 0, notifications: 0, emails: 0 };
  const userIds = await JobAlert.distinct('userId', { status: 'pending', mode: 'daily' });

  for (const userId of userIds) {
    const pending = await JobAlert.find({ userId, status: 'pending', mode: 'daily' }).select('_id jobId');
    const claimed = [];
    for (const { _id } of pending) {
      const row = await JobAlert.findOneAndUpdate({ _id, status: 'pending' }, { status: 'sent', sentAt: new Date() }, { new: true });
      if (row) claimed.push(row);
    }
    if (!claimed.length) continue;

    const user = await User.findOne({ _id: userId, role: 'candidate', status: 'active' }).select('email fullName notificationSettings').lean();
    if (!user) continue;
    const jobs = await Job.find({
      _id: { $in: claimed.map((r) => r.jobId) },
      status: 'published',
      deadline: { $gte: new Date() },
    }).sort({ publishedAt: -1 });
    if (!jobs.length) continue; // các tin đã đóng: bỏ qua, dòng vẫn được đánh dấu đã xử lý

    const settings = settingsOf(user);
    const companies = await Company.find({ _id: { $in: jobs.map((j) => j.companyId) } }).select('name');
    const nameOf = new Map(companies.map((c) => [c.id, c.name]));
    const shown = jobs.slice(0, ALERTS.DIGEST_MAX_JOBS).map((job) => ({ job, companyName: nameOf.get(String(job.companyId)) ?? '' }));
    stats.users += 1;
    stats.alerts += claimed.length;

    if (settings.inApp) {
      const made = await createNotification({
        userId,
        type: 'job_alert',
        title: `${jobs.length} việc làm mới phù hợp với bạn`,
        message: shown
          .slice(0, 3)
          .map(({ job }) => job.title)
          .join(', ') + (jobs.length > 3 ? ` và ${jobs.length - 3} tin khác.` : '.'),
        link: jobs.length === 1 ? `/jobs/${jobs[0]._id}` : '/candidate/saved-searches',
        meta: { jobIds: jobs.map((j) => String(j._id)), digest: true },
      });
      if (made) stats.notifications += 1;
    }
    if (settings.email) {
      const all = await issueUnsubscribeToken({ userId, scope: 'all', name: 'Email thông báo việc làm' });
      const { subject, text } = digestEmail({ user, items: shown, totalCount: jobs.length, allUrl: unsubscribeUrl(all) });
      if (await sendMail({ to: user.email, subject, text })) {
        await JobAlert.updateMany({ _id: { $in: claimed.map((r) => r._id) } }, { emailedAt: new Date() });
        stats.emails += 1;
      }
    }
  }
  return stats;
}

/** Một vòng đầy đủ: báo tin mới rồi gửi thư tổng hợp (dùng cho npm run alerts:run) */
export async function runAlerts() {
  const dispatch = await dispatchPendingJobs();
  const digest = await runDailyDigest();
  log(`quét ${dispatch.jobs} tin, tạo ${dispatch.created} lượt báo (${dispatch.emails} email, ${dispatch.notifications} thông báo); tổng hợp ${digest.users} người`);
  return { dispatch, digest };
}
