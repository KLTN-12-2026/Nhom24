import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeSkills, parseCv } from '../../ai/index.js';
import { env } from '../../config/env.js';
import { Application, CandidateProfile, User } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { resolveStoredPath, toStoredPath } from '../../utils/files.js';
import { normalizePhone } from '../../utils/phone.js';
import { toDto } from '../../utils/serialize.js';
import { dropNulls, findProfile, refreshProfileEmbedding } from './service.js';

// Quy trình xử lý CV (mục 7.6). Đồng bộ trong request: lưu file -> trích text -> LLM -> điền hồ sơ -> embedding.

const isEmpty = (v) => v == null || (typeof v === 'string' ? !v.trim() : Array.isArray(v) && v.length === 0);

// multer 1.x đọc tên file theo latin1 nên tên tiếng Việt bị lỗi font
function decodeFileName(name) {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('�') ? name : decoded;
}

/**
 * Xóa file CV nếu không còn gì tham chiếu: đơn ứng tuyển (cvSnapshot.storedPath) hoặc hồ sơ nào đó.
 * Chỉ xóa file nằm trong UPLOAD_DIR/cv. Không ném lỗi (dọn dẹp thất bại không được làm hỏng response).
 */
async function removeCvFileIfUnused(storedPath) {
  try {
    const file = resolveStoredPath(storedPath);
    if (!file || !path.resolve(file).startsWith(path.join(env.UPLOAD_DIR, 'cv') + path.sep)) return;
    const paths = [...new Set([storedPath, file])];
    const [applied, owned] = await Promise.all([
      Application.exists({ 'cvSnapshot.storedPath': { $in: paths } }),
      CandidateProfile.exists({ 'cv.storedPath': { $in: paths } }),
    ]);
    if (!applied && !owned) await fs.unlink(file);
  } catch (err) {
    if (!env.isTest) console.error(`Không dọn được file CV: ${err.message}`);
  }
}

/** Chỉ điền vào trường đang trống, trừ khi overwrite=true (khi đó ghi đè nhưng bỏ qua trường AI không đọc được) */
function fillProfile(profile, parsed, overwrite) {
  const assign = (key, value) => {
    if (isEmpty(value)) return;
    if (overwrite || isEmpty(profile.get(key))) profile.set(key, dropNulls(value));
  };
  assign('dateOfBirth', parsed.dateOfBirth);
  assign('about', parsed.summary);
  assign('location', parsed.location);
  assign('skills', parsed.skills?.length ? normalizeSkills(parsed.skills.map(dropNulls)) : []);
  assign('experiences', parsed.experiences);
  assign('educations', parsed.educations);
  assign('certifications', parsed.certifications);
  assign('languages', parsed.languages);
  assign('totalYearsExperience', parsed.totalYearsExperience);
  assign('highestEducation', parsed.highestEducation);
  assign('primaryField', parsed.primaryField);
  assign('seniority', parsed.seniority);
}

/**
 * Số điện thoại nằm ở tài khoản (users.phone), cùng quy tắc điền/ghi đè với hồ sơ.
 * Chỉ nhận số Việt Nam hợp lệ; số đã xác minh OTP không bao giờ bị CV thay.
 */
async function fillPhone(userId, value, overwrite) {
  const phone = normalizePhone(value);
  if (!phone) return;
  await User.updateOne(
    { _id: userId, phoneVerified: { $ne: true }, phone: overwrite ? { $ne: phone } : { $in: [null, ''] } },
    { phone, phoneVerified: false },
  );
}

/** Ghi kết quả phân tích thành công vào hồ sơ và tính lại embedding. Trả { cv, parsed } cho frontend */
async function saveParsed(profile, fileMeta, { parsed, textHash }, overwrite) {
  profile.set('cv', {
    ...fileMeta,
    textHash,
    parseStatus: 'done',
    parsedAt: new Date(),
    aiConfidence: parsed.confidence,
    warnings: parsed.warnings,
    parsed,
  });
  fillProfile(profile, parsed, overwrite);
  await profile.save();
  await fillPhone(profile.userId, parsed.phone, overwrite);
  await refreshProfileEmbedding(profile.id); // lỗi AI không chặn; embeddingHash lệch nghĩa là cần tính lại sau

  const saved = toDto(await CandidateProfile.findById(profile.id));
  return { cv: saved.cv, parsed };
}

const failureMessage = (err) => (err instanceof ApiError ? err.message : 'Không phân tích được CV');

/**
 * Phân tích thất bại. Nếu hồ sơ đang có CV đã phân tích thì giữ nguyên (không làm mất khả năng ứng tuyển).
 * Chưa có thì ghi `failed` + lý do; file chỉ được giữ lại khi lỗi là do AI (để bấm phân tích lại được).
 */
async function recordFailure(profile, fileMeta, err, { keepCurrent }) {
  if (keepCurrent) return;
  const fileUseless = !(err instanceof ApiError) || err.code === 'CV_UNREADABLE';
  const { storedPath, ...rest } = fileMeta;
  profile.set('cv', {
    ...(fileUseless ? rest : fileMeta),
    parseStatus: 'failed',
    parseError: failureMessage(err),
    warnings: [],
  });
  await profile.save();
  if (fileUseless) await removeCvFileIfUnused(storedPath);
}

/** POST /candidates/me/cv */
export async function upload(user, file, { overwrite }) {
  if (!file) {
    throw new ApiError('VALIDATION_ERROR', 'Thiếu file CV', [
      { field: 'cv', message: 'Vui lòng chọn file CV (PDF hoặc DOCX)' },
    ]);
  }
  const fileMeta = {
    originalName: decodeFileName(file.originalname),
    storedPath: toStoredPath(file.path),
    mimeType: file.mimetype,
    size: file.size,
    uploadedAt: new Date(),
  };

  let profile;
  try {
    profile = await findProfile(user);
  } catch (err) {
    await removeCvFileIfUnused(fileMeta.storedPath);
    throw err;
  }
  const previousPath = profile.cv?.storedPath;
  const keepCurrent = profile.cv?.parseStatus === 'done'; // CV cũ còn dùng được thì chỉ thay khi CV mới phân tích xong

  let result;
  try {
    if (!keepCurrent) {
      profile.set('cv', { ...fileMeta, parseStatus: 'processing', warnings: [] });
      await profile.save();
    }
    result = await parseCv({ filePath: file.path, mimeType: file.mimetype });
  } catch (err) {
    await recordFailure(profile, fileMeta, err, { keepCurrent });
    if (keepCurrent) await removeCvFileIfUnused(fileMeta.storedPath);
    if (!keepCurrent && previousPath && previousPath !== fileMeta.storedPath) await removeCvFileIfUnused(previousPath);
    throw err;
  }

  const response = await saveParsed(profile, fileMeta, result, overwrite);
  if (previousPath && previousPath !== fileMeta.storedPath) await removeCvFileIfUnused(previousPath);
  return response;
}

/** POST /candidates/me/cv/reparse: phân tích lại file đã upload (cũng dùng cho nút "Dùng kết quả AI" với overwrite=true) */
export async function reparse(user, { overwrite }) {
  const profile = await findProfile(user);
  const cv = profile.toObject().cv ?? {};
  const filePath = resolveStoredPath(cv.storedPath);
  if (!filePath) throw new ApiError('CV_REQUIRED', 'Bạn chưa tải lên CV nào để phân tích lại');

  const { parseStatus, parseError, parsedAt, aiConfidence, warnings, textHash, ...fileMeta } = cv;
  const keepCurrent = parseStatus === 'done';
  let result;
  try {
    if (!keepCurrent) {
      profile.set('cv.parseStatus', 'processing');
      await profile.save();
    }
    result = await parseCv({ filePath, mimeType: cv.mimeType });
  } catch (err) {
    await recordFailure(profile, fileMeta, err, { keepCurrent });
    throw err;
  }
  return saveParsed(profile, fileMeta, result, overwrite);
}

/** Nạp hồ sơ kèm `cv.parsed` (mặc định bị ẩn). Chưa có kết quả đã lưu thì CV_REQUIRED */
async function findProfileWithParsed(user) {
  const profile = await CandidateProfile.findOne({ userId: user.id }).select('+cv.parsed');
  if (!profile) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ ứng viên');
  const parsed = profile.cv?.parsed;
  if (profile.cv?.parseStatus !== 'done' || !parsed) {
    throw new ApiError('CV_REQUIRED', 'Chưa có kết quả phân tích CV đã lưu, hãy tải lên hoặc phân tích lại CV');
  }
  return { profile, parsed };
}

/** GET /candidates/me/cv/parsed: kết quả phân tích đã lưu, không gọi LLM */
export async function getParsed(user) {
  const { profile, parsed } = await findProfileWithParsed(user);
  const { parsed: _omit, ...cv } = toDto(profile).cv;
  return { cv, parsed };
}

/** POST /candidates/me/cv/apply-parsed: áp kết quả đã lưu vào hồ sơ (như "Dùng kết quả AI") mà không gọi LLM */
export async function applyParsed(user, { overwrite }) {
  const { profile, parsed } = await findProfileWithParsed(user);
  fillProfile(profile, parsed, overwrite);
  await profile.save();
  await fillPhone(profile.userId, parsed.phone, overwrite);
  await refreshProfileEmbedding(profile.id);
  const saved = toDto(await CandidateProfile.findById(profile.id));
  return { cv: saved.cv, parsed };
}

/** DELETE /candidates/me/cv: xóa dữ liệu `cv`; file chỉ bị xóa khi không còn đơn ứng tuyển nào tham chiếu */
export async function remove(user) {
  const profile = await findProfile(user);
  const cv = profile.toObject().cv ?? {};
  if (!cv.storedPath && !cv.originalName && (cv.parseStatus ?? 'none') === 'none') {
    throw new ApiError('NOT_FOUND', 'Bạn chưa tải lên CV nào');
  }
  profile.set('cv', { parseStatus: 'none', warnings: [] });
  await profile.save();
  await removeCvFileIfUnused(cv.storedPath);
  return { message: 'Đã xóa CV' };
}

/** GET /candidates/me/cv/download */
export async function getFile(user) {
  const profile = await findProfile(user);
  const file = resolveStoredPath(profile.cv?.storedPath);
  if (!file) throw new ApiError('NOT_FOUND', 'Bạn chưa tải lên CV nào hoặc file CV không còn');
  return { file, downloadName: profile.cv.originalName || path.basename(file) };
}
