import { Button, Pagination } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listSavedJobs } from '../../api/candidates';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import JobCard from '../../components/JobCard';
import { JobListSkeleton } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import usePageMeta from '../../hooks/usePageMeta';

export default function SavedJobsPage() {
  usePageMeta('Tin đã lưu');
  const [page, setPage] = useState(1);
  const limit = 10;
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['saved', { page, limit }],
    queryFn: () => listSavedJobs({ page, limit }),
    placeholderData: (prev) => prev,
  });

  // Bỏ lưu ở trang cuối làm trang trống: lùi về trang trước
  useEffect(() => {
    if (data && data.items.length === 0 && page > 1) setPage(page - 1);
  }, [data, page]);

  return (
    <div>
      <PageHeader title="Tin đã lưu" subtitle="Các tin tuyển dụng bạn quan tâm" />
      {isLoading ? (
        <JobListSkeleton count={3} />
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data.items.length === 0 ? (
        <EmptyState boxed title="Chưa có tin nào được lưu" description="Bấm biểu tượng trái tim ở mỗi tin để lưu lại và xem sau.">
          <Link to="/jobs">
            <Button type="primary">Tìm việc làm</Button>
          </Link>
        </EmptyState>
      ) : (
        <>
          <div className="stack" style={{ opacity: isFetching ? 0.6 : 1 }}>
            {data.items.map((job) => (
              <JobCard key={job.id} job={job} saved />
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
