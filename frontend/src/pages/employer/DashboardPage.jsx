import { PlusOutlined } from '@ant-design/icons';
import { Button, Card, Table } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getEmployerStats } from '../../api/jobs';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import MiniBarChart from '../../components/MiniBarChart';
import PageHeader from '../../components/PageHeader';
import ScoreTag from '../../components/ScoreTag';
import StatTile, { StatGrid } from '../../components/StatTile';
import ApplicationStatusTag from '../../components/StatusTag';
import UpcomingInterviews from '../../components/UpcomingInterviews';
import { deadlineText, formatDate, formatDateTime } from '../../components/jobFormat';
import { EMPLOYER_STATUS_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

const FUNNEL = ['submitted', 'viewed', 'shortlisted', 'interview', 'offered', 'hired'];
const ENDED = ['rejected', 'withdrawn'];

// Phễu theo trạng thái hiện tại của đơn: thanh dài theo số đơn so với trạng thái đông nhất
function Funnel({ byStatus = {} }) {
  const max = Math.max(1, ...[...FUNNEL, ...ENDED].map((k) => byStatus[k] || 0));
  const row = (k, ended) => {
    const n = byStatus[k] || 0;
    return (
      <div className="funnel__row" key={k}>
        <span className="funnel__name">{k === 'submitted' ? 'Mới nộp, chưa xem' : EMPLOYER_STATUS_LABEL[k]}</span>
        <span className="funnel__track" aria-hidden="true">
          <i className={`funnel__fill${ended ? ' funnel__fill--end' : ''}`} style={{ width: `${(n / max) * 100}%`, display: 'block' }} />
        </span>
        <span className="funnel__num num">{n}</span>
      </div>
    );
  };
  return (
    <div className="funnel" role="group" aria-label="Số đơn theo trạng thái">
      {FUNNEL.map((k) => row(k, false))}
      <div className="funnel__sep" aria-hidden="true" />
      {ENDED.map((k) => row(k, true))}
    </div>
  );
}

const recentColumns = [
  {
    title: 'Ứng viên',
    key: 'candidate',
    render: (_, a) => (
      <div>
        <Link to={`/employer/applications/${a.id}`} className="cell-main">
          {a.candidateName || 'Ứng viên'}
        </Link>
        <span className="cell-sub">{a.jobTitle}</span>
      </div>
    ),
  },
  { title: 'Điểm', dataIndex: 'matchScore', width: 110, render: (score) => <ScoreTag score={score} showText={false} /> },
  { title: 'Trạng thái', dataIndex: 'status', width: 120, render: (s) => <ApplicationStatusTag status={s} audience="employer" /> },
  { title: 'Nộp lúc', dataIndex: 'createdAt', width: 140, render: formatDateTime },
];

export default function EmployerDashboardPage() {
  usePageMeta('Tổng quan tuyển dụng');
  const stats = useQuery({ queryKey: ['employer-dashboard', 'stats'], queryFn: getEmployerStats });

  if (stats.isLoading) return <Loading />;
  if (stats.isError) return <ErrorState error={stats.error} onRetry={stats.refetch} />;

  const s = stats.data;
  const newApps = s.applicationsByStatus?.submitted || 0;
  const expiring = s.expiringJobs || [];
  const rejectedJobs = s.jobsByStatus?.rejected || 0;
  const pendingJobs = s.jobsByStatus?.pending || 0;

  return (
    <div>
      <PageHeader
        title="Tổng quan tuyển dụng"
        subtitle="Đơn ứng tuyển, tin sắp hết hạn và việc cần xử lý hôm nay"
        extra={
          <Link to="/employer/jobs/new">
            <Button type="primary" icon={<PlusOutlined />}>
              Đăng tin mới
            </Button>
          </Link>
        }
      />

      <StatGrid>
        <StatTile label="Tin đang tuyển" value={s.jobsByStatus?.published || 0} to="/employer/jobs?status=published" />
        <StatTile label="Tổng số đơn" value={s.totalApplications} />
        <StatTile label="Đơn mới chưa xem" value={newApps} tone={newApps ? 'accent' : undefined} />
        <StatTile label="Tin sắp hết hạn" value={expiring.length} tone={expiring.length ? 'warn' : undefined} hint="trong 7 ngày tới" />
        <StatTile label="Tin chờ duyệt" value={pendingJobs} to="/employer/jobs?status=pending" />
      </StatGrid>

      {(rejectedJobs > 0 || expiring.length > 0) && (
        <div className="notice-warn gap-top" role="status">
          {rejectedJobs > 0 && (
            <span>
              Có <strong>{rejectedJobs}</strong> tin bị từ chối.{' '}
              <Link to="/employer/jobs?status=rejected">Xem lý do và sửa lại</Link>
            </span>
          )}
          {rejectedJobs > 0 && expiring.length > 0 && ' '}
          {expiring.length > 0 && (
            <span>
              Có <strong>{expiring.length}</strong> tin sắp hết hạn nộp hồ sơ, hãy gia hạn nếu vẫn cần tuyển.
            </span>
          )}
        </div>
      )}

      <div className="gap-top">
        <UpcomingInterviews role="employer" />
      </div>

      <div className="grid-main gap-top">
        <Card title="Đơn ứng tuyển theo trạng thái">
          <Funnel byStatus={s.applicationsByStatus} />
        </Card>
        <Card title="Tin sắp hết hạn" styles={{ body: { padding: 0 } }}>
          {expiring.length ? (
            <ul className="mini-list">
              {expiring.map((j) => (
                <li key={j.jobId}>
                  <div className="mini-list__main">
                    <Link to={`/employer/jobs/${j.jobId}/edit`}>{j.title}</Link>
                    <span className="cell-sub">Hạn {formatDate(j.deadline)}</span>
                  </div>
                  <div className="mini-list__side">
                    <span className="text-danger">{deadlineText(j.deadline)}</span>
                    <Link to="/employer/jobs?status=published">Gia hạn</Link>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Không có tin sắp hết hạn" description="Tin đang tuyển còn hạn nộp trên 7 ngày." />
          )}
        </Card>
      </div>

      <div className="grid-main gap-top">
        <Card title="Đơn mới nhất" styles={{ body: { padding: 0 } }}>
          {s.recentApplications?.length ? (
            <Table
              size="middle"
              rowKey="id"
              pagination={false}
              dataSource={s.recentApplications}
              columns={recentColumns}
              scroll={{ x: 'max-content' }}
            />
          ) : (
            <EmptyState title="Chưa có đơn ứng tuyển" description="Khi có ứng viên nộp đơn, đơn mới nhất sẽ hiện ở đây." />
          )}
        </Card>
        <Card title="Đơn ứng tuyển 30 ngày qua">
          <MiniBarChart data={s.applicationsLast30Days || []} unit="đơn" height={170} />
        </Card>
      </div>

      <Card title="Tin nhiều đơn nhất" className="gap-top" styles={{ body: { padding: 0 } }}>
        {s.topJobs?.length ? (
          <Table
            size="middle"
            rowKey="jobId"
            pagination={false}
            dataSource={s.topJobs}
            scroll={{ x: 'max-content' }}
            columns={[
              {
                title: 'Tin tuyển dụng',
                dataIndex: 'title',
                render: (t, r) => <Link to={`/employer/jobs/${r.jobId}/applications`}>{t}</Link>,
              },
              { title: 'Số đơn', dataIndex: 'applicationsCount', align: 'right', width: 90 },
            ]}
          />
        ) : (
          <EmptyState title="Chưa có tin nhận đơn" description="Tin nào nhận được đơn sẽ xuất hiện ở đây." />
        )}
      </Card>
    </div>
  );
}
