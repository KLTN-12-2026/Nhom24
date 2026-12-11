import { runInTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { getPublicPricing } from '../../config/pricing.js';
import { Wallet, WalletHold, WalletOrder, WalletTransaction } from '../../models/index.js';
import { skipOf } from '../../utils/queryHelpers.js';
import { buildMeta } from '../../utils/response.js';
import { releaseStaleHolds } from './gate.js';
import { applyEntry, getBalance, transactionDto } from './ledger.js';
import { expireOrders, orderDto } from './orders.js';

// Ví điểm của người dùng (CONTRACT 8.16)

export const pricing = () => getPublicPricing(env.PAYMENT_PROVIDER);

/** GET /wallet: hoàn các giữ chỗ bỏ dở và đánh dấu hết hạn các đơn quá hạn của chính mình trước khi trả số dư */
export async function getWallet(user) {
  await Promise.all([releaseStaleHolds({ userId: user.id }), expireOrders({ userId: user.id })]);
  const wallet = await Wallet.findOne({ userId: user.id }).lean();
  return { balance: wallet?.balance ?? 0, updatedAt: wallet?.updatedAt ?? null };
}

export async function listTransactions(user, { page, limit, type }) {
  const filter = { userId: user.id, ...(type && { type }) };
  const [items, total] = await Promise.all([
    WalletTransaction.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipOf({ page, limit })).limit(limit).lean(),
    WalletTransaction.countDocuments(filter),
  ]);
  return { items: items.map(transactionDto), meta: buildMeta({ page, limit, total }) };
}

/** Dữ liệu ví cho tệp xuất dữ liệu cá nhân (CONTRACT 8.15): số dư, giao dịch, đơn nạp; không có khóa chống lặp hay người điều chỉnh */
export async function exportWalletData(userId, max) {
  const [balance, transactions, orders] = await Promise.all([
    getBalance(userId),
    WalletTransaction.find({ userId }).sort({ createdAt: 1 }).limit(max).lean(),
    WalletOrder.find({ userId }).sort({ createdAt: 1 }).lean(),
  ]);
  return { balance, transactions: transactions.map(transactionDto), orders: orders.map(orderDto) };
}

/**
 * Xóa tài khoản (CONTRACT 7.10): số dư còn lại bị xóa bằng một dòng `adjust` để sổ cái vẫn khớp, không hoàn tiền.
 * Đơn nạp và sổ cái giữ lại để đối soát (không có thông tin cá nhân); giữ chỗ bị xóa. Chạy lại an toàn.
 */
export async function closeWallet(userId) {
  await runInTransaction(async (session) => {
    const balance = await getBalance(userId, session);
    if (balance > 0) {
      await applyEntry(
        { userId, type: 'adjust', points: -balance, key: `forfeit:${userId}`, refType: 'account', refId: String(userId), reason: 'account_deleted' },
        { session },
      );
    }
    await WalletHold.deleteMany({ userId }, { session });
  });
}
