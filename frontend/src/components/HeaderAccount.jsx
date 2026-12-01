import { Button } from 'antd';
import { Link } from 'react-router-dom';
import { ROLE_HOME } from '../constants';
import NotificationBell from './NotificationBell';
import UserMenu from './UserMenu';

// Khu tài khoản ở header công khai cho người đã đăng nhập. Tách riêng để PublicLayout nạp trễ (Popover, Badge, dayjs relativeTime
// chỉ cần cho người đã đăng nhập; khách chỉ thấy nút Đăng nhập / Đăng ký nên không phải tải phần này).
export default function HeaderAccount({ role }) {
  return (
    <>
      <Link to={ROLE_HOME[role]}>
        <Button type="text" style={{ fontWeight: 600 }}>
          Bảng điều khiển
        </Button>
      </Link>
      <NotificationBell />
      <UserMenu />
    </>
  );
}
