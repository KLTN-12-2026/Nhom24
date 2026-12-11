import { Button, Pagination } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listFollowedCompanies } from '../../api/alerts';
import CompanyCard from '../../components/CompanyCard';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { Bone } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import usePageMeta from '../../hooks/usePageMeta';

const LIMIT = 12;

export default function FollowingPage() {
  usePageMeta('Công ty đang theo dõi');
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['following', { page }],
    queryFn: () => listFollowedCompanies({ page, limit: LIMIT }),
    placeholderData: (prev) => prev,
  });

  // Bỏ theo dõi công ty cuối của trang cuối làm trang trống: lùi về trang trước
  useEffect(() => {
    if (data && data.items.length === 0 && page > 1) setPage(page - 1);
  }, [data, page]);

  return (
    <div>
      <PageHeader
        title="Công ty đang theo dõi"
        subtitle="Bạn sẽ nhận thông báo khi các công ty này có tin tuyển dụng mới được duyệt."
        extra={
          <Link to="/candidate/saved-searches">
            <Button>Tìm kiếm đã lưu</Button>
          </Link>
        }
      />
      {isLoading ? (
        <div className="company-grid" role="status" aria-label="Đang tải danh sách công ty">
          {[0, 1, 2].map((i) => (
            <div key={i} className="co-card" aria-hidden="true">
              <Bone w="60%" h={18} />
              <Bone w="40%" h={13} style={{ marginTop: 10 }} />
              <Bone w="30%" h={13} style={{ marginTop: 18 }} />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data.items.length === 0 ? (
        <EmptyState
          boxed
          title="Bạn chưa theo dõi công ty nào"
          description="Bấm Theo dõi ở trang công ty để biết ngay khi công ty đăng tin mới. Thông báo hiện ở chuông và được gửi qua email nếu bạn bật."
        >
          <Link to="/companies">
            <Button type="primary">Xem công ty đang tuyển</Button>
          </Link>
        </EmptyState>
      ) : (
        <>
          <div className="company-grid" style={{ opacity: isFetching ? 0.6 : 1 }}>
            {data.items.map((company) => (
              <CompanyCard key={company.id} company={company} />
            ))}
          </div>
          <Pagination
            style={{ marginTop: 16, textAlign: 'center' }}
            current={data.meta.page}
            pageSize={data.meta.limit}
            total={data.meta.total}
            showSizeChanger={false}
            hideOnSinglePage
            onChange={setPage}
          />
        </>
      )}
    </div>
  );
}
