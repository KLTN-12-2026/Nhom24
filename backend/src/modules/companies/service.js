import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import { APPLICATION_STATUS, JOB_STATUS, SEARCH } from '../../config/constants.js';
import { Application, CandidateProfile, Company, Job, User } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { imageFilePath, removeImage, storeImage } from '../../utils/images.js';
import { tokenClause, searchTokens, tokenRegex } from '../../utils/search.js';
import { buildMeta } from '../../utils/response.js';
import { countBy, dailyCounts, escapeRegex, skipOf } from '../../utils/queryHelpers.js';
import { openJobFilter, withCompanies } from '../jobs/service.js';
import { assertCity, cityMatcher } from '../../utils/provinces.js';
import { followedSet } from '../alerts/service.js';
import { toCompanyDto, toPrivateCompanyDto } from './dto.js';

const PUBLIC_JOBS_LIMIT = 100;
const TOP_JOBS = 5;
const EXPIRING_DAYS = 7;
const RECENT_APPLICATIONS = 5;

async function findMine(user) {
  const company = await Company.findOne({ ownerId: user.id });
  if (!company) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ công ty của bạn');
  return company;
}

export async function getMine(user) {
  return toPrivateCompanyDto(await findMine(user));
}

export async function updateMine(user, body) {
  const company = await findMine(user);
  const city = body.city ? assertCity(body.city, { current: company.city }) : undefined;
  company.set(body);
  if (city) company.city = city;
  await company.save();
  return toPrivateCompanyDto(company);
}

const IMAGE_FIELD = { logo: { kind: 'logos', field: 'logoPath' }, cover: { kind: 'covers', field: 'coverPath' } };
const MAX_IMAGE_CHANGES = 20;
const IMAGE_LABEL = { logo: 'logo', cover: 'ảnh bìa' };

// Ghi nhật ký đổi ảnh (kể cả công ty đã xác minh, để admin theo dõi) và giữ 20 lần gần nhất
function recordImageChange(company, kind, action) {
  const entries = [...(company.imageChanges ?? []), { kind, action, at: new Date(), wasVerified: company.verificationStatus === 'verified' }];
  company.imageChanges = entries.slice(-MAX_IMAGE_CHANGES);
}

/** Đặt logo / ảnh bìa từ ảnh đã xử lý (buffer WEBP). Lỗi ghi DB thì xóa file mới; thành công thì xóa file cũ. */
async function setImage(user, which, image) {
  const { kind, field } = IMAGE_FIELD[which];
  if (!image?.buffer) {
    throw new ApiError('VALIDATION_ERROR', 'Vui lòng chọn một ảnh', [{ field: which, message: 'Vui lòng chọn một ảnh' }]);
  }
  const company = await findMine(user);
  const stored = await storeImage(kind, image.buffer);
  const old = company[field];
  try {
    company[field] = stored;
    recordImageChange(company, which, 'set');
    await company.save();
  } catch (err) {
    await removeImage(kind, stored);
    throw err;
  }
  await removeImage(kind, old);
  return toPrivateCompanyDto(company);
}

async function removeImageOf(user, which) {
  const { kind, field } = IMAGE_FIELD[which];
  const company = await findMine(user);
  const old = company[field];
  if (!old) throw new ApiError('NOT_FOUND', `Công ty chưa có ${IMAGE_LABEL[which]}`);
  company[field] = undefined;
  recordImageChange(company, which, 'remove');
  await company.save();
  await removeImage(kind, old);
  return toPrivateCompanyDto(company);
}

export const setLogo = (user, image) => setImage(user, 'logo', image);
export const setCover = (user, image) => setImage(user, 'cover', image);
export const removeLogo = (user) => removeImageOf(user, 'logo');
export const removeCover = (user) => removeImageOf(user, 'cover');

/** File logo công khai: chỉ phục vụ file nằm trong UPLOAD_DIR/logos */
export async function getLogoFile(id) {
  const company = await Company.findById(id).select('logoPath');
  if (!company) throw new ApiError('NOT_FOUND', 'Không tìm thấy công ty');
  const [dir, name, ...rest] = String(company.logoPath ?? '').split('/');
  const file = dir === 'logos' && !rest.length ? imageFilePath('logos', name) : null;
  if (!file || !(await fs.stat(file).catch(() => null))) throw new ApiError('NOT_FOUND', 'Công ty chưa có logo');
  return file;
}

export async function getPublic(id, user) {
  const company = await Company.findById(id);
  if (!company) throw new ApiError('NOT_FOUND', 'Không tìm thấy công ty');

  const filter = { ...openJobFilter(), companyId: company._id };
  const [jobs, openJobsCount] = await Promise.all([
    Job.find(filter).sort({ publishedAt: -1, createdAt: -1 }).limit(PUBLIC_JOBS_LIMIT),
    Job.countDocuments(filter),
  ]);
  const followed = await followedSet(user, [company.id]);
  return {
    ...toCompanyDto(company),
    openJobsCount,
    ...(user?.role === 'candidate' && { followedByMe: followed.has(company.id) }),
    jobs: await withCompanies(jobs),
  };
}

const exactCi = (value) => new RegExp(`^${escapeRegex(value)}$`, 'i');

/**
 * GET /companies: công ty đang có tin tuyển (published, chưa quá hạn), lọc theo ngành (`industry`, khớp chính xác
 * không phân biệt hoa thường), thành phố, từ khóa. Từ khóa (v1.13): mọi từ phải khớp NGUYÊN VẸN, không dấu, ở tên
 * hoặc mô tả; có từ khóa thì mặc định xếp theo độ liên quan (tên > mô tả), còn lại nhiều tin nhất trước, rồi theo tên.
 */
export async function list({ q, industry, city, sort, page, limit }, user) {
  const match = {};
  if (industry) match['company.industry'] = exactCi(industry);
  if (city) match['company.city'] = cityMatcher(city);
  const tokens = q ? searchTokens(q) : [];
  if (tokens.length) {
    match.$and = tokens.map((t, i) => tokenClause(tokenRegex(tokens, i), ['company.nameSearch', 'company.descriptionSearch']));
  }
  const byRelevance = tokens.length > 0 && (sort ?? 'relevance') === 'relevance';
  const relevance = tokens.map((t, i) => ({
    $add: [
      { $cond: [{ $regexMatch: { input: { $ifNull: ['$company.nameSearch', ''] }, regex: tokenRegex(tokens, i) } }, SEARCH.WEIGHT.TITLE, 0] },
      { $cond: [{ $regexMatch: { input: { $ifNull: ['$company.descriptionSearch', ''] }, regex: tokenRegex(tokens, i) } }, SEARCH.WEIGHT.DESCRIPTION, 0] },
    ],
  }));

  const [result] = await Job.aggregate([
    { $match: openJobFilter() },
    { $group: { _id: '$companyId', openJobsCount: { $sum: 1 } } },
    { $lookup: { from: 'companies', localField: '_id', foreignField: '_id', as: 'company' } },
    { $unwind: '$company' },
    { $match: match },
    ...(byRelevance ? [{ $addFields: { relevance: { $add: relevance } } }] : []),
    { $sort: { ...(byRelevance && { relevance: -1 }), openJobsCount: -1, 'company.name': 1 } },
    {
      $facet: {
        items: [{ $skip: skipOf({ page, limit }) }, { $limit: limit }],
        total: [{ $count: 'n' }],
      },
    },
  ]);

  const followed = await followedSet(user, result.items.map(({ company }) => company._id));
  const items = result.items.map(({ company, openJobsCount }) => ({
    ...toCompanyDto(Company.hydrate(company)),
    openJobsCount,
    ...(user?.role === 'candidate' && { followedByMe: followed.has(String(company._id)) }),
  }));
  return { items, meta: buildMeta({ page, limit, total: result.total[0]?.n ?? 0 }) };
}

/** GET /employer/stats (mục 8.8) */
export async function employerStats(user) {
  const employerId = new mongoose.Types.ObjectId(user.id);
  const jobs = await Job.find({ employerId }).select('title applicationsCount status deadline');
  const jobIds = jobs.map((j) => j._id);
  const appMatch = { jobId: { $in: jobIds } };

  const [applicationsByStatus, applicationsLast30Days] = await Promise.all([
    countBy(Application, 'status', APPLICATION_STATUS, appMatch),
    dailyCounts(Application, appMatch, 30),
  ]);

  const jobsByStatus = Object.fromEntries(JOB_STATUS.map((s) => [s, 0]));
  for (const job of jobs) jobsByStatus[job.status] += 1;

  const topJobs = [...jobs]
    .sort((a, b) => b.applicationsCount - a.applicationsCount)
    .slice(0, TOP_JOBS)
    .filter((j) => j.applicationsCount > 0)
    .map((j) => ({ jobId: j.id, title: j.title, applicationsCount: j.applicationsCount }));

  // v1.13: tin đang tuyển sắp hết hạn (trong EXPIRING_DAYS ngày tới) và đơn mới nhất
  const now = Date.now();
  const expiringJobs = jobs
    .filter((j) => j.status === 'published' && j.deadline.getTime() >= now && j.deadline.getTime() - now < EXPIRING_DAYS * 86_400_000)
    .sort((a, b) => a.deadline - b.deadline)
    .map((j) => ({ jobId: j.id, title: j.title, deadline: j.deadline, applicationsCount: j.applicationsCount }));
  const recent = await Application.find(appMatch).select('-cvSnapshot').sort({ createdAt: -1 }).limit(RECENT_APPLICATIONS);
  const [candidates, profiles] = await Promise.all([
    User.find({ _id: { $in: recent.map((a) => a.candidateId) } }).select('fullName'),
    CandidateProfile.find({ _id: { $in: recent.map((a) => a.profileId) } }).select('headline'),
  ]);
  const nameOf = new Map(candidates.map((u) => [u.id, u.fullName]));
  const headlineOf = new Map(profiles.map((p) => [p.id, p.headline]));
  const jobTitle = new Map(jobs.map((j) => [j.id, j.title]));
  const recentApplications = recent.map((a) => ({
    id: a.id,
    jobId: String(a.jobId),
    jobTitle: jobTitle.get(String(a.jobId)) ?? '',
    candidateName: nameOf.get(String(a.candidateId)) ?? '',
    headline: headlineOf.get(String(a.profileId)) ?? null,
    status: a.status,
    matchScore: a.matchScore ?? null,
    createdAt: a.createdAt,
  }));

  return {
    jobsByStatus,
    expiringJobs,
    recentApplications,
    totalApplications: Object.values(applicationsByStatus).reduce((sum, n) => sum + n, 0),
    applicationsByStatus,
    applicationsLast30Days,
    topJobs,
  };
}
