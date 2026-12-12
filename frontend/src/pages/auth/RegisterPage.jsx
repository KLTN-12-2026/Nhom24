import { Alert, App, Button, Form, Input, Radio } from 'antd';
import TermsConsent from '../../components/TermsConsent';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getErrorDetails, getErrorMessage } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import GoogleSignInButton from '../../components/GoogleSignInButton';
import usePageMeta from '../../hooks/usePageMeta';
import { GOOGLE_ENABLED, ROLE_HOME } from '../../constants';
import PasswordStrength from '../../components/PasswordStrength';
import { phoneRule } from '../../utils/phone';
import { confirmRule, passwordRules } from '../../utils/password';
import { redirectTarget } from '../../utils/redirect';

export default function RegisterPage() {
  usePageMeta('Đăng ký', 'Tạo tài khoản ứng viên hoặc nhà tuyển dụng.', { noindex: true });
  const { register, googleLogin, isAuthenticated, role } = useAuth();
  const { message } = App.useApp();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const selectedRole = Form.useWatch('role', form);
  const password = Form.useWatch('password', form);
  const acceptTerms = Form.useWatch('acceptTerms', form) === true;

  // Đăng ký xong trang vẽ lại trước khi navigate bên dưới có hiệu lực, nên hai chỗ phải dùng cùng một đích
  const target = redirectTarget(location);
  if (isAuthenticated) return <Navigate to={target || ROLE_HOME[role] || '/'} replace />;

  const onGoogle = async (credential, accept) => {
    const user = await googleLogin(credential, form.getFieldValue('role'), accept);
    if (user.role === 'employer' && !user.phone) {
      message.info('Vui lòng bổ sung số điện thoại và xác minh công ty để đăng tin.');
    }
    navigate(target || ROLE_HOME[user.role] || '/', { replace: true });
  };

  const onFinish = async (values) => {
    setSubmitting(true);
    setError(null);
    const payload = {
      email: values.email.trim(),
      password: values.password,
      fullName: values.fullName.trim(),
      role: values.role,
      website: values.website || '', // ô ẩn chống bot, người thật luôn để trống
      acceptTerms: true, // v1.23: hộp tick bắt buộc
    };
    if (values.phone?.trim()) payload.phone = values.phone.trim();
    if (values.role === 'employer') payload.companyName = values.companyName.trim();
    try {
      const user = await register(payload);
      message.success('Đăng ký thành công. Chúng tôi đã gửi thư xác minh tới email của bạn.');
      navigate(target || ROLE_HOME[user.role] || '/', { replace: true });
    } catch (err) {
      // Gắn lỗi theo trường nếu backend trả details
      const details = getErrorDetails(err);
      if (details.length) {
        form.setFields(details.map((d) => ({ name: d.field, errors: [d.message] })));
      }
      setError(getErrorMessage(err, 'Đăng ký thất bại'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth" style={{ maxWidth: 480 }}>
      <div className="auth__card">
        <h1>Tạo tài khoản</h1>
        <p className="auth__sub">Chọn đúng vai trò, bạn không đổi được sau khi đăng ký.</p>
        {error && <Alert type="error" message={error} style={{ marginBottom: 16 }} />}
        <Form
          form={form}
          layout="vertical"
          onFinish={onFinish}
          requiredMark={false}
          initialValues={{ role: searchParams.get('role') === 'employer' ? 'employer' : 'candidate' }}
        >
          <Form.Item label="Bạn là" name="role">
            <Radio.Group optionType="button" buttonStyle="solid" size="large">
              <Radio.Button value="candidate">Ứng viên</Radio.Button>
              <Radio.Button value="employer">Nhà tuyển dụng</Radio.Button>
            </Radio.Group>
          </Form.Item>
          {GOOGLE_ENABLED && <GoogleSignInButton onCredential={onGoogle} disabled={submitting} acceptTerms={acceptTerms} />}
          <Form.Item
            label="Họ và tên"
            name="fullName"
            rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập họ tên' }]}
          >
            <Input autoComplete="name" />
          </Form.Item>
          {selectedRole === 'employer' && (
            <Form.Item
              label="Tên công ty"
              name="companyName"
              rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập tên công ty' }]}
            >
              <Input />
            </Form.Item>
          )}
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input autoComplete="email" />
          </Form.Item>
          <Form.Item
            label={selectedRole === 'employer' ? 'Số điện thoại' : 'Số điện thoại (không bắt buộc)'}
            name="phone"
            rules={[
              { required: selectedRole === 'employer', whitespace: true, message: 'Nhà tuyển dụng cần nhập số điện thoại' },
              phoneRule,
            ]}
            extra={selectedRole === 'employer' ? 'Số di động Việt Nam, ví dụ 0912 345 678' : 'Ứng viên chỉ cần nhập số khi ứng tuyển'}
          >
            <Input autoComplete="tel" inputMode="tel" />
          </Form.Item>
          {/* Ô ẩn chống bot: người dùng không thấy, trình đọc màn hình bỏ qua, bot thường tự điền */}
          <div className="hp-field" aria-hidden="true">
            <label htmlFor="register-website">Website</label>
            <Form.Item name="website" noStyle>
              <Input id="register-website" tabIndex={-1} autoComplete="off" />
            </Form.Item>
          </div>
          <Form.Item label="Mật khẩu" name="password" rules={passwordRules} hasFeedback>
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <PasswordStrength value={password} />
          <Form.Item label="Nhập lại mật khẩu" name="confirm" dependencies={['password']} hasFeedback rules={confirmRule('password')}>
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item
            name="acceptTerms"
            valuePropName="checked"
            rules={[{ validator: (_, v) => (v ? Promise.resolve() : Promise.reject(new Error('Bạn cần đồng ý với Điều khoản và Chính sách quyền riêng tư để đăng ký'))) }]}
          >
            <TermsConsent />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
            Đăng ký
          </Button>
        </Form>
        <div className="auth__foot">
          Đã có tài khoản? <Link to={{ pathname: '/login', search: location.search }} state={location.state}>Đăng nhập</Link>
        </div>
      </div>
    </div>
  );
}
