import { CheckOutlined, ExclamationOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input } from 'antd';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { resetPassword } from '../../api/auth';
import { getErrorCode, getErrorDetails, getErrorMessage } from '../../api/axios';
import PasswordStrength from '../../components/PasswordStrength';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';
import { confirmRule, passwordRules } from '../../utils/password';

const PROBLEMS = {
  invalid: {
    title: 'Đường dẫn không hợp lệ',
    body: 'Đường dẫn bị sai, đã được thay bằng thư mới hơn hoặc không tồn tại. Hãy dùng đường dẫn trong thư mới nhất, hoặc yêu cầu một đường dẫn mới.',
  },
  used: {
    title: 'Đường dẫn đã được sử dụng',
    body: 'Mỗi đường dẫn đặt lại mật khẩu chỉ dùng được một lần. Nếu bạn cần đặt lại nữa, hãy yêu cầu một đường dẫn mới.',
  },
  expired: {
    title: 'Đường dẫn đã hết hạn',
    body: 'Đường dẫn đặt lại mật khẩu chỉ có hiệu lực trong 1 giờ. Hãy yêu cầu một đường dẫn mới.',
  },
  locked: {
    title: 'Tài khoản đã bị khóa',
    body: 'Tài khoản bị khóa không đặt lại được mật khẩu. Vui lòng liên hệ quản trị viên.',
  },
};

// Trang đích của đường dẫn trong thư đặt lại mật khẩu: /reset-password?token=...
export default function ResetPasswordPage() {
  usePageMeta('Đặt lại mật khẩu', 'Đặt mật khẩu mới cho tài khoản của bạn.', { noindex: true });
  const [params] = useSearchParams();
  const token = params.get('token');
  const { isAuthenticated, clearLocalSession } = useAuth();
  const [form] = Form.useForm();
  const password = Form.useWatch('password', form);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [problem, setProblem] = useState(token ? null : 'invalid');
  const [done, setDone] = useState(false);

  const onFinish = async (values) => {
    setSubmitting(true);
    setError(null);
    try {
      await resetPassword(token, values.password);
      // Backend đã thu hồi mọi refresh token: phiên đang mở trong trình duyệt này (nếu có) không còn dùng được
      if (isAuthenticated) clearLocalSession();
      setDone(true);
    } catch (err) {
      const code = getErrorCode(err);
      const text = getErrorMessage(err, '');
      if (code === 'TOKEN_EXPIRED') setProblem('expired');
      else if (code === 'TOKEN_INVALID') setProblem(text.includes('đã được sử dụng') ? 'used' : 'invalid');
      else if (code === 'FORBIDDEN') setProblem('locked');
      else if (code === 'VALIDATION_ERROR' && getErrorDetails(err).some((d) => d.field === 'token')) setProblem('invalid');
      else setError(getErrorMessage(err, 'Không đặt lại được mật khẩu, vui lòng thử lại'));
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <div className="auth" style={{ maxWidth: 480 }}>
        <div className="auth__card verify-result" aria-live="polite">
          <span className="verify-result__mark verify-result__mark--success" aria-hidden="true">
            <CheckOutlined />
          </span>
          <h1>Đã đặt lại mật khẩu</h1>
          <p className="auth__sub">Bạn đã được đăng xuất khỏi mọi thiết bị. Hãy đăng nhập bằng mật khẩu mới.</p>
          <div className="verify-result__actions">
            <Link to="/login">
              <Button type="primary">Đăng nhập</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (problem) {
    const content = PROBLEMS[problem];
    return (
      <div className="auth" style={{ maxWidth: 480 }}>
        <div className="auth__card verify-result" aria-live="polite">
          <span className="verify-result__mark verify-result__mark--invalid" aria-hidden="true">
            <ExclamationOutlined />
          </span>
          <h1>{content.title}</h1>
          <p className="auth__sub">{content.body}</p>
          {problem !== 'locked' && (
            <div className="verify-result__actions">
              <Link to="/forgot-password">
                <Button type="primary">Yêu cầu đường dẫn mới</Button>
              </Link>
            </div>
          )}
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
        <h1>Đặt mật khẩu mới</h1>
        <p className="auth__sub">Chọn mật khẩu mới cho tài khoản của bạn. Sau khi đổi, mọi thiết bị sẽ bị đăng xuất.</p>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item label="Mật khẩu mới" name="password" rules={passwordRules} hasFeedback>
            <Input.Password autoComplete="new-password" size="large" autoFocus />
          </Form.Item>
          <PasswordStrength value={password} />
          <Form.Item label="Nhập lại mật khẩu mới" name="confirm" dependencies={['password']} hasFeedback rules={confirmRule('password', 'Vui lòng nhập lại mật khẩu mới')}>
            <Input.Password autoComplete="new-password" size="large" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={submitting} style={{ marginTop: 8 }}>
            Đặt lại mật khẩu
          </Button>
        </Form>
        <div className="auth__foot">
          <Link to="/login">Quay lại đăng nhập</Link>
        </div>
      </div>
    </div>
  );
}
