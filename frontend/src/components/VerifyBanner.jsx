import { App, Button } from 'antd';
import { useState } from 'react';
import { resendVerification } from '../api/auth';
import { getErrorMessage } from '../api/axios';
import { useAuth } from '../context/AuthContext';

// Banner nhắc xác minh email: hiện cho mọi tài khoản chưa xác minh (trừ quản trị viên), có nút gửi lại thư
export default function VerifyBanner() {
  const { user, refreshUser } = useAuth();
  const { message } = App.useApp();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  if (!user || user.role === 'admin' || user.emailVerified) return null;

  const resend = async () => {
    setSending(true);
    try {
      const res = await resendVerification();
      if (res.alreadyVerified) {
        await refreshUser();
        return;
      }
      setSent(true);
      message.success('Đã gửi lại thư xác minh, vui lòng kiểm tra hộp thư');
    } catch (err) {
      message.error(getErrorMessage(err, 'Không gửi được thư xác minh'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="verify-banner" role="status">
      <div className="verify-banner__text">
        <strong>Email {user.email} chưa được xác minh.</strong>{' '}
        <span>
          {sent
            ? 'Thư mới đã được gửi, hãy mở đường dẫn trong thư (có hiệu lực 24 giờ).'
            : user.role === 'employer'
              ? 'Bạn chưa đăng hoặc gửi duyệt tin được cho tới khi xác minh.'
              : 'Bạn chưa nộp đơn ứng tuyển được cho tới khi xác minh.'}
        </span>
      </div>
      <Button size="small" onClick={resend} loading={sending}>
        {sent ? 'Gửi lại lần nữa' : 'Gửi lại thư xác minh'}
      </Button>
    </div>
  );
}
