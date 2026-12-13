import api, { unwrap } from './axios';

export const register = (body) => api.post('/auth/register', body).then(unwrap);
export const login = (body) => api.post('/auth/login', body).then(unwrap);
// v1.18: cổng đăng nhập riêng cho quản trị viên
export const adminLogin = (body) => api.post('/auth/admin/login', body).then(unwrap);
// v1.23: acceptTerms bắt buộc true khi Google tạo tài khoản mới (backend trả CONSENT_REQUIRED nếu thiếu)
export const googleLogin = (credential, role, acceptTerms) =>
  api.post('/auth/google', { credential, ...(role && { role }), ...(acceptTerms && { acceptTerms: true }) }).then(unwrap);
export const logout = (refreshToken) => api.post('/auth/logout', { refreshToken }).then(unwrap);
export const getMe = () => api.get('/auth/me').then(unwrap);
export const changePassword = (body) => api.patch('/auth/password', body).then(unwrap);

// v1.16: quên mật khẩu và quản lý tài khoản. changePassword: currentPassword bỏ trống khi tài khoản chưa có mật khẩu
export const forgotPassword = (email) => api.post('/auth/forgot-password', { email }).then(unwrap);
export const resetPassword = (token, password) => api.post('/auth/reset-password', { token, password }).then(unwrap);
export const getAccount = () => api.get('/auth/account').then(unwrap);
export const logoutAll = () => api.post('/auth/logout-all').then(unwrap);

// v1.14: xác minh email và số điện thoại
export const verifyEmail = (token) => api.post('/auth/verify-email', { token }).then(unwrap);
export const resendVerification = () => api.post('/auth/resend-verification').then(unwrap);
export const setPhone = (phone) => api.put('/auth/phone', { phone }).then(unwrap);
export const sendPhoneOtp = () => api.post('/auth/phone/send-otp').then(unwrap);
export const verifyPhoneOtp = (code) => api.post('/auth/phone/verify-otp', { code }).then(unwrap);
export const startFirebasePhone = () => api.post('/auth/phone/firebase/start').then(unwrap);
export const verifyFirebasePhone = (idToken) => api.post('/auth/phone/firebase/verify', { idToken }).then(unwrap);
