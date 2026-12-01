import crypto from 'node:crypto';
import { ALERTS, LIMITS } from '../../config/constants.js';
import { AlertToken, Company, CompanyFollow, Job, JobAlert, SavedSearch, User } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { sha256 } from '../../utils/hash.js';
import { assertCity } from '../../utils/provinces.js';
import { skipOf } from '../../utils/queryHelpers.js';
import { buildMeta } from '../../utils/response.js';
import { toDto } from '../../utils/serialize.js';
import { toCompanyDto } from '../companies/dto.js';
import { buildListFilter, openJobFilter } from '../jobs/service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- Cài đặt thông báo ----------

const SETTING_DEFAULTS = { inApp: true, email: true, newJobs: true, followedCompanies: true };

/** Cài đặt của tài khoản; trường thiếu (tài khoản cũ) coi là bật */
export const settingsOf = (user) => {
  const stored = user?.notificationSettings;
  const plain = typeof stored?.toObject === 'function' ? stored.toObject() : (stored ?? {});
  return Object.fromEntries(Object.keys(SETTING_DEFAULTS).map((key) => [key, plain[key] ?? SETTING_DEFAULTS[key]]));
};

export async function getSettings(userId) {
  const user = await User.findById(userId).select('notificationSettings');
  if (!user) throw new ApiError('UNAUTHORIZED', 'Tài khoản không tồn tại');
  return settingsOf(user);
}

export async function updateSettings(userId, patch) {
  const $set = Object.fromEntries(Object.entries(patch).map(([key, value]) => [`notificationSettings.${key}`, value]));
  const user = await User.findByIdAndUpdate(userId, { $set }, { new: true }).select('notificationSettings');
  if (!user) throw new ApiError('UNAUTHORIZED', 'Tài khoản không tồn tại');
  return settingsOf(user);
}

// ---------- Theo dõi công ty ----------

export async function followCompany(user, companyId) {
  if (!(await Company.exists({ _id: companyId }))) throw new ApiError('NOT_FOUND', 'Không tìm thấy công ty');
  if (!(await CompanyFollow.exists({ userId: user.id, companyId }))) {
    if ((await CompanyFollow.countDocuments({ userId: user.id })) >= LIMITS.FOLLOWS_PER_USER) {
      throw new ApiError('CONFLICT', `Bạn chỉ theo dõi được tối đa ${LIMITS.FOLLOWS_PER_USER} công ty. Hãy bỏ theo dõi bớt trước.`);
    }
    await CompanyFollow.updateOne({ userId: user.id, companyId }, { $setOnInsert: { userId: user.id, companyId } }, { upsert: true });
  }
  return { companyId, following: true };
}

export async function unfollowCompany(user, companyId) {
  await CompanyFollow.deleteOne({ userId: user.id, companyId });
  return { companyId, following: false };
}

/** Tập id công ty (chuỗi) mà người dùng đang theo dõi, giới hạn trong `companyIds`; không phải candidate thì rỗng */
export async function followedSet(user, companyIds) {
  if (user?.role !== 'candidate' || !companyIds.length) return new Set();
  const rows = await CompanyFollow.find({ userId: user.id, companyId: { $in: companyIds } }).select('companyId');
  return new Set(rows.map((r) => String(r.companyId)));
}

export async function listFollowed(user, { page, limit }) {
  const [follows, total] = await Promise.all([
    CompanyFollow.find({ userId: user.id }).sort({ createdAt: -1 }).skip(skipOf({ page, limit })).limit(limit),
    CompanyFollow.countDocuments({ userId: user.id }),
  ]);
  const ids = follows.map((f) => f.companyId);
  const [companies, counts] = await Promise.all([
    Company.find({ _id: { $in: ids } }),
    Job.aggregate([{ $match: { ...openJobFilter(), companyId: { $in: ids } } }, { $group: { _id: '$companyId', n: { $sum: 1 } } }]),
  ]);
  const byId = new Map(companies.map((c) => [c.id, c]));
  const openCount = new Map(counts.map((c) => [String(c._id), c.n]));
  const items = follows.flatMap((f) => {
    const company = byId.get(String(f.companyId));
    return company
      ? [{ ...toCompanyDto(company), openJobsCount: openCount.get(company.id) ?? 0, followedAt: f.createdAt, followedByMe: true }]
      : [];
  });
  return { items, meta: buildMeta({ page, limit, total }) };
}

// ---------- Tìm kiếm đã lưu ----------

/** Bỏ trường rỗng, chuẩn hóa thành phố, sắp xếp mảng để cùng bộ lọc luôn cho cùng băm */
export function normalizeFilters(raw) {
  const filters = {};
  if (raw.q) filters.q = raw.q;
  if (raw.city) filters.city = assertCity(raw.city);
  for (const key of ['category', 'level', 'employmentType', 'workMode']) {
    if (raw[key]?.length) filters[key] = [...new Set(raw[key])].sort();
  }
  if (raw.salaryMin != null) filters.salaryMin = raw.salaryMin;
  if (raw.salaryMax != null) filters.salaryMax = raw.salaryMax;
  if (!Object.keys(filters).length) {
    throw new ApiError('VALIDATION_ERROR', 'Cần ít nhất một bộ lọc để lưu tìm kiếm', [
      { field: 'filters', message: 'Cần ít nhất một bộ lọc để lưu tìm kiếm' },
    ]);
  }
  if (filters.salaryMin != null && filters.salaryMax != null && filters.salaryMin > filters.salaryMax) {
    throw new ApiError('VALIDATION_ERROR', 'Lương tối thiểu không được lớn hơn lương tối đa', [
      { field: 'filters.salaryMax', message: 'Lương tối thiểu không được lớn hơn lương tối đa' },
    ]);
  }
  return filters;
}

export const hashFilters = (filters) =>
  sha256(
    JSON.stringify(
      Object.keys(filters)
        .sort()
        .map((key) => [key, typeof filters[key] === 'string' ? filters[key].toLowerCase() : filters[key]]),
    ),
  );

const duplicateError = () => new ApiError('CONFLICT', 'Bạn đã lưu một tìm kiếm có cùng bộ lọc');

/** Tìm kiếm của chính người gọi; của người khác hay không tồn tại đều là NOT_FOUND */
async function ownedSearch(user, id) {
  const search = await SavedSearch.findOne({ _id: id, userId: user.id });
  if (!search) throw new ApiError('NOT_FOUND', 'Không tìm thấy tìm kiếm đã lưu');
  return search;
}

async function openMatchCount(filters) {
  const { filter } = await buildListFilter(filters);
  return Job.countDocuments(filter);
}

async function toSearchDto(search) {
  return { ...toDto(search), openMatchCount: await openMatchCount(search.filters) };
}

export async function listSearches(user, { page, limit }) {
  const [searches, total] = await Promise.all([
    SavedSearch.find({ userId: user.id }).sort({ createdAt: -1 }).skip(skipOf({ page, limit })).limit(limit),
    SavedSearch.countDocuments({ userId: user.id }),
  ]);
  return { items: await Promise.all(searches.map(toSearchDto)), meta: buildMeta({ page, limit, total }) };
}

export async function createSearch(user, body) {
  if ((await SavedSearch.countDocuments({ userId: user.id })) >= LIMITS.SAVED_SEARCHES_PER_USER) {
    throw new ApiError('CONFLICT', `Bạn chỉ lưu được tối đa ${LIMITS.SAVED_SEARCHES_PER_USER} tìm kiếm. Hãy xóa bớt trước khi lưu mới.`);
  }
  const filters = normalizeFilters(body.filters);
  try {
    const search = await SavedSearch.create({
      userId: user.id,
      name: body.name,
      filters,
      filtersHash: hashFilters(filters),
      frequency: body.frequency,
    });
    return await toSearchDto(search);
  } catch (err) {
    if (err.code === 11000) throw duplicateError();
    throw err;
  }
}

export async function updateSearch(user, id, body) {
  const search = await ownedSearch(user, id);
  if (body.name !== undefined) search.name = body.name;
  if (body.frequency !== undefined) search.frequency = body.frequency;
  if (body.filters !== undefined) {
    search.filters = normalizeFilters(body.filters);
    search.filtersHash = hashFilters(search.filters);
  }
  try {
    await search.save();
  } catch (err) {
    if (err.code === 11000) throw duplicateError();
    throw err;
  }
  return toSearchDto(search);
}

export async function deleteSearch(user, id) {
  const search = await ownedSearch(user, id);
  await SavedSearch.deleteOne({ _id: search._id });
  return { id, deleted: true };
}

// ---------- Huy hiệu "Mới" ----------

/** Tập id tin (chuỗi) đã được báo cho người dùng vì khớp một tìm kiếm đã lưu trong NEW_BADGE_DAYS ngày qua */
export async function matchedSearchSet(userId, jobIds) {
  if (!jobIds.length) return new Set();
  const since = new Date(Date.now() - ALERTS.NEW_BADGE_DAYS * DAY_MS);
  const rows = await JobAlert.find({
    userId,
    jobId: { $in: jobIds },
    'matches.type': 'search',
    createdAt: { $gte: since },
  }).select('jobId');
  return new Set(rows.map((r) => String(r.jobId)));
}

// ---------- Hủy đăng ký bằng token trong email ----------

/** Tạo token hủy đăng ký; trả token gốc (chỉ băm được lưu) */
export async function issueUnsubscribeToken({ userId, scope, refId, name = '' }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + ALERTS.TOKEN_DAYS * DAY_MS);
  await AlertToken.create({
    userId,
    tokenHash: sha256(token),
    scope,
    refId,
    name,
    expiresAt,
    purgeAt: new Date(expiresAt.getTime() + ALERTS.PURGE_DAYS * DAY_MS),
  });
  return token;
}

export async function unsubscribe({ token }) {
  const record = await AlertToken.findOne({ tokenHash: sha256(token) });
  if (!record) throw new ApiError('TOKEN_INVALID', 'Đường dẫn hủy đăng ký không hợp lệ');
  if (record.expiresAt.getTime() < Date.now()) {
    throw new ApiError('TOKEN_EXPIRED', 'Đường dẫn hủy đăng ký đã hết hạn. Hãy đăng nhập để chỉnh thông báo trong tài khoản.');
  }
  // Mọi thao tác đều theo userId trong token nên không thể tác động tới dữ liệu của người khác
  if (record.scope === 'search') {
    await SavedSearch.updateOne({ _id: record.refId, userId: record.userId }, { frequency: 'off' });
  } else if (record.scope === 'company') {
    await CompanyFollow.deleteOne({ userId: record.userId, companyId: record.refId });
  } else {
    await User.updateOne({ _id: record.userId }, { $set: { 'notificationSettings.email': false } });
  }
  return { scope: record.scope, name: record.name, applied: true };
}
