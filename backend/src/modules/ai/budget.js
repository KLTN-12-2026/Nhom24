import { AI_LIMITS, AI_TOOL_NAMES, PRIVACY } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { setBudgetHook } from '../../ai/providers/budget.js';
import { aiError } from '../../ai/providers/http.js';
import { AiDailyStat, AiUserDaily, AppSetting, User } from '../../models/index.js';
import { currentUserId } from '../../utils/requestContext.js';
import { createNotification } from '../notifications/service.js';
import { nextResetAt, usageDay } from './quota.js';

// Cầu dao ngân sách AI toàn hệ thống, công tắc admin và thống kê (CONTRACT 7.9, 6.20-6.22).
// Không bao giờ ghi nội dung CV, hồ sơ hay câu trả lời: chỉ đếm.

const DAY_MS = 24 * 60 * 60 * 1000;
const SETTING_KEY = 'ai';
const FAILURE_GROUPS = ['quota', 'overloaded', 'config', 'invalid_output'];

const toolKey = (tool) => (AI_TOOL_NAMES.includes(tool) ? tool : 'other');
const statExpiry = () => new Date(Date.now() + PRIVACY.AI_STATS_TTL_DAYS * DAY_MS);
const warnThreshold = (limit) => Math.ceil((limit * AI_LIMITS.WARN_PERCENT) / 100);

const BLOCKED_TEXT = {
  budget: 'Hệ thống đã dùng hết ngân sách AI của hôm nay, các công cụ AI sẽ hoạt động lại từ 00:00 (giờ Việt Nam)',
  disabled: 'Các công cụ AI đang được quản trị viên tạm tắt',
};
const blockedError = (reason) => aiError('AI_UNAVAILABLE', BLOCKED_TEXT[reason], { reason });

/** Thống kê là phụ: lỗi ghi thống kê không bao giờ được làm hỏng thao tác chính */
async function safely(fn) {
  try {
    return await fn();
  } catch (err) {
    if (!env.isTest) console.error(`[ai-budget] không ghi được thống kê: ${err.message}`);
    return null;
  }
}

/** Cộng bộ đếm của dòng thống kê hôm nay, tạo dòng nếu chưa có */
const bump = (inc) =>
  safely(() =>
    AiDailyStat.updateOne(
      { day: usageDay() },
      { $inc: inc, $setOnInsert: { expiresAt: statExpiry() } },
      { upsert: true },
    ).catch((err) => {
      if (err?.code !== 11000) throw err;
      return AiDailyStat.updateOne({ day: usageDay() }, { $inc: inc }); // hai request cùng tạo dòng: thử lại một lần
    }),
  );

export async function getSettings() {
  const doc = await AppSetting.findOne({ key: SETTING_KEY }).lean();
  return { enabled: doc?.value?.enabled !== false };
}

export async function setEnabled(adminId, enabled) {
  await AppSetting.findOneAndUpdate(
    { key: SETTING_KEY },
    { $set: { value: { enabled }, updatedBy: adminId } },
    { upsert: true },
  );
  return { enabled };
}

async function warnAdmins(day, calls, limit) {
  console.warn(`[ai-budget] đã dùng ${calls}/${limit} lượt AI của ngày ${day} (từ ${AI_LIMITS.WARN_PERCENT}%)`);
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  await Promise.all(
    admins.map((a) =>
      createNotification({
        userId: a._id,
        type: 'system',
        title: 'Ngân sách AI sắp hết',
        message: `Hệ thống đã dùng ${calls}/${limit} lượt AI hôm nay. Khi hết, mọi công cụ AI sẽ chuyển sang bản mẫu cho tới 00:00 (giờ Việt Nam).`,
        link: '/admin/ai',
        meta: { day, calls, limit },
      }),
    ),
  );
}

/** Cộng một lượt vào cầu dao ngày, nguyên tử: chỉ tăng khi calls < limit. Trả dòng thống kê sau khi cộng, hoặc null nếu đã hết */
async function reserve(day, key, limit) {
  if (limit <= 0) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await AiDailyStat.findOneAndUpdate(
        { day, calls: { $lt: limit } },
        { $inc: { calls: 1, [`byTool.${key}.calls`]: 1 }, $setOnInsert: { expiresAt: statExpiry() } },
        { upsert: true, new: true },
      );
    } catch (err) {
      // 11000: đã đủ lượt (bộ lọc không khớp nên upsert đụng khóa unique) hoặc hai request tạo dòng cùng lúc: thử lại một lần
      if (err?.code !== 11000) throw err;
    }
  }
  return null;
}

/** Gọi trước mỗi lần gọi LLM thật. Ném AI_UNAVAILABLE (budget | disabled) nếu bị chặn */
async function acquire(tool) {
  const key = toolKey(tool);
  if (!(await getSettings()).enabled) {
    await bump({ 'blocked.disabled': 1 });
    throw blockedError('disabled');
  }
  const day = usageDay();
  const limit = env.AI_GLOBAL_DAILY_LIMIT;
  const stat = await reserve(day, key, limit);
  if (!stat) {
    await bump({ 'blocked.budget': 1 });
    throw blockedError('budget');
  }

  const userId = currentUserId();
  if (userId) {
    await safely(() =>
      AiUserDaily.updateOne(
        { userId, day },
        { $inc: { calls: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + PRIVACY.AI_USER_DAILY_TTL_DAYS * DAY_MS) } },
        { upsert: true },
      ).catch((err) => {
        if (err?.code !== 11000) throw err;
        return AiUserDaily.updateOne({ userId, day }, { $inc: { calls: 1 } });
      }),
    );
  }

  if (!stat.warnedAt && stat.calls >= warnThreshold(limit)) {
    // chỉ request nào đặt được warnedAt mới cảnh báo: mỗi ngày đúng một lần
    const { modifiedCount } = await AiDailyStat.updateOne(
      { day, warnedAt: { $exists: false } },
      { $set: { warnedAt: new Date() } },
    );
    if (modifiedCount) await safely(() => warnAdmins(day, stat.calls, limit));
  }
  return { day };
}

/** Gọi sau mỗi lần gọi LLM: ghi nhóm lỗi nếu có */
async function settle(ticket, failure) {
  if (!ticket || !failure) return;
  const group = FAILURE_GROUPS.includes(failure) ? failure : 'invalid_output';
  await safely(() => AiDailyStat.updateOne({ day: ticket.day }, { $inc: { [`failures.${group}`]: 1 } }));
}

/** Ghi một kết quả đã trả cho người dùng (và có phải bản mẫu không) để tính tỉ lệ dùng bản mẫu theo công cụ */
export const recordResult = (tool, aiGenerated) => {
  const key = toolKey(tool);
  return bump({ [`byTool.${key}.results`]: 1, [`byTool.${key}.templates`]: aiGenerated ? 0 : 1 });
};

/** Cắm cầu dao vào lớp gọi LLM (gọi một lần khi khởi động app) */
export const installBudget = () => setBudgetHook({ acquire, settle });

/** Trạng thái cho người dùng: AI có đang bị tắt / hết ngân sách không */
export async function systemStatus() {
  const [{ enabled }, stat] = await Promise.all([getSettings(), AiDailyStat.findOne({ day: usageDay() }).lean()]);
  return { enabled, budgetExhausted: (stat?.calls ?? 0) >= env.AI_GLOBAL_DAILY_LIMIT };
}

const addDays = (day, delta) => new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);
const num = (v) => (Number.isFinite(v) ? v : 0);

/** Số liệu cho trang admin "Theo dõi AI" (CONTRACT 8.9) */
export async function getStats(days = AI_LIMITS.STATS_DEFAULT_DAYS) {
  const today = usageDay();
  const dayList = Array.from({ length: days }, (_, i) => addDays(today, -(days - 1 - i)));
  const [rows, { enabled }, topRows] = await Promise.all([
    AiDailyStat.find({ day: { $in: dayList } }).lean(),
    getSettings(),
    AiUserDaily.find({ day: today }).sort({ calls: -1 }).limit(AI_LIMITS.TOP_USERS).lean(),
  ]);
  const byDay = new Map(rows.map((r) => [r.day, r]));

  const limit = env.AI_GLOBAL_DAILY_LIMIT;
  const todayRow = byDay.get(today);
  const calls = num(todayRow?.calls);
  const totals = { calls: 0, results: 0, templates: 0, templateRate: 0, byTool: {}, failures: {}, blocked: { budget: 0, disabled: 0 } };
  for (const g of FAILURE_GROUPS) totals.failures[g] = 0;

  const dayItems = dayList.map((day) => {
    const row = byDay.get(day);
    const byTool = {};
    for (const [tool, v] of Object.entries(row?.byTool ?? {})) {
      byTool[tool] = { calls: num(v.calls), results: num(v.results), templates: num(v.templates) };
      const t = (totals.byTool[tool] ??= { calls: 0, results: 0, templates: 0 });
      t.calls += byTool[tool].calls;
      t.results += byTool[tool].results;
      t.templates += byTool[tool].templates;
      totals.results += byTool[tool].results;
      totals.templates += byTool[tool].templates;
    }
    for (const g of FAILURE_GROUPS) totals.failures[g] += num(row?.failures?.[g]);
    const blocked = { budget: num(row?.blocked?.budget), disabled: num(row?.blocked?.disabled) };
    totals.blocked.budget += blocked.budget;
    totals.blocked.disabled += blocked.disabled;
    totals.calls += num(row?.calls);
    return { day, calls: num(row?.calls), blocked, byTool };
  });
  totals.templateRate = totals.results ? Math.round((totals.templates / totals.results) * 1000) / 1000 : 0;

  const users = await User.find({ _id: { $in: topRows.map((r) => r.userId) } })
    .select('fullName email')
    .lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));

  return {
    today: {
      day: today,
      calls,
      limit,
      percent: limit > 0 ? Math.min(100, Math.round((calls / limit) * 100)) : 100,
      warnPercent: AI_LIMITS.WARN_PERCENT,
      warned: Boolean(todayRow?.warnedAt),
      exhausted: calls >= limit,
      resetAt: nextResetAt().toISOString(),
    },
    enabled,
    days: dayItems,
    totals,
    topUsers: topRows.map((r) => {
      const u = userById.get(String(r.userId));
      return { userId: String(r.userId), fullName: u?.fullName ?? null, email: u?.email ?? null, calls: r.calls };
    }),
  };
}
