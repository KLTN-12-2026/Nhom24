import { CheckOutlined, ExclamationOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { unsubscribeAlert } from '../../api/alerts';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import Loading from '../../components/Loading';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';

const DONE_TEXT = {
  search: (name) => `Đã tắt thông báo cho tìm kiếm "${name}". Bạn vẫn xem lại và bật lại được trong mục Tìm kiếm đã lưu.`,
  company: (name) => `Đã bỏ theo dõi ${name || 'công ty này'}. Bạn sẽ không nhận thông báo khi công ty có tin mới.`,
  all: () => 'Đã tắt toàn bộ email thông báo việc làm. Thông báo trên chuông trong ứng dụng vẫn giữ nguyên.',
};

// Đích của liên kết hủy đăng ký trong email: /unsubscribe?token=... Tự thực hiện khi mở, không cần đăng nhập.
export default function UnsubscribePage() {
  usePageMeta('Hủy nhận thông báo', 'Hủy theo dõi hoặc tắt email thông báo việc làm.', { noindex: true });
  const [params] = useSearchParams();
  const token = params.get('token');
  const { isAuthenticated } = useAuth();
  const [state, setState] = useState(token ? 'loading' : 'invalid'); // loading | success | expired | invalid | error
  const [result, setResult] = useState(null);
  const [errorText, setErrorText] = useState(null);
  const started = useRef(false);

  useEffect(() => {
    // React StrictMode chạy effect hai lần ở môi trường dev; gọi một lần (backend vốn cũng cho dùng lại token)
    if (!token || started.current) return;
    started.current = true;
    unsubscribeAlert(token)
      .then((data) => {
        setResult(data);
        setState('success');
      })
      .catch((err) => {
        const code = getErrorCode(err);
        if (code === 'TOKEN_EXPIRED') setState('expired');
        else if (code === 'TOKEN_INVALID' || code === 'VALIDATION_ERROR') setState('invalid');
        else {
          setErrorText(getErrorMessage(err, 'Không hủy được đăng ký'));
          setState('error');
        }
      });
  }, [token]);

  const manage = (
    <Link to={isAuthenticated ? '/candidate/saved-searches' : '/login'} state={{ from: { pathname: '/candidate/saved-searches' } }}>
      <Button type="primary">{isAuthenticated ? 'Quản lý thông báo' : 'Đăng nhập để quản lý thông báo'}</Button>
    </Link>
  );

  const content = {
    success: {
      title: 'Đã cập nhật thông báo',
      body: result ? DONE_TEXT[result.scope](result.name) : '',
      actions: manage,
    },
    expired: {
      title: 'Đường dẫn đã hết hạn',
      body: 'Đường dẫn trong thư chỉ có hiệu lực một thời gian. Hãy đăng nhập để tắt thông báo trong tài khoản.',
      actions: manage,
    },
    invalid: {
      title: 'Đường dẫn không hợp lệ',
      body: 'Đường dẫn bị sai hoặc không tồn tại. Hãy dùng đường dẫn trong thư, hoặc đăng nhập để tắt thông báo trong tài khoản.',
      actions: manage,
    },
    error: {
      title: 'Chưa hủy được',
      body: errorText,
      actions: <Button onClick={() => window.location.reload()}>Thử lại</Button>,
    },
  }[state];

  return (
    <div className="auth" style={{ maxWidth: 480 }}>
      <div className="auth__card verify-result" aria-live="polite">
        {state === 'loading' ? (
          <>
            <h1>Đang cập nhật thông báo</h1>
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
            <div className="auth__foot">
              <Link to="/">Về trang chủ</Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
