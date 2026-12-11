import { PRIVACY } from '../../config/constants.js';
import {
  AiDailyStat,
  AiUsage,
  AiUserDaily,
  AlertToken,
  JobAlert,
  Notification,
  RefreshToken,
  VerificationToken,
} from '../../models/index.js';
import { runWalletMaintenance } from '../wallet/maintenance.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Dọn dữ liệu hết hạn ngay, không chờ vòng quét TTL của MongoDB (CONTRACT 6.22). Chạy an toàn nhiều lần.
 * Trả số bản ghi đã xóa theo từng loại. Chỉ xóa bản ghi, không bao giờ đọc hay in nội dung của chúng.
 */
export async function runCleanup(now = new Date()) {
  const ago = (days) => new Date(now.getTime() - days * DAY_MS);
  const [refresh, verification, alertTokens, notifications, jobAlerts, aiUsages, aiStats, aiUserDaily] = await Promise.all([
    // token hết hạn, hoặc đã bị thu hồi quá REVOKED_TOKEN_KEEP_DAYS ngày
    RefreshToken.deleteMany({
      $or: [{ expiresAt: { $lte: now } }, { revokedAt: { $lte: ago(PRIVACY.REVOKED_TOKEN_KEEP_DAYS) } }],
    }),
    VerificationToken.deleteMany({ purgeAt: { $lte: now } }),
    AlertToken.deleteMany({ purgeAt: { $lte: now } }),
    Notification.deleteMany({ createdAt: { $lte: ago(PRIVACY.NOTIFICATION_TTL_DAYS) } }),
    JobAlert.deleteMany({ createdAt: { $lte: ago(PRIVACY.ALERT_TTL_DAYS) } }),
    AiUsage.deleteMany({ expiresAt: { $lte: now } }),
    AiDailyStat.deleteMany({ expiresAt: { $lte: now } }),
    AiUserDaily.deleteMany({ expiresAt: { $lte: now } }),
  ]);
  // v1.25: hoàn giữ chỗ điểm bỏ dở, đánh dấu hết hạn các đơn nạp quá hạn
  const wallet = await runWalletMaintenance();
  return {
    walletHoldsReleased: wallet.holdsReleased,
    walletOrdersExpired: wallet.ordersExpired,
    refreshTokens: refresh.deletedCount,
    verificationTokens: verification.deletedCount,
    alertTokens: alertTokens.deletedCount,
    notifications: notifications.deletedCount,
    jobAlerts: jobAlerts.deletedCount,
    aiUsages: aiUsages.deletedCount,
    aiDailyStats: aiStats.deletedCount,
    aiUserDailies: aiUserDaily.deletedCount,
  };
}
