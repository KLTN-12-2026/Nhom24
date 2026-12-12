import { Alert, Button, Form, Input } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';

// Cổng đăng nhập riêng cho quản trị viên: không Google, không đăng ký, không quên mật khẩu
export default function AdminLoginPage() {
  usePageMeta('Đăng nhập quản trị', undefined, { noindex: true });
  const { adminLogin } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const onFinish = async (values) => {
    setSubmitting(true);
    setError(null);
    try {
      // AdminRoute thấy phiên mới thì tự chuyển vào khu quản trị
      await adminLogin({ email: values.email.trim(), password: values.password });
    } catch (err) {
      setError(getErrorMessage(err, 'Đăng nhập thất bại'));
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-login">
      <div className="admin-login__card">
        <div className="wordmark admin-login__brand">
          Tuyển dụng <span className="wordmark__ai">AI</span>
        </div>
        <h1>Đăng nhập quản trị</h1>
        <p className="auth__sub">Dành riêng cho quản trị viên của hệ thống.</p>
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
            <Input autoComplete="username" size="large" />
          </Form.Item>
          <Form.Item label="Mật khẩu" name="password" rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}>
            <Input.Password autoComplete="current-password" size="large" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
            Đăng nhập
          </Button>
        </Form>
        <div className="auth__foot">
          <Link to="/">Về trang chủ</Link>
        </div>
      </div>
    </div>
  );
}
