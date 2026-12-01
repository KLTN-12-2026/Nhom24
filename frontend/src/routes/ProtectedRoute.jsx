import { Navigate, Outlet, useLocation } from 'react-router-dom';
import Loading from '../components/Loading';
import { useAuth } from '../context/AuthContext';
import { ROLE_HOME } from '../constants';

// roles bỏ trống: chỉ cần đã đăng nhập. Sai vai trò thì về trang chủ của vai trò đó.
export default function ProtectedRoute({ roles }) {
  const { isAuthenticated, role, initializing } = useAuth();
  const location = useLocation();

  if (initializing) return <Loading fullPage />;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  if (roles && !roles.includes(role)) return <Navigate to={ROLE_HOME[role] || '/'} replace />;
  return <Outlet />;
}
