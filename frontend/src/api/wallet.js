import api, { unwrap, unwrapList } from './axios';

// Ví điểm và nạp tiền (CONTRACT 8.16)
export const getPricing = () => api.get('/wallet/pricing').then(unwrap);
export const getWallet = () => api.get('/wallet').then(unwrap);
export const listTransactions = (params) => api.get('/wallet/transactions', { params }).then(unwrapList);
export const createOrder = (packageId) => api.post('/wallet/orders', { packageId }).then(unwrap);
export const listOrders = (params) => api.get('/wallet/orders', { params }).then(unwrapList);
// v1.26: cấp lại đường dẫn thanh toán cho đơn chờ, và hủy đơn chờ
export const resumeOrder = (id) => api.post(`/wallet/orders/${id}/pay`).then(unwrap);
export const cancelOrder = (id) => api.post(`/wallet/orders/${id}/cancel`).then(unwrap);
export const getOrder = (id) => api.get(`/wallet/orders/${id}`).then(unwrap);
// Trang quay lại chỉ HIỂN THỊ: gửi nguyên tham số cổng trả về để máy chủ xác minh chữ ký, không đổi dữ liệu
export const getReturnStatus = (query) => api.get('/wallet/return', { params: query }).then(unwrap);
export const mockPay = (body) => api.post('/wallet/mock/pay', body).then(unwrap);
