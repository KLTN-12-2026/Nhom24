import { env } from '../../config/env.js';
import { Application, CandidateProfile, Job, User } from '../../models/index.js';
import { isEmployerLocked, lockedEmployerIds } from '../../models/job.js';
import { ApiError } from '../../utils/ApiError.js';
import { skipOf } from '../../utils/queryHelpers.js';
import { buildMeta } from '../../utils/response.js';
import { toDto } from '../../utils/serialize.js';
import { removeImage, storeImage } from '../../utils/images.js';
import { embedProfile } from '../ai/embeddings.js';
import { normalizeSkills } from '../../ai/cvParser/normalize.js';
import { withCompanies } from '../jobs/service.js';

// Các trường làm đổi nội dung đã nhúng embedding (mục 7.2)
const EMBEDDED_FIELDS = ['headline', 'about', 'skills', 'experiences'];

// Tin đã lưu vẫn hiện khi đã đóng; tin nháp/chờ duyệt/bị từ chối thì ẩn
const SAVED_VISIBLE_STATUS = ['published', 'closed'];

/** Bỏ mọi giá trị null trong object lồng nhau (enum của Mongoose không nhận null) */
export function dropNulls(value) {
  if (Array.isArray(value)) return value.map(dropNulls);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, dropNulls(v)]),
    );
  }
  return value;
}

export async function findProfile(user) {
  const profile = await CandidateProfile.findOne({ userId: user.id });
  if (!profile) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ ứng viên');
  return profile;
}

/** Hồ sơ trả cho chính chủ: kèm họ tên, số điện thoại (lưu ở tài khoản) và trạng thái xác minh */
async function withContact(profile, userId) {
  const account = await User.findById(userId).select('fullName phone phoneVerified avatarPath');
  return {
    ...toDto(profile),
    fullName: account?.fullName ?? null,
    phone: account?.phone ?? null,
    phoneVerified: account?.phoneVerified === true,
    avatarPath: account?.avatarPath ?? null,
  };
}

export async function getMe(user) {
  return withContact(await findProfile(user), user.id);
}

// Các ô của mục "Thông tin chung" (đều bắt buộc) và thông báo khi thiếu
const GENERAL_REQUIRED = {
  fullName: 'Vui lòng nhập họ và tên',
  headline: 'Vui lòng nhập chức danh / tiêu đề hồ sơ',
  location: 'Vui lòng nhập nơi ở',
  phone: 'Vui lòng nhập số điện thoại hợp lệ',
  dateOfBirth: 'Vui lòng chọn ngày sinh',
  totalYearsExperience: 'Vui lòng nhập số năm kinh nghiệm',
  highestEducation: 'Vui lòng chọn trình độ học vấn cao nhất',
  primaryField: 'Vui lòng chọn lĩnh vực chính',
  seniority: 'Vui lòng chọn cấp bậc hiện tại',
  about: 'Vui lòng nhập giới thiệu bản thân',
};

/**
 * Chỉ kiểm tra khi request có sửa mục "Thông tin chung": sau khi gộp với dữ liệu đang có, mọi ô phải có giá trị.
 * Request chỉ sửa mục khác (kỹ năng, kinh nghiệm, isPublic...) không bị chặn dù hồ sơ còn thiếu.
 */
function assertGeneralComplete(body, user, profile) {
  const fields = Object.keys(GENERAL_REQUIRED);
  if (!fields.some((field) => body[field] !== undefined)) return;
  const current = (field) => (field === 'fullName' || field === 'phone' ? user[field] : profile[field]);
  const details = fields
    .filter((field) => {
      const value = body[field] !== undefined ? body[field] : current(field);
      return value == null || (typeof value === 'string' && !value.trim());
    })
    .map((field) => ({ field, message: GENERAL_REQUIRED[field] }));
  if (details.length) throw new ApiError('VALIDATION_ERROR', details[0].message, details);
}

export async function updateMe(user, body) {
  const profile = await findProfile(user);
  assertGeneralComplete(body, user, profile);

  const { fullName, phone, ...profileFields } = body;
  if (fullName && fullName !== user.fullName) {
    await User.updateOne({ _id: user.id }, { fullName });
  }
  if (phone && phone !== user.phone) {
    // Đổi số thì phải xác minh OTP lại
    await User.updateOne({ _id: user.id }, { phone, phoneVerified: false, $unset: { phoneVerifiedAt: '' } });
  }
  body = profileFields;
  for (const [key, value] of Object.entries(body)) {
    if (value === null) profile.set(key, undefined); // null = xóa giá trị
    else profile.set(key, dropNulls(value));
  }
  if (body.skills) profile.set('skills', normalizeSkills(body.skills.map(dropNulls)));
  if (EMBEDDED_FIELDS.some((f) => body[f] !== undefined)) profile.embeddingHash = undefined;
  await profile.save();

  if (!profile.embeddingHash) await refreshProfileEmbedding(profile.id);
  return withContact(await CandidateProfile.findById(profile.id), user.id); // đọc lại để chắc chắn không lộ embedding
}

/** Không chặn request nếu AI lỗi; hash trống nghĩa là embedding cần tính lại sau */
export async function refreshProfileEmbedding(profileId) {
  try {
    const profile = await CandidateProfile.findById(profileId);
    const result = profile && (await embedProfile(profile.toObject()));
    if (result) await CandidateProfile.updateOne({ _id: profileId }, { $set: result });
  } catch (err) {
    if (!env.isTest) console.error(`Không tính được embedding cho hồ sơ ${profileId}: ${err.message}`);
  }
}

/** v1.22: ảnh đại diện (ảnh đã xử lý, mục 8.14). Ảnh cũ bị xóa sau khi lưu thành công; lỗi lưu thì xóa ảnh mới. */
export async function setAvatar(user, image) {
  if (!image?.buffer) {
    throw new ApiError('VALIDATION_ERROR', 'Vui lòng chọn một ảnh', [{ field: 'avatar', message: 'Vui lòng chọn một ảnh' }]);
  }
  const account = await User.findById(user.id).select('avatarPath');
  const stored = await storeImage('avatars', image.buffer);
  try {
    await User.updateOne({ _id: user.id }, { $set: { avatarPath: stored } });
  } catch (err) {
    await removeImage('avatars', stored);
    throw err;
  }
  await removeImage('avatars', account?.avatarPath);
  return { avatarPath: stored };
}

export async function removeAvatar(user) {
  const account = await User.findById(user.id).select('avatarPath');
  if (!account?.avatarPath) throw new ApiError('NOT_FOUND', 'Bạn chưa có ảnh đại diện');
  await User.updateOne({ _id: user.id }, { $unset: { avatarPath: '' } });
  await removeImage('avatars', account.avatarPath);
  return { avatarPath: null };
}

export async function listSavedJobs(user, { page, limit }) {
  const profile = await findProfile(user);
  const filter = {
    _id: { $in: profile.savedJobIds },
    status: { $in: SAVED_VISIBLE_STATUS },
    employerId: { $nin: await lockedEmployerIds() }, // vẫn giữ trong danh sách đã lưu, chỉ ẩn khi chủ tin bị khóa
  };

  const [jobs, total, applied] = await Promise.all([
    Job.find(filter).sort({ createdAt: -1 }).skip(skipOf({ page, limit })).limit(limit),
    Job.countDocuments(filter),
    Application.find({ candidateId: user.id }).select('jobId'),
  ]);
  const appliedIds = new Set(applied.map((a) => String(a.jobId)));
  const items = (await withCompanies(jobs)).map((job) => ({
    ...job,
    savedByMe: true,
    appliedByMe: appliedIds.has(job.id),
  }));
  return { items, meta: buildMeta({ page, limit, total }) };
}

export async function saveJob(user, jobId) {
  const job = await Job.findById(jobId).select('status employerId');
  if (!job || (await isEmployerLocked(job.employerId))) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');
  if (job.status !== 'published') throw new ApiError('JOB_NOT_OPEN', 'Chỉ lưu được tin đang tuyển');

  const { matchedCount } = await CandidateProfile.updateOne(
    { userId: user.id },
    { $addToSet: { savedJobIds: job._id } },
  );
  if (!matchedCount) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ ứng viên');
  return { jobId, saved: true };
}

export async function unsaveJob(user, jobId) {
  const { matchedCount } = await CandidateProfile.updateOne(
    { userId: user.id },
    { $pull: { savedJobIds: jobId } },
  );
  if (!matchedCount) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ ứng viên');
  return { jobId, saved: false };
}
