import { Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getRecommendations } from '../../api/ai';
import { listMyApplications } from '../../api/applications';
import { getErrorCode } from '../../api/axios';
import { getMyProfile, listSavedJobs } from '../../api/candidates';
import ApplicationStatusTag from '../../components/StatusTag';
import CompanyLogo from '../../components/CompanyLogo';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import JobCard from '../../components/JobCard';
import { JobListSkeleton } from '../../components/Loading';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import StatTile, { StatGrid } from '../../components/StatTile';
import UpcomingInterviews from '../../components/UpcomingInterviews';
import { formatDate } from '../../components/jobFormat';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';

// Các mục tính mức hoàn thiện hồ sơ; tổng trọng số = 100
const COMPLETENESS = [
  { key: 'cv', label: 'Tải CV và để AI phân tích', weight: 20, done: (p) => p.cv?.parseStatus === 'done' },
  { key: 'skills', label: 'Có ít nhất 3 kỹ năng', weight: 20, done: (p) => (p.skills?.length || 0) >= 3 },
  { key: 'experience', label: 'Thêm kinh nghiệm làm việc', weight: 15, done: (p) => (p.experiences?.length || 0) > 0 },
  { key: 'education', label: 'Thêm học vấn', weight: 10, done: (p) => (p.educations?.length || 0) > 0 },
  { key: 'headline', label: 'Viết tiêu đề nghề nghiệp', weight: 10, done: (p) => !!p.headline?.trim() },
  { key: 'about', label: 'Viết phần giới thiệu bản thân', weight: 10, done: (p) => !!p.about?.trim() },
  { key: 'target', label: 'Đặt vị trí mục tiêu', weight: 10, done: (p) => !!p.targetRole?.trim() },
  { key: 'location', label: 'Cho biết nơi ở', weight: 5, done: (p) => !!p.location?.trim() },
];

export function profileCompleteness(profile) {
  const items = COMPLETENESS.map((c) => ({ ...c, ok: !!profile && c.done(profile) }));
  return { items, percent: items.filter((i) => i.ok).reduce((sum, i) => sum + i.weight, 0) };
}

const IN_REVIEW = ['submitted', 'viewed'];
const FURTHER = ['shortlisted', 'interview', 'offered', 'hired'];

export default function CandidateDashboardPage() {
  usePageMeta('Tổng quan ứng viên');
  const { user } = useAuth();
  const profile = useQuery({ queryKey: ['profile'], queryFn: getMyProfile });
  const applications = useQuery({ queryKey: ['applications', 'dashboard'], queryFn: () => listMyApplications({ limit: 50 }) });
  const saved = useQuery({ queryKey: ['saved-jobs', 'count'], queryFn: () => listSavedJobs({ limit: 1 }) });
  const recommendations = useQuery({
    queryKey: ['recommendations', 'dashboard'],
    queryFn: () => getRecommendations({ limit: 4 }),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  if (profile.isLoading) return <Loading />;
  if (profile.isError) return <ErrorState error={profile.error} onRetry={profile.refetch} />;

  const { items, percent } = profileCompleteness(profile.data);
  const missing = items.filter((i) => !i.ok);
  const apps = applications.data?.items || [];
  const count = (list) => apps.filter((a) => list.includes(a.status)).length;
  const firstName = (user?.fullName || '').split(' ').slice(-1)[0];

  return (
    <div>
      <PageHeader
        title={firstName ? `Xin chào, ${firstName}` : 'Tổng quan'}
        subtitle="Tình hình hồ sơ, đơn ứng tuyển và việc làm đáng chú ý của bạn"
        extra={
          <Link to="/jobs">
            <Button type="primary">Tìm việc làm</Button>
          </Link>
        }
      />

      <section className="panel panel__body" aria-labelledby="completeness-title">
        <div className="completeness">
          <div>
            <div className="completeness__score num">
              {percent}
              <small>%</small>
            </div>
            <span className="label">Mức hoàn thiện hồ sơ</span>
            <div className="bar bar--lg" style={{ marginTop: 10 }} aria-hidden="true">
              <i style={{ width: `${percent}%` }} />
            </div>
          </div>
          <div>
            <h2 id="completeness-title" className="form-group-title">
              {percent >= 100 ? 'Hồ sơ của bạn đã đầy đủ' : `Còn ${missing.length} việc để hồ sơ nổi bật hơn`}
            </h2>
            <p className="form-group-hint" style={{ margin: 0 }}>
              Hồ sơ càng đầy đủ thì AI càng gợi ý và chấm điểm phù hợp chính xác hơn.
            </p>
            <ul className="checklist">
              {items.map((i) => (
                <li key={i.key} className={i.ok ? 'is-done' : undefined}>
                  {i.label}
                </li>
              ))}
            </ul>
            {missing.length > 0 && (
              <p style={{ margin: '14px 0 0' }}>
                <Link to="/candidate/profile">
                  <Button>Hoàn thiện hồ sơ</Button>
                </Link>
              </p>
            )}
          </div>
        </div>
      </section>

      <h2 className="sect-title" style={{ marginTop: 24 }}>
        Đơn ứng tuyển
      </h2>
      <StatGrid>
        <StatTile label="Đã nộp" value={applications.data?.meta?.total ?? 0} to="/candidate/applications" />
        <StatTile label="Đang chờ xem" value={count(IN_REVIEW)} />
        <StatTile label="Vào vòng tiếp theo" value={count(FURTHER)} tone={count(FURTHER) ? 'accent' : undefined} />
        <StatTile label="Tin đã lưu" value={saved.data?.meta?.total ?? 0} to="/candidate/saved" />
      </StatGrid>

      <div className="gap-top">
        <UpcomingInterviews role="candidate" />
      </div>

      <div className="gap-top">
        <section className="panel" aria-labelledby="recent-apps">
          <div className="panel__head">
            <span id="recent-apps" className="label">
              Đơn gần đây
            </span>
          </div>
          {applications.isLoading ? (
            <div className="panel__body">
              <Loading />
            </div>
          ) : applications.isError ? (
            <ErrorState error={applications.error} onRetry={applications.refetch} />
          ) : apps.length === 0 ? (
            <EmptyState title="Bạn chưa nộp đơn nào" description="Tìm một vị trí phù hợp và bấm Ứng tuyển để bắt đầu.">
              <Link to="/jobs">
                <Button type="primary">Tìm việc làm</Button>
              </Link>
            </EmptyState>
          ) : (
            <>
              <ul className="mini-list">
                {apps.slice(0, 5).map((a) => (
                  <li key={a.id}>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
                      <CompanyLogo company={a.job?.company} size={36} />
                      <div className="mini-list__main">
                        {a.job ? <Link to="/candidate/applications">{a.job.title}</Link> : <span>Tin không còn tồn tại</span>}
                        <span className="cell-sub">
                          {a.job?.company?.name ? `${a.job.company.name} · ` : ''}nộp {formatDate(a.createdAt)}
                        </span>
                      </div>
                    </div>
                    <div className="mini-list__side">
                      <ApplicationStatusTag status={a.status} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="panel__body" style={{ paddingTop: 8 }}>
                <Link to="/candidate/applications">Xem tất cả đơn ứng tuyển</Link>
              </div>
            </>
          )}
        </section>

        <section aria-labelledby="rec-title" style={{ marginTop: 24 }}>
          <div className="section-head" style={{ marginTop: 0 }}>
            <h2 id="rec-title" className="sect-title" style={{ margin: 0 }}>
              Việc làm gợi ý nổi bật
            </h2>
            <Link to="/candidate/recommendations">Xem thêm</Link>
          </div>
          <div className="stack" style={{ marginTop: 12 }}>
            {recommendations.isLoading ? (
              <JobListSkeleton count={2} />
            ) : recommendations.isError ? (
              getErrorCode(recommendations.error) === 'CV_REQUIRED' ? (
                <EmptyState boxed title="Chưa có gợi ý" description="Tải CV lên để AI gợi ý việc làm phù hợp với bạn.">
                  <Link to="/candidate/profile">
                    <Button type="primary">Tải CV</Button>
                  </Link>
                </EmptyState>
              ) : (
                <ErrorState error={recommendations.error} onRetry={recommendations.refetch} />
              )
            ) : recommendations.data.length === 0 ? (
              <EmptyState boxed title="Chưa có việc làm phù hợp" description="Hãy bổ sung kỹ năng trong hồ sơ hoặc quay lại sau." />
            ) : (
              recommendations.data.slice(0, 3).map(({ job, result }) => (
                <JobCard key={job.id} job={job} score={result} compact />
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
