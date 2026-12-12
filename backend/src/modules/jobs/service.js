import { LIMITS, POSTED_WITHIN_DAYS, SEARCH, SIMILAR_JOBS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { Application, CandidateProfile, Company, Job, ModerationEvent } from '../../models/index.js';
import { isEmployerLocked } from '../../models/job.js';
import { triggerJobAlerts } from '../alerts/dispatcher.js';
import { matchedSearchSet } from '../alerts/service.js';
import { assertEmailVerified, assertPhoneVerified } from '../../middlewares/verified.js';
import { ApiError } from '../../utils/ApiError.js';
import { skipOf } from '../../utils/queryHelpers.js';
import { scoreJob, searchTokens, tokenClause, tokenRegex } from '../../utils/search.js';
import { buildMeta } from '../../utils/response.js';
import { assertCity, cityMatcher } from '../../utils/provinces.js';
import { JOB_STATUS_TEXT } from '../../utils/text.js';
import { triggerJobClosed } from '../applications/jobClosed.js';
import { toCompanyDto, toCompanySummary } from '../companies/dto.js';
import { toJobDto } from './dto.js';
import { embedJob } from '../ai/embeddings.js';
import { expandSkillName, normalizeSkills } from '../../ai/cvParser/normalize.js';
import {
  changedImportantFields,
  decidePublish,
  importantHash,
  importantSnapshot,
  notifyOwner,
  outcomeFields,
  recordEvent,
} from './moderation.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Chuyển trạng thái do employer thực hiện (mục 5.4). pending -> published|rejected là của admin.
const EMPLOYER_TRANSITIONS = {
  draft: ['pending'],
  rejected: ['draft'],
  published: ['closed'],
  closed: ['published'],
};

// Các trường làm đổi nội dung đã nhúng embedding
const EMBEDDED_FIELDS = ['title', 'description', 'requirements', 'requiredSkills', 'niceToHaveSkills'];

export const openJobFilter = () => ({ status: 'published', deadline: { $gte: new Date() } });

/** Tính lại embedding nhưng không chặn request nếu AI lỗi: hash để trống nghĩa là cần tính lại sau */
export async function refreshJobEmbedding(jobId) {
  try {
    const job = await Job.findById(jobId);
    const result = job && (await embedJob(job.toObject()));
    if (result) await Job.updateOne({ _id: jobId }, { $set: result });
  } catch (err) {
    if (!env.isTest) console.error(`Không tính được embedding cho tin ${jobId}: ${err.message}`);
  }
}

/** Gắn `company` (tóm tắt) vào danh sách tin bằng một truy vấn duy nhất */
export async function withCompanies(jobs) {
  const ids = [...new Set(jobs.map((j) => String(j.companyId)))];
  const companies = await Company.find({ _id: { $in: ids } });
  const byId = new Map(companies.map((c) => [c.id, toCompanySummary(c)]));
  return jobs.map((job) => ({ ...toJobDto(job), company: byId.get(String(job.companyId)) ?? null }));
}

/** Với candidate: đánh dấu tin đã lưu / đã ứng tuyển */
async function withCandidateFlags(items, user) {
  if (user?.role !== 'candidate' || !items.length) return items;
  const [profile, applied, matched] = await Promise.all([
    CandidateProfile.findOne({ userId: user.id }).select('savedJobIds'),
    Application.find({ candidateId: user.id, jobId: { $in: items.map((i) => i.id) } }).select('jobId'),
    matchedSearchSet(user.id, items.map((i) => i.id)),
  ]);
  const saved = new Set((profile?.savedJobIds ?? []).map(String));
  const appliedIds = new Set(applied.map((a) => String(a.jobId)));
  return items.map((item) => ({
    ...item,
    savedByMe: saved.has(item.id),
    appliedByMe: appliedIds.has(item.id),
    matchedSavedSearch: matched.has(item.id),
  }));
}

/** Tìm tin và kiểm tra quyền sở hữu của employer */
export async function getOwnedJob(id, user) {
  const job = await Job.findById(id);
  if (!job) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');
  if (String(job.employerId) !== user.id) {
    throw new ApiError('FORBIDDEN', 'Bạn không phải chủ của tin tuyển dụng này');
  }
  return job;
}

function toJobInput(body) {
  const data = { ...body };
  if (data.requiredSkills) data.requiredSkills = normalizeSkills(data.requiredSkills);
  if (data.niceToHaveSkills) data.niceToHaveSkills = normalizeSkills(data.niceToHaveSkills);
  return data;
}

/**
 * Từ khóa (v1.13, sửa ở v1.14): tách thành các từ không dấu; MỌI từ phải khớp NGUYÊN VẸN (riêng từ CUỐI khớp theo tiền tố) ở tiêu đề, mô tả, tên kỹ năng bắt buộc
 * hoặc tên công ty ("ke toan" không khớp "kế hoạch"). Trả thêm tập `token:companyId` để chấm điểm liên quan.
 */
async function keywordClauses(q) {
  const tokens = searchTokens(q);
  const companyMatches = new Set();
  const clauses = await Promise.all(
    tokens.map(async (token, index) => {
      const regex = tokenRegex(tokens, index);
      const companyIds = await Company.find({ nameSearch: regex }).distinct('_id');
      companyIds.forEach((id) => companyMatches.add(`${token}:${id}`));
      return tokenClause(regex, ['titleSearch', 'descriptionSearch'], [
        { 'requiredSkills.normalized': regex },
        ...(companyIds.length ? [{ companyId: { $in: companyIds } }] : []),
      ]);
    }),
  );
  return { tokens, clauses, companyMatches };
}

// Ngày đăng = publishedAt, tin cũ chưa có thì tính theo createdAt
const postedSince = (since) => ({
  $or: [{ publishedAt: { $gte: since } }, { publishedAt: null, createdAt: { $gte: since } }],
});

export async function buildListFilter(query) {
  const filter = openJobFilter();
  const and = [];
  const keyword = query.q ? await keywordClauses(query.q) : null;
  if (keyword) and.push(...keyword.clauses);
  if (query.category) filter.category = { $in: query.category };
  if (query.level) filter.level = { $in: query.level };
  if (query.employmentType) filter.employmentType = { $in: query.employmentType };
  if (query.workMode) filter.workMode = { $in: query.workMode };
  if (query.city) filter.city = cityMatcher(query.city);
  // Khoảng lương mong muốn: lấy tin có khoảng lương giao với [salaryMin, salaryMax]
  if (query.salaryMin != null) filter['salary.max'] = { $gte: query.salaryMin };
  if (query.salaryMax != null) filter['salary.min'] = { $lte: query.salaryMax };
  // Kinh nghiệm: lọc theo số năm tối thiểu mà tin yêu cầu
  if (query.experienceMin != null || query.experienceMax != null) {
    filter.minYearsExperience = {
      ...(query.experienceMin != null && { $gte: query.experienceMin }),
      ...(query.experienceMax != null && { $lte: query.experienceMax }),
    };
  }
  if (query.postedWithin) {
    and.push(postedSince(new Date(Date.now() - POSTED_WITHIN_DAYS[query.postedWithin] * DAY_MS)));
  }
  if (query.skill?.length) {
    filter['requiredSkills.normalized'] = { $in: query.skill.flatMap(expandSkillName) };
  }
  if (and.length) filter.$and = and;
  return { filter, keyword };
}

const SORTS = {
  newest: { publishedAt: -1, createdAt: -1 },
  salary: { 'salary.max': -1, publishedAt: -1, createdAt: -1 },
  deadline: { deadline: 1, publishedAt: -1, createdAt: -1 },
};

/**
 * Tin tương tự (tối đa SIMILAR_JOBS.LIMIT): tin đang tuyển cùng ngành hoặc chung kỹ năng bắt buộc.
 * Điểm = 3 mỗi kỹ năng chung + 2 cùng ngành + 1 cùng thành phố + 0.5 cùng cấp bậc; đồng điểm thì tin mới hơn.
 */
async function findSimilarJobs(job) {
  const skills = job.requiredSkills.map((s) => s.normalized).filter(Boolean);
  const pool = await Job.find({
    ...openJobFilter(),
    _id: { $ne: job._id },
    $or: [{ category: job.category }, ...(skills.length ? [{ 'requiredSkills.normalized': { $in: skills } }] : [])],
  })
    .sort(SORTS.newest)
    .limit(SIMILAR_JOBS.POOL);

  const mine = new Set(skills);
  const score = (other) =>
    3 * other.requiredSkills.filter((s) => mine.has(s.normalized)).length +
    (other.category === job.category ? 2 : 0) +
    (other.city === job.city ? 1 : 0) +
    (other.level === job.level ? 0.5 : 0);
  // sort ổn định: pool đã theo thứ tự mới nhất nên đồng điểm giữ tin mới hơn
  return pool
    .map((other) => ({ other, points: score(other) }))
    .sort((a, b) => b.points - a.points)
    .slice(0, SIMILAR_JOBS.LIMIT)
    .map(({ other }) => other);
}

/** Có từ khóa thì mặc định xếp theo độ liên quan; không có thì `relevance` coi như `newest` */
function resolveSort({ sort, q }) {
  if (!q) return !sort || sort === 'relevance' ? 'newest' : sort;
  return sort ?? 'relevance';
}

/** Chấm điểm tối đa SEARCH.MAX_CANDIDATES tin khớp, xếp điểm giảm dần (đồng điểm: tin mới hơn), rồi cắt trang */
async function findByRelevance(filter, keyword, query) {
  const candidates = await Job.find(filter)
    .select('+titleSearch +descriptionSearch')
    .sort(SORTS.newest)
    .limit(SEARCH.MAX_CANDIDATES);
  const ranked = candidates
    .map((job, index) => ({ job, index, points: scoreJob(job, keyword.tokens, keyword.companyMatches) }))
    .sort((a, b) => b.points - a.points || a.index - b.index);
  const total = ranked.length >= SEARCH.MAX_CANDIDATES ? await Job.countDocuments(filter) : ranked.length;
  const start = skipOf(query);
  return { jobs: ranked.slice(start, start + query.limit).map((r) => r.job), total };
}

export async function list(query, user) {
  const { filter, keyword } = await buildListFilter(query);
  let jobs;
  let total;
  if (keyword && resolveSort(query) === 'relevance') {
    ({ jobs, total } = await findByRelevance(filter, keyword, query));
  } else {
    [jobs, total] = await Promise.all([
      Job.find(filter).sort(SORTS[resolveSort(query)]).skip(skipOf(query)).limit(query.limit),
      Job.countDocuments(filter),
    ]);
  }
  const items = await withCandidateFlags(await withCompanies(jobs), user);
  return { items, meta: buildMeta({ page: query.page, limit: query.limit, total }) };
}

/** Lần kiểm duyệt quyết định gần nhất là gỡ vì vi phạm (gỡ tin, hoặc từ chối tin đang chờ vì bị báo cáo) */
async function removedForViolation(jobId) {
  const last = await ModerationEvent.findOne({
    jobId,
    $or: [{ action: { $in: ['approved', 'auto_published', 'removed'] } }, { action: 'rejected', reason: 'reported' }],
  })
    .sort({ createdAt: -1, _id: -1 })
    .select('action');
  return ['removed', 'rejected'].includes(last?.action);
}

/** Tin chờ duyệt lại, trả cho người đã nộp đơn: chỉ tiêu đề và tên công ty, không có nội dung chưa được duyệt */
async function underReviewView(job) {
  const company = await Company.findById(job.companyId).select('name');
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    underReview: true,
    appliedByMe: true,
    company: company ? { id: company.id, name: company.name } : null,
  };
}

export async function getById(id, user) {
  const existing = await Job.findById(id);
  if (!existing) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');

  const privileged =
    user && (user.role === 'admin' || (user.role === 'employer' && String(existing.employerId) === user.id));
  // Ứng viên đã nộp đơn vẫn xem được tin đã đóng (đầy đủ) và tin chờ duyệt lại (rút gọn). Tin bị gỡ thì không.
  const applicant =
    !privileged &&
    ['closed', 'pending'].includes(existing.status) &&
    user?.role === 'candidate' &&
    Boolean(await Application.exists({ jobId: existing._id, candidateId: user.id }));
  // Tin của nhà tuyển dụng bị khóa coi như không tồn tại với người ngoài, kể cả người đã nộp đơn
  if (!privileged && ((existing.status !== 'published' && !applicant) || (await isEmployerLocked(existing.employerId)))) {
    throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');
  }

  if (applicant && existing.status === 'pending') {
    // Tin bị gỡ vì vi phạm rồi gửi duyệt lại cũng là `pending`: vẫn ẩn cho tới khi được duyệt
    if (await removedForViolation(existing._id)) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');
    return underReviewView(existing);
  }

  // Chủ tin, admin và người xem lại tin đã đóng không tính vào lượt xem
  const job = privileged || applicant
    ? existing
    : await Job.findOneAndUpdate({ _id: id, status: 'published' }, { $inc: { viewsCount: 1 } }, { new: true });
  if (!job) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');

  const company = await Company.findById(job.companyId);
  const [item] = await withCandidateFlags([toJobDto(job)], user);
  const similarJobs = await withCandidateFlags(await withCompanies(await findSimilarJobs(job)), user);
  return {
    ...item,
    company: company
      ? { ...toCompanyDto(company), openJobsCount: await Job.countDocuments({ ...openJobFilter(), companyId: company._id }) }
      : null,
    similarJobs,
  };
}

export async function create(user, body) {
  assertEmailVerified(user);
  assertPhoneVerified(user);
  const company = await Company.findOne({ ownerId: user.id });
  if (!company) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ công ty của bạn');

  const job = await Job.create({
    ...toJobInput(body),
    city: assertCity(body.city),
    companyId: company._id,
    employerId: user.id,
    status: 'draft',
  });
  await refreshJobEmbedding(job._id);
  const [item] = await withCompanies([await Job.findById(job._id)]);
  return item;
}

export async function update(user, id, body) {
  const job = await getOwnedJob(id, user);
  const city = body.city !== undefined ? assertCity(body.city, { current: job.city }) : undefined;
  const before = importantSnapshot(job);
  job.set(toJobInput(body));
  if (city) job.city = city;
  // Nội dung đổi: xóa hash để đánh dấu embedding cũ đã lỗi thời cho tới khi tính lại xong
  if (EMBEDDED_FIELDS.some((f) => body[f] !== undefined)) job.embeddingHash = undefined;
  await job.save();
  if (!job.embeddingHash) await refreshJobEmbedding(job._id);
  const changed = changedImportantFields(before, importantSnapshot(job));
  if (changed.length) await moderateEdit(user, job, changed);
  const [item] = await withCompanies([await Job.findById(job._id)]);
  return item;
}

/**
 * Sửa trường quan trọng (CONTRACT 7.11): tin đang đăng được kiểm tra lại, vượt thì giữ nguyên, ngược lại về chờ duyệt
 * (công ty chưa verified luôn về chờ duyệt); tin đang chờ chỉ làm mới dấu hiệu cho admin xem.
 */
async function moderateEdit(user, job, fields) {
  if (!['published', 'pending'].includes(job.status)) return;
  const company = await Company.findById(job.companyId);
  const decision = await decidePublish({ job, company, user, mode: 'edit' });
  const { set, unset } = outcomeFields(decision, job);
  const event = { jobId: job._id, companyId: job.companyId, actorId: user.id, actorRole: 'employer', fields, flags: decision.flags };

  if (job.status === 'pending') {
    // Giữ lý do "reported"; còn lại cập nhật theo tình trạng hiện tại nếu vẫn chưa đủ điều kiện tự đăng
    const keep = job.pendingReason === 'reported' || decision.publish;
    await Job.updateOne(
      { _id: job._id },
      { $set: { autoFlags: set.autoFlags, autoCheckedAt: set.autoCheckedAt, ...(!keep && { pendingReason: set.pendingReason }) } },
    );
    await recordEvent({ ...event, action: 'edited', from: 'pending', to: 'pending', reason: job.pendingReason });
    return;
  }
  if (decision.publish) {
    await Job.updateOne({ _id: job._id, status: 'published' }, { $set: set, $unset: unset });
    await recordEvent({ ...event, action: 'edited', from: 'published', to: 'published' });
    return;
  }
  const moved = await Job.findOneAndUpdate({ _id: job._id, status: 'published' }, { $set: { ...set, status: 'pending' } }, { new: true });
  if (!moved) return;
  await recordEvent({ ...event, action: 'edit_to_review', from: 'published', to: 'pending', reason: decision.reason });
  await notifyOwner(moved, 'edited');
}

export async function changeStatus(user, id, requested) {
  const job = await getOwnedJob(id, user);
  const from = job.status;

  if (!EMPLOYER_TRANSITIONS[from]?.includes(requested)) {
    throw new ApiError('INVALID_STATUS_TRANSITION', `Không thể chuyển tin từ "${JOB_STATUS_TEXT[from]}" sang "${JOB_STATUS_TEXT[requested]}"`);
  }
  // v1.14: đăng / gửi duyệt / mở lại tin cần email (và OTP điện thoại nếu bật) đã xác minh; đóng tin thì không
  if (requested === 'pending' || requested === 'published') {
    assertEmailVerified(user);
    assertPhoneVerified(user);
  }
  if (from === 'closed' && job.deadline.getTime() < Date.now()) {
    throw new ApiError(
      'INVALID_STATUS_TRANSITION',
      'Tin đã quá hạn nộp hồ sơ, hãy cập nhật hạn nộp trước khi mở lại',
    );
  }

  // Gửi duyệt: công ty đã verified qua được bộ kiểm tra tự động thì đăng ngay (7.11), còn lại chờ admin duyệt.
  // Công ty chưa verified: mọi tin phải qua admin duyệt (kể cả khi AUTO_APPROVE_JOBS) và gửi duyệt tối đa N tin mỗi ngày.
  // Mở lại tin đã đóng mà nội dung quan trọng đã đổi từ lần được duyệt gần nhất cũng phải qua bước này.
  let decision = null;
  const reopenChanged =
    from === 'closed' && requested === 'published' && job.reviewedHash && job.reviewedHash !== importantHash(job);
  if (requested === 'pending' || reopenChanged) {
    const company = await Company.findById(job.companyId);
    if (requested === 'pending' && company?.verificationStatus !== 'verified') await assertSubmissionQuota(job.companyId);
    decision = await decidePublish({ job, company, user, mode: requested === 'pending' ? 'submit' : 'reopen' });
  }
  const next = decision ? (decision.publish ? 'published' : 'pending') : requested;

  // Ngày đăng ghi nhận ở lần published đầu tiên, mở lại tin đã đóng không đổi ngày đăng
  const update = next === 'published' && !job.publishedAt ? { status: next, publishedAt: new Date() } : { status: next };
  if (requested === 'pending') update.submittedAt = new Date();
  const fields = decision && outcomeFields(decision, job);
  const updated = await Job.findOneAndUpdate(
    { _id: id, status: from },
    { $set: { ...update, ...fields?.set }, ...(fields && Object.keys(fields.unset).length && { $unset: fields.unset }) },
    { new: true },
  );
  if (!updated) {
    throw new ApiError('INVALID_STATUS_TRANSITION', 'Trạng thái tin vừa được thay đổi, vui lòng tải lại');
  }
  if (decision) await afterDecision(user, updated, from, decision);
  if (next === 'closed') await triggerJobClosed(id, 'closed');
  if (next === 'published' && !updated.embeddingHash) await refreshJobEmbedding(id);
  if (next === 'published') await triggerJobAlerts(id); // v1.19: báo người theo dõi công ty / tìm kiếm khớp (chỉ khi thật sự đăng)
  const [item] = await withCompanies([updated]);
  return item;
}

/** Ghi nhật ký và báo chủ tin về kết quả gửi duyệt / mở lại. Công ty chưa verified gửi duyệt như cũ thì không báo thêm. */
async function afterDecision(user, job, from, decision) {
  const base = { jobId: job._id, companyId: job.companyId, actorId: user.id, actorRole: 'employer', from, to: job.status, flags: decision.flags };
  if (decision.publish) {
    await recordEvent({ ...base, action: 'auto_published' });
    await notifyOwner(job, 'published');
    return;
  }
  await recordEvent({ ...base, action: 'sent_to_review', reason: decision.reason });
  if (decision.reason !== 'unverified_company') await notifyOwner(job, 'pending');
}

/** Công ty chưa verified gửi duyệt tối đa UNVERIFIED_JOB_SUBMISSIONS_PER_DAY tin trong 24 giờ qua */
async function assertSubmissionQuota(companyId) {
  const recent = await Job.countDocuments({ companyId, submittedAt: { $gte: new Date(Date.now() - DAY_MS) } });
  if (recent >= LIMITS.UNVERIFIED_JOB_SUBMISSIONS_PER_DAY) {
    throw new ApiError(
      'RATE_LIMITED',
      `Công ty chưa được xác minh chỉ gửi duyệt tối đa ${LIMITS.UNVERIFIED_JOB_SUBMISSIONS_PER_DAY} tin mỗi ngày. Hãy gửi hồ sơ xác minh công ty để bỏ giới hạn này.`,
    );
  }
}

export async function remove(user, id) {
  const job = await getOwnedJob(id, user);
  if (await Application.exists({ jobId: job._id })) {
    throw new ApiError('CONFLICT', 'Tin đã có đơn ứng tuyển, không thể xóa. Hãy đóng tin thay vì xóa');
  }
  await Job.deleteOne({ _id: job._id });
  await CandidateProfile.updateMany({ savedJobIds: job._id }, { $pull: { savedJobIds: job._id } });
  return { message: 'Đã xóa tin tuyển dụng' };
}

export async function listMine(user, { status, page, limit }) {
  const filter = { employerId: user.id };
  if (status) filter.status = status;
  const [jobs, total] = await Promise.all([
    Job.find(filter).sort({ createdAt: -1 }).skip(skipOf({ page, limit })).limit(limit),
    Job.countDocuments(filter),
  ]);
  return { items: await withCompanies(jobs), meta: buildMeta({ page, limit, total }) };
}
