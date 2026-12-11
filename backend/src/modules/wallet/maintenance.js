import { releaseStaleHolds } from './gate.js';
import { expireOrders } from './orders.js';

/**
 * Tác vụ nền của ví (CONTRACT 7.10, v1.26): hoàn mọi giữ chỗ bỏ dở và đánh dấu mọi đơn nạp quá hạn, không chờ người dùng
 * mở ví. Chạy lại an toàn. Trả { holdsReleased, ordersExpired }.
 */
export async function runWalletMaintenance() {
  const [holdsReleased, expired] = await Promise.all([releaseStaleHolds(), expireOrders()]);
  return { holdsReleased, ordersExpired: expired.modifiedCount };
}
