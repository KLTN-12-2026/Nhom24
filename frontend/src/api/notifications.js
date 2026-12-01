import api, { unwrap, unwrapList } from './axios';

// meta có thêm unreadCount
export const listNotifications = (params) => api.get('/notifications', { params }).then(unwrapList);
export const markRead = (id) => api.patch(`/notifications/${id}/read`).then(unwrap);
export const markAllRead = () => api.patch('/notifications/read-all').then(unwrap);
