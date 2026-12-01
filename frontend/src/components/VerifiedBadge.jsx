import { CheckOutlined } from '@ant-design/icons';

// Nhãn "Đã xác minh" của công ty: viền 1px màu nhấn, nền nhạt, không biểu tượng màu
export default function VerifiedBadge({ small = false, className = '' }) {
  return (
    <span
      className={`verified-badge${small ? ' verified-badge--sm' : ''} ${className}`.trim()}
      title="Công ty đã được quản trị viên xác minh giấy phép kinh doanh"
    >
      <CheckOutlined aria-hidden="true" />
      Đã xác minh
    </span>
  );
}
