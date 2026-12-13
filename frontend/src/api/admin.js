import api, { unwrap, unwrapList } from './axios';

export const listUsers = (params) => api.get('/admin/users', { params }).then(unwrapList);
export const updateUserStatus = (id, status, reason) =>
  api.patch(`/admin/users/${id}/status`, { status, ...(reason && { reason }) }).then(unwrap);
export const listAdminJobs = (params) => api.get('/admin/jobs', { params }).then(unwrapList);
export const reviewJob = (id, body) => api.patch(`/admin/jobs/${id}/review`, body).then(unwrap);
export const getAdminStats = () => api.get('/admin/stats').then(unwrap);

// v1.14: duyệt công ty và xử lý báo cáo tin
export const listAdminCompanies = (params) => api.get('/admin/companies', { params }).then(unwrapList);
export const reviewCompany = (id, body) => api.patch(`/admin/companies/${id}/review`, body).then(unwrap);
export const downloadLicense = (id) =>
  api.get(`/admin/companies/${id}/license`, { responseType: 'blob' }).then((res) => res.data);
export const listReports = (params) => api.get('/admin/reports', { params }).then(unwrapList);
export const resolveReport = (id, body) => api.patch(`/admin/reports/${id}/resolve`, body).then(unwrap);

// v1.23: theo dõi chi phí AI, công tắc tạm tắt AI
export const getAiStats = (days) => api.get('/admin/ai/stats', { params: { days } }).then(unwrap);
export const updateAiSettings = (enabled) => api.patch('/admin/ai/settings', { enabled }).then(unwrap);

// v1.25: ví điểm, đơn nạp, điều chỉnh điểm, báo cáo doanh thu
export const listWalletOrders = (params) => api.get('/admin/wallet/orders', { params }).then(unwrapList);
export const listWalletTransactions = (params) => api.get('/admin/wallet/transactions', { params }).then(unwrapList);
export const getUserWallet = (id) => api.get(`/admin/wallet/users/${id}`).then(unwrap);
export const adjustWallet = (body) => api.post('/admin/wallet/adjust', body).then(unwrap);
export const getWalletReport = (params) => api.get('/admin/wallet/report', { params }).then(unwrap);

// v1.27: tự đăng cho công ty đã xác minh, kiểm duyệt tin, cờ công ty
export const getJobEvents = (id) => api.get(`/admin/jobs/${id}/events`).then(unwrap);
export const takedownJob = (id, body) => api.post(`/admin/jobs/${id}/takedown`, body).then(unwrap);
export const setCompanyTrust = (id, body) => api.patch(`/admin/companies/${id}/trust`, body).then(unwrap);
export const revokeVerification = (id, reason) => api.post(`/admin/companies/${id}/revoke-verification`, { reason }).then(unwrap);
export const getModerationSettings = () => api.get('/admin/moderation/settings').then(unwrap);
export const updateModerationSettings = (body) => api.patch('/admin/moderation/settings', body).then(unwrap);
