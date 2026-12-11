import { AI_TOOLS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { AiUsage } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';

// Hạn mức lượt AI mỗi người mỗi ngày (giờ Việt Nam) cho ba công cụ của ứng viên (CONTRACT 6.19, 7.8)

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const offsetMs = () => AI_TOOLS.USAGE_UTC_OFFSET_HOURS * HOUR_MS;

/** Ngày YYYY-MM-DD theo giờ Việt Nam */
export const usageDay = (now = new Date()) => new Date(now.getTime() + offsetMs()).toISOString().slice(0, 10);

/** Thời điểm 00:00 giờ Việt Nam kế tiếp (UTC) */
export const nextResetAt = (now = new Date()) => {
  const local = now.getTime() + offsetMs();
  return new Date(local - (local % DAY_MS) + DAY_MS - offsetMs());
};

const exhausted = (limit) =>
  new ApiError(
    'RATE_LIMITED',
    `Bạn đã dùng hết ${limit} lượt AI trong ngày hôm nay. Lượt sẽ được cấp lại lúc 00:00 (giờ Việt Nam); các kết quả đã tạo trước đó vẫn xem lại được.`,
    [{ field: 'reason', message: 'daily_limit' }],
  );

/** { limit, used, remaining, resetAt } */
export async function getUsage(userId) {
  const limit = env.AI_TOOLS_DAILY_LIMIT;
  const doc = await AiUsage.findOne({ userId, day: usageDay() }).lean();
  const used = Math.min(doc?.count ?? 0, limit);
  return { limit, used, remaining: Math.max(0, limit - used), resetAt: nextResetAt().toISOString() };
}

/**
 * Trừ một lượt, nguyên tử: chỉ tăng khi `count < limit`. Hết lượt thì ném RATE_LIMITED (daily_limit).
 * Trả { day } để hoàn lại đúng ngày đã trừ.
 */
export async function consume(userId) {
  const limit = env.AI_TOOLS_DAILY_LIMIT;
  if (limit <= 0) throw exhausted(limit);
  const day = usageDay();
  const expiresAt = new Date(Date.now() + 3 * DAY_MS);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await AiUsage.findOneAndUpdate(
        { userId, day, count: { $lt: limit } },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
        { upsert: true },
      );
      return { day };
    } catch (err) {
      // 11000: đã đủ lượt (filter không khớp nên upsert đụng khóa unique), hoặc hai request tạo dòng cùng lúc: thử lại một lần
      if (err?.code !== 11000) throw err;
    }
  }
  throw exhausted(limit);
}

/** Hoàn lại một lượt khi LLM lỗi */
export const refund = (userId, day, session) => AiUsage.updateOne({ userId, day, count: { $gt: 0 } }, { $inc: { count: -1 } }, { session });
