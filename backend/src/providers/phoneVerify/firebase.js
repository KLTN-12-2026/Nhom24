import fs from 'node:fs';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

// Xác minh ID token của Firebase Phone Auth (docs/XAC_MINH_SDT.md). Khóa dịch vụ nạp từ đường dẫn trong
// FIREBASE_SERVICE_ACCOUNT_PATH; nội dung khóa không bao giờ được ghi log hay đưa vào thông báo lỗi.

let authPromise = null;

async function getAuth() {
  if (!env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    throw new ApiError('NOT_IMPLEMENTED', 'Xác minh số điện thoại bằng Firebase chưa được cấu hình');
  }
  authPromise ??= (async () => {
    let credential;
    try {
      credential = JSON.parse(fs.readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'));
    } catch {
      throw new Error('không đọc được khóa dịch vụ Firebase'); // không kèm nội dung hay chi tiết lỗi
    }
    const admin = await import('firebase-admin/app');
    const { getAuth: adminAuth } = await import('firebase-admin/auth');
    const app = admin.getApps()[0] ?? admin.initializeApp({ credential: admin.cert(credential) });
    return adminAuth(app);
  })();
  try {
    return await authPromise;
  } catch (err) {
    authPromise = null; // cho phép thử lại sau khi sửa cấu hình
    console.error(`[phone] ${err.message}`);
    throw new ApiError('NOT_IMPLEMENTED', 'Xác minh số điện thoại bằng Firebase chưa được cấu hình');
  }
}

/** Trả về các claim đã được Firebase ký: { phone_number, auth_time, sign_in_provider }. Token sai / hết hạn thì ném ApiError. */
export async function verifyFirebaseIdToken(idToken) {
  const auth = await getAuth();
  try {
    const decoded = await auth.verifyIdToken(idToken);
    return {
      phone_number: decoded.phone_number,
      auth_time: decoded.auth_time,
      sign_in_provider: decoded.firebase?.sign_in_provider,
    };
  } catch (err) {
    if (err?.code === 'auth/id-token-expired') throw new ApiError('TOKEN_EXPIRED', 'Phiên xác minh đã hết hạn, hãy gửi mã mới');
    throw new ApiError('TOKEN_INVALID', 'Mã xác minh không hợp lệ, hãy gửi mã mới');
  }
}
