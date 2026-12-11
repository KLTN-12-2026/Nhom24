import { buildAnswerFeedback, buildCoverLetter, buildCvReview, buildInterviewSet } from '../../ai/index.js';
import { profileFullText, profileSkillKeys } from '../../ai/tools/profileView.js';
import { AI_TOOLS } from '../../config/constants.js';
import { AiToolResult, CandidateProfile, Company, InterviewPractice, Job, User } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { sha256 } from '../../utils/hash.js';
import { recordResult, systemStatus } from './budget.js';
import { getPrices } from '../../config/pricing.js';
import { lockKeyOf, walletGate } from '../wallet/gate.js';
import { getBalance } from '../wallet/ledger.js';
import { getUsage } from './quota.js';

// Ba công cụ AI cho ứng viên (CONTRACT 7.8, 8.13). Mã tính toán nằm ở src/ai/tools; ở đây chỉ nạp dữ liệu,
// dùng lại kết quả đã lưu (so băm), trừ lượt AI và lưu kết quả. Không ghi nội dung hồ sơ, tin hay câu trả lời vào log.

const idOf = (doc) => String(doc._id);
const jobKeys = (list) => (list ?? []).map((s) => s.normalized || s.name).sort();

export const usage = async (user) => ({
  ...(await getUsage(user.id)),
  system: await systemStatus(),
  balance: await getBalance(user.id), // v1.25: số dư điểm và giá điểm mỗi công cụ
  prices: getPrices(),
});

/** Hồ sơ, tin published, công ty và tài khoản của người gọi */
async function loadContext(user, jobId) {
  const profile = await CandidateProfile.findOne({ userId: user.id }).lean();
  if (!profile) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ ứng viên');
  const job = await Job.findOne({ _id: jobId, status: 'published' }).lean();
  if (!job) throw new ApiError('NOT_FOUND', 'Không tìm thấy tin tuyển dụng');
  if (!profileFullText(profile).trim()) {
    throw new ApiError('CV_REQUIRED', 'Hãy tải lên CV hoặc hoàn thiện hồ sơ để dùng công cụ AI');
  }
  const [company, account] = await Promise.all([
    Company.findById(job.companyId).select('name').lean(),
    User.findById(user.id).select('fullName email phone').lean(),
  ]);
  return { profile, job, companyName: company?.name ?? '', account: account ?? {} };
}

/** Băm mọi đầu vào làm đổi kết quả: hồ sơ, tin, tùy chọn, phiên bản cấu trúc */
function inputHash(kind, { profile, job, companyName, account }, extra = {}) {
  return sha256(
    JSON.stringify({
      version: AI_TOOLS.RESULT_VERSION,
      kind,
      profile: profileFullText(profile),
      skills: [...profileSkillKeys(profile)].sort(),
      years: profile.totalYearsExperience ?? null,
      contact: kind === 'cv_review' ? [Boolean(account.email), Boolean(account.phone)] : null,
      name: kind === 'cover_letter' ? account.fullName : null,
      job: [
        job.title,
        job.level,
        job.description,
        job.requirements,
        jobKeys(job.requiredSkills),
        jobKeys(job.niceToHaveSkills),
        job.minYearsExperience ?? null,
        companyName,
      ],
      ...extra,
    }),
  );
}

/** Giữ tối đa HISTORY_PER_JOB bản mới nhất cho mỗi (người dùng, công cụ, tin); xóa kèm lượt luyện tập của bộ cũ */
async function prune(userId, kind, jobId) {
  const stale = await AiToolResult.find({ userId, kind, jobId })
    .sort({ createdAt: -1 })
    .skip(AI_TOOLS.HISTORY_PER_JOB)
    .select('_id')
    .lean();
  if (!stale.length) return;
  const ids = stale.map((d) => d._id);
  if (kind === 'interview_set') await InterviewPractice.deleteMany({ setId: { $in: ids } });
  await AiToolResult.deleteMany({ _id: { $in: ids } });
}

/**
 * Dùng lại bản `aiGenerated=true` cùng băm (trừ khi `refresh`), không thì gọi `build(gate)` rồi lưu.
 * Bản mẫu cũng được lưu nhưng không bao giờ được dùng lại.
 */
async function produce({ user, kind, ctx, hash, refresh, build }) {
  const jobId = ctx.job._id;
  if (!refresh) {
    const hit = await AiToolResult.findOne({ userId: user.id, kind, jobId, inputHash: hash, aiGenerated: true }).sort({
      createdAt: -1,
    });
    if (hit) return { ...toDto(hit, true), billing: await cacheBilling(user.id) };
  }
  // v1.25: lượt miễn phí trước, hết thì giữ điểm; chỉ chốt khi AI viết thật, còn lại hoàn (mục 7.10)
  const gate = walletGate({ userId: user.id, tool: kind, lockKey: lockKeyOf(user.id, kind, hash) });
  let doc;
  let built;
  try {
    built = await build(gate);
    const result = { ...built, jobTitle: ctx.job.title };
    doc = await AiToolResult.create({
      userId: user.id,
      jobId,
      kind,
      inputHash: hash,
      aiGenerated: built.aiGenerated,
      result,
    });
  } catch (err) {
    await gate.release();
    throw err;
  }
  await gate.settle(built.aiGenerated);
  await prune(user.id, kind, jobId);
  await recordResult(kind, built.aiGenerated);
  return { ...toDto(doc, false), billing: await gate.billing() };
}

const toDto = (doc, cached) => ({ ...doc.result, id: idOf(doc), jobId: String(doc.jobId), cached });
const cacheBilling = async (userId) => ({ source: 'cache', points: 0, balance: await getBalance(userId) });

/** POST /ai/cv-reviews */
export async function createCvReview(user, { jobId, refresh }) {
  const ctx = await loadContext(user, jobId);
  return produce({
    user,
    kind: 'cv_review',
    ctx,
    hash: inputHash('cv_review', ctx),
    refresh,
    build: (gate) =>
      buildCvReview({ profile: ctx.profile, job: ctx.job, contact: { email: ctx.account.email, phone: ctx.account.phone }, gate }),
  });
}

/** POST /ai/cover-letters */
export async function createCoverLetter(user, { jobId, tone, length, refresh }) {
  const ctx = await loadContext(user, jobId);
  return produce({
    user,
    kind: 'cover_letter',
    ctx,
    hash: inputHash('cover_letter', ctx, { tone, length }),
    refresh,
    build: (gate) =>
      buildCoverLetter({
        profile: ctx.profile,
        job: ctx.job,
        fullName: ctx.account.fullName,
        companyName: ctx.companyName,
        tone,
        length,
        gate,
      }),
  });
}

/** POST /ai/interview-sets */
export async function createInterviewSet(user, { jobId, refresh }) {
  const ctx = await loadContext(user, jobId);
  return produce({
    user,
    kind: 'interview_set',
    ctx,
    hash: inputHash('interview_set', ctx),
    refresh,
    build: (gate) => buildInterviewSet({ profile: ctx.profile, job: ctx.job, companyName: ctx.companyName, gate }),
  });
}

async function loadOwnSet(user, id) {
  const doc = await AiToolResult.findOne({ _id: id, userId: user.id, kind: 'interview_set' });
  if (!doc) throw new ApiError('NOT_FOUND', 'Không tìm thấy bộ câu hỏi phỏng vấn');
  return doc;
}

const practiceDto = (doc, cached) => ({
  id: idOf(doc),
  setId: String(doc.setId),
  questionId: doc.questionId,
  answer: doc.answer,
  strengths: doc.result.strengths,
  improvements: doc.result.improvements,
  score: doc.result.score,
  aiGenerated: doc.aiGenerated,
  aiFailureReason: doc.aiFailureReason ?? null,
  notes: doc.result.notes ?? [],
  cached,
  createdAt: doc.createdAt,
});

/** GET /ai/interview-sets: tóm tắt, mới nhất trước; `jobId` để lọc theo tin */
export async function listInterviewSets(user, { jobId }) {
  const docs = await AiToolResult.find({ userId: user.id, kind: 'interview_set', ...(jobId && { jobId }) })
    .sort({ createdAt: -1 })
    .limit(jobId ? AI_TOOLS.HISTORY_PER_JOB : 30)
    .lean();
  const counts = await InterviewPractice.aggregate([
    { $match: { setId: { $in: docs.map((d) => d._id) } } },
    { $group: { _id: '$setId', n: { $sum: 1 } } },
  ]);
  const countById = new Map(counts.map((c) => [String(c._id), c.n]));
  return docs.map((d) => ({
    id: idOf(d),
    jobId: String(d.jobId),
    jobTitle: d.result.jobTitle,
    questionCount: d.result.questions?.length ?? 0,
    practiceCount: countById.get(idOf(d)) ?? 0,
    aiGenerated: d.aiGenerated,
    createdAt: d.createdAt,
  }));
}

/** GET /ai/interview-sets/:id: bộ câu hỏi kèm lịch sử luyện tập (mới nhất trước) */
export async function getInterviewSet(user, id) {
  const doc = await loadOwnSet(user, id);
  const practices = await InterviewPractice.find({ setId: doc._id, userId: user.id }).sort({ createdAt: -1 }).limit(50);
  return { ...toDto(doc, false), practices: practices.map((p) => practiceDto(p, false)) };
}

/** POST /ai/interview-sets/:id/answers: nhận xét một câu trả lời. Cùng câu hỏi và cùng câu trả lời thì dùng lại, không tốn lượt */
export async function answerQuestion(user, id, { questionId, answer }) {
  const set = await loadOwnSet(user, id);
  const question = (set.result.questions ?? []).find((q) => q.id === questionId);
  if (!question) {
    throw new ApiError('VALIDATION_ERROR', 'Câu hỏi không thuộc bộ câu hỏi này', [
      { field: 'questionId', message: 'Câu hỏi không tồn tại trong bộ câu hỏi' },
    ]);
  }
  const answerHash = sha256(JSON.stringify([AI_TOOLS.RESULT_VERSION, set.id, questionId, answer.replace(/\s+/g, ' ').toLowerCase()]));
  const hit = await InterviewPractice.findOne({ userId: user.id, setId: set._id, questionId, answerHash, aiGenerated: true }).sort({
    createdAt: -1,
  });
  if (hit) return { practice: { ...practiceDto(hit, true), billing: await cacheBilling(user.id) }, created: false };

  // Tin có thể đã đóng hoặc bị xóa sau khi tạo bộ câu hỏi: vẫn nhận xét được nhờ tên vị trí đã lưu
  const job = (await Job.findById(set.jobId).select('title requiredSkills niceToHaveSkills').lean()) ?? {
    title: set.result.jobTitle,
    requiredSkills: [],
  };
  const gate = walletGate({ userId: user.id, tool: 'interview_answer', lockKey: lockKeyOf(user.id, 'interview_answer', answerHash) });
  let doc;
  let built;
  try {
    built = await buildAnswerFeedback({ job, question, answer, gate });
    doc = await InterviewPractice.create({
      userId: user.id,
      setId: set._id,
      questionId,
      answer,
      answerHash,
      result: { ...built.result, notes: built.notes },
      aiGenerated: built.aiGenerated,
      aiFailureReason: built.aiFailureReason,
    });
  } catch (err) {
    await gate.release();
    throw err;
  }
  await gate.settle(built.aiGenerated);
  await recordResult('interview_answer', built.aiGenerated);
  return { practice: { ...practiceDto(doc, false), billing: await gate.billing() }, created: true };
}
