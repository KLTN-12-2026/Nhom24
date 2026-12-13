import { buildAdvice, buildProfileText, rankJobsForProfile, rankProfilesForJob } from '../../ai/index.js';
import { collectProfileSkills } from '../../ai/matcher/skillMatch.js';
import { ADVICE, AI } from '../../config/constants.js';
import { Application, CandidateProfile, CareerAdvice, Company, Job, User } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { sha256 } from '../../utils/hash.js';
import { cityMatcher } from '../../utils/provinces.js';
import { toCompanySummary } from '../companies/dto.js';
import { openJobFilter } from '../jobs/service.js';
import { recordResult } from './budget.js';
import { ensureJobEmbeddings, ensureProfileEmbedding } from './embeddings.js';
import { getMatchResult, loadCachedResults } from './matching.js';

const idOf = (doc) => String(doc._id);

async function loadCandidateProfile(user) {
  const profile = await CandidateProfile.findOne({ userId: user.id }).select('+profileEmbedding').lean();
  if (!profile) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ ứng viên');
  return profile;
}

/** Tóm tắt tin + công ty cho danh sách gợi ý (không có mô tả dài và embedding) */
async function toJobSummaries(jobs, { savedIds = new Set(), appliedIds = new Set() } = {}) {
  const companies = await Company.find({ _id: { $in: jobs.map((j) => j.companyId) } });
  const companyById = new Map(companies.map((c) => [c.id, toCompanySummary(c)]));
  return new Map(
    jobs.map((job) => [
      idOf(job),
      {
        id: idOf(job),
        title: job.title,
        category: job.category,
        level: job.level,
        employmentType: job.employmentType,
        workMode: job.workMode,
        city: job.city,
        salary: job.salary,
        requiredSkills: job.requiredSkills,
        niceToHaveSkills: job.niceToHaveSkills ?? [],
        deadline: job.deadline,
        status: job.status,
        companyId: String(job.companyId),
        company: companyById.get(String(job.companyId)) ?? null,
        savedByMe: savedIds.has(idOf(job)),
        appliedByMe: appliedIds.has(idOf(job)),
      },
    ]),
  );
}

/** GET /ai/recommendations (mục 8.6): so khớp tối đa AI.MAX_JOBS_TO_RANK tin mới nhất, trả `limit` tin điểm cao nhất */
export async function recommendations(user, { limit, category, city }) {
  const profile = await loadCandidateProfile(user);
  if (!buildProfileText(profile)) {
    throw new ApiError('CV_REQUIRED', 'Hãy tải lên CV hoặc hoàn thiện hồ sơ để nhận gợi ý việc làm');
  }
  const profileEmbedding = await ensureProfileEmbedding(profile);
  if (!profileEmbedding) {
    throw new ApiError('AI_UNAVAILABLE', 'Dịch vụ AI tạm thời không khả dụng, vui lòng thử lại sau');
  }

  const applied = await Application.distinct('jobId', { candidateId: user.id });
  const filter = { ...openJobFilter(), _id: { $nin: applied } };
  if (category) filter.category = category;
  if (city) filter.city = cityMatcher(city);

  const jobs = await Job.find(filter)
    .sort({ createdAt: -1 })
    .limit(AI.MAX_JOBS_TO_RANK)
    .select('+embedding')
    .lean();
  await ensureJobEmbeddings(jobs);

  const ranked = await rankJobsForProfile({
    profile,
    profileEmbedding,
    jobs: jobs.map((job) => ({ job, embedding: job.embedding })),
    limit,
  });

  // Tin nào đã có kết quả đầy đủ (explanation do LLM) trong cache và còn hiệu lực thì dùng bản đó
  const jobById = new Map(jobs.map((job) => [idOf(job), job]));
  const top = ranked.map(({ jobId }) => jobById.get(jobId));
  const cached = await loadCachedResults({
    profile,
    profileEmbedding,
    entries: top.map((job) => ({ job, jobEmbedding: job.embedding })),
  });
  const savedIds = new Set((profile.savedJobIds ?? []).map(String));
  const summaries = await toJobSummaries(top, { savedIds, appliedIds: new Set(applied.map(String)) });
  return ranked.map(({ jobId, result }) => ({ job: summaries.get(jobId), result: cached.get(jobId) ?? result }));
}

/** GET /ai/match/:jobId: MatchResult đầy đủ (có explanation) giữa hồ sơ của mình và tin đang tuyển */
export async function matchJob(user, jobId) {
  const profile = await loadCandidateProfile(user);
  if (profile.cv?.parseStatus !== 'done') {
    throw new ApiError('CV_REQUIRED', 'Bạn cần tải lên CV và hoàn tất phân tích để xem mức độ phù hợp');
  }
  const job = await Job.findOne({ _id: jobId, status: 'published' }).select('+embedding').lean();
  if (!job) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');

  const [profileEmbedding] = await Promise.all([ensureProfileEmbedding(profile), ensureJobEmbeddings([job])]);
  return getMatchResult({ profile, job, profileEmbedding, jobEmbedding: job.embedding, withExplanation: true });
}

/** GET /ai/candidates-for-job/:jobId: gợi ý từ kho hồ sơ công khai, ẩn email/phone (mục 9) */
export async function candidatesForJob(user, jobId, { limit, minScore }) {
  const job = await Job.findById(jobId).select('+embedding').lean();
  if (!job) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');
  if (String(job.employerId) !== user.id) {
    throw new ApiError('FORBIDDEN', 'Bạn không phải chủ của tin tuyển dụng này');
  }
  // Hồ sơ công khai chỉ mở cho nhà tuyển dụng đã xác minh và đang thật sự tuyển (đơn đã nộp vào tin thì xem ở /applications)
  const company = await Company.findById(job.companyId).select('verificationStatus').lean();
  if (company?.verificationStatus !== 'verified') {
    throw new ApiError('FORBIDDEN', 'Chỉ công ty đã được xác minh mới xem được ứng viên gợi ý. Hãy gửi hồ sơ ở mục Xác minh công ty.');
  }
  if (job.status !== 'published') {
    throw new ApiError('FORBIDDEN', 'Chỉ xem được ứng viên gợi ý khi tin đang được đăng. Hãy đăng tin trước rồi quay lại.');
  }
  await ensureJobEmbeddings([job]);

  const applied = await Application.distinct('candidateId', { jobId: job._id });
  const profiles = await CandidateProfile.find({ isPublic: true, userId: { $nin: applied } })
    .sort({ updatedAt: -1 })
    .limit(AI.MAX_PROFILES_TO_RANK)
    .select('+profileEmbedding')
    .lean();
  // Tài khoản bị khóa không xuất hiện trong gợi ý (lọc sau khi cắt 300 nên có thể ít hơn 300)
  const owners = await User.find({ _id: { $in: profiles.map((p) => p.userId) }, status: 'active' }).select('fullName');
  const ownerById = new Map(owners.map((u) => [u.id, u]));
  const pool = profiles.filter((p) => ownerById.has(String(p.userId)));

  const ranked = await rankProfilesForJob({
    job,
    jobEmbedding: job.embedding,
    profiles: pool.map((profile) => ({ profile, embedding: profile.profileEmbedding })),
  });

  const profileById = new Map(pool.map((p) => [idOf(p), p]));
  return ranked
    .filter(({ result }) => result.totalScore >= minScore)
    .slice(0, limit)
    .map(({ profileId, result }) => {
      const profile = profileById.get(profileId);
      return {
        profileId,
        fullName: ownerById.get(String(profile.userId)).fullName,
        headline: profile.headline ?? null,
        location: profile.location ?? null,
        skills: profile.skills ?? [],
        totalYearsExperience: profile.totalYearsExperience ?? null,
        result,
      };
    });
}

const ADVICE_NEEDS_PROFILE = 'Hãy tải lên CV hoặc hoàn thiện hồ sơ để nhận tư vấn nghề nghiệp';

/** Băm mọi đầu vào làm đổi kết quả tư vấn (hồ sơ, mục tiêu, tin thị trường, phiên bản cấu trúc) */
export function adviceHash({ profile, targetRole, targetCategory, marketJobs }) {
  return sha256(
    JSON.stringify({
      version: ADVICE.RESULT_VERSION,
      targetRole,
      targetCategory,
      text: buildProfileText(profile),
      skills: [...collectProfileSkills(profile).keys()].sort(),
      years: profile.totalYearsExperience ?? null,
      seniority: profile.seniority ?? null,
      market: marketJobs
        .map((j) => [
          idOf(j),
          j.title,
          [...(j.requiredSkills ?? []), ...(j.niceToHaveSkills ?? [])].map((k) => k?.normalized || k?.name).sort(),
        ])
        .sort((a, b) => a[0].localeCompare(b[0])),
    }),
  );
}

const toAdviceDto = (doc) => ({ ...doc.result, id: idOf(doc) });

/**
 * POST /ai/advice (mục 8.6): vị trí/ngành bỏ trống thì lấy từ hồ sơ. Dùng lại bản tư vấn do LLM viết gần nhất
 * nếu hash đầu vào không đổi (trừ khi `refresh`); bản mẫu do LLM lỗi không bao giờ được dùng lại.
 */
export async function createAdvice(user, { targetRole, targetCategory, refresh }) {
  const profile = await CandidateProfile.findOne({ userId: user.id }).lean();
  if (!profile) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ ứng viên');
  if (!buildProfileText(profile)) throw new ApiError('CV_REQUIRED', ADVICE_NEEDS_PROFILE);

  const category = targetCategory ?? profile.targetCategory ?? profile.primaryField;
  const role = targetRole ?? profile.targetRole ?? profile.headline ?? category;
  if (!category || !role) {
    throw new ApiError('VALIDATION_ERROR', 'Hãy chọn vị trí hoặc ngành nghề mục tiêu', [
      { field: 'targetRole', message: 'Chưa có vị trí mục tiêu trong yêu cầu lẫn hồ sơ' },
    ]);
  }

  const marketJobs = await Job.find({ ...openJobFilter(), category: category })
    .sort({ createdAt: -1 })
    .limit(ADVICE.MAX_MARKET_JOBS)
    .select('title category requiredSkills niceToHaveSkills')
    .lean();

  const inputHash = adviceHash({ profile, targetRole: role, targetCategory: category, marketJobs });
  if (!refresh) {
    const hit = await CareerAdvice.findOne({ userId: user.id, inputHash, aiGenerated: true }).sort({ createdAt: -1 });
    if (hit) return toAdviceDto(hit);
  }

  const result = await buildAdvice({ profile, targetRole: role, targetCategory: category, marketJobs });
  await recordResult('career_advice', result.aiGenerated);
  const doc = await CareerAdvice.create({
    userId: user.id,
    profileId: profile._id,
    targetRole: role,
    targetCategory: category,
    result,
    inputHash,
    aiGenerated: result.aiGenerated,
  });

  // Giữ tối đa ADVICE.HISTORY_LIMIT bản mới nhất mỗi user
  const stale = await CareerAdvice.find({ userId: user.id })
    .sort({ createdAt: -1 })
    .skip(ADVICE.HISTORY_LIMIT)
    .select('_id')
    .lean();
  if (stale.length) await CareerAdvice.deleteMany({ _id: { $in: stale.map((d) => d._id) } });

  return toAdviceDto(doc);
}

/** GET /ai/advice: lịch sử dạng tóm tắt, mới nhất trước */
export async function listAdvice(user) {
  const docs = await CareerAdvice.find({ userId: user.id }).sort({ createdAt: -1 }).limit(ADVICE.HISTORY_LIMIT).lean();
  return docs.map((d) => ({
    id: idOf(d),
    targetRole: d.targetRole,
    targetCategory: d.targetCategory,
    readinessScore: d.result?.readinessScore ?? null,
    aiGenerated: d.aiGenerated,
    createdAt: d.createdAt,
  }));
}

/** GET /ai/advice/:id: chỉ chủ bản tư vấn mới xem được (người khác nhận NOT_FOUND) */
export async function getAdvice(user, id) {
  const doc = await CareerAdvice.findOne({ _id: id, userId: user.id });
  if (!doc) throw new ApiError('NOT_FOUND', 'Không tìm thấy bản tư vấn');
  return toAdviceDto(doc);
}
