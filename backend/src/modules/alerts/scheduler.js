import { env } from '../../config/env.js';
import { runCleanup } from '../privacy/cleanup.js';
import { runWalletMaintenance } from '../wallet/maintenance.js';
import { dispatchPendingJobs, runDailyDigest } from './dispatcher.js';

const MINUTE_MS = 60 * 1000;

/**
 * Lịch chạy trong tiến trình server (không dịch vụ ngoài), chỉ bật khi ENABLE_SCHEDULER=true.
 * Mỗi ALERTS_INTERVAL_MINUTES phút quét tin mới; thư tổng hợp gửi một lần mỗi ngày kể từ ALERTS_DIGEST_HOUR.
 * Trả hàm dừng lịch, hoặc null khi lịch đang tắt.
 */
export function startScheduler({ now = () => new Date() } = {}) {
  if (!env.ENABLE_SCHEDULER) return null;

  let running = false;
  let lastDigestDay = null;

  const tick = async () => {
    if (running) return; // vòng trước chưa xong thì bỏ qua
    running = true;
    try {
      await dispatchPendingJobs();
      const current = now();
      const day = current.toDateString();
      if (current.getHours() >= env.ALERTS_DIGEST_HOUR && lastDigestDay !== day) {
        await runDailyDigest();
        await runCleanup(); // v1.23: dọn dữ liệu hết hạn mỗi ngày một lần
        lastDigestDay = day;
      }
    } catch (err) {
      console.error(`[alerts] vòng chạy lỗi: ${err.message}`);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, env.ALERTS_INTERVAL_MINUTES * MINUTE_MS);
  timer.unref();

  // v1.26: ví có chu kỳ riêng, ngắn hơn cleanup hằng ngày (giữ chỗ bỏ dở chỉ "cũ" sau vài phút)
  let walletRunning = false;
  const walletTick = async () => {
    if (walletRunning) return;
    walletRunning = true;
    try {
      await runWalletMaintenance();
    } catch (err) {
      console.error(`[wallet] tác vụ nền lỗi: ${err.message}`);
    } finally {
      walletRunning = false;
    }
  };
  const walletTimer = setInterval(walletTick, env.WALLET_MAINTENANCE_MINUTES * MINUTE_MS);
  walletTimer.unref();
  walletTick();
  console.log(`[alerts] lịch báo việc mới bật: mỗi ${env.ALERTS_INTERVAL_MINUTES} phút, thư tổng hợp từ ${env.ALERTS_DIGEST_HOUR}h`);
  tick();
  return () => {
    clearInterval(timer);
    clearInterval(walletTimer);
  };
}
