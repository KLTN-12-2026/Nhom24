// Đổi lỗi của Firebase Auth sang thông báo tiếng Việt. `step`: 'send' (gửi mã) | 'confirm' (nhập mã)
export const SMS_UNAVAILABLE = 'Tính năng gửi SMS thật hiện chưa khả dụng, vui lòng thử lại sau.';

const SMS_UNAVAILABLE_CODES = [
  'auth/billing-not-enabled', // dự án chưa bật thanh toán nên không gửi được SMS thật
  'auth/quota-exceeded', // hết hạn mức SMS của dự án
  'auth/operation-not-allowed', // chưa bật Phone, hoặc vùng gửi SMS bị tắt
  'auth/app-not-authorized',
  'auth/missing-client-identifier',
  'auth/unauthorized-domain',
  'auth/invalid-api-key',
  'auth/api-key-not-valid',
  'auth/internal-error',
  'auth/project-not-found',
];

export function firebaseErrorMessage(err, step = 'send') {
  const code = err?.code || '';
  if (err?.message === 'firebase-not-configured' || SMS_UNAVAILABLE_CODES.includes(code)) return SMS_UNAVAILABLE;
  switch (code) {
    case 'auth/invalid-verification-code':
      return 'Mã không đúng, vui lòng kiểm tra lại.';
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'Mã đã hết hạn, hãy gửi mã mới.';
    case 'auth/too-many-requests':
      return 'Bạn đã thử quá nhiều lần, vui lòng chờ một lúc rồi thử lại.';
    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
      return 'Số điện thoại không hợp lệ.';
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
    case 'auth/missing-app-credential':
      return 'Không xác thực được reCAPTCHA, vui lòng tải lại trang và thử lại.';
    case 'auth/network-request-failed':
      return 'Mất kết nối mạng, vui lòng thử lại.';
    default:
      return step === 'confirm' ? 'Không xác minh được mã, vui lòng thử lại.' : 'Không gửi được mã xác minh, vui lòng thử lại sau.';
  }
}
