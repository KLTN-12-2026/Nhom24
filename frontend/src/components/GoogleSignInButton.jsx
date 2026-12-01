import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import { Alert, Button } from 'antd';
import { useState } from 'react';
import { getErrorCode, getErrorMessage } from '../api/axios';
import { GOOGLE_CLIENT_ID, GOOGLE_ENABLED } from '../constants';
import TermsConsent from './TermsConsent';

/**
 * Nút "Tiếp tục với Google" (ID token). Ẩn hẳn khi thiếu VITE_GOOGLE_CLIENT_ID.
 * `onCredential(credential, acceptTerms)` trả Promise; lỗi được hiển thị bằng tiếng Việt ngay dưới nút.
 * v1.23: `acceptTerms` là trạng thái hộp tick của trang đăng ký. Tài khoản Google mới mà chưa đồng ý thì backend trả
 * CONSENT_REQUIRED, nút hiện hộp tick ngay tại chỗ rồi gửi lại cùng token (token Google dùng lại được trong vài phút).
 */
export default function GoogleSignInButton({ onCredential, disabled = false, acceptTerms = false }) {
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null); // credential đang chờ người dùng đồng ý điều khoản
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!GOOGLE_ENABLED) return null;

  const submit = async (credential, accept) => {
    setError(null);
    setBusy(true);
    try {
      await onCredential(credential, accept);
      setPending(null);
    } catch (err) {
      if (getErrorCode(err) === 'CONSENT_REQUIRED') {
        setPending(credential);
        setAgreed(false);
      } else {
        setPending(null);
        setError(getErrorMessage(err, 'Đăng nhập bằng Google thất bại'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSuccess = async ({ credential }) => {
    if (!credential) {
      setError('Không nhận được phản hồi từ Google, vui lòng thử lại');
      return;
    }
    await submit(credential, acceptTerms === true);
  };

  return (
    <div className="google-auth">
      <div className={`google-auth__btn${disabled || busy ? ' is-disabled' : ''}`}>
        {/* Provider chỉ bọc nút này: tập lệnh của Google chỉ tải ở trang đăng nhập / đăng ký, không tải ở mọi trang */}
        <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
          <GoogleLogin
            onSuccess={handleSuccess}
            onError={() => setError('Không thể đăng nhập bằng Google, vui lòng thử lại')}
            text="continue_with"
            shape="rectangular"
            theme="outline"
            size="large"
            width={String(Math.min(356, Math.max(200, window.innerWidth - 64)))}
            locale="vi"
          />
        </GoogleOAuthProvider>
      </div>
      {pending && (
        <div className="google-auth__consent" role="group" aria-label="Đồng ý điều khoản để tạo tài khoản">
          <p>Email này chưa có tài khoản. Hãy đồng ý điều khoản để tạo tài khoản mới.</p>
          <TermsConsent checked={agreed} onChange={setAgreed} />
          <Button type="primary" block disabled={!agreed} loading={busy} onClick={() => submit(pending, true)}>
            Đồng ý và tạo tài khoản
          </Button>
        </div>
      )}
      {error && <Alert type="error" message={error} style={{ marginTop: 12 }} />}
      <div className="google-auth__or">
        <span>hoặc</span>
      </div>
    </div>
  );
}
