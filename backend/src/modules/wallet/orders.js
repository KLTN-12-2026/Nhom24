import mongoose from 'mongoose';
import { WalletOrder } from '../../models/index.js';
import { env } from '../../config/env.js';
import { getPackage } from '../../config/pricing.js';
import { newOrderCode, simulationEnabled, transferInfo } from '../../providers/payment/bank.js';
import { findPaymentProvider, activePaymentProvider } from '../../providers/payment/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { skipOf } from '../../utils/queryHelpers.js';
import { buildMeta } from '../../utils/response.js';
import { createNotification } from '../notifications/service.js';
import { runInTransaction } from '../../config/db.js';
import { applyEntry, ensureWallet } from './ledger.js';

// Đơn nạp điểm và callback của cổng thanh toán (CONTRACT 7.10, 8.16).
// Điểm CHỈ được cộng trong processCallback (callback phía máy chủ đã xác minh chữ ký, mã đơn, số tiền, trạng thái).

const PROBLEM_LOG = (text) => {
  if (!env.isTest) console.warn(`[wallet] ${text}`); // không bao giờ kèm khóa, chữ ký hay chuỗi callback
};

export const orderDto = (o) => ({
  id: String(o._id),
  packageId: o.packageId,
  amountVnd: o.amountVnd,
  points: o.points,
  bonusPoints: o.bonusPoints,
  status: o.status,
  provider: o.provider,
  expiresAt: o.expiresAt,
  createdAt: o.createdAt,
  paidAt: o.paidAt ?? null,
  ...(o.provider === 'bank' && { code: o.txnRef }), // nội dung chuyển khoản
});

/** Đơn chuyển khoản còn chờ thì kèm thông tin để hiện QR */
const withTransfer = (o) => ({
  ...orderDto(o),
  ...(o.provider === 'bank' && o.status === 'pending' && { payment: transferInfo({ amountVnd: o.amountVnd, code: o.txnRef }) }),
});

// Chỉ cổng chuyển khoản không giả lập mới thu tiền thật
const isSandbox = (providerName) => providerName !== 'bank' || simulationEnabled();

/** Đơn chờ quá hạn chuyển expired (một chiều, không bao giờ ngược lại) */
export const expireOrders = ({ userId } = {}) =>
  WalletOrder.updateMany({ status: 'pending', expiresAt: { $lte: new Date() }, ...(userId && { userId }) }, { $set: { status: 'expired' } });

/** Dựng đường dẫn thanh toán từ chính dữ liệu đơn (mã tham chiếu, số tiền, createdAt, expiresAt) + IP của yêu cầu hiện tại */
async function payUrlOf(provider, order, ipAddr) {
  const { payUrl } = await provider.createPayment({
    order: { ...orderDto(order), txnRef: order.txnRef, createdAt: order.createdAt, expiresAt: order.expiresAt },
    ipAddr,
  });
  return payUrl;
}

/** Đơn của chính người dùng, đã đánh dấu hết hạn nếu quá hạn; không thấy thì NOT_FOUND */
async function ownOrder(user, id) {
  await expireOrders({ userId: user.id });
  const order = await WalletOrder.findOne({ _id: id, userId: user.id });
  if (!order) throw new ApiError('NOT_FOUND', 'Không tìm thấy đơn nạp');
  return order;
}

/** POST /wallet/orders/:id/pay: cấp lại đường dẫn thanh toán cho đơn chờ còn hạn (CONTRACT 8.16) */
export async function resumeOrder(user, id, ipAddr) {
  const order = await ownOrder(user, id);
  if (order.status !== 'pending') throw new ApiError('CONFLICT', 'Đơn này không còn chờ thanh toán');
  const provider = findPaymentProvider(order.provider);
  if (!provider || env.PAYMENT_PROVIDER !== order.provider) throw new ApiError('NOT_IMPLEMENTED', 'Cổng thanh toán của đơn này hiện không dùng được');
  provider.assertReady?.();
  return { order: orderDto(order), payUrl: await payUrlOf(provider, order, ipAddr), sandbox: isSandbox(order.provider) };
}

/** POST /wallet/orders/:id/cancel: hủy đơn chờ của mình (chỉ khi còn `pending`) */
export async function cancelOrder(user, id) {
  await ownOrder(user, id);
  const order = await WalletOrder.findOneAndUpdate({ _id: id, userId: user.id, status: 'pending' }, { $set: { status: 'cancelled' } }, { new: true });
  if (!order) throw new ApiError('CONFLICT', 'Đơn này không còn chờ thanh toán');
  return { order: orderDto(order) };
}

export async function createOrder(user, { packageId }, ipAddr) {
  const pkg = getPackage(packageId);
  if (!pkg) throw new ApiError('VALIDATION_ERROR', 'Gói nạp không hợp lệ', [{ field: 'packageId', message: 'Gói nạp không tồn tại' }]);
  const provider = activePaymentProvider();

  await expireOrders({ userId: user.id });
  const pending = await WalletOrder.countDocuments({ userId: user.id, status: 'pending' });
  if (pending >= env.WALLET_MAX_PENDING_ORDERS) {
    throw new ApiError('RATE_LIMITED', `Bạn đang có ${pending} đơn nạp chờ thanh toán. Hãy hoàn tất hoặc đợi đơn cũ hết hạn rồi tạo đơn mới.`);
  }

  const _id = new mongoose.Types.ObjectId();
  const order = await WalletOrder.create({
    _id,
    userId: user.id,
    packageId: pkg.id,
    amountVnd: pkg.amountVnd, // luôn lấy từ bảng giá của server
    points: pkg.points,
    bonusPoints: pkg.bonusPoints,
    provider: provider.name,
    txnRef: provider.name === 'bank' ? newOrderCode() : String(_id),
    expiresAt: new Date(Date.now() + env.WALLET_ORDER_TTL_MINUTES * 60 * 1000),
  });
  try {
    return { order: orderDto(order), payUrl: await payUrlOf(provider, order, ipAddr), sandbox: isSandbox(provider.name) };
  } catch (err) {
    await WalletOrder.deleteOne({ _id });
    throw err;
  }
}

export async function listOrders(user, { page, limit, status }) {
  await expireOrders({ userId: user.id });
  const filter = { userId: user.id, ...(status && { status }) };
  const [items, total] = await Promise.all([
    WalletOrder.find(filter).sort({ createdAt: -1 }).skip(skipOf({ page, limit })).limit(limit).lean(),
    WalletOrder.countDocuments(filter),
  ]);
  return { items: items.map(orderDto), meta: buildMeta({ page, limit, total }) };
}

export async function getOrder(user, id) {
  await expireOrders({ userId: user.id });
  const order = await WalletOrder.findOne({ _id: id, userId: user.id }).lean(); // đơn của người khác: NOT_FOUND
  if (!order) throw new ApiError('NOT_FOUND', 'Không tìm thấy đơn nạp');
  return withTransfer(order);
}

/** Cộng điểm gốc và điểm thưởng của đơn trong transaction của bên gọi (đã gọi ensureWallet) */
export async function creditOrder(order, session) {
  const base = { userId: order.userId, refType: 'order', refId: String(order._id) };
  await applyEntry({ ...base, type: 'topup', points: order.points, key: `topup:${order._id}` }, { session });
  if (order.bonusPoints > 0) {
    await applyEntry({ ...base, type: 'bonus', points: order.bonusPoints, key: `bonus:${order._id}`, reason: 'Điểm thưởng theo gói nạp' }, { session });
  }
}

export const notifyTopup = (order) =>
  createNotification({
    userId: order.userId,
    type: 'system',
    title: 'Nạp điểm thành công',
    message: `Đã cộng ${order.points + order.bonusPoints} điểm vào ví của bạn.`,
    link: '/candidate/wallet',
    meta: { orderId: String(order._id) },
  });

const rsp = (RspCode, Message) => ({ RspCode, Message });
const TXN_REF = /^[0-9a-f]{24}$/i;

/**
 * Xử lý callback (IPN) của cổng `providerName`. Luôn trả { RspCode, Message } theo định dạng của VNPAY:
 * 00 thành công, 01 không thấy đơn, 02 đơn đã xử lý, 04 sai số tiền, 97 sai chữ ký, 99 lỗi khác.
 */
export async function processCallback(providerName, params) {
  const provider = findPaymentProvider(providerName);
  if (!provider || env.PAYMENT_PROVIDER !== providerName) return rsp('99', 'Provider not available');

  let result;
  try {
    result = provider.verifyCallback(params ?? {});
  } catch {
    return rsp('99', 'Unknown error');
  }
  if (!result.valid) {
    PROBLEM_LOG(`callback ${providerName} bị từ chối: chữ ký không hợp lệ`);
    return rsp('97', 'Invalid signature');
  }

  const order = TXN_REF.test(result.txnRef) ? await WalletOrder.findOne({ txnRef: result.txnRef }) : null;
  if (!order || order.provider !== providerName) {
    PROBLEM_LOG(`callback ${providerName} bị từ chối: không thấy đơn`);
    return rsp('01', 'Order not found');
  }
  if (result.amountVnd !== order.amountVnd) {
    PROBLEM_LOG(`callback ${providerName} bị từ chối: sai số tiền, đơn ${order.id}`);
    return rsp('04', 'Invalid amount');
  }
  if (order.status === 'pending' && order.expiresAt <= new Date()) {
    await WalletOrder.updateOne({ _id: order._id, status: 'pending' }, { $set: { status: 'expired' } });
    PROBLEM_LOG(`callback ${providerName} bị từ chối: đơn ${order.id} đã hết hạn`);
    return rsp('02', 'Order already confirmed');
  }
  // Đơn đã hủy nhưng cổng báo thành công đã xác minh: tiền đã bị thu nên vẫn cộng điểm (thất bại thì không cần làm gì)
  const lateOnCancelled = order.status === 'cancelled' && result.success;
  if (order.status === 'cancelled' && !result.success) return rsp('00', 'Confirm Success');
  if (lateOnCancelled) PROBLEM_LOG(`callback ${providerName}: đơn ${order.id} đã hủy nhưng cổng báo thành công, vẫn cộng điểm`);
  if (order.status !== 'pending' && !lateOnCancelled) {
    if (order.status !== 'success') PROBLEM_LOG(`callback ${providerName} bị từ chối: đơn ${order.id} đã ở trạng thái ${order.status}`);
    return rsp('02', 'Order already confirmed');
  }

  const gateway = { gatewayTxnId: result.gatewayTxnId, gatewayResponseCode: result.responseCode };
  if (!result.success) {
    await WalletOrder.updateOne({ _id: order._id, status: 'pending' }, { $set: { status: 'failed', ...gateway } });
    return rsp('00', 'Confirm Success');
  }

  // Cộng điểm (topup + bonus) và đặt đơn `success` trong MỘT transaction: lỗi giữa chừng thì không có gì xảy ra, cổng sẽ thử lại.
  // Khóa chống lặp theo mã đơn và điều kiện trạng thái giữ cho gọi lại bao nhiêu lần cũng chỉ cộng một lần.
  await ensureWallet(order.userId);
  const claimed = await runInTransaction(async (session) => {
    const won = await WalletOrder.findOneAndUpdate(
      { _id: order._id, status: lateOnCancelled ? 'cancelled' : 'pending' },
      { $set: { status: 'success', paidAt: new Date(), ...gateway } },
      { session },
    );
    if (!won) return false; // một lần gọi khác đã chốt đơn
    await creditOrder(order, session);
    return true;
  });
  if (!claimed) return rsp('02', 'Order already confirmed');
  await notifyTopup(order);
  return rsp('00', 'Confirm Success');
}

/**
 * Trang quay lại sau thanh toán: chỉ xác minh chữ ký và HIỂN THỊ trạng thái đơn, không đổi đơn hay số dư.
 */
export async function verifyReturn(query) {
  const provider = findPaymentProvider(env.PAYMENT_PROVIDER);
  let result = { valid: false };
  try {
    result = provider?.verifyCallback(query ?? {}) ?? { valid: false };
  } catch {
    /* coi như không hợp lệ */
  }
  if (!result.valid) return { valid: false, order: null, message: 'Không xác minh được kết quả thanh toán (chữ ký không hợp lệ).' };

  await expireOrders();
  const order = TXN_REF.test(result.txnRef) ? await WalletOrder.findOne({ txnRef: result.txnRef }).lean() : null;
  if (!order || result.amountVnd !== order.amountVnd) {
    return { valid: false, order: null, message: 'Không tìm thấy đơn nạp khớp với kết quả thanh toán.' };
  }
  const MESSAGE = {
    success: 'Thanh toán thành công, điểm đã được cộng vào ví của bạn.',
    failed: 'Thanh toán không thành công, ví của bạn không bị trừ tiền.',
    expired: 'Đơn nạp đã hết hạn. Hãy tạo đơn mới.',
    cancelled: 'Đơn nạp đã bị hủy.',
    pending: result.success
      ? 'Cổng thanh toán báo thành công, hệ thống đang xác nhận. Điểm sẽ được cộng trong giây lát, hãy tải lại trạng thái.'
      : 'Đơn đang chờ xác nhận từ cổng thanh toán.',
  };
  const { id, status, amountVnd, points, bonusPoints } = orderDto(order);
  return { valid: true, order: { id, status, amountVnd, points, bonusPoints }, message: MESSAGE[status] };
}

/** Trang giả lập thanh toán (chỉ cổng mock, không ở production): dựng callback đã ký rồi chạy đúng đường xác minh */
export async function mockPay(user, { orderId, outcome }) {
  const provider = findPaymentProvider('mock');
  if (env.PAYMENT_PROVIDER !== 'mock' || env.isProd) throw new ApiError('NOT_FOUND', 'Không tìm thấy đường dẫn');
  const order = await WalletOrder.findOne({ _id: orderId, userId: user.id, provider: 'mock' });
  if (!order) throw new ApiError('NOT_FOUND', 'Không tìm thấy đơn nạp');
  const returnQuery = provider.buildCallbackParams({ order: { amountVnd: order.amountVnd, txnRef: order.txnRef, id: String(order._id) }, outcome });
  await processCallback('mock', returnQuery);
  return { returnQuery, order: orderDto(await WalletOrder.findById(order._id)) };
}
