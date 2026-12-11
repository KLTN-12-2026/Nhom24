import api, { unwrap, unwrapList } from './axios';

// v1.20: đánh giá, lịch phỏng vấn, tin nhắn, mẫu phản hồi (CONTRACT 8.12)
export const reviewApplication = (id, body) => api.patch(`/applications/${id}/review`, body).then(unwrap);
export const setInterview = (id, body) => api.put(`/applications/${id}/interview`, body).then(unwrap);
export const respondInterview = (id, body) => api.patch(`/applications/${id}/interview/respond`, body).then(unwrap);
export const listUpcomingInterviews = (params) => api.get('/interviews/upcoming', { params }).then(unwrap);

// meta: { limit, total, hasMore, unreadCount, canSend }
export const listMessages = (id, params) => api.get(`/applications/${id}/messages`, { params }).then(unwrapList);
export const sendMessage = (id, body) => api.post(`/applications/${id}/messages`, { body }).then(unwrap);
export const markMessagesRead = (id) => api.patch(`/applications/${id}/messages/read`).then(unwrap);
export const listMessageTemplates = (id) => api.get(`/applications/${id}/message-templates`).then(unwrap);
