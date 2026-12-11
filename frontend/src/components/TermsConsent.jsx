import { Checkbox } from 'antd';
import { Link } from 'react-router-dom';

// Nhãn đồng ý Điều khoản và Quyền riêng tư (CONTRACT 8.15). Liên kết mở tab mới để không mất dữ liệu đang nhập.
export function TermsLabel() {
  return (
    <span>
      Tôi đã đọc và đồng ý với{' '}
      <Link to="/terms" target="_blank" rel="noopener noreferrer">
        Điều khoản sử dụng
      </Link>{' '}
      và{' '}
      <Link to="/privacy" target="_blank" rel="noopener noreferrer">
        Chính sách quyền riêng tư
      </Link>
      .
    </span>
  );
}

export default function TermsConsent({ checked, onChange, disabled }) {
  return (
    <Checkbox checked={checked} onChange={(e) => onChange?.(e.target.checked)} disabled={disabled}>
      <TermsLabel />
    </Checkbox>
  );
}
