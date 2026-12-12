import crypto from 'node:crypto';
import { runInTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { BankTransaction } from '../../models/bankTransaction.js';
import { WalletOrder } from '../../models/index.js';
import { findBankAdapter, findOrderCodes, simulationEnabled } from '../../providers/payment/bank.js';
import { ApiError } from '../../utils/ApiError.js';
import { ensureWallet } from './ledger.js';
import { creditOrder, notifyTopup, orderDto } from './orders.js';

// Đối soát tiền vào (docs/THANH_TOAN.md). `reconcile` là đường DUY NHẤT cộng điểm cho đơn chuyển khoản,
// dùng chung cho webhook thật và giả lập.
// Quy tắc số tiền: đủ hoặc thừa thì cộng đúng số điểm của gói (phần thừa ghi lại để hoàn tay); thiếu thì không cộng,
// đơn vẫn chờ; không cộng dồn nhiều lần chuyển.

const log = (text) => {
  if (!env.isTest) console.warn(`[bank] ${text}`); // không kèm khóa hay nội dung chuyển khoản
};

/** Lý do không cộng điểm, hoặc null nếu giao dịch hợp lệ cho đơn này */
function rejectReason(txn, order) {
  if (txn.direction !== 'in') return 'not_incoming';
  if (txn.accountNumber && env.BANK_ACCOUNT_NUMBER && txn.accountNumber !== env.BANK_ACCOUNT_NUMBER) return 'wrong_account';
  if (!order) return 'no_order';
  if (order.status === 'expired' || (order.status === 'pending' && order.expiresAt <= new Date())) return 'order_expired';
  if (order.status !== 'pending') return 'order_closed';
  if (txn.amount < order.amountVnd) return 'amount_short';
  return null;
}

/**
 * Mã tìm được trong nội dung (nguồn chính) rồi trong trường `code` của nhà cung cấp (nguồn phụ) chỉ được nhận nếu
 * khớp một đơn chuyển khoản có thật. Nhiều mã khớp: chọn đơn đang chờ và chưa hết hạn; không có thì lấy mã xuất hiện trước
 * (để vẫn ghi đúng lý do từ chối).
 */
async function findOrderFor(txn) {
  const codes = [...new Set([...findOrderCodes(txn.content), ...findOrderCodes(txn.code)])];
  if (!codes.length) return null;
  const orders = await WalletOrder.find({ txnRef: { $in: codes }, provider: 'bank' });
  if (!orders.length) return null;
  const rank = (o) => codes.indexOf(o.txnRef);
  const live = (o) => o.status === 'pending' && o.expiresAt > new Date();
  return orders.sort((a, b) => Number(live(b)) - Number(live(a)) || rank(a) - rank(b))[0];
}

/** Trả một giá trị `outcome` của BankTransaction, hoặc 'duplicate' nếu giao dịch đã xử lý */
export async function reconcile(provider, txn) {
  const key = { provider, providerTxnId: txn.providerTxnId };
  if (await BankTransaction.exists(key)) return 'duplicate';

  const order = await findOrderFor(txn);
  const record = {
    ...key,
    amount: txn.amount,
    content: txn.content,
    direction: txn.direction,
    paidAt: txn.paidAt,
    orderId: order?._id,
  };

  const reason = rejectReason(txn, order);
  try {
    if (reason) {
      // Đánh dấu hết hạn trước khi ghi nhật ký: nếu lỗi giữa chừng thì lần gửi lại vẫn làm nốt (giao dịch chưa bị coi là trùng)
      if (reason === 'order_expired') await WalletOrder.updateOne({ _id: order._id, status: 'pending' }, { $set: { status: 'expired' } });
      await BankTransaction.create({ ...record, outcome: reason });
      log(`giao dịch ${txn.providerTxnId} không được cộng: ${reason}${order ? `, đơn ${order.id}` : ''}`);
      return reason;
    }

    await ensureWallet(order.userId);
    // Ghi giao dịch, chốt đơn và cộng điểm trong MỘT transaction: cùng thành công hoặc cùng không
    const outcome = await runInTransaction(async (session) => {
      const won = await WalletOrder.findOneAndUpdate(
        { _id: order._id, status: 'pending', expiresAt: { $gt: new Date() } },
        { $set: { status: 'success', paidAt: new Date(), gatewayTxnId: `${provider}:${txn.providerTxnId}` } },
        { session },
      );
      const result = won ? 'credited' : 'order_closed';
      const excessVnd = won && txn.amount > order.amountVnd ? txn.amount - order.amountVnd : undefined;
      await BankTransaction.create([{ ...record, outcome: result, excessVnd }], { session });
      if (won) await creditOrder(order, session);
      return result;
    });
    if (outcome === 'credited') await notifyTopup(order);
    else log(`giao dịch ${txn.providerTxnId} không được cộng: đơn ${order.id} vừa được xử lý`);
    return outcome;
  } catch (err) {
    if (err?.code === 11000 && (await BankTransaction.exists(key))) return 'duplicate'; // lần gọi song song đã ghi
    throw err; // lỗi tạm thời: trả 500 để nhà cung cấp gọi lại
  }
}

/** POST /wallet/bank/webhook. Đã xác thực thì luôn báo "đã nhận", kết quả đối soát không lộ ra ngoài. */
export async function handleWebhook(headers, body) {
  const adapter = findBankAdapter(env.BANK_WEBHOOK_PROVIDER);
  if (!adapter || !adapter.authenticate(headers)) {
    log('webhook bị từ chối: xác thực không hợp lệ');
    return { status: 401, body: { success: false } };
  }
  const txn = adapter.normalize(body);
  if (txn) await reconcile(adapter.name, txn);
  else log('webhook bỏ qua: dữ liệu không đúng định dạng'); // gọi lại cũng không khá hơn
  return adapter.ack;
}

/** POST /wallet/bank/simulate/:id: "ngân hàng báo đã nhận đủ tiền" cho đơn của mình (admin: mọi đơn) */
export async function simulatePayment(user, orderId) {
  if (!simulationEnabled()) throw new ApiError('NOT_FOUND', 'Không tìm thấy đường dẫn');
  const order = await WalletOrder.findOne({ _id: orderId, provider: 'bank', ...(user.role !== 'admin' && { userId: user.id }) });
  if (!order) throw new ApiError('NOT_FOUND', 'Không tìm thấy đơn nạp');
  const outcome = await reconcile('simulate', {
    providerTxnId: `SIM-${crypto.randomUUID()}`,
    amount: order.amountVnd,
    content: order.txnRef,
    direction: 'in',
    paidAt: new Date(),
  });
  return { outcome, order: orderDto(await WalletOrder.findById(order._id)) };
}

/** Bổ sung cho GET /wallet/pricing khi dùng cổng chuyển khoản: tiền thật thì không còn là môi trường thử nghiệm */
export function pricingFlags() {
  if (env.PAYMENT_PROVIDER !== 'bank') return { simulate: false };
  const simulate = simulationEnabled();
  return { simulate, sandbox: simulate, ...(!simulate && { sandboxNotice: null }) };
}
