import { Button } from 'antd';
import { Suspense, lazy } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import Loading from '../components/Loading';
import VerifyBanner from '../components/VerifyBanner';
import { useAuth } from '../context/AuthContext';
import { DEMO_NOTICE, FOOTER_COLUMNS, MAIN_NAV } from '../content/site';

const HeaderAccount = lazy(() => import('../components/HeaderAccount'));

const navClass = ({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`;

function MainNav({ className, label }) {
  return (
    <nav className={className} aria-label={label}>
      {MAIN_NAV.map((item) => (
        <NavLink key={item.to} to={item.to} className={navClass}>
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

function Footer({ isAuthenticated, role }) {
  // Liên kết chỉ dành cho khách hoặc cho một vai trò thì ẩn với người còn lại
  const visible = (link) => (!link.guestOnly || !isAuthenticated) && (!link.role || link.role === role);
  return (
    <footer className="public-footer">
      <div className="container">
        <div className="footer-cols">
          <div className="footer-brand">
            <Link to="/" className="wordmark">
              Tuyển dụng <span className="wordmark__ai">AI</span>
            </Link>
            <p>Đối chiếu CV với tin tuyển dụng bằng AI. Người dùng và nhà tuyển dụng vẫn là người quyết định.</p>
          </div>
          {FOOTER_COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h2 className="footer-title">{col.title}</h2>
              <ul>
                {col.links.filter(visible).map((link) => (
                  <li key={link.to + link.label}>
                    <Link to={link.to}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="footer-bottom">
          <span>{DEMO_NOTICE}</span>
          <span>Tuyển dụng AI &copy; {new Date().getFullYear()}</span>
        </div>
      </div>
    </footer>
  );
}

export default function PublicLayout() {
  const { isAuthenticated, role } = useAuth();

  return (
    <>
      <a className="skip-link" href="#main-content">
        Bỏ qua điều hướng, đến nội dung chính
      </a>
      <header className="public-header">
        <div className="container public-header__inner">
          <Link to="/" className="wordmark" aria-label="Tuyển dụng AI, về trang chủ">
            Tuyển dụng <span className="wordmark__ai">AI</span>
          </Link>
          <MainNav className="public-header__nav" label="Điều hướng chính" />
          <div className="public-header__actions">
            {isAuthenticated ? (
              <Suspense fallback={<span className="header-account-ph" aria-hidden="true" />}>
                <HeaderAccount role={role} />
              </Suspense>
            ) : (
              <>
                <Link to="/login">
                  <Button>Đăng nhập</Button>
                </Link>
                <Link to="/register">
                  <Button type="primary">Đăng ký</Button>
                </Link>
              </>
            )}
          </div>
        </div>
        <div className="public-subnav">
          <div className="container">
            <MainNav className="public-subnav__inner" label="Điều hướng trên điện thoại" />
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="container public-main">
        <VerifyBanner />
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer isAuthenticated={isAuthenticated} role={role} />
    </>
  );
}
