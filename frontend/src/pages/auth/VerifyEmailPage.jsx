import { CheckOutlined, ExclamationOutlined } from '@ant-design/icons';
import { App, Button } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { resendVerification, verifyEmail } from '../../api/auth';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import Loading from '../../components/Loading';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';
import { ROLE_HOME } from '../../constants';

// Trang đích của đường dẫn trong thư xác minh: /verify-email?token=...
export default function VerifyEmailPage() {
  usePageMeta('Xác minh email', 'Xác minh địa chỉ email của tài khoản.', { noindex: true });
  const [params] = useSearchParams();
  const token = params.get('token');
  const { message } = App.useApp();
  const { isAuthenticated, role, user, refreshUser } = useAuth();
  const [state, setState] = useState(token ? 'loading' : 'invalid'); // loading | success | expired | invalid | error
  const [errorText, setErrorText] = useState(null);
  const [resending, setResending] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // React StrictMode chạy effect hai lần ở môi trường dev; chỉ gọi API một lần
    if (!token || started.current) return;
    started.current = true;
    verifyEmail(token)
      .then(async () => {
        if (isAuthenticated) await refreshUser().catch(() => {});
        setState('success');
      })
      .catch((err) => {
        const code = getErrorCode(err);
        if (code === 'TOKEN_EXPIRED') setState('expired');
        else if (code === 'TOKEN_INVALID' || code === 'VALIDATION_ERROR') setState('invalid');
        else {
          setErrorText(getErrorMessage(err, 'Không xác minh được email'));
          setState('error');
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const resend = async () => {
    setResending(true);
    try {
      await resendVerification();
      message.success('Đã gửi thư xác minh mới, vui lòng kiểm tra hộp thư');
    } catch (err) {
      message.error(getErrorMessage(err, 'Không gửi được thư xác minh'));
    } finally {
      setResending(false);
    }
  };

  const resendAction = isAuthenticated ? (
    user?.emailVerified ? null : (
      <Button type="primary" onClick={resend} loading={resending}>
        Gửi lại thư xác minh
      </Button>
    )
  ) : (
    <Link to="/login" state={{ from: { pathname: '/verify-email' } }}>
      <Button type="primary">Đăng nhập để gửi lại thư</Button>
    </Link>
  );

  const content = {
    success: {
      title: 'Email đã được xác minh',
      body: 'Cảm ơn bạn. Tài khoản của bạn đã đủ điều kiện nộp đơn ứng tuyển hoặc đăng tin tuyển dụng.',
      actions: (
        <Link to={isAuthenticated ? ROLE_HOME[role] || '/' : '/login'}>
          <Button type="primary">{isAuthenticated ? 'Về bảng điều khiển' : 'Đăng nhập'}</Button>
        </Link>
      ),
    },
    expired: {
      title: 'Đường dẫn đã hết hạn',
      body: 'Đường dẫn xác minh chỉ có hiệu lực 24 giờ. Hãy gửi lại thư để nhận đường dẫn mới.',
      actions: resendAction,
    },
    invalid: {
      title: 'Đường dẫn không hợp lệ',
      body: 'Đường dẫn bị sai, đã bị thay bằng thư mới hơn hoặc không tồn tại. Hãy dùng đường dẫn trong thư xác minh mới nhất, hoặc gửi lại thư.',
      actions: resendAction,
    },
    error: {
      title: 'Chưa xác minh được',
      body: errorText,
      actions: (
        <Button onClick={() => window.location.reload()}>Thử lại</Button>
      ),
    },
  }[state];

  return (
    <div className="auth" style={{ maxWidth: 480 }}>
      <div className="auth__card verify-result" aria-live="polite">
        {state === 'loading' ? (
          <>
            <h1>Đang xác minh email</h1>
            <Loading />
          </>
        ) : (
          <>
            <span className={`verify-result__mark verify-result__mark--${state}`} aria-hidden="true">
              {state === 'success' ? <CheckOutlined /> : <ExclamationOutlined />}
            </span>
            <h1>{content.title}</h1>
            <p className="auth__sub">{content.body}</p>
            {content.actions && <div className="verify-result__actions">{content.actions}</div>}
            {state !== 'success' && (
              <div className="auth__foot">
                <Link to="/">Về trang chủ</Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
