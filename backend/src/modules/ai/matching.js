import { buildJobText, buildProfileText, scoreMatch } from '../../ai/index.js';
import { templateExplanation } from '../../ai/matcher/explain.js';
import { MATCH } from '../../config/constants.js';
import { CandidateProfile, Job, MatchResult } from '../../models/index.js';
import { sha256 } from '../../utils/hash.js';
import { embedTexts } from '../../ai/index.js';
import { ensureJobEmbeddings, ensureProfileEmbedding, hasVector, hashOf } from './embeddings.js';

const skillKeys = (list) => (list ?? []).map((s) => [s?.normalized || s?.name, s?.type ?? null]);

/**
 * Băm các đầu vào làm đổi điểm (mục 6.7). Gồm cả hằng số công thức MATCH và việc có embedding hay không,
 * nên đổi công thức hoặc tính bù embedding đều làm bộ nhớ đệm hết hiệu lực.
 */
export function matchHashes({ profile, job, profileEmbedding, jobEmbedding }) {
  const profileHash = sha256(
    JSON.stringify({
      formula: MATCH,
      text: buildProfileText(profile),
      skills: skillKeys(profile.skills),
      technologies: (profile.experiences ?? []).map((e) => e?.technologies ?? []),
      years: profile.totalYearsExperience ?? null,
      education: profile.highestEducation ?? null,
      embedding: hasVector(profileEmbedding) ? (profile.embeddingHash ?? true) : false,
    }),
  );
  const jobHash = sha256(
    JSON.stringify({
      formula: MATCH,
      text: buildJobText(job),
      required: skillKeys(job.requiredSkills),
      nice: skillKeys(job.niceToHaveSkills),
      years: job.minYearsExperience ?? 0,
      education: job.minEducation ?? 'none',
      embedding: hasVector(jobEmbedding) ? (job.embeddingHash ?? true) : false,
    }),
  );
  return { profileHash, jobHash };
}

async function readCache({ profile, job }, hashes) {
  const cached = await MatchResult.findOne({ profileId: profile._id, jobId: job._id }).lean();
  return cached && cached.profileHash === hashes.profileHash && cached.jobHash === hashes.jobHash
    ? cached.result
    : null;
}

/**
 * Điểm giữa một hồ sơ và một tin, có dùng bộ nhớ đệm `matchResults`.
 * Cache chỉ lưu kết quả có `explanation` do LLM viết; khi LLM lỗi (rơi về câu mẫu) thì không lưu để lần sau thử lại.
 * Cache hit luôn được dùng, kể cả khi withExplanation=false, vì nó đầy đủ hơn câu mẫu.
 */
export async function getMatchResult({ profile, job, profileEmbedding, jobEmbedding, withExplanation }) {
  const hashes = matchHashes({ profile, job, profileEmbedding, jobEmbedding });
  const hit = await readCache({ profile, job }, hashes);
  if (hit) return hit;

  const result = await scoreMatch({ profile, job, profileEmbedding, jobEmbedding, withExplanation });
  if (withExplanation && result.explanation !== templateExplanation(result)) {
    try {
      await MatchResult.findOneAndUpdate(
        { profileId: profile._id, jobId: job._id },
        { $set: { ...hashes, result, computedAt: new Date(result.computedAt) } },
        { upsert: true },
      );
    } catch (err) {
      if (err.code !== 11000) throw err; // hai request cùng ghi một cặp: bản kia thắng là đủ
    }
  }
  return result;
}

/** Kết quả đã cache còn hiệu lực cho nhiều tin của cùng một hồ sơ: Map jobId -> MatchResult */
export async function loadCachedResults({ profile, profileEmbedding, entries }) {
  if (!entries.length) return new Map();
  const rows = await MatchResult.find({
    profileId: profile._id,
    jobId: { $in: entries.map(({ job }) => job._id) },
  }).lean();
  const byJob = new Map(rows.map((row) => [String(row.jobId), row]));

  const out = new Map();
  for (const { job, jobEmbedding } of entries) {
    const row = byJob.get(String(job._id));
    if (!row) continue;
    const { profileHash, jobHash } = matchHashes({ profile, job, profileEmbedding, jobEmbedding });
    if (row.profileHash === profileHash && row.jobHash === jobHash) out.set(String(job._id), row.result);
  }
  return out;
}

/**
 * Chấm điểm lúc ứng tuyển (mục 8.5): không gọi LLM, explanation là câu mẫu (trừ khi đã có bản cache đầy đủ).
 * `profile` có thể kèm `profileEmbedding`, `job` kèm `embedding`; thiếu thì tính bù, vẫn thiếu thì semantic = 0.
 * `matchBreakdown` lưu đủ MatchResult để cùng cấu trúc với điểm chi tiết mà frontend hiển thị.
 */
export async function scoreApplication({ profile, job }) {
  const [profileEmbedding] = await Promise.all([ensureProfileEmbedding(profile), ensureJobEmbeddings([job])]);
  const result = await getMatchResult({
    profile,
    job,
    profileEmbedding,
    jobEmbedding: job.embedding,
    withExplanation: false,
  });
  return { matchScore: result.totalScore, matchBreakdown: result };
}

/**
 * MatchResult cho đơn ứng tuyển, chấm trên đúng CV đã nộp (`cvSnapshot.parsedSnapshot`), không phải hồ sơ hiện tại.
 * Cache `matchResults` khóa theo hash của snapshot nên hồ sơ đổi sau khi nộp không làm đổi kết quả.
 * Employer mở chi tiết đơn thì withExplanation=true để có nhận xét do LLM viết; còn lại dùng câu mẫu.
 * Đơn không có snapshot (dữ liệu cũ) thì rơi về hồ sơ hiện tại. Trả null nếu tin (hoặc hồ sơ) không còn.
 */
export async function getApplicationMatch(application, { withExplanation }) {
  const [current, job] = await Promise.all([
    CandidateProfile.findById(application.profileId).select('+profileEmbedding').lean(),
    Job.findById(application.jobId).select('+embedding').lean(),
  ]);
  const snapshot = application.cvSnapshot?.parsedSnapshot;
  if (!job || (!snapshot && !current)) return null;
  await ensureJobEmbeddings([job]);

  if (!snapshot) {
    const profileEmbedding = await ensureProfileEmbedding(current);
    return getMatchResult({ profile: current, job, profileEmbedding, jobEmbedding: job.embedding, withExplanation });
  }

  const text = buildProfileText(snapshot);
  const profile = { ...snapshot, _id: application.profileId, embeddingHash: text ? hashOf(text) : undefined };
  // Snapshot trùng nội dung với hồ sơ hiện tại thì dùng lại embedding của hồ sơ, khỏi gọi AI
  let profileEmbedding =
    text && hasVector(current?.profileEmbedding) && current.embeddingHash === profile.embeddingHash
      ? current.profileEmbedding
      : null;
  const base = { profile, job, jobEmbedding: job.embedding, withExplanation };

  if (text && !profileEmbedding) {
    // Tra cache trước (giả định có embedding) để không phải nhúng lại snapshot mỗi lần mở đơn
    const hit = await readCache(base, matchHashes({ ...base, profileEmbedding: [1] }));
    if (hit) return hit;
    try {
      [profileEmbedding] = await embedTexts([text]);
    } catch {
      profileEmbedding = null; // thiếu embedding: semantic = 0 kèm ghi chú, hash khác nên lần sau thử lại
    }
  }
  return getMatchResult({ ...base, profileEmbedding });
}
