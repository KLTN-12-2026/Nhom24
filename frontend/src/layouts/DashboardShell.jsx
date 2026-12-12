import { MenuOutlined } from '@ant-design/icons';
import { Button, Drawer, Grid } from 'antd';
import { Suspense, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import Loading from '../components/Loading';
import NotificationBell from '../components/NotificationBell';
import { AccountBlock } from '../components/UserMenu';
import VerifyBanner from '../components/VerifyBanner';
import { useNoIndex } from '../hooks/usePageMeta';

function Wordmark() {
  return (
    <Link to="/" className="wordmark" aria-label="Tuyển dụng AI, về trang chủ">
      Tuyển dụng <span className="wordmark__ai">AI</span>
    </Link>
  );
}

// Khung dùng chung cho layout Candidate / Employer / Admin: sidebar cố định (drawer trên điện thoại)
export default function DashboardShell({ title, menuItems, withBell = true }) {
  useNoIndex(); // khu riêng của ứng viên / nhà tuyển dụng / quản trị: không lập chỉ mục
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [open, setOpen] = useState(false);
  const location = useLocation();

  // Chọn mục menu có đường dẫn khớp dài nhất
  const selected = menuItems
    .map((i) => i.key)
    .filter((k) => location.pathname === k || location.pathname.startsWith(`${k}/`))
    .sort((a, b) => b.length - a.length)[0];

  const nav = (
    <nav className="shell__nav" aria-label={title}>
      {menuItems.map((item) => (
        <Link
          key={item.key}
          to={item.key}
          className={`shell__nav-item${item.key === selected ? ' shell__nav-item--active' : ''}`}
          aria-current={item.key === selected ? 'page' : undefined}
          onClick={() => setOpen(false)}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Bỏ qua điều hướng, đến nội dung chính
      </a>
      {!isMobile && (
        <aside className="shell__side">
          <div className="shell__brand">
            <div>
              <Wordmark />
              <span className="label shell__role">{title}</span>
            </div>
            {withBell && <NotificationBell />}
          </div>
          {nav}
          <AccountBlock />
        </aside>
      )}
      <div className="shell__main">
        {isMobile && (
          <header className="shell__topbar">
            <Button type="text" aria-label="Mở menu" icon={<MenuOutlined />} onClick={() => setOpen(true)} />
            <Wordmark />
            {withBell ? <NotificationBell /> : <span style={{ width: 32 }} />}
          </header>
        )}
        <main id="main-content" tabIndex={-1} className="shell__content">
          <VerifyBanner />
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <Drawer
        placement="left"
        open={open}
        onClose={() => setOpen(false)}
        width={272}
        title={
          <div>
            <Wordmark />
            <span className="label shell__role">{title}</span>
          </div>
        }
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
      >
        {nav}
        <AccountBlock />
      </Drawer>
    </div>
  );
}
