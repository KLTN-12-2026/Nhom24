import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

// Đổi route (pathname) thì cuộn về đầu trang. Đổi query (bộ lọc, trang) không cuộn, trang tự xử lý.
export default function ScrollToTop() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  // Đổi trang thì chuyển focus vào vùng nội dung để người dùng bàn phím / trình đọc màn hình bắt đầu từ đầu trang mới
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [pathname]);
  return null;
}
