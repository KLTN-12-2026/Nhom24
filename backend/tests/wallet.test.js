import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_COVER_LETTER, MOCK_CV_REVIEW, MOCK_ANSWER_FEEDBACK, setMockResponder } from '../src/ai/providers/mock.js';
import { env } from '../src/config/env.js';
import { AiDailyStat, AiUsage, CandidateProfile, Notification, User, Wallet, WalletHold, WalletTransaction } from '../src/models/index.js';
import { runCleanup } from '../src/modules/privacy/cleanup.js';
import { abortHold, releaseStaleHolds } from '../src/modules/wallet/gate.js';
import { applyEntry, getBalance, verifyWallets } from '../src/modules/wallet/ledger.js';
import { ApiError } from '../src/utils/ApiError.js';
import {
  API,
  app,
  clearDb,
  createPublishedJob,
  registerAdmin,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const saved = {};
const KEYS = ['AI_TOOLS_DAILY_LIMIT', 'AI_GLOBAL_DAILY_LIMIT', 'WALLET_ENABLED', 'WALLET_HOLD_STALE_MINUTES', 'WALLET_PRICE_CV_REVIEW', 'WALLET_PRICE_COVER_LETTER', 'WALLET_PRICE_INTERVIEW_ANSWER', 'WALLET_PRICE_INTERVIEW_SET'];
beforeEach(() => {
  for (const k of KEYS) saved[k] ??= env[k];
  env.AI_TOOLS_DAILY_LIMIT = 0; // không còn lượt miễn phí: mọi lượt đi qua ví
  env.AI_GLOBAL_DAILY_LIMIT = 500;
});
afterEach(() => {
  setMockResponder(null);
  Object.assign(env, saved);
  vi.restoreAllMocks();
});

const post = (user, path, body = {}) => request(app).post(`${API}/ai/${path}`).set(user.auth).send(body);
const wallet = (user, path = '') => request(app).get(`${API}/wallet${path}`).set(user.auth);

function spyLlm({ delayMs = 0, handlers = {} } = {}) {
  const calls = [];
  setMockResponder(async (opts) => {
    const title = opts.jsonSchema?.title;
    calls.push(title);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (handlers[title]) return handlers[title](opts);
    return structuredClone({ CvReview: MOCK_CV_REVIEW, CoverLetter: MOCK_COVER_LETTER, AnswerFeedback: MOCK_ANSWER_FEEDBACK }[title] ?? {});
  });
  return calls;
}

async function setup() {
  const employer = await registerUser('employer');
  const candidate = await registerCandidateWithCv();
  await CandidateProfile.updateOne({ userId: candidate.id }, { about: 'Lập trình viên backend, thích xây dựng API gọn gàng.', totalYearsExperience: 2 });
  const job = await createPublishedJob(employer, { title: 'Backend Developer', description: 'Phát triển API cho hệ thống tuyển dụng', requirements: 'Thành thạo Node.js' });
  return { employer, candidate, job };
}

const topup = (userId, points, key = `t:${Math.random()}`) => applyEntry({ userId, type: 'topup', points, key, refType: 'admin', refId: 'test' });
const ledgerRows = (userId, extra = {}) => WalletTransaction.find({ userId, ...extra }).sort({ createdAt: 1, _id: 1 }).lean();
// createdAt là bất biến với Mongoose (timestamps), nên đổi thẳng ở collection để giả lập giữ chỗ đã cũ
const ageHold = (hold) => WalletHold.collection.updateOne({ _id: hold._id }, { $set: { createdAt: new Date(Date.now() - 3600 * 1000) } });
const sumLedger = async (userId) => (await ledgerRows(userId)).reduce((n, r) => n + r.points, 0);

describe('bảng giá và quyền truy cập', () => {
  it('GET /wallet/pricing công khai, đủ gói, giá, cảnh báo thử nghiệm và chính sách', async () => {
    const res = await request(app).get(`${API}/wallet/pricing`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.vndPerPoint).toBe(env.WALLET_VND_PER_POINT);
    expect(d.packages.length).toBeGreaterThanOrEqual(3);
    for (const p of d.packages) expect(p).toMatchObject({ amountVnd: p.points * d.vndPerPoint, totalPoints: p.points + p.bonusPoints });
    expect(d.prices).toEqual({ cv_review: 2, cover_letter: 2, interview_set: 3, interview_answer: 1 });
    expect(d.sandbox).toBe(true);
    expect(d.sandboxNotice).toBe('Môi trường thử nghiệm, không thu tiền thật');
    expect(d.policy).toEqual({ expires: false, refundable: false, transferable: false });
  });

  it('bảng giá đọc từ cấu hình (gói tùy chỉnh bằng WALLET_PACKAGES)', async () => {
    const old = env.WALLET_PACKAGES;
    env.WALLET_PACKAGES = JSON.stringify([{ id: 'x10', points: 10, bonusPoints: 1 }]);
    try {
      const d = (await request(app).get(`${API}/wallet/pricing`)).body.data;
      expect(d.packages).toEqual([{ id: 'x10', points: 10, bonusPoints: 1, totalPoints: 11, amountVnd: 10 * env.WALLET_VND_PER_POINT }]);
    } finally {
      env.WALLET_PACKAGES = old;
    }
  });

  it('ví chỉ của ứng viên đã đăng nhập; ví mới có 0 điểm', async () => {
    const candidate = await registerUser('candidate');
    const employer = await registerUser('employer');
    expect((await request(app).get(`${API}/wallet`)).status).toBe(401);
    expect((await wallet(employer)).status).toBe(403);
    const res = await wallet(candidate);
    expect(res.status).toBe(200);
    expect(res.body.data.balance).toBe(0);
  });
});

describe('sổ cái và số dư', () => {
  it('mỗi biến động có một dòng sổ cái, số dư khớp tổng sổ cái, balanceAfter đúng', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    await applyEntry({ userId: c.id, type: 'spend', points: -3, key: 's1', refType: 'hold', refId: 'h', tool: 'cv_review' });
    const rows = await ledgerRows(c.id);
    expect(rows.map((r) => [r.type, r.points, r.balanceAfter])).toEqual([['topup', 10, 10], ['spend', -3, 7]]);
    expect(await getBalance(c.id)).toBe(7);
    expect(await sumLedger(c.id)).toBe(7);
  });

  it('khóa chống lặp: cùng khóa chỉ ghi một lần, kể cả khi gọi song song', async () => {
    const c = await registerUser('candidate');
    const results = await Promise.all(Array.from({ length: 6 }, () => applyEntry({ userId: c.id, type: 'topup', points: 5, key: 'same-key' })));
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await getBalance(c.id)).toBe(5);
    expect(await WalletTransaction.countDocuments({ userId: c.id })).toBe(1);
  });

  it('không bao giờ âm: trừ quá số dư bị từ chối và không để lại dòng sổ cái', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 3);
    await expect(applyEntry({ userId: c.id, type: 'spend', points: -4, key: 'big' })).rejects.toMatchObject({ name: 'InsufficientBalance', required: 4, balance: 3 });
    expect(await getBalance(c.id)).toBe(3);
    expect(await WalletTransaction.countDocuments({ userId: c.id })).toBe(1);
  });

  it('nhiều yêu cầu trừ song song không làm số dư âm', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    const results = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => applyEntry({ userId: c.id, type: 'spend', points: -3, key: `p${i}` })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3); // 10 / 3
    expect(await getBalance(c.id)).toBe(1);
    expect(await sumLedger(c.id)).toBe(1);
    expect((await Wallet.findOne({ userId: c.id })).balance).toBeGreaterThanOrEqual(0);
  });

  it('sổ cái chỉ thêm: mọi lệnh sửa bị chặn', async () => {
    const c = await registerUser('candidate');
    const { entry } = await topup(c.id, 5);
    await expect(WalletTransaction.updateOne({ _id: entry._id }, { points: 999 })).rejects.toThrow(/chỉ được thêm/);
    await expect(WalletTransaction.findOneAndUpdate({ _id: entry._id }, { points: 999 })).rejects.toThrow();
    const doc = await WalletTransaction.findById(entry._id);
    doc.points = 99;
    await expect(doc.save()).rejects.toThrow();
    expect((await WalletTransaction.findById(entry._id)).points).toBe(5);
  });

  it('verifyWallets: khớp thì ok; lệch, âm hoặc sổ cái mồ côi thì báo', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    await topup(a.id, 10);
    await topup(b.id, 4);
    expect(await verifyWallets()).toMatchObject({ ok: true, wallets: 2, ledgerRows: 2, problems: [] });

    await Wallet.updateOne({ userId: a.id }, { $inc: { balance: 1 } });
    await Wallet.deleteOne({ userId: b.id });
    const r = await verifyWallets();
    expect(r.ok).toBe(false);
    expect(r.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: a.id, problem: 'balance_mismatch', balance: 11, ledger: 10 }),
        expect.objectContaining({ userId: b.id, problem: 'ledger_without_wallet' }),
      ]),
    );
  });
});

describe('tiêu điểm cho công cụ AI', () => {
  it('lượt miễn phí dùng trước, hết thì trừ điểm; có dòng sổ cái và billing', async () => {
    const { candidate, job } = await setup();
    env.AI_TOOLS_DAILY_LIMIT = 1;
    await topup(candidate.id, 10);
    spyLlm();

    const first = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(first.status).toBe(200);
    expect(first.body.data.billing).toEqual({ source: 'free', points: 0, balance: 10 });

    const second = await post(candidate, 'cover-letters', { jobId: job.id });
    expect(second.status).toBe(200);
    expect(second.body.data.billing).toEqual({ source: 'points', points: 2, balance: 8 });
    const spend = await ledgerRows(candidate.id, { type: 'spend' });
    expect(spend).toHaveLength(1);
    expect(spend[0]).toMatchObject({ points: -2, balanceAfter: 8, tool: 'cover_letter', refType: 'hold' });
    expect(await WalletHold.find({ userId: candidate.id }).lean()).toMatchObject([{ source: 'free', status: 'committed' }, { source: 'points', status: 'committed', points: 2 }]);
    expect(await sumLedger(candidate.id)).toBe(8);
  });

  it('không đủ điểm: INSUFFICIENT_POINTS 402 kèm điểm cần và số dư, không gọi LLM, không để lại giữ chỗ', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 1);
    const calls = spyLlm();
    const res = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(res.status).toBe(402);
    expect(res.body.error.code).toBe('INSUFFICIENT_POINTS');
    expect(res.body.error.details).toEqual([{ field: 'required', message: '2' }, { field: 'balance', message: '1' }]);
    expect(res.body.error.message).toContain('nạp thêm điểm');
    expect(calls).toHaveLength(0);
    expect(await WalletHold.countDocuments({})).toBe(0);
    expect(await getBalance(candidate.id)).toBe(1);
  });

  it('giá lấy từ cấu hình', async () => {
    const { candidate, job } = await setup();
    env.WALLET_PRICE_CV_REVIEW = 5;
    await topup(candidate.id, 9);
    spyLlm();
    const res = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(res.body.data.billing).toMatchObject({ source: 'points', points: 5, balance: 4 });
  });

  it('LLM lỗi: hoàn đủ điểm, kết quả là bản mẫu, sổ cái có spend và refund', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 10);
    spyLlm({
      handlers: {
        CvReview: () => {
          throw new ApiError('AI_UNAVAILABLE', 'quá tải', [{ field: 'reason', message: 'overloaded' }]);
        },
      },
    });
    const res = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ aiGenerated: false, aiFailureReason: 'overloaded' });
    expect(res.body.data.billing).toMatchObject({ points: 0, balance: 10 });
    expect((await ledgerRows(candidate.id)).map((r) => [r.type, r.points])).toEqual([['topup', 10], ['spend', -2], ['refund', 2]]);
    expect(await getBalance(candidate.id)).toBe(10);
    expect((await WalletHold.findOne({ userId: candidate.id })).status).toBe('released');
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('hết ngân sách AI (cầu dao) hoặc AI bị tắt: bản mẫu và hoàn đủ điểm', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 10);
    spyLlm();
    env.AI_GLOBAL_DAILY_LIMIT = 0;
    const res = await post(candidate, 'cover-letters', { jobId: job.id });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ aiGenerated: false, aiFailureReason: 'budget' });
    expect(res.body.data.billing.points).toBe(0);
    expect(await getBalance(candidate.id)).toBe(10);
  });

  it('LLM trả dữ liệu bị loại (invalid_output) thì là bản mẫu và cũng hoàn điểm dù đã gọi LLM', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 10);
    const calls = spyLlm({ handlers: { CvReview: () => ({ suggestions: 'không hợp lệ' }) } });
    const res = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(res.status).toBe(200);
    expect(res.body.data.aiGenerated).toBe(false);
    expect(calls).toHaveLength(1);
    expect(res.body.data.billing).toMatchObject({ points: 0, balance: 10 });
    expect(await getBalance(candidate.id)).toBe(10);
    // bản mẫu không bao giờ được dùng lại: lần sau vẫn là một lượt mới, và vẫn hoàn
    const again = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(again.body.data.cached).toBe(false);
    expect(await getBalance(candidate.id)).toBe(10);
  });

  it('dùng lại kết quả đã lưu (cùng băm) không tốn điểm, không gọi LLM, không thêm sổ cái', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 10);
    const calls = spyLlm();
    await post(candidate, 'cover-letters', { jobId: job.id }); // -2
    const rows = (await ledgerRows(candidate.id)).length;
    const again = await post(candidate, 'cover-letters', { jobId: job.id });
    expect(again.status).toBe(200);
    expect(again.body.data.cached).toBe(true);
    expect(again.body.data.billing).toEqual({ source: 'cache', points: 0, balance: 8 });
    expect(calls).toHaveLength(1);
    expect((await ledgerRows(candidate.id)).length).toBe(rows);
    // cache vẫn dùng được khi đã hết điểm
    await applyEntry({ userId: candidate.id, type: 'adjust', points: -8, key: 'drain', reason: 'test' });
    expect((await post(candidate, 'cover-letters', { jobId: job.id })).status).toBe(200);
  });

  it('bấm đúp: hai yêu cầu giống hệt cùng lúc chỉ trừ một lần, yêu cầu sau nhận CONFLICT', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 10);
    const calls = spyLlm({ delayMs: 150 });
    const [a, b] = await Promise.all([post(candidate, 'cv-reviews', { jobId: job.id }), post(candidate, 'cv-reviews', { jobId: job.id })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([a, b].find((r) => r.status === 409).body.error.code).toBe('CONFLICT');
    expect(calls).toHaveLength(1);
    expect(await getBalance(candidate.id)).toBe(8);
    expect(await ledgerRows(candidate.id, { type: 'spend' })).toHaveLength(1);
    expect(await WalletHold.countDocuments({ status: 'held' })).toBe(0);
  });

  it('nhiều yêu cầu khác nhau song song không làm số dư âm', async () => {
    const { employer, candidate } = await setup();
    const jobs = await Promise.all(Array.from({ length: 8 }, (_, i) => createPublishedJob(employer, { title: `Backend Developer ${i}` })));
    await topup(candidate.id, 5); // đủ cho 2 lượt giá 2 điểm
    spyLlm({ delayMs: 20 });
    const results = await Promise.all(jobs.map((j) => post(candidate, 'cv-reviews', { jobId: j.id })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(2);
    expect(results.filter((r) => r.status === 402)).toHaveLength(6);
    expect(await getBalance(candidate.id)).toBe(1);
    expect(await sumLedger(candidate.id)).toBe(1);
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('luyện phỏng vấn tính điểm theo từng câu trả lời; cùng câu trả lời dùng lại không tốn điểm', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 10);
    const set = await post(candidate, 'interview-sets', { jobId: job.id });
    expect(set.status).toBe(200);
    expect(set.body.data.billing).toMatchObject({ source: 'points', points: 3, balance: 7 });
    const body = { questionId: 'q1', answer: 'Một câu trả lời đủ dài để hợp lệ nhé, mô tả kinh nghiệm làm API.' };
    const ans = await post(candidate, `interview-sets/${set.body.data.id}/answers`, body);
    expect(ans.status).toBe(201);
    expect(ans.body.data.billing).toMatchObject({ source: 'points', points: 1, balance: 6 });
    const dup = await post(candidate, `interview-sets/${set.body.data.id}/answers`, body);
    expect(dup.status).toBe(200);
    expect(dup.body.data.billing).toEqual({ source: 'cache', points: 0, balance: 6 });
  });

  it('GET /ai/usage có số dư và giá điểm', async () => {
    const { candidate } = await setup();
    await topup(candidate.id, 7);
    const res = await request(app).get(`${API}/ai/usage`).set(candidate.auth);
    expect(res.body.data).toMatchObject({ balance: 7, prices: { cv_review: 2, cover_letter: 2, interview_set: 3, interview_answer: 1 } });
  });

  it('WALLET_ENABLED=false: hết lượt miễn phí thì RATE_LIMITED daily_limit như cũ, không đụng ví', async () => {
    const { candidate, job } = await setup();
    env.WALLET_ENABLED = false;
    await topup(candidate.id, 10);
    spyLlm();
    const res = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(res.status).toBe(429);
    expect(res.body.error.details).toEqual([{ field: 'reason', message: 'daily_limit' }]);
    expect(await getBalance(candidate.id)).toBe(10);
  });

  it('lượt miễn phí vẫn dùng được khi ví trống, và không chạm ví', async () => {
    const { candidate, job } = await setup();
    env.AI_TOOLS_DAILY_LIMIT = 3;
    spyLlm();
    const res = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(res.status).toBe(200);
    expect(res.body.data.billing.source).toBe('free');
    expect(await Wallet.countDocuments({})).toBe(0);
    expect((await AiUsage.findOne({ userId: candidate.id })).count).toBe(1);
  });
});

describe('giữ chỗ bỏ dở', () => {
  it('giữ chỗ quá hạn được hoàn khi mở ví, một lần duy nhất', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    const hold = await WalletHold.create({ userId: c.id, tool: 'cv_review', source: 'points', points: 2, lockKey: 'k1' });
    await applyEntry({ userId: c.id, type: 'spend', points: -2, key: `spend:${hold._id}`, refType: 'hold', refId: String(hold._id), tool: 'cv_review' });
    expect(await getBalance(c.id)).toBe(8);

    // chưa quá hạn: giữ nguyên
    expect((await wallet(c)).body.data.balance).toBe(8);
    await ageHold(hold);
    expect((await wallet(c)).body.data.balance).toBe(10);
    expect((await wallet(c)).body.data.balance).toBe(10);
    expect(await ledgerRows(c.id, { type: 'refund' })).toHaveLength(1);
    expect((await WalletHold.findById(hold._id)).status).toBe('released');
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('hoàn chạy lại không cộng hai lần, và giữ chỗ chưa trừ điểm không hoàn gì', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    const noSpend = await WalletHold.create({ userId: c.id, tool: 'cv_review', source: 'points', points: 2, lockKey: 'k2' });
    await abortHold(noSpend);
    expect(await getBalance(c.id)).toBe(10); // tiến trình chết trước khi trừ: không có gì để hoàn

    const hold = await WalletHold.create({ userId: c.id, tool: 'cv_review', source: 'points', points: 2, lockKey: 'k3' });
    await applyEntry({ userId: c.id, type: 'spend', points: -2, key: `spend:${hold._id}` });
    await Promise.all([abortHold(hold), abortHold(hold), abortHold(hold)]);
    expect(await getBalance(c.id)).toBe(10);
  });

  it('runCleanup hoàn giữ chỗ bỏ dở và báo số lượng', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    const hold = await WalletHold.create({ userId: c.id, tool: 'cover_letter', source: 'points', points: 2, lockKey: 'k4' });
    await applyEntry({ userId: c.id, type: 'spend', points: -2, key: `spend:${hold._id}`, tool: 'cover_letter' });
    await ageHold(hold);
    const removed = await runCleanup();
    expect(removed.walletHoldsReleased).toBe(1);
    expect(await getBalance(c.id)).toBe(10);
    expect(await releaseStaleHolds()).toBe(0);
  });

  it('yêu cầu giống hệt nhận lại được sau khi giữ chỗ cũ đã bỏ dở', async () => {
    const { candidate, job } = await setup();
    await topup(candidate.id, 10);
    spyLlm();
    // dựng giữ chỗ bỏ dở với đúng khóa của yêu cầu sắp gửi
    const { lockKeyOf } = await import('../src/modules/wallet/gate.js');
    const { AiToolResult } = await import('../src/models/index.js');
    const probe = await post(candidate, 'cv-reviews', { jobId: job.id });
    const hash = (await AiToolResult.findOne({ userId: candidate.id, kind: 'cv_review' })).inputHash;
    await AiToolResult.deleteMany({});
    await WalletHold.create({ userId: candidate.id, tool: 'cv_review', lockKey: lockKeyOf(candidate.id, 'cv_review', hash), createdAt: new Date(Date.now() - 3600 * 1000) });
    expect(probe.status).toBe(200);
    const res = await post(candidate, 'cv-reviews', { jobId: job.id });
    expect(res.status).toBe(200);
  });
});

describe('lịch sử giao dịch và quyền riêng tư của ví', () => {
  it('chỉ thấy giao dịch của mình, phân trang, lọc theo loại, không lộ khóa chống lặp', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    for (let i = 0; i < 5; i++) await topup(a.id, 1 + i);
    await applyEntry({ userId: a.id, type: 'bonus', points: 2, key: 'b1' });
    await topup(b.id, 99);
    const res = await wallet(a, '/transactions?limit=4');
    expect(res.body.meta).toMatchObject({ page: 1, limit: 4, total: 6, totalPages: 2 });
    expect(res.body.data).toHaveLength(4);
    expect(res.body.data[0]).toMatchObject({ type: 'bonus', points: 2 });
    for (const t of res.body.data) {
      expect(t).not.toHaveProperty('idempotencyKey');
      expect(t).not.toHaveProperty('userId');
      expect(t).not.toHaveProperty('actorId');
    }
    expect((await wallet(a, '/transactions?type=bonus')).body.data).toHaveLength(1);
    expect((await wallet(a, '/transactions?type=xxx')).status).toBe(400);
    expect((await wallet(b, '/transactions')).body.data.map((t) => t.points)).toEqual([99]);
  });
});

describe('admin: điều chỉnh điểm và danh sách', () => {
  it('chỉ admin; bắt buộc lý do; ghi người thực hiện; thông báo cho người dùng', async () => {
    const admin = await registerAdmin();
    const c = await registerUser('candidate');
    const url = `${API}/admin/wallet/adjust`;
    expect((await request(app).post(url).set(c.auth).send({ userId: c.id, points: 5, reason: 'abc' })).status).toBe(403);
    expect((await request(app).post(url).set(admin.auth).send({ userId: c.id, points: 5 })).status).toBe(400);
    expect((await request(app).post(url).set(admin.auth).send({ userId: c.id, points: 5, reason: '  ' })).status).toBe(400);
    expect((await request(app).post(url).set(admin.auth).send({ userId: c.id, points: 0, reason: 'không đổi' })).status).toBe(400);
    expect((await request(app).post(url).set(admin.auth).send({ userId: c.id, points: 1.5, reason: 'lẻ' })).status).toBe(400);
    expect(await Wallet.countDocuments({})).toBe(0);

    const ok = await request(app).post(url).set(admin.auth).send({ userId: c.id, points: 12, reason: 'Bù lỗi hệ thống ngày 20/10' });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ type: 'adjust', points: 12, balanceAfter: 12, reason: 'Bù lỗi hệ thống ngày 20/10' });
    const row = await WalletTransaction.findOne({ userId: c.id });
    expect(String(row.actorId)).toBe(admin.id);
    expect(row.refType).toBe('admin');
    expect(await Notification.countDocuments({ userId: c.id, type: 'system' })).toBe(1);

    const minus = await request(app).post(url).set(admin.auth).send({ userId: c.id, points: -5, reason: 'Thu hồi điểm thưởng nhầm' });
    expect(minus.body.data).toMatchObject({ points: -5, balanceAfter: 7 });
    const tooMuch = await request(app).post(url).set(admin.auth).send({ userId: c.id, points: -100, reason: 'Quá số dư' });
    expect(tooMuch.status).toBe(400);
    expect(await getBalance(c.id)).toBe(7);
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('chỉ điều chỉnh được ví của ứng viên còn tồn tại', async () => {
    const admin = await registerAdmin();
    const employer = await registerUser('employer');
    const url = `${API}/admin/wallet/adjust`;
    expect((await request(app).post(url).set(admin.auth).send({ userId: employer.id, points: 5, reason: 'thử' })).status).toBe(404);
    expect((await request(app).post(url).set(admin.auth).send({ userId: '64b000000000000000000000', points: 5, reason: 'thử' })).status).toBe(404);
  });

  it('danh sách giao dịch lọc theo người dùng, loại, ngày; có người dùng và người thực hiện', async () => {
    const admin = await registerAdmin();
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    await topup(a.id, 5);
    await topup(b.id, 7);
    await request(app).post(`${API}/admin/wallet/adjust`).set(admin.auth).send({ userId: a.id, points: 3, reason: 'Thưởng thử nghiệm' });
    const get = (q) => request(app).get(`${API}/admin/wallet/transactions?${q}`).set(admin.auth);

    expect((await get('')).body.meta.total).toBe(3);
    const byUser = await get(`userId=${a.id}`);
    expect(byUser.body.data).toHaveLength(2);
    expect(byUser.body.data.every((t) => t.user.email === 'candidate1@test.com')).toBe(true);
    const adj = (await get('type=adjust')).body.data;
    expect(adj).toHaveLength(1);
    expect(adj[0].actor).toMatchObject({ id: admin.id, fullName: 'Admin' });
    expect((await get('q=candidate2')).body.data).toHaveLength(1);
    const today = new Date().toISOString().slice(0, 10);
    expect((await get(`from=${today}&to=${today}`)).body.data).toHaveLength(3);
    expect((await get('from=2000-01-01&to=2000-01-02')).body.data).toHaveLength(0);
    expect((await get('from=abc')).status).toBe(400);
    expect((await request(app).get(`${API}/admin/wallet/transactions`).set(a.auth)).status).toBe(403);
    expect((await request(app).get(`${API}/admin/wallet/users/${a.id}`).set(admin.auth)).body.data).toMatchObject({ balance: 8, user: { email: 'candidate1@test.com', deleted: false } });
  });
});

describe('báo cáo doanh thu', () => {
  it('tổng hợp tiền nạp, điểm bán, điểm tiêu theo công cụ (đã trừ hoàn) và chi phí AI ước tính', async () => {
    const admin = await registerAdmin();
    const { candidate, job } = await setup();
    const { WalletOrder } = await import('../src/models/index.js');
    const orderId = '64b0000000000000000000a1';
    await WalletOrder.create({ _id: orderId, userId: candidate.id, packageId: 'p50', amountVnd: 50000, points: 50, bonusPoints: 5, status: 'success', provider: 'mock', txnRef: orderId, expiresAt: new Date(Date.now() + 1000), paidAt: new Date() });
    await WalletOrder.create({ userId: candidate.id, packageId: 'p20', amountVnd: 20000, points: 20, bonusPoints: 0, status: 'failed', provider: 'mock', txnRef: 'x2', expiresAt: new Date(), paidAt: new Date() });
    await topup(candidate.id, 55);
    spyLlm();
    await post(candidate, 'cv-reviews', { jobId: job.id }); // spend 2
    await post(candidate, 'cover-letters', { jobId: job.id }); // spend 2
    env.AI_GLOBAL_DAILY_LIMIT = 0;
    await post(candidate, 'cover-letters', { jobId: job.id, refresh: true }); // spend 2 rồi hoàn
    env.AI_GLOBAL_DAILY_LIMIT = 500;
    await AiDailyStat.deleteMany({});
    await AiDailyStat.create({ day: new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10), calls: 9, byTool: { cv_review: { calls: 3 }, cover_letter: { calls: 2 }, embedding: { calls: 4 } }, expiresAt: new Date(Date.now() + DAY) });

    const res = await request(app).get(`${API}/admin/wallet/report?granularity=day`).set(admin.auth);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.rows).toHaveLength(30);
    const t = d.totals;
    expect(t).toMatchObject({ topupVnd: 50000, orders: 1, pointsSold: 50, bonusPoints: 5, pointsSpent: 4, aiCalls: 5 });
    expect(t.pointsSpentByTool).toEqual({ cv_review: 2, cover_letter: 2 });
    expect(t.estimatedAiCostVnd).toBe(5 * env.WALLET_AI_COST_VND);
    expect(t.recognizedRevenueVnd).toBe(4 * env.WALLET_VND_PER_POINT);
    const month = (await request(app).get(`${API}/admin/wallet/report?granularity=month`).set(admin.auth)).body.data;
    expect(month.rows).toHaveLength(6);
    expect(month.totals).toMatchObject({ topupVnd: 50000, pointsSpent: 4 });
    expect((await request(app).get(`${API}/admin/wallet/report?from=2020-01-01&to=2026-01-01`).set(admin.auth)).status).toBe(400);
    expect((await request(app).get(`${API}/admin/wallet/report`).set(candidate.auth)).status).toBe(403);
  });
});

const DAY = 24 * 60 * 60 * 1000;

describe('xuất dữ liệu và xóa tài khoản', () => {
  it('tệp xuất có lịch sử ví, không có khóa chống lặp', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    const res = await request(app).post(`${API}/auth/account/export`).set(c.auth).send({ password: 'Password123' });
    expect(res.status).toBe(200);
    const data = JSON.parse(res.text);
    expect(data.wallet.balance).toBe(10);
    expect(data.wallet.transactions).toHaveLength(1);
    expect(data.wallet.transactions[0]).toMatchObject({ type: 'topup', points: 10 });
    expect(res.text).not.toContain('idempotencyKey');
  });

  it('xóa tài khoản: số dư còn lại bị xóa bằng một dòng sổ cái, sổ cái và đơn được giữ, wallet:verify vẫn khớp', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 25);
    const res = await request(app).post(`${API}/auth/account/delete`).set(c.auth).send({ confirmEmail: c.email, password: 'Password123' });
    expect(res.status).toBe(200);
    expect(await getBalance(c.id)).toBe(0);
    const rows = await ledgerRows(c.id);
    expect(rows.map((r) => [r.type, r.points, r.reason ?? null])).toEqual([['topup', 25, null], ['adjust', -25, 'account_deleted']]);
    expect((await verifyWallets()).ok).toBe(true);
    expect((await User.findById(c.id)).deletedAt).toBeTruthy();
  });
});
