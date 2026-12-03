import { Button, Card } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getAdminStats } from '../../api/admin';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import MiniBarChart from '../../components/MiniBarChart';
import PageHeader from '../../components/PageHeader';
import StatTile, { StatGrid } from '../../components/StatTile';
import { JOB_CATEGORY_LABEL, JOB_STATUS, JOB_STATUS_LABEL, ROLES, ROLE_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

export default function AdminDashboardPage() {
  usePageMeta('Tổng quan hệ thống');
  const { data: s, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: getAdminStats,
  });

  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const totalUsers = ROLES.reduce((sum, r) => sum + (s.usersByRole?.[r] || 0), 0);
  const totalJobs = JOB_STATUS.reduce((sum, k) => sum + (s.jobsByStatus?.[k] || 0), 0);
  const pending = s.jobsByStatus?.pending || 0;
  const maxCategory = Math.max(1, ...(s.topCategories || []).map((c) => c.count));

  return (
    <div>
      <PageHeader title="Tổng quan hệ thống" subtitle="Số liệu người dùng, tin tuyển dụng và đơn ứng tuyển" />

      {pending > 0 && (
        <div className="notice-warn">
          <span>
            Có <strong>{pending}</strong> tin đang chờ duyệt.
          </span>
          <Link to="/admin/jobs">
            <Button size="small">Duyệt ngay</Button>
          </Link>
        </div>
      )}

      <StatGrid min={170}>
        <StatTile label="Tổng người dùng" value={totalUsers} to="/admin/users" />
        <StatTile label="Tổng tin tuyển dụng" value={totalJobs} />
        <StatTile label="Tổng đơn ứng tuyển" value={s.totalApplications} />
        <StatTile label="Tin chờ duyệt" value={pending} tone={pending ? 'warn' : undefined} to="/admin/jobs" />
      </StatGrid>

      <div className="grid-3 gap-top">
        <Card title="Người dùng theo vai trò">
          <dl className="kv-list">
            {ROLES.map((r) => (
              <div key={r}>
                <dt>{ROLE_LABEL[r]}</dt>
                <dd>{s.usersByRole?.[r] || 0}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Tin tuyển dụng theo trạng thái">
          <dl className="kv-list">
            {JOB_STATUS.map((k) => (
              <div key={k}>
                <dt>{JOB_STATUS_LABEL[k]}</dt>
                <dd>{s.jobsByStatus?.[k] || 0}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Ngành nghề tuyển nhiều nhất">
          {s.topCategories?.length ? (
            s.topCategories.map((c) => (
              <div key={c.category} className="rank-row">
                <div className="rank-row__head">
                  <span>{JOB_CATEGORY_LABEL[c.category] || c.category}</span>
                  <strong className="num">{c.count} tin</strong>
                </div>
                <span className="bar" role="img" aria-label={`${JOB_CATEGORY_LABEL[c.category] || c.category}: ${c.count} tin`}>
                  <i style={{ width: `${Math.round((c.count / maxCategory) * 100)}%` }} />
                </span>
              </div>
            ))
          ) : (
            <EmptyState description="Chưa có tin đang tuyển." />
          )}
        </Card>
      </div>

      <Card title="Người dùng mới 30 ngày qua" className="gap-top">
        <MiniBarChart data={s.newUsersLast30Days || []} unit="người dùng" />
      </Card>
    </div>
  );
}
