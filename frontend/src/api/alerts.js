import api, { unwrap, unwrapList } from './axios';

// v1.19: theo dõi công ty
export const followCompany = (id) => api.post(`/companies/${id}/follow`).then(unwrap);
export const unfollowCompany = (id) => api.delete(`/companies/${id}/follow`).then(unwrap);
export const listFollowedCompanies = (params) => api.get('/candidates/me/followed-companies', { params }).then(unwrapList);

// v1.19: tìm kiếm đã lưu
export const listSavedSearches = (params) => api.get('/candidates/me/saved-searches', { params }).then(unwrapList);
export const createSavedSearch = (body) => api.post('/candidates/me/saved-searches', body).then(unwrap);
export const updateSavedSearch = (id, body) => api.patch(`/candidates/me/saved-searches/${id}`, body).then(unwrap);
export const deleteSavedSearch = (id) => api.delete(`/candidates/me/saved-searches/${id}`).then(unwrap);

// v1.19: cài đặt thông báo và hủy đăng ký bằng token trong email (không cần đăng nhập)
export const getNotificationSettings = () => api.get('/notifications/settings').then(unwrap);
export const updateNotificationSettings = (body) => api.patch('/notifications/settings', body).then(unwrap);
export const unsubscribeAlert = (token) => api.post('/alerts/unsubscribe', { token }).then(unwrap);
