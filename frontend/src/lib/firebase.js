import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

// Cấu hình Firebase Web (docs/XAC_MINH_SDT.md). Đây là cấu hình công khai của ứng dụng web, không phải khóa bí mật.
const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Object.values(config).every(Boolean);

let auth = null;
/** Khởi tạo khi cần (chỉ khi người dùng bấm xác minh), nên trang khác không tải SDK */
export function getFirebaseAuth() {
  if (!isFirebaseConfigured) throw new Error('firebase-not-configured');
  if (!auth) {
    auth = getAuth(initializeApp(config));
    auth.languageCode = 'vi';
  }
  return auth;
}
