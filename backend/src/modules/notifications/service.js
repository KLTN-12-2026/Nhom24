import { env } from '../../config/env.js';
import { Notification } from '../../models/notification.js';
import { ApiError } from '../../utils/ApiError.js';
import { buildMeta } from '../../utils/response.js';
import { toDto } from '../../utils/serialize.js';
import { skipOf } from '../../utils/queryHelpers.js';

/**
 * Tạo thông báo cho các module khác dùng. Lỗi ghi thông báo không được làm hỏng
 * thao tác chính (nộp đơn, đổi trạng thái...), nên chỉ log rồi bỏ qua.
 */
export async function createNotification({ userId, type, title, message, link, meta }) {
  try {
    return await Notification.create({ userId, type, title, message, link, meta });
  } catch (err) {
    if (!env.isTest) console.error(`Không tạo được thông báo: ${err.message}`);
    return null;
  }
}

export async function list(userId, { page, limit, unreadOnly }) {
  const filter = { userId };
  if (unreadOnly) filter.isRead = false;

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skipOf({ page, limit })).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, isRead: false }),
  ]);
  return { items: items.map(toDto), meta: { ...buildMeta({ page, limit, total }), unreadCount } };
}

export async function markRead(userId, id) {
  const notification = await Notification.findOneAndUpdate(
    { _id: id, userId },
    { isRead: true },
    { new: true },
  );
  if (!notification) throw new ApiError('NOT_FOUND', 'Không tìm thấy thông báo');
  return toDto(notification);
}

export async function markAllRead(userId) {
  const { modifiedCount } = await Notification.updateMany({ userId, isRead: false }, { isRead: true });
  return { message: 'Đã đánh dấu tất cả thông báo là đã đọc', updatedCount: modifiedCount };
}
