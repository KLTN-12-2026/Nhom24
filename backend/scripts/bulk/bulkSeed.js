/**
 * Dữ liệu demo cỡ lớn, hư cấu (gọi qua scripts/seed.js). Chỉ THÊM bản ghi còn thiếu, không sửa và không xóa dữ liệu khác.
 *
 *   node scripts/seed.js --bulk --dry-run                 in số lượng sẽ tạo, không kết nối database
 *   node scripts/seed.js --bulk                           tạo 60 công ty, 600 tin, 300 ứng viên
 *   node scripts/seed.js --embed-bulk --embed-limit 100   tính embedding cho tối đa 100 tin / hồ sơ demo (gọi API thật)
 *
 * Tham số: --companies N | --jobs N | --candidates N | --seed N | --public-ratio 0..1 | --dry-run | --allow-remote-db
 * Mật khẩu chung của tài khoản demo: biến môi trường BULK_SEED_PASSWORD. Database trên máy này thì có thể bỏ trống
 * (dùng giá trị mặc định bên dưới); database từ xa bắt buộc phải đặt.
 * Email: bulk.s<seed>.ntd0001@example.com (nhà tuyển dụng), bulk.s<seed>.uv0001@example.com (ứng viên).
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { buildJobText, buildProfileText, embedTexts, scoreMatch } from '../../src/ai/index.js';
import { connectDB, describeConnection, disconnectDB } from '../../src/config/db.js';
import { PRIVACY } from '../../src/config/constants.js';
import { env } from '../../src/config/env.js';
import { installBudget } from '../../src/modules/ai/budget.js';
import { hashOf } from '../../src/modules/ai/embeddings.js';
import { buildParsedSnapshot } from '../../src/modules/applications/service.js';
import { Application, CandidateProfile, Company, Job, User } from '../../src/models/index.js';
import { hashPassword } from '../../src/utils/hash.js';
import { DEFAULTS, generateBulk, labelsCsv, summarize } from './generate.js';

const LABEL_DIR = path.resolve(env.backendDir, '../data/eval/bulk');
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];
const LOCAL_PASSWORD = 'Demo@12345';
const DEFAULT_EMBED_LIMIT = 100;
const EMBED_BATCH = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const BULK_EMAIL = /^bulk\.s\d+\.(ntd|uv)\d+@example\.com$/;

export function parseBulkArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      bulk: { type: 'boolean', default: false },
      'embed-bulk': { type: 'boolean', default: false },
      'embed-limit': { type: 'string' },
      companies: { type: 'string' },
      jobs: { type: 'string' },
      candidates: { type: 'string' },
      seed: { type: 'string' },
      'public-ratio': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      'allow-remote-db': { type: 'boolean', default: false },
    },
  });
  if (values.bulk === values['embed-bulk']) throw new Error('Chọn đúng một trong --bulk hoặc --embed-bulk');

  const number = (flag, fallback, min, max, integer = true) => {
    const value = values[flag] === undefined ? fallback : Number(values[flag]);
    if (!Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < min || value > max) {
      throw new Error(`--${flag} phải là số ${integer ? 'nguyên ' : ''}từ ${min} đến ${max}`);
    }
    return value;
  };
  return {
    mode: values.bulk ? 'bulk' : 'embed',
    dryRun: values['dry-run'],
    allowRemoteDb: values['allow-remote-db'],
    embedLimit: number('embed-limit', DEFAULT_EMBED_LIMIT, 1, 5000),
    companies: number('companies', DEFAULTS.companies, 1, 500),
    jobs: number('jobs', DEFAULTS.jobs, 0, 5000),
    candidates: number('candidates', DEFAULTS.candidates, 0, 5000),
    seed: number('seed', DEFAULTS.seed, 0, 999999999),
    publicRatio: number('public-ratio', DEFAULTS.publicRatio, 0, 1, false),
  };
}

export function assertSafeTarget(host, { allowRemoteDb }) {
  if (env.isProd) throw new Error('NODE_ENV=production: script này không chạy trên môi trường thật');
  if (host && !LOCAL_HOSTS.includes(host) && !allowRemoteDb) {
    throw new Error('MongoDB không nằm trên máy này. Nếu chắc chắn đây là database thử nghiệm, chạy lại với --allow-remote-db');
  }
}

const inChunks = async (list, size, fn) => {
  for (let i = 0; i < list.length; i += size) await fn(list.slice(i, i + size));
};

/** Tạo tài khoản còn thiếu; trả Map email -> user (cả cũ lẫn mới) và số tài khoản vừa tạo */
async function ensureUsers(entries, role, passwordHash) {
  const emails = entries.map((e) => e.email);
  const existing = new Set((await User.find({ email: { $in: emails } }).select('email').lean()).map((u) => u.email));
  const now = new Date();
  const missing = entries
    .filter((e) => !existing.has(e.email))
    .map((e) => ({
      email: e.email,
      fullName: e.fullName,
      role,
      passwordHash,
      emailVerified: true,
      emailVerifiedAt: now,
      termsVersion: PRIVACY.TERMS_VERSION,
      termsAcceptedAt: now,
      // Địa chỉ example.com không nhận được thư: tắt email để không gửi thư hỏng
      notificationSettings: { inApp: true, email: false, newJobs: false, followedCompanies: false },
    }));
  await inChunks(missing, 200, (chunk) => User.insertMany(chunk));
  const users = await User.find({ email: { $in: emails }, role });
  return { byEmail: new Map(users.map((u) => [u.email, u])), created: missing.length };
}

/** Ghi bộ dữ liệu đã sinh. Khóa chống trùng: email, (nhà tuyển dụng, tiêu đề), (tin, ứng viên). */
export async function writeBulk(data, { password }) {
  const passwordHash = await hashPassword(password);
  const created = { companies: 0, jobs: 0, candidates: 0, applications: 0 };

  const employers = await ensureUsers(data.companies.map((c) => c.employer), 'employer', passwordHash);
  const companyByEmail = new Map();
  for (const { employer, company } of data.companies) {
    const owner = employers.byEmail.get(employer.email);
    if (!owner) continue;
    let doc = await Company.findOne({ ownerId: owner._id });
    if (!doc) {
      doc = await Company.create({
        ...company,
        ownerId: owner._id,
        ...(company.verificationStatus === 'verified' && { verificationSubmittedAt: new Date(), verificationReviewedAt: new Date() }),
      });
      created.companies += 1;
    }
    companyByEmail.set(employer.email, doc);
  }

  const employerIds = [...employers.byEmail.values()].map((u) => u._id);
  const keyOf = (employerId, title) => `${employerId}|${title}`;
  const jobByKey = new Map((await Job.find({ employerId: { $in: employerIds } }).lean()).map((j) => [keyOf(j.employerId, j.title), j]));
  const newJobs = [];
  const jobKeys = data.jobs.map((entry) => {
    const { employerEmail, postedDaysAgo, deadlineInDays, ...fields } = entry;
    const company = companyByEmail.get(employerEmail);
    if (!company) return null;
    const key = keyOf(company.ownerId, fields.title);
    if (!jobByKey.has(key)) {
      const postedAt = new Date(Date.now() - postedDaysAgo * DAY_MS);
      const job = {
        ...fields,
        _id: new mongoose.Types.ObjectId(),
        benefits: fields.benefitList.map((b) => `- ${b}`).join('\n'),
        companyId: company._id,
        employerId: company.ownerId,
        deadline: new Date(Date.now() + deadlineInDays * DAY_MS),
        createdAt: postedAt,
        publishedAt: postedAt,
        publishSource: 'manual',
        // Coi như đã phát thông báo: không gửi hàng trăm "việc mới" cho người theo dõi và tìm kiếm đã lưu
        alertsDispatchedAt: new Date(),
      };
      newJobs.push(job);
      jobByKey.set(key, job);
    }
    return key;
  });
  await inChunks(newJobs, 200, (chunk) => Job.insertMany(chunk));
  created.jobs = newJobs.length;

  const candidates = await ensureUsers(data.candidates, 'candidate', passwordHash);
  const userIds = [...candidates.byEmail.values()].map((u) => u._id);
  const hasProfile = new Set((await CandidateProfile.find({ userId: { $in: userIds } }).select('userId').lean()).map((p) => String(p.userId)));
  const newProfiles = data.candidates.flatMap(({ email, profile }) => {
    const user = candidates.byEmail.get(email);
    if (!user || hasProfile.has(user.id)) return [];
    const now = new Date();
    // Không có file CV thật: chỉ gắn trạng thái đã phân tích như dữ liệu mẫu của seed
    return [{ ...profile, userId: user._id, cv: { originalName: `cv-${email.split('@')[0]}.pdf`, uploadedAt: now, parsedAt: now, parseStatus: 'done', warnings: [] } }];
  });
  await inChunks(newProfiles, 200, (chunk) => CandidateProfile.insertMany(chunk));
  created.candidates = newProfiles.length;

  const profiles = new Map((await CandidateProfile.find({ userId: { $in: userIds } })).map((p) => [String(p.userId), p]));
  const applied = new Set(
    (await Application.find({ candidateId: { $in: userIds } }).select('jobId candidateId').lean()).map((a) => `${a.jobId}|${a.candidateId}`),
  );
  const newApplications = [];
  const perJob = new Map();
  for (const { candidateEmail, jobIndex, path: steps, ageDays } of data.applications) {
    const user = candidates.byEmail.get(candidateEmail);
    const profile = user && profiles.get(user.id);
    const job = jobByKey.get(jobKeys[jobIndex]);
    if (!profile || !job || applied.has(`${job._id}|${user._id}`)) continue;
    const appliedAt = new Date(Date.now() - ageDays * DAY_MS);
    // Chấm bằng thuật toán, không embedding và không LLM
    const result = await scoreMatch({ profile: profile.toObject(), job, withExplanation: false });
    const at = (i) => new Date(appliedAt.getTime() + (i * (Date.now() - appliedAt.getTime())) / (steps.length + 1));
    const status = steps.at(-1);
    newApplications.push({
      jobId: job._id,
      candidateId: user._id,
      profileId: profile._id,
      status,
      createdAt: appliedAt,
      cvSnapshot: { ...profile.toObject().cv, parsedSnapshot: buildParsedSnapshot(user, profile) },
      matchScore: result.totalScore,
      matchBreakdown: result,
      ...(status !== 'submitted' && { reviewedAt: at(1) }),
      ...(status === 'rejected' && { rejectionReason: 'Hồ sơ chưa phù hợp với yêu cầu của vị trí ở thời điểm này.' }),
      ...(['interview', 'offered'].includes(status) && {
        interview: {
          scheduledAt: new Date(Date.now() + (status === 'interview' ? 3 : -3) * DAY_MS),
          mode: 'online',
          location: 'https://meet.example.com/phong-van-demo',
          confirmation: status === 'interview' ? 'pending' : 'confirmed',
        },
      }),
      statusHistory: steps.map((step, i) => ({
        status: step,
        from: steps[i - 1] ?? null,
        actorRole: step === 'submitted' || step === 'withdrawn' ? 'candidate' : 'employer',
        changedAt: at(i),
        changedBy: step === 'submitted' || step === 'withdrawn' ? user._id : job.employerId,
      })),
    });
    perJob.set(String(job._id), (perJob.get(String(job._id)) ?? 0) + 1);
  }
  await inChunks(newApplications, 200, (chunk) => Application.insertMany(chunk));
  if (perJob.size) {
    await Job.bulkWrite([...perJob].map(([_id, n]) => ({ updateOne: { filter: { _id }, update: { $inc: { applicationsCount: n } } } })));
  }
  created.applications = newApplications.length;
  return created;
}

/**
 * Tính trước embedding cho dữ liệu demo, tối đa `limit` mục: tin đang tuyển mới nhất trước (đúng thứ tự gợi ý việc làm
 * xét tin), rồi tới hồ sơ công khai. Dừng ngay ở lô lỗi đầu tiên (hết hạn mức) để không đốt thêm.
 */
export async function embedBulk({ limit, log = console.log }) {
  const users = await User.find({ email: BULK_EMAIL }).select('_id').lean();
  const ids = users.map((u) => u._id);
  const missing = { $or: [{ embeddingHash: null }, { embeddingHash: { $exists: false } }] };
  const jobs = await Job.find({ employerId: { $in: ids }, status: 'published', deadline: { $gte: new Date() }, ...missing })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  const profiles = await CandidateProfile.find({ userId: { $in: ids }, isPublic: true, ...missing })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .lean();
  const todo = [
    ...jobs.map((doc) => ({ model: Job, field: 'embedding', doc, text: buildJobText(doc) })),
    ...profiles.map((doc) => ({ model: CandidateProfile, field: 'profileEmbedding', doc, text: buildProfileText(doc) })),
  ]
    .filter((t) => t.text)
    .slice(0, limit);

  let done = 0;
  await inChunks(todo, EMBED_BATCH, async (batch) => {
    const vectors = await embedTexts(batch.map((b) => b.text));
    for (const [i, { model, field, doc, text }] of batch.entries()) {
      await model.updateOne({ _id: doc._id }, { $set: { [field]: vectors[i], embeddingHash: hashOf(text) } });
    }
    done += batch.length;
    log(`  đã tính ${done}/${todo.length}`);
  });
  return { done };
}

function printSummary(s) {
  const list = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(`Công ty: ${s.companies} (đã xác minh ${s.verifiedCompanies}), kèm ${s.companies} tài khoản nhà tuyển dụng`);
  console.log(`  tỉnh thành: ${list(s.cities)}`);
  console.log(`Tin tuyển dụng: ${s.jobs} (đang tuyển ${s.openJobs}, hết hạn ${s.expiredJobs}, đã đóng ${s.closedJobs})`);
  console.log(`  ngành: ${list(s.jobsByCategory)}`);
  console.log(`Ứng viên: ${s.candidates} (hồ sơ công khai ${s.publicProfiles})`);
  console.log(`Đơn ứng tuyển: ${s.applications} (${list(s.applicationsByStatus)})`);
}

export async function runBulkCli(argv) {
  const options = parseBulkArgs(argv);
  assertSafeTarget(null, options);

  const data = options.mode === 'bulk' ? generateBulk(options) : null;
  if (options.dryRun) {
    console.log(`DRY RUN (seed ${options.seed}): không kết nối database, không ghi gì.`);
    if (data) printSummary(summarize(data));
    else console.log(`Sẽ tính embedding cho tối đa ${options.embedLimit} tin / hồ sơ demo còn thiếu.`);
    return;
  }

  try {
    const { host, name } = describeConnection(await connectDB());
    console.log(`MongoDB: host=${host}, database=${name}`);
    assertSafeTarget(host, options);

    if (options.mode === 'embed') {
      installBudget(); // lượt gọi được tính vào ngân sách AI trong ngày như khi chạy ứng dụng
      console.log(`Tính embedding, tối đa ${options.embedLimit} mục, mỗi lô ${EMBED_BATCH}`);
      const result = await embedBulk({ limit: options.embedLimit });
      console.log(`Xong: ${result.done} mục`);
      return;
    }

    const password = process.env.BULK_SEED_PASSWORD || (LOCAL_HOSTS.includes(host) ? LOCAL_PASSWORD : '');
    if (password.length < 8) throw new Error('Đặt biến môi trường BULK_SEED_PASSWORD (từ 8 ký tự) trước khi nạp vào database từ xa');
    const created = await writeBulk(data, { password });
    console.log(`Đã tạo: ${created.companies} công ty, ${created.jobs} tin, ${created.candidates} ứng viên, ${created.applications} đơn (bản ghi đã có được bỏ qua)`);
    fs.mkdirSync(LABEL_DIR, { recursive: true });
    const file = path.join(LABEL_DIR, `labels_s${options.seed}.csv`);
    fs.writeFileSync(file, labelsCsv(data.candidates));
    console.log(`Đáp án ứng viên: ${file}`);
  } finally {
    await disconnectDB();
  }
}
