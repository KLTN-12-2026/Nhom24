import crypto from 'node:crypto';
import { WALLET } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { AiDailyStat, User, WalletOrder, WalletTransaction } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { escapeRegex, skipOf } from '../../utils/queryHelpers.js';
import { buildMeta } from '../../utils/response.js';
import { createNotification } from '../notifications/service.js';
import { InsufficientBalance, applyEntry, getBalance, transactionDto } from './ledger.js';
import { expireOrders, orderDto } from './orders.js';

// Quản trị ví điểm (CONTRACT 8.16): đơn nạp, giao dịch, điều chỉnh điểm, báo cáo doanh thu

const DAY_MS = 24 * 60 * 60 * 1000;
const TZ = 'Asia/Ho_Chi_Minh';
const startOfDay = (day) => new Date(`${day}T00:00:00+07:00`);
const endOfDay = (day) => new Date(`${day}T23:59:59.999+07:00`);
const vnDay = (date) => new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Bộ lọc chung: người dùng (id hoặc từ khóa email / tên), khoảng ngày giờ Việt Nam */
async function baseFilter({ userId, q, from, to }, dateField = 'createdAt') {
  const filter = {};
  if (userId) filter.userId = userId;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const users = await User.find({ $or: [{ email: rx }, { fullName: rx }] }).select('_id').limit(200).lean();
    filter.userId = userId ? { $in: users.map((u) => u._id).filter((id) => String(id) === String(userId)) } : { $in: users.map((u) => u._id) };
  }
  if (from || to) filter[dateField] = { ...(from && { $gte: startOfDay(from) }), ...(to && { $lte: endOfDay(to) }) };
  return filter;
}

async function attachUsers(items, field = 'userId') {
  const ids = [...new Set(items.map((i) => String(i[field])).filter(Boolean))];
  const users = await User.find({ _id: { $in: ids } }).select('fullName email').lean();
  return new Map(users.map((u) => [String(u._id), { id: String(u._id), fullName: u.fullName, email: u.email }]));
}

export async function listOrders(query) {
  await expireOrders();
  const filter = await baseFilter(query);
  if (query.status) filter.status = query.status;
  const [items, total] = await Promise.all([
    WalletOrder.find(filter).sort({ createdAt: -1 }).skip(skipOf(query)).limit(query.limit).lean(),
    WalletOrder.countDocuments(filter),
  ]);
  const users = await attachUsers(items);
  return {
    items: items.map((o) => ({ ...orderDto(o), gatewayTxnId: o.gatewayTxnId ?? null, user: users.get(String(o.userId)) ?? null })),
    meta: buildMeta({ ...query, total }),
  };
}

export async function listTransactions(query) {
  const filter = await baseFilter(query);
  if (query.type) filter.type = query.type;
  const [items, total] = await Promise.all([
    WalletTransaction.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipOf(query)).limit(query.limit).lean(),
    WalletTransaction.countDocuments(filter),
  ]);
  const [users, actors] = await Promise.all([attachUsers(items), attachUsers(items.filter((i) => i.actorId), 'actorId')]);
  return {
    items: items.map((t) => ({ ...transactionDto(t), user: users.get(String(t.userId)) ?? null, actor: t.actorId ? actors.get(String(t.actorId)) ?? null : null })),
    meta: buildMeta({ ...query, total }),
  };
}

export async function getUserWallet(userId) {
  const user = await User.findById(userId).select('fullName email role deletedAt').lean();
  if (!user) throw new ApiError('NOT_FOUND', 'Không tìm thấy người dùng');
  return {
    user: { id: String(user._id), fullName: user.fullName, email: user.email, role: user.role, deleted: Boolean(user.deletedAt) },
    balance: await getBalance(user._id),
  };
}

/** POST /admin/wallet/adjust: cộng hoặc trừ điểm, bắt buộc lý do, ghi người thực hiện vào sổ cái */
export async function adjust(admin, { userId, points, reason }) {
  const user = await User.findById(userId).select('role deletedAt status').lean();
  if (!user || user.role !== 'candidate' || user.deletedAt) throw new ApiError('NOT_FOUND', 'Không tìm thấy ví của ứng viên này');
  let entry;
  try {
    ({ entry } = await applyEntry({
      userId: user._id,
      type: 'adjust',
      points,
      key: `adjust:${crypto.randomUUID()}`,
      refType: 'admin',
      refId: String(admin.id),
      reason,
      actorId: admin.id,
    }));
  } catch (err) {
    if (err instanceof InsufficientBalance) {
      throw new ApiError('VALIDATION_ERROR', `Không trừ được ${-points} điểm vì ví chỉ còn ${err.balance} điểm`, [
        { field: 'points', message: `Số dư hiện tại là ${err.balance} điểm` },
      ]);
    }
    throw err;
  }
  if (!env.isTest) console.info(`[wallet-admin] admin=${admin.id} user=${userId} points=${points}`); // không IP, không lý do
  await createNotification({
    userId: user._id,
    type: 'system',
    title: points > 0 ? 'Quản trị viên đã cộng điểm cho bạn' : 'Quản trị viên đã điều chỉnh điểm của bạn',
    message: `${points > 0 ? '+' : ''}${points} điểm. Lý do: ${reason}`,
    link: '/candidate/wallet',
  });
  return transactionDto(entry);
}

// ---------------------------------------------------------------------------------------------------------------------
// Báo cáo
// ---------------------------------------------------------------------------------------------------------------------

function defaultRange(granularity) {
  const today = vnDay(new Date());
  if (granularity === 'month') {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 5);
    return { from: d.toISOString().slice(0, 10), to: today };
  }
  return { from: vnDay(new Date(Date.now() - 29 * DAY_MS)), to: today };
}

/** Danh sách kỳ (ngày hoặc tháng) trong khoảng, để kỳ không có dữ liệu vẫn hiện số 0 */
function periodsOf(granularity, from, to) {
  const out = [];
  if (granularity === 'month') {
    const d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
    const end = to.slice(0, 7);
    while (d.toISOString().slice(0, 7) <= end) {
      out.push(d.toISOString().slice(0, 7));
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
  } else {
    for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export async function report({ granularity, from: fromQ, to: toQ }) {
  const range = defaultRange(granularity);
  const from = fromQ ?? range.from;
  const to = toQ ?? range.to;
  if (from > to) throw new ApiError('VALIDATION_ERROR', 'Ngày bắt đầu phải trước ngày kết thúc', [{ field: 'from', message: 'Ngày bắt đầu phải trước ngày kết thúc' }]);
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS > WALLET.REPORT_MAX_DAYS) {
    throw new ApiError('VALIDATION_ERROR', `Khoảng báo cáo tối đa ${WALLET.REPORT_MAX_DAYS} ngày`, [{ field: 'to', message: `Khoảng báo cáo tối đa ${WALLET.REPORT_MAX_DAYS} ngày` }]);
  }

  const format = granularity === 'month' ? '%Y-%m' : '%Y-%m-%d';
  const bucket = (field) => ({ $dateToString: { format, date: field, timezone: TZ } });
  const lo = startOfDay(from);
  const hi = endOfDay(to);

  const [orderRows, txRows, statRows] = await Promise.all([
    WalletOrder.aggregate([
      { $match: { status: 'success', paidAt: { $gte: lo, $lte: hi } } },
      { $group: { _id: bucket('$paidAt'), topupVnd: { $sum: '$amountVnd' }, orders: { $sum: 1 }, pointsSold: { $sum: '$points' }, bonusPoints: { $sum: '$bonusPoints' } } },
    ]),
    WalletTransaction.aggregate([
      { $match: { type: { $in: ['spend', 'refund', 'adjust'] }, createdAt: { $gte: lo, $lte: hi } } },
      { $group: { _id: { period: bucket('$createdAt'), type: '$type', tool: '$tool' }, points: { $sum: '$points' } } },
    ]),
    AiDailyStat.find({ day: { $gte: from, $lte: to } }).select('day byTool').lean(),
  ]);

  const rows = new Map(
    periodsOf(granularity, from, to).map((period) => [
      period,
      { period, topupVnd: 0, orders: 0, pointsSold: 0, bonusPoints: 0, pointsSpent: 0, pointsSpentByTool: {}, adminAdjust: 0, aiCalls: 0 },
    ]),
  );
  for (const r of orderRows) Object.assign(rows.get(r._id) ?? {}, { topupVnd: r.topupVnd, orders: r.orders, pointsSold: r.pointsSold, bonusPoints: r.bonusPoints });
  for (const r of txRows) {
    const row = rows.get(r._id.period);
    if (!row) continue;
    if (r._id.type === 'adjust') row.adminAdjust += r.points;
    else {
      // chi tiêu thực = tiêu trừ hoàn: spend âm, refund dương nên cộng dồn rồi đổi dấu
      row.pointsSpent -= r.points;
      row.pointsSpentByTool[r._id.tool] = (row.pointsSpentByTool[r._id.tool] ?? 0) - r.points;
    }
  }
  for (const s of statRows) {
    const row = rows.get(granularity === 'month' ? s.day.slice(0, 7) : s.day);
    if (row) row.aiCalls += WALLET.TOOLS.reduce((n, t) => n + (s.byTool?.[t]?.calls ?? 0), 0);
  }

  const list = [...rows.values()].map((r) => ({
    ...r,
    estimatedAiCostVnd: Math.round(r.aiCalls * env.WALLET_AI_COST_VND),
    recognizedRevenueVnd: r.pointsSpent * env.WALLET_VND_PER_POINT,
  }));
  const totals = list.reduce(
    (t, r) => {
      for (const k of ['topupVnd', 'orders', 'pointsSold', 'bonusPoints', 'pointsSpent', 'adminAdjust', 'aiCalls', 'estimatedAiCostVnd', 'recognizedRevenueVnd']) t[k] += r[k];
      for (const [tool, n] of Object.entries(r.pointsSpentByTool)) t.pointsSpentByTool[tool] = (t.pointsSpentByTool[tool] ?? 0) + n;
      return t;
    },
    { topupVnd: 0, orders: 0, pointsSold: 0, bonusPoints: 0, pointsSpent: 0, pointsSpentByTool: {}, adminAdjust: 0, aiCalls: 0, estimatedAiCostVnd: 0, recognizedRevenueVnd: 0 },
  );
  return { granularity, from, to, vndPerPoint: env.WALLET_VND_PER_POINT, aiCostVnd: env.WALLET_AI_COST_VND, rows: list, totals };
}
