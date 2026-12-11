import { runInTransaction } from '../../config/db.js';
import { Wallet, WalletHold, WalletTransaction } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';

// Sổ cái và số dư của ví điểm (CONTRACT 7.10). Đây là NƠI DUY NHẤT đổi số dư: mọi biến động đi kèm đúng một dòng sổ cái,
// và hai việc đó luôn nằm trong cùng một transaction MongoDB (v1.26): lỗi giữa chừng thì cả hai cùng không xảy ra.

export class InsufficientBalance extends Error {
  constructor(required, balance) {
    super('Không đủ điểm');
    this.name = 'InsufficientBalance';
    this.required = required;
    this.balance = balance;
  }
}

export const insufficientPointsError = (required, balance) =>
  new ApiError(
    'INSUFFICIENT_POINTS',
    `Bạn đã hết lượt miễn phí hôm nay và cần ${required} điểm cho lượt này, nhưng ví chỉ còn ${balance} điểm. Hãy nạp thêm điểm để tiếp tục.`,
    [
      { field: 'required', message: String(required) },
      { field: 'balance', message: String(balance) },
    ],
  );

export async function getBalance(userId, session) {
  const wallet = await Wallet.findOne({ userId }).session(session ?? null).lean();
  return wallet?.balance ?? 0;
}

/**
 * Tạo ví nếu chưa có (số dư 0). Gọi TRƯỚC khi mở transaction có cộng điểm: transaction chỉ thấy dữ liệu đã có lúc nó bắt đầu,
 * và hai request cùng tạo ví trong transaction sẽ đụng khóa unique làm hủy giao dịch.
 */
export async function ensureWallet(userId) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await Wallet.updateOne({ userId }, { $setOnInsert: { balance: 0 } }, { upsert: true });
      return;
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
}

/** Cộng vào ví đã có (xem ensureWallet) */
async function credit(userId, points, session) {
  const wallet = await Wallet.findOneAndUpdate({ userId }, { $inc: { balance: points } }, { new: true, session });
  if (!wallet) throw new Error('Ví chưa được tạo (gọi ensureWallet trước khi mở transaction)');
  return wallet;
}

/** Trừ nguyên tử: chỉ khi số dư đủ, nên không bao giờ âm dù nhiều yêu cầu chạy song song */
async function debit(userId, points, session) {
  const wallet = await Wallet.findOneAndUpdate(
    { userId, balance: { $gte: points } },
    { $inc: { balance: -points } },
    { new: true, session },
  );
  if (!wallet) throw new InsufficientBalance(points, await getBalance(userId, session));
  return wallet;
}

/**
 * Ghi một biến động. `points` có dấu. Trả { entry, created }: `created=false` nghĩa là khóa chống lặp đã được dùng
 * (không đổi gì). Trừ quá số dư ném InsufficientBalance.
 * Không truyền `session`: tự mở một transaction. Có `session`: chạy trong transaction của bên gọi (bên gọi phải gọi
 * `ensureWallet` trước nếu có thể là lần cộng đầu tiên), để nhiều biến động và việc đổi trạng thái cùng thành bại.
 */
export async function applyEntry({ userId, type, points, key, refType, refId, tool, reason, actorId }, { session } = {}) {
  if (!Number.isInteger(points) || points === 0) throw new Error('Số điểm phải là số nguyên khác 0');

  const run = async (s) => {
    const existing = await WalletTransaction.findOne({ idempotencyKey: key }).session(s);
    if (existing) return { entry: existing, created: false };
    const wallet = points < 0 ? await debit(userId, -points, s) : await credit(userId, points, s);
    const [entry] = await WalletTransaction.create(
      [{ userId, type, points, balanceAfter: wallet.balance, refType, refId, tool, reason, actorId, idempotencyKey: key }],
      { session: s },
    );
    return { entry, created: true };
  };
  if (session) return run(session);

  if (points > 0) await ensureWallet(userId);
  try {
    return await runInTransaction(run);
  } catch (err) {
    if (err?.code === 11000) {
      const dup = await WalletTransaction.findOne({ idempotencyKey: key });
      if (dup) return { entry: dup, created: false }; // hai yêu cầu cùng khóa: yêu cầu kia đã ghi
    }
    throw err;
  }
}

export const transactionDto = (t) => ({
  id: String(t._id),
  type: t.type,
  points: t.points,
  balanceAfter: t.balanceAfter,
  tool: t.tool ?? null,
  reason: t.reason ?? null,
  refType: t.refType ?? null,
  refId: t.refId ?? null,
  createdAt: t.createdAt,
});

/**
 * Đối chiếu số dư với tổng sổ cái (npm run wallet:verify). Không sửa gì, chỉ báo.
 * Lớp kiểm tra bổ sung ngoài transaction: phát hiện lệch do sửa tay hoặc khôi phục sao lưu.
 * Trả { ok, wallets, ledgerRows, problems: [{ userId, problem, ... }] }
 */
export async function verifyWallets() {
  const sums = await WalletTransaction.aggregate([
    { $group: { _id: '$userId', sum: { $sum: '$points' }, rows: { $sum: 1 }, min: { $min: '$balanceAfter' } } },
  ]);
  const wallets = await Wallet.find({}).lean();
  const sumBy = new Map(sums.map((s) => [String(s._id), s]));
  const problems = [];

  for (const w of wallets) {
    const s = sumBy.get(String(w.userId));
    const ledger = s?.sum ?? 0;
    if (w.balance < 0) problems.push({ userId: String(w.userId), problem: 'balance_negative', balance: w.balance });
    if (w.balance !== ledger) problems.push({ userId: String(w.userId), problem: 'balance_mismatch', balance: w.balance, ledger });
    sumBy.delete(String(w.userId));
  }
  for (const [userId, s] of sumBy) problems.push({ userId, problem: 'ledger_without_wallet', ledger: s.sum });

  // Giữ chỗ bằng điểm đã hoàn / chốt phải khớp sổ cái
  const released = await WalletHold.find({ source: 'points', points: { $gt: 0 }, status: 'released' }).select('userId').lean();
  for (const h of released) {
    const refunded = await WalletTransaction.exists({ idempotencyKey: `refund:${h._id}` });
    if (!refunded) problems.push({ userId: String(h.userId), problem: 'released_hold_without_refund', holdId: String(h._id) });
  }
  return { ok: problems.length === 0, wallets: wallets.length, ledgerRows: sums.reduce((n, s) => n + s.rows, 0), problems };
}
