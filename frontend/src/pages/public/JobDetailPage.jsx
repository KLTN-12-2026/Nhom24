import { LinkOutlined } from '@ant-design/icons';
import { Alert, App, Button, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import { getMatch } from '../../api/ai';
import { getMyProfile } from '../../api/candidates';
import { getJob } from '../../api/jobs';
import AiToolsPanel from '../../components/AiToolsPanel';
import ApplyDialog from '../../components/ApplyDialog';
import Breadcrumb from '../../components/Breadcrumb';
import JobDetailView from '../../components/JobDetailView';
import ErrorState from '../../components/ErrorState';
import JobCard from '../../components/JobCard';
import Loading, { Bone } from '../../components/Loading';
import MatchPanel from '../../components/MatchPanel';
import ReportJobButton from '../../components/ReportJobButton';
import SaveJobButton from '../../components/SaveJobButton';
import { deadlineText, formatDate, formatSalary, isExpired, skillNameMap } from '../../components/jobFormat';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';
import useStructuredData from '../../hooks/useStructuredData';
import { mediaUrl } from '../../api/media';
import { siteOrigin } from '../../seo/site';
import { buildJobPosting, isJobOpen } from '../../seo/structuredData';
import { JOB_CATEGORY_LABEL } from '../../constants';

function CvRequiredAlert({ message }) {
  return (
    <Alert
      type="warning"
      showIcon
      message={message || 'Bạn cần tải CV lên và chờ phân tích xong trước khi ứng tuyển'}
      action={
        <Link to="/candidate/profile">
          <Button size="small" type="primary">
            Tải CV
          </Button>
        </Link>
      }
    />
  );
}

function MatchBlock({ jobId, nameOf }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['match', jobId],
    queryFn: () => getMatch(jobId),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  let body;
  if (isLoading) {
    body = (
      <>
        <Typography.Text type="secondary">Đang đối chiếu hồ sơ của bạn với tin này...</Typography.Text>
        <Bone w={96} h={40} style={{ marginTop: 14 }} />
        <Bone h={4} style={{ marginTop: 14 }} />
        <Bone h={4} style={{ marginTop: 22 }} />
        <Bone h={4} style={{ marginTop: 22 }} />
        <Bone w="70%" h={14} style={{ marginTop: 22 }} />
      </>
    );
  } else if (isError && getErrorCode(error) === 'CV_REQUIRED') {
    body = (
      <CvRequiredAlert message="Tải CV lên để xem bạn khớp tin này đến đâu. CV cần được phân tích xong trước." />
    );
  } else if (isError) {
    body = (
      <Alert
        type="error"
        showIcon
        message={getErrorMessage(error, 'Không tính được mức độ phù hợp')}
        action={
          <Button size="small" onClick={() => refetch()}>
            Thử lại
          </Button>
        }
      />
    );
  } else {
    body = <MatchPanel result={data} nameOf={nameOf} />;
  }

  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <div className="panel__head">
        <span className="label">Mức độ phù hợp với bạn</span>
      </div>
      <div className="panel__body">{body}</div>
    </section>
  );
}

// Khung điểm phù hợp cho khách chưa đăng nhập: giải thích và mời đăng nhập
function GuestMatchBlock() {
  const location = useLocation();
  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <div className="panel__head">
        <span className="label">Mức độ phù hợp với bạn</span>
      </div>
      <div className="panel__body">
        <p style={{ margin: 0 }}>
          Đăng nhập bằng tài khoản ứng viên và tải CV lên để xem điểm phù hợp với tin này, kỹ năng bạn đã có và kỹ năng còn thiếu.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          <Link to="/login" state={{ from: location }}>
            <Button type="primary">Đăng nhập</Button>
          </Link>
          <Link to="/register" state={{ from: location }}>
            <Button>Tạo tài khoản</Button>
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function JobDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { message } = App.useApp();
  const { isAuthenticated, role, user } = useAuth();
  const isCandidate = role === 'candidate';
  const [applyOpen, setApplyOpen] = useState(false);
  const [letterDraft, setLetterDraft] = useState('');

  const jobQuery = useQuery({
    queryKey: ['job', id],
    queryFn: () => getJob(id),
    retry: (count, err) => !err?.response && count < 1,
  });
  const profileQuery = useQuery({
    queryKey: ['profile'],
    queryFn: getMyProfile,
    enabled: isCandidate,
    retry: false,
  });

  const job = jobQuery.data;
  const skillsText = (job?.requiredSkills ?? []).slice(0, 5).map((s) => s.name).join(', ');
  // Tin hết hạn, đã đóng hoặc không tìm thấy: noindex và không có dữ liệu JobPosting (CONTRACT 8.10)
  usePageMeta(
    job ? `${job.title}${job.company ? ` - ${job.company.name}` : ''}` : jobQuery.isError ? 'Không tìm thấy tin tuyển dụng' : 'Chi tiết việc làm',
    job && !job.underReview
      ? `${job.title}${job.company ? ` tại ${job.company.name}` : ''}, ${job.city}. Lương: ${formatSalary(job.salary)}. Hạn nộp ${formatDate(job.deadline)}.${skillsText ? ` Kỹ năng: ${skillsText}.` : ''}`
      : undefined,
    { noindex: jobQuery.isError || (Boolean(job) && !isJobOpen(job)) },
  );
  useStructuredData('jobposting', job ? buildJobPosting(job, { origin: siteOrigin(), logoUrl: mediaUrl(job.company?.logoPath) }) : null);

  if (jobQuery.isLoading) return <Loading />;
  if (jobQuery.isError) {
    if (getErrorCode(jobQuery.error) === 'NOT_FOUND' || jobQuery.error?.response?.status === 400) {
      return (
        <ErrorState headingLevel={1} title="Không tìm thấy tin tuyển dụng" message="Tin có thể đã được gỡ hoặc đường dẫn không đúng.">
          <Link to="/jobs">
            <Button type="primary">Xem việc làm khác</Button>
          </Link>
        </ErrorState>
      );
    }
    return <ErrorState error={jobQuery.error} onRetry={jobQuery.refetch} />;
  }

  // Tin chờ duyệt lại: máy chủ chỉ trả tiêu đề và tên công ty cho người đã nộp đơn
  if (job.underReview) {
    return (
      <div className="job-page">
        <Breadcrumb items={[{ label: 'Trang chủ', to: '/' }, { label: 'Việc làm', to: '/jobs' }, { label: job.title }]} />
        <h1>{job.title}</h1>
        {job.company && <p>{job.company.name}</p>}
        <Alert
          type="warning"
          showIcon
          message="Tin đang được xét duyệt lại"
          description="Nội dung tin tạm thời được ẩn. Đơn ứng tuyển của bạn vẫn được giữ."
          action={
            <Link to="/candidate/applications">
              <Button size="small">Xem đơn của tôi</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const expired = isExpired(job.deadline);
  const open = job.status === 'published' && !expired;
  const profile = profileQuery.data;
  const nameOf = skillNameMap(job.requiredSkills, job.niceToHaveSkills, profile?.skills);

  const requireLogin = () => navigate('/login', { state: { from: location } });

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      message.success('Đã sao chép liên kết');
    } catch {
      message.error('Không sao chép được, hãy copy từ thanh địa chỉ');
    }
  };

  // Nút ứng tuyển theo vai trò; employer/admin không có nút
  const applyButton = (size) => {
    if (!isAuthenticated) {
      return (
        <Button type="primary" size={size} onClick={requireLogin} disabled={!open}>
          Đăng nhập để ứng tuyển
        </Button>
      );
    }
    if (!isCandidate) return null;
    return job.appliedByMe ? (
      <Button size={size} disabled>
        Đã ứng tuyển
      </Button>
    ) : (
      <Button type="primary" size={size} disabled={!open} onClick={() => setApplyOpen(true)}>
        {open ? 'Ứng tuyển' : expired ? 'Đã hết hạn' : 'Tin đã đóng'}
      </Button>
    );
  };

  const isOwnJob = role === 'employer' && job.employerId === user?.id;
  const categoryLabel = JOB_CATEGORY_LABEL[job.category] || job.category;
  const showBar = isAuthenticated ? isCandidate : true;

  return (
    <div className={`job-page${showBar ? ' job-page--has-bar' : ''}`}>
      <Breadcrumb
        items={[
          { label: 'Trang chủ', to: '/' },
          { label: 'Việc làm', to: '/jobs' },
          { label: categoryLabel, to: `/jobs?category=${job.category}` },
          { label: job.title },
        ]}
      />
      <JobDetailView
        job={job}
        afterHead={
          <>
            {!open && (job.status === 'closed' || expired) && (
              <Alert
                type="warning"
                showIcon
                style={{ marginTop: 16 }}
                message="Tin đã đóng"
                description={expired ? 'Tin đã hết hạn nhận đơn.' : 'Tin không còn nhận đơn ứng tuyển.'}
              />
            )}
            {isCandidate && open && <MatchBlock jobId={job.id} nameOf={nameOf} />}
            {isCandidate && open && (
              <AiToolsPanel
                job={job}
                onInsertLetter={job.appliedByMe ? undefined : (text) => {
                  setLetterDraft(text);
                  setApplyOpen(true);
                }}
              />
            )}
            {!isAuthenticated && open && <GuestMatchBlock />}
          </>
        }
        actions={
          <>
            {applyButton('large')}
            <SaveJobButton jobId={job.id} saved={job.savedByMe} showText size="large" type="default" />
            <Button size="large" icon={<LinkOutlined />} onClick={copyLink}>
              Sao chép liên kết
            </Button>
            {open && role !== 'admin' && !isOwnJob && <ReportJobButton job={job} />}
          </>
        }
      />

      {job.similarJobs?.length > 0 && (
        <section className="home-section" aria-labelledby="similar-title">
          <div className="section-head">
            <h2 id="similar-title">Việc làm tương tự</h2>
            <Link to={`/jobs?category=${job.category}`}>Xem thêm trong ngành {categoryLabel}</Link>
          </div>
          <div className="stack">
            {job.similarJobs.map((j) => (
              <JobCard key={j.id} job={j} />
            ))}
          </div>
        </section>
      )}

      {showBar && (
        <div className="apply-bar" role="region" aria-label="Ứng tuyển nhanh">
          <div className="apply-bar__info">
            <strong>{formatSalary(job.salary)}</strong>
            <span>{deadlineText(job.deadline)}</span>
          </div>
          <SaveJobButton jobId={job.id} saved={job.savedByMe} showText type="default" />
          {applyButton('middle')}
        </div>
      )}

      {isCandidate && <ApplyDialog
          job={job}
          profile={profile}
          open={applyOpen}
          onClose={() => setApplyOpen(false)}
          coverLetterDraft={letterDraft}
        />}
    </div>
  );
}
