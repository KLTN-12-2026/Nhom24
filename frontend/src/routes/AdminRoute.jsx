import { lazy } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import Loading from '../components/Loading';
import { useAuth } from '../context/AuthContext';
import PublicLayout from '../layouts/PublicLayout';

const NotFoundPage = lazy(() => import('../pages/public/NotFoundPage'));

// Người không phải admin thấy đúng trang 404 của site, như thể /admin/* không tồn tại
function NotFoundScreen() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

/**
 * Cổng /admin/*. Mặc định bảo vệ khu quản trị; `login` dùng cho chính trang /admin/login.
 * Chưa đăng nhập: vào khu quản trị thì chuyển tới /admin/login. Đã là admin: /admin/login chuyển về /admin.
 * Đã đăng nhập vai trò khác: 404 cho mọi đường dẫn /admin/*, kể cả /admin/login.
 */
export default function AdminRoute({ login = false, children }) {
  const { isAuthenticated, role, initializing } = useAuth();
  const location = useLocation();

  if (initializing) return <Loading fullPage />;
  if (isAuthenticated && role !== 'admin') return <NotFoundScreen />;
  if (login) {
    const from = location.state?.from?.pathname;
    return isAuthenticated ? <Navigate to={from?.startsWith('/admin/') && from !== '/admin/login' ? from : '/admin'} replace /> : children;
  }
  if (!isAuthenticated) return <Navigate to="/admin/login" replace state={{ from: location }} />;
  return <Outlet />;
}
