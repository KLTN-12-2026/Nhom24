import { createHash } from 'node:crypto';
import { AUTO_PUBLISH, MODERATION_VIOLATION_ACTIONS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { AppSetting, Job, JobReport, ModerationEvent, User } from '../../models/index.js';
import { createNotification } from '../notifications/service.js';
import { checkJobContent } from './autoCheck.js';

// Quyết định tự đăng, nhật ký kiểm duyệt và hậu kiểm (CONTRACT 7.11). Không ném lỗi ra ngoài cho phần ghi nhật ký / thông báo.

const DAY_MS = 24 * 60 * 60 * 1000;
const SETTING_KEY = 'jobModeration';
const SETTING_KEYS = ['enabled', 'maxViolations', 'violationDays', 'reportThreshold', 'similarity'];

export const settingDefaults = () => ({
  enabled: env.AUTO_PUBLISH_VERIFIED,
  maxViolations: env.AUTO_PUBLISH_MAX_VIOLATIONS,
  violationDays: env.AUTO_PUBLISH_VIOLATION_DAYS,
  reportThreshold: env.AUTO_PUBLISH_REPORT_THRESHOLD,
  similarity: env.AUTO_PUBLISH_SIMILARITY,
});

// ---------- Cài đặt (biến môi trường là mặc định, admin ghi đè lúc chạy) ----------

/** Cài đặt đang áp dụng: `{ enabled, maxViolations, violationDays, reportThreshold, similarity }` */
export async function getSettings() {
  const doc = await AppSetting.findOne({ key: SETTING_KEY }).lean();
  const override = doc?.value ?? {};
  const effective = settingDefaults();
  for (const key of SETTING_KEYS) if (override[key] !== undefined) effective[key] = override[key];
  return effective;
}

export async function getSettingsView() {
  const doc = await AppSetting.findOne({ key: SETTING_KEY }).lean();
  const override = doc?.value ?? {};
  return {
    ...(await getSettings()),
    defaults: settingDefaults(),
    overridden: SETTING_KEYS.filter((key) => override[key] !== undefined),
    updatedAt: doc?.updatedAt ?? null,
  };
}

export async function updateSettings(admin, patch) {
  const { reset, ...values } = patch;
  if (reset) {
    await AppSetting.deleteOne({ key: SETTING_KEY });
  } else {
    const set = Object.fromEntries(Object.entries(values).map(([key, value]) => [`value.${key}`, value]));
    await AppSetting.findOneAndUpdate({ key: SETTING_KEY }, { $set: { ...set, updatedBy: admin.id } }, { upsert: true });
  }
  await recordEvent({
    actorId: admin.id,
    actorRole: 'admin',
    action: 'settings_changed',
    note: reset ? 'reset' : Object.keys(values).join(','),
  });
  return getSettingsView();
}

// ---------- Nhật ký ----------

/** Ghi một sự kiện; lỗi ghi nhật ký không được làm hỏng thao tác chính */
export async function recordEvent(event) {
  try {
    return await ModerationEvent.create(event);
  } catch (err) {
    if (!env.isTest) console.error(`Không ghi được nhật ký kiểm duyệt: ${err.message}`);
    return null;
  }
}

/** Số lần tin của công ty bị từ chối hoặc gỡ trong `days` ngày gần nhất (đếm theo sự kiện) */
export const countViolations = (companyId, days) =>
  ModerationEvent.countDocuments({
    companyId,
    action: { $in: MODERATION_VIOLATION_ACTIONS },
    createdAt: { $gte: new Date(Date.now() - days * DAY_MS) },
  });

// ---------- Trường quan trọng ----------

const squeeze = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/** Nội dung quan trọng (mục 7.11) ở dạng so sánh được */
export const importantSnapshot = (job) => ({
  title: squeeze(job.title),
  description: squeeze(job.description),
  requirements: squeeze(job.requirements),
  benefits: squeeze(job.benefits),
  benefitList: (job.benefitList ?? []).map(squeeze).join('\n'),
  salary: JSON.stringify([
    job.salary?.min ?? null,
    job.salary?.max ?? null,
    job.salary?.currency ?? 'VND',
    Boolean(job.salary?.negotiable),
  ]),
  city: squeeze(job.city),
  address: squeeze(job.address),
});

export const importantHash = (job) => createHash('sha256').update(JSON.stringify(importantSnapshot(job))).digest('hex');

export const changedImportantFields = (before, after) => Object.keys(after).filter((key) => before[key] !== after[key]);

// ---------- Quyết định ----------

/** Các tin khác gần đây (mọi công ty, trừ tin nháp và chính tin này) để so độ trùng */
async function recentJobsPool(job) {
  const since = new Date(Date.now() - AUTO_PUBLISH.DUPLICATE_DAYS * DAY_MS);
  return Job.find({ _id: { $ne: job._id }, status: { $ne: 'draft' }, createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .limit(AUTO_PUBLISH.DUPLICATE_POOL)
    .select('title description')
    .lean();
}

/**
 * Quyết định tin có được đăng ngay không. `mode`: `submit` (gửi duyệt), `edit` (sửa tin đang đăng), `reopen` (mở lại tin đóng).
 * Trả `{ publish, reason, flags }`: `reason` là `pendingReason` khi chưa được đăng, `flags` luôn là kết quả bộ kiểm tra.
 */
export async function decidePublish({ job, company, user, mode = 'submit' }) {
  const settings = await getSettings();
  const flags = checkJobContent(job, { pool: await recentJobsPool(job), similarityThreshold: settings.similarity });

  let reason = null;
  if (company?.verificationStatus !== 'verified') reason = 'unverified_company';
  else if (company.alwaysManualReview) reason = 'company_flagged';
  else if (!user.emailVerified) reason = 'email_unverified';
  else if (env.AUTO_APPROVE_JOBS && mode === 'submit') reason = null; // v1.14: chế độ demo, đăng thẳng
  else if (!settings.enabled) reason = 'auto_publish_off';
  else if ((await countViolations(company._id, settings.violationDays)) > settings.maxViolations) reason = 'recent_violations';
  else if (flags.length) reason = 'content_flags';

  return { publish: !reason, reason, flags };
}

/** Phần cập nhật Job ghi lại kết quả kiểm duyệt (dấu hiệu, lý do, băm nội dung, nguồn đăng) */
export function outcomeFields(decision, job) {
  const base = { autoFlags: decision.flags, autoCheckedAt: new Date() };
  if (decision.publish) {
    return { set: { ...base, publishSource: 'auto', reviewedHash: importantHash(job) }, unset: { pendingReason: '' } };
  }
  return { set: { ...base, pendingReason: decision.reason }, unset: {} };
}

// ---------- Thông báo ----------

const TEXT = {
  published: (job) => ({
    type: 'job_approved',
    title: 'Tin tuyển dụng đã được đăng',
    message: `Tin "${job.title}" đã được đăng và đang hiển thị với ứng viên.`,
  }),
  pending: (job) => ({
    type: 'system',
    title: 'Tin tuyển dụng đang chờ duyệt',
    message: `Tin "${job.title}" đang chờ quản trị viên duyệt. Bạn sẽ nhận thông báo ngay khi có kết quả.`,
  }),
  edited: (job) => ({
    type: 'system',
    title: 'Tin tuyển dụng được đưa về chờ duyệt',
    message: `Tin "${job.title}" đã được chuyển về trạng thái chờ duyệt sau khi nội dung thay đổi. Tin sẽ hiển thị lại khi được duyệt.`,
  }),
  reported: (job) => ({
    type: 'system',
    title: 'Tin tuyển dụng đang được xem xét lại',
    message: `Tin "${job.title}" tạm thời được chuyển về chờ duyệt để quản trị viên xem xét lại. Bạn sẽ nhận thông báo khi có kết quả.`,
  }),
};

/** Thông báo cho chủ tin; `kind` thuộc `published | pending | edited | reported` */
export const notifyOwner = (job, kind) =>
  createNotification({
    userId: job.employerId,
    ...TEXT[kind](job),
    link: kind === 'published' ? '/employer/jobs' : `/employer/jobs/${job.id ?? job._id}/edit`,
    meta: { jobId: String(job.id ?? job._id) },
  });

// ---------- Hậu kiểm bằng báo cáo ----------

/** Gọi sau khi có báo cáo mới: đủ ngưỡng người báo cáo khác nhau thì đưa tin đang đăng về chờ duyệt. Trả true nếu đã chuyển. */
export async function sendToReviewIfReported(jobId) {
  const [job, settings] = await Promise.all([Job.findById(jobId), getSettings()]);
  if (!job || job.status !== 'published') return false;

  const reports = await JobReport.find({
    jobId,
    status: 'open',
    reporterId: { $ne: job.employerId },
    ...(job.lastReviewedAt && { createdAt: { $gt: job.lastReviewedAt } }),
  }).select('reporterId');
  const reporterIds = [...new Set(reports.map((r) => String(r.reporterId)))];
  if (reporterIds.length < settings.reportThreshold) return false;
  // Chỉ người dùng còn hoạt động và đã xác minh email mới được tính, giảm tác dụng của tài khoản ảo
  const valid = await User.countDocuments({
    _id: { $in: reporterIds },
    status: 'active',
    emailVerified: true,
    deletedAt: null,
  });
  if (valid < settings.reportThreshold) return false;

  const moved = await Job.findOneAndUpdate(
    { _id: jobId, status: 'published' },
    { $set: { status: 'pending', pendingReason: 'reported' } },
    { new: true },
  );
  if (!moved) return false;

  await recordEvent({
    jobId,
    companyId: moved.companyId,
    actorRole: 'system',
    action: 'reported_to_review',
    from: 'published',
    to: 'pending',
    reason: 'reported',
    note: `${valid} người dùng khác nhau báo cáo`,
  });
  await notifyOwner(moved, 'reported');
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  await Promise.all(
    admins.map((admin) =>
      createNotification({
        userId: admin._id,
        type: 'system',
        title: 'Tin bị báo cáo đã về chờ duyệt',
        message: `Tin "${moved.title}" bị ${valid} người dùng báo cáo nên đã được chuyển về chờ duyệt.`,
        link: '/admin/jobs?reason=reported',
        meta: { jobId: String(moved._id), reports: valid },
      }),
    ),
  );
  return true;
}
