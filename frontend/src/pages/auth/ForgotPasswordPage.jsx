import { CheckOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input } from 'antd';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { forgotPassword } from '../../api/auth';
import { getErrorMessage } from '../../api/axios';
import usePageMeta from '../../hooks/usePageMeta';

const RESEND_SECONDS = 60;

// Trang gửi yêu cầu đặt lại mật khẩu. Phản hồi luôn giống nhau dù email có tài khoản hay không.
export default function ForgotPasswordPage() {
  usePageMeta('Quên mật khẩu', 'Nhận đường dẫn đặt lại mật khẩu qua email.', { noindex: true });
  const location = useLocation();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [sentTo, setSentTo] = useState(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async (email) => {
    setSubmitting(true);
    setError(null);
    try {
      await forgotPassword(email);
      setSentTo(email);
      setWait(RESEND_SECONDS);
    } catch (err) {
      setError(getErrorMessage(err, 'Không gửi được yêu cầu, vui lòng thử lại'));
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <div className="auth" style={{ maxWidth: 480 }}>
        <div className="auth__card verify-result" aria-live="polite">
          <span className="verify-result__mark verify-result__mark--success" aria-hidden="true">
            <CheckOutlined />
          </span>
          <h1>Kiểm tra hộp thư của bạn</h1>
          <p className="auth__sub">
            Nếu <strong>{sentTo}</strong> có tài khoản, chúng tôi đã gửi hướng dẫn đặt lại mật khẩu. Đường dẫn chỉ dùng được một lần
            và có hiệu lực trong 1 giờ. Nếu chưa thấy thư, hãy xem cả mục thư rác.
          </p>
          {error && <Alert type="error" message={error} style={{ marginBottom: 16, textAlign: 'left' }} />}
          <div className="verify-result__actions">
            <Button onClick={() => send(sentTo)} loading={submitting} disabled={wait > 0}>
              {wait > 0 ? `Gửi lại sau ${wait} giây` : 'Gửi lại thư'}
            </Button>
            <Button type="text" onClick={() => setSentTo(null)}>
              Dùng email khác
            </Button>
          </div>
          <div className="auth__foot">
            <Link to="/login">Quay lại đăng nhập</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="auth__card">
        <h1>Quên mật khẩu</h1>
        <p className="auth__sub">
          Nhập email đăng ký, chúng tôi sẽ gửi đường dẫn để đặt mật khẩu mới. Tài khoản đăng nhập bằng Google cũng dùng cách này để
          đặt mật khẩu lần đầu.
        </p>
        {error && <Alert type="error" message={error} style={{ marginBottom: 16 }} />}
        <Form
          form={form}
          layout="vertical"
          onFinish={(v) => send(v.email.trim())}
          requiredMark={false}
          initialValues={{ email: location.state?.email || '' }}
        >
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input autoComplete="email" placeholder="ten@email.com" size="large" autoFocus />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
            Gửi đường dẫn đặt lại
          </Button>
        </Form>
        <div className="auth__foot">
          Nhớ mật khẩu rồi? <Link to="/login">Đăng nhập</Link>
        </div>
      </div>
    </div>
  );
}
