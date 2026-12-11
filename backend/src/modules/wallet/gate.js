import { runInTransaction } from '../../config/db.js';
import { WALLET } from '../../config/constants.js';
import { priceOf } from '../../config/pricing.js';
import { env } from '../../config/env.js';
import { WalletHold, WalletTransaction } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { sha256 } from '../../utils/hash.js';
import { consume, refund as refundFree } from '../ai/quota.js';
import { InsufficientBalance, applyEntry, getBalance, insufficientPointsError } from './ledger.js';

// Cổng tiêu lượt / điểm cho bốn công cụ AI của ứng viên (CONTRACT 7.10): giữ chỗ trước khi gọi LLM, chốt chỉ khi có kết quả
// do AI viết thật, còn lại hoàn đủ. Dòng giữ chỗ đồng thời là khóa chống lặp khi bấm đúp.

const DAY_MS = 24 * 60 * 60 * 1000;
const staleCutoff = () => new Date(Date.now() - env.WALLET_HOLD_STALE_MINUTES * 60 * 1000);
const finishFields = (status) => ({ status, finishedAt: new Date(), expireAt: new Date(Date.now() + WALLET.HOLD_TTL_DAYS * DAY_MS) });

export const lockKeyOf = (userId, tool, hash) => sha256(`${userId}|${tool}|${hash}`);

/**
 * Hoàn một giữ chỗ còn mở. Trả true nếu lần gọi này là lần chuyển sang `released`. Chạy lại an toàn.
 * Chuyển trạng thái, ghi dòng `refund` và trả lượt miễn phí nằm trong cùng một transaction: không còn trạng thái nửa vời.
 */
export async function abortHold(hold) {
  return runInTransaction(async (session) => {
    const claimed = await WalletHold.findOneAndUpdate({ _id: hold._id, status: 'held' }, { $set: finishFields('released') }, { session });
    if (!claimed) return false;
    if (claimed.source === 'points' && claimed.points > 0) {
      const spent = await WalletTransaction.exists({ idempotencyKey: `spend:${claimed._id}` }).session(session);
      if (spent) {
        await applyEntry(
          { userId: claimed.userId, type: 'refund', points: claimed.points, key: `refund:${claimed._id}`, refType: 'hold', refId: String(claimed._id), tool: claimed.tool },
          { session },
        );
      }
    }
    if (claimed.source === 'free' && claimed.freeDay) await refundFree(claimed.userId, claimed.freeDay, session);
    return true;
  });
}

/** Hoàn các giữ chỗ bị bỏ dở (tiến trình chết giữa chừng), từng lô cho tới hết. `userId` để chỉ quét của một người. */
export async function releaseStaleHolds({ userId } = {}) {
  const BATCH = 200;
  let n = 0;
  for (;;) {
    const stale = await WalletHold.find({ status: 'held', createdAt: { $lt: staleCutoff() }, ...(userId && { userId }) }).limit(BATCH);
    let released = 0;
    for (const hold of stale) if (await abortHold(hold)) released++;
    n += released;
    if (stale.length < BATCH || released === 0) return n;
  }
}

async function openHold(userId, tool, lockKey) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await WalletHold.create({ userId, tool, lockKey });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      const stale = await WalletHold.findOne({ lockKey, status: 'held', createdAt: { $lt: staleCutoff() } });
      if (!stale || !(await abortHold(stale))) break;
    }
  }
  throw new ApiError('CONFLICT', 'Yêu cầu giống hệt đang được xử lý, vui lòng chờ kết quả rồi thử lại');
}

/**
 * Cổng cắm vào runLlm (ai/tools/llm.js): `acquire()` ngay trước khi gọi LLM, `release()` khi LLM lỗi,
 * rồi bên gọi dùng `settle(aiGenerated)` sau khi đã lưu kết quả (hoặc `release()` nếu có lỗi khác).
 */
export function walletGate({ userId, tool, lockKey }) {
  let hold = null;

  const acquire = async () => {
    hold = await openHold(userId, tool, lockKey);
    try {
      let freeDay = null;
      let exhausted = null;
      try {
        freeDay = (await consume(userId)).day;
      } catch (err) {
        if (err?.code !== 'RATE_LIMITED') throw err;
        exhausted = err;
      }
      if (freeDay) {
        hold = await WalletHold.findByIdAndUpdate(hold._id, { source: 'free', freeDay }, { new: true });
        return;
      }
      if (!env.WALLET_ENABLED) throw exhausted;

      const price = priceOf(tool);
      try {
        // Đổi giữ chỗ sang `points` và trừ điểm trong một transaction: không có giữ chỗ "đã trừ" mà thiếu dòng sổ cái, hay ngược lại
        hold = await runInTransaction(async (session) => {
          const updated = await WalletHold.findByIdAndUpdate(hold._id, { source: 'points', points: price }, { new: true, session });
          if (price > 0) {
            await applyEntry({ userId, type: 'spend', points: -price, key: `spend:${hold._id}`, refType: 'hold', refId: String(hold._id), tool }, { session });
          }
          return updated;
        });
      } catch (err) {
        if (err instanceof InsufficientBalance) throw insufficientPointsError(err.required, err.balance);
        throw err;
      }
    } catch (err) {
      await WalletHold.deleteOne({ _id: hold._id, status: 'held' });
      hold = null;
      throw err;
    }
  };

  const release = async () => {
    if (hold) await abortHold(hold);
  };

  /** Chốt nếu kết quả do AI viết thật; bản mẫu thì hoàn điểm (lượt miễn phí giữ hành vi cũ: không hoàn) */
  const settle = async (aiGenerated) => {
    if (!hold) return;
    if (hold.source === 'points' && !aiGenerated) return release();
    await WalletHold.updateOne({ _id: hold._id, status: 'held' }, { $set: finishFields('committed') });
  };

  /** Mô tả khoản tính phí của lần gọi này, đọc từ giữ chỗ đã lưu */
  const billing = async () => {
    const balance = await getBalance(userId);
    if (!hold) return { source: 'free', points: 0, balance };
    const fresh = await WalletHold.findById(hold._id).lean();
    const points = fresh?.status === 'committed' && fresh.source === 'points' ? fresh.points : 0;
    return { source: fresh?.source ?? hold.source, points, balance };
  };

  return { acquire, release, settle, billing };
}
