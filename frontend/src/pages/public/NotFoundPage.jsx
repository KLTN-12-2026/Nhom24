import { Button, Input } from 'antd';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ErrorPage from '../../components/ErrorPage';
import usePageMeta from '../../hooks/usePageMeta';

// Trang 404: noindex (không đưa vào kết quả tìm kiếm), có ô tìm việc và các lối đi chính
export default function NotFoundPage() {
  usePageMeta('Không tìm thấy trang', 'Đường dẫn không tồn tại hoặc đã đổi.', { noindex: true });
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const search = (e) => {
    e.preventDefault();
    navigate(q.trim() ? `/jobs?q=${encodeURIComponent(q.trim())}` : '/jobs');
  };

  return (
    <ErrorPage
      code="Lỗi 404"
      title="Không tìm thấy trang này"
      description="Đường dẫn có thể đã đổi hoặc bị gõ sai. Bạn có thể tìm việc làm theo từ khóa hoặc quay về các trang chính."
      role="status"
    >
      <form className="error-page__search" onSubmit={search} role="search" aria-label="Tìm việc làm">
        <Input
          size="large"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Chức danh, kỹ năng hoặc công ty"
          aria-label="Từ khóa tìm việc"
          allowClear
        />
        <Button type="primary" size="large" htmlType="submit">
          Tìm việc
        </Button>
      </form>
      <div className="error-page__links">
        <Link to="/">
          <Button>Về trang chủ</Button>
        </Link>
        <Link to="/companies">
          <Button>Xem công ty</Button>
        </Link>
        <Link to="/guides">
          <Button>Cẩm nang</Button>
        </Link>
      </div>
    </ErrorPage>
  );
}
