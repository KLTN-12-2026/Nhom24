import { DownloadOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Descriptions } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { downloadApplicationCv, getApplication } from '../../api/applications';
import { getErrorMessage } from '../../api/axios';
import ApplicationMessages from '../../components/ApplicationMessages';
import { StatusHistory } from '../../components/ApplicationTimeline';
import Chip, { ChipList } from '../../components/Chip';
import CandidateAvatar from '../../components/CandidateAvatar';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import InterviewCard from '../../components/InterviewCard';
import Loading from '../../components/Loading';
import MatchPanel from '../../components/MatchPanel';
import PageHeader from '../../components/PageHeader';
import RatingNote from '../../components/RatingNote';
import StatusChangeButton from '../../components/StatusChangeButton';
import ApplicationStatusTag from '../../components/StatusTag';
import downloadBlob from '../../components/downloadBlob';
import { educationText, formatBytes, formatDateTime } from '../../components/jobFormat';
import { JOB_CATEGORY_LABEL, LEVEL_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

const list = (items, render) => (items?.length ? items.map(render) : <span className="muted">Không có</span>);

const fileKind = (name = '') => (/\.docx$/i.test(name) ? 'DOCX' : 'PDF');

function ParsedCv({ parsed }) {
  return (
    <Descriptions size="small" column={{ xs: 1, md: 2 }} bordered>
      <Descriptions.Item label="Nơi ở">{parsed.location || '—'}</Descriptions.Item>
      <Descriptions.Item label="Số năm kinh nghiệm">{parsed.totalYearsExperience ?? '—'}</Descriptions.Item>
      <Descriptions.Item label="Học vấn cao nhất">{educationText(parsed.highestEducation)}</Descriptions.Item>
      <Descriptions.Item label="Lĩnh vực / cấp bậc">
        {[JOB_CATEGORY_LABEL[parsed.primaryField], LEVEL_LABEL[parsed.seniority]].filter(Boolean).join(' · ') || '—'}
      </Descriptions.Item>
      <Descriptions.Item label="Tóm tắt" span="filled">
        <span style={{ whiteSpace: 'pre-line' }}>{parsed.summary || '—'}</span>
      </Descriptions.Item>
      <Descriptions.Item label="Kỹ năng" span="filled">
        <ChipList>
          {list(parsed.skills, (s) => (
            <Chip key={s.normalized || s.name} tone="accent">
              {s.name}
            </Chip>
          ))}
        </ChipList>
      </Descriptions.Item>
      <Descriptions.Item label="Kinh nghiệm" span="filled">
        {list(parsed.experiences, (e, i) => (
          <div key={i} style={{ marginBottom: 8 }}>
            <strong>{e.title || 'Chưa rõ chức danh'}</strong>
            {e.company ? ` · ${e.company}` : ''}
            <span className="muted"> ({e.startDate || '?'} - {e.isCurrent ? 'nay' : e.endDate || '?'})</span>
            {e.description && (
              <div style={{ whiteSpace: 'pre-line', fontSize: 13 }}>{e.description}</div>
            )}
            {e.technologies?.length > 0 && (
              <div style={{ marginTop: 4 }}>
                <ChipList>
                  {e.technologies.map((t) => (
                    <Chip key={t}>{t}</Chip>
                  ))}
                </ChipList>
              </div>
            )}
          </div>
        ))}
      </Descriptions.Item>
      <Descriptions.Item label="Học vấn" span="filled">
        {list(parsed.educations, (e, i) => (
          <div key={i}>
            <strong>{e.school || 'Chưa rõ trường'}</strong>
            {e.major ? ` · ${e.major}` : ''}
            <span className="muted">
              {' '}
              ({educationText(e.degree)}
              {e.startYear || e.endYear ? `, ${e.startYear || '?'} - ${e.endYear || '?'}` : ''}
              {e.gpa ? `, GPA ${e.gpa}` : ''})
            </span>
          </div>
        ))}
      </Descriptions.Item>
      <Descriptions.Item label="Chứng chỉ">
        {list(parsed.certifications, (c, i) => (
          <div key={i}>
            {c.name}
            {c.issuer ? ` · ${c.issuer}` : ''}
            {c.year ? ` (${c.year})` : ''}
          </div>
        ))}
      </Descriptions.Item>
      <Descriptions.Item label="Ngoại ngữ">
        {list(parsed.languages, (l, i) => (
          <div key={i}>
            {l.name}
            {l.level ? ` · ${l.level}` : ''}
          </div>
        ))}
      </Descriptions.Item>
    </Descriptions>
  );
}

export default function ApplicationDetailPage() {
  usePageMeta('Chi tiết ứng viên');
  const { id } = useParams();
  const { message } = App.useApp();
  const [downloading, setDownloading] = useState(false);

  const { data: app, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['application', id],
    queryFn: () => getApplication(id),
    staleTime: 0,
    retry: false,
  });

  const download = async () => {
    setDownloading(true);
    try {
      const blob = await downloadApplicationCv(id);
      downloadBlob(blob, app.cvSnapshot?.originalName || 'cv');
    } catch (err) {
      message.error(
        err?.response?.status === 404 ? 'File CV không còn trên máy chủ' : getErrorMessage(err, 'Không tải được CV'),
      );
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Chi tiết ứng viên" subtitle="AI đang chấm điểm và viết nhận xét cho đơn này, lần đầu mở có thể mất tới một phút." />
        <Loading />
      </div>
    );
  }
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const c = app.candidate || {};
  const cv = app.cvSnapshot || {};
  const parsed = cv.parsedSnapshot;
  const match = app.matchResult;
  const jobId = app.job?.id || app.jobId;

  return (
    <div>
      <PageHeader
        title={c.fullName || 'Ứng viên'}
        subtitle={
          <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <ApplicationStatusTag status={app.status} audience="employer" />
            <span>
              ứng tuyển <Link to={jobId ? `/employer/jobs/${jobId}/applications` : '/employer/jobs'}>{app.job?.title || 'tin tuyển dụng'}</Link> lúc{' '}
              {formatDateTime(app.createdAt)}
            </span>
          </span>
        }
        extra={
          <div className="head-row__actions">
            {jobId && (
              <Link to={`/employer/jobs/${jobId}/applications`}>
                <Button>Về danh sách ứng viên</Button>
              </Link>
            )}
            <StatusChangeButton application={app} size="middle" />
          </div>
        }
      />

      <div className="grid-main">
        <div className="col-stack">
          <Card title="Mức độ phù hợp với tin">
            {match ? (
              <MatchPanel result={match} perspective="employer" />
            ) : (
              <EmptyState description="Đơn này chưa có điểm phù hợp (AI không chấm được lúc nộp)." />
            )}
          </Card>
          <Card
            title="CV đã phân tích (tại thời điểm nộp)"
            extra={parsed?.confidence != null && <Chip tone="accent">Độ tin cậy AI {Math.round(parsed.confidence * 100)}%</Chip>}
          >
            {parsed?.warnings?.length > 0 && (
              <Alert type="warning" style={{ marginBottom: 12 }} message="AI lưu ý" description={parsed.warnings.join('; ')} />
            )}
            {parsed ? <ParsedCv parsed={parsed} /> : <EmptyState description="Không có dữ liệu CV đã phân tích." />}
          </Card>
        </div>

        <div className="col-stack">
          <Card title="Thông tin ứng viên">
            <div className="cand-row" style={{ marginBottom: 14 }}>
              <CandidateAvatar candidate={c} size={56} />
              <div className="cand-row__main">
                <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>{c.fullName || 'Ứng viên'}</strong>
                {c.headline && <span className="cell-sub">{c.headline}</span>}
              </div>
            </div>
            <dl className="kv-list">
              {c.headline && (
                <div>
                  <dt>Chức danh</dt>
                  <dd>{c.headline}</dd>
                </div>
              )}
              {c.email && (
                <div>
                  <dt>Email</dt>
                  <dd style={{ overflowWrap: 'anywhere', textAlign: 'right' }}>
                    <a href={`mailto:${c.email}`}>{c.email}</a>
                  </dd>
                </div>
              )}
              {c.phone && (
                <div>
                  <dt>Điện thoại</dt>
                  <dd>
                    <a href={`tel:${c.phone}`}>{c.phone}</a>
                  </dd>
                </div>
              )}
              {c.location && (
                <div>
                  <dt>Nơi ở</dt>
                  <dd>{c.location}</dd>
                </div>
              )}
            </dl>
            <div className="file-row" style={{ marginTop: 16 }}>
              <span className="file-badge" aria-hidden="true">
                {fileKind(cv.originalName)}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span className="file-row__name">{cv.originalName || 'CV'}</span>
                <span className="cell-sub">
                  {[formatBytes(cv.size), cv.uploadedAt && `tải lên ${formatDateTime(cv.uploadedAt)}`].filter(Boolean).join(' · ')}
                </span>
              </div>
              <Button icon={<DownloadOutlined />} loading={downloading} onClick={download}>
                Tải CV
              </Button>
            </div>
          </Card>

          <Card title="Đánh giá và ghi chú nội bộ">
            <RatingNote application={app} />
          </Card>

          {(app.status === 'interview' || app.interview?.scheduledAt) && (
            <Card title="Lịch phỏng vấn">
              <InterviewCard application={app} role="employer" />
            </Card>
          )}

          <Card
            title="Tin nhắn với ứng viên"
            extra={app.messages?.unread > 0 && <Chip tone="accent">{app.messages.unread} mới</Chip>}
          >
            <ApplicationMessages applicationId={app.id} role="employer" />
          </Card>

          <Card title="Thư giới thiệu">
            {app.coverLetter ? (
              <p style={{ whiteSpace: 'pre-line', margin: 0 }}>{app.coverLetter}</p>
            ) : (
              <span className="muted">Ứng viên không gửi thư giới thiệu.</span>
            )}
          </Card>

          {app.rejectionReason && (
            <Card title="Lý do đã gửi ứng viên">
              <p style={{ whiteSpace: 'pre-line', margin: 0 }}>{app.rejectionReason}</p>
            </Card>
          )}

          <Card title="Lịch sử trạng thái">
            <StatusHistory history={app.statusHistory} audience="employer" />
          </Card>
        </div>
      </div>
    </div>
  );
}
