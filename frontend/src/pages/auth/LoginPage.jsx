import { Alert, Button, Form, Input } from 'antd';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { GOOGLE_ENABLED, ROLE_HOME } from '../../constants';
import GoogleSignInButton from '../../components/GoogleSignInButton';
import usePageMeta from '../../hooks/usePageMeta';
import { redirectTarget } from '../../utils/redirect';

export default function LoginPage() {
  usePageMeta('Đăng nhập', undefined, { noindex: true });
  const { login, googleLogin, isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Đăng nhập xong thì trang vẽ lại trước khi navigate bên dưới có hiệu lực, nên hai chỗ phải dùng cùng một đích
  const target = redirectTarget(location);
  if (isAuthenticated) return <Navigate to={target || ROLE_HOME[role] || '/'} replace />;

  const goAfterLogin = (user) => navigate(target || ROLE_HOME[user.role] || '/', { replace: true });

  // v1.23: tài khoản Google mới phải đồng ý điều khoản; GoogleSignInButton tự hỏi khi backend trả CONSENT_REQUIRED
  const onGoogle = async (credential, acceptTerms) => goAfterLogin(await googleLogin(credential, undefined, acceptTerms));

  const onFinish = async (values) => {
    setSubmitting(true);
    setError(null);
    try {
      goAfterLogin(await login({ email: values.email.trim(), password: values.password }));
    } catch (err) {
      setError(getErrorMessage(err, 'Đăng nhập thất bại'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth__card">
        <h1>Đăng nhập</h1>
        <p className="auth__sub">Dùng email và mật khẩu bạn đã đăng ký.</p>
        <GoogleSignInButton onCredential={onGoogle} disabled={submitting} />
        {error && <Alert type="error" message={error} style={{ marginBottom: 16 }} />}
        <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input autoComplete="username" placeholder="ten@email.com" size="large" />
          </Form.Item>
          <Form.Item
            label="Mật khẩu"
            name="password"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
            extra={
              <Link to="/forgot-password" className="auth__aside-link">
                Quên mật khẩu?
              </Link>
            }
          >
            <Input.Password autoComplete="current-password" size="large" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
            Đăng nhập
          </Button>
        </Form>
        <div className="auth__foot">
          Chưa có tài khoản? <Link to={{ pathname: '/register', search: location.search }} state={location.state}>Đăng ký</Link>
          {GOOGLE_ENABLED && (
            <div className="google-auth__hint">
              Tài khoản mới tạo bằng Google tại đây là ứng viên. Nhà tuyển dụng hãy dùng trang Đăng ký.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
