import { MessageOutlined, RobotOutlined } from '@ant-design/icons';
import { Button, Grid, InputNumber, Pagination, Rate, Segmented, Select, Table } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { listJobApplications } from '../../api/applications';
import { getJob } from '../../api/jobs';
import ApplicationBoard from '../../components/ApplicationBoard';
import CandidateAvatar from '../../components/CandidateAvatar';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import TableSkeleton from '../../components/TableSkeleton';
import ErrorState from '../../components/ErrorState';
import PageHeader from '../../components/PageHeader';
import ScoreTag from '../../components/ScoreTag';
import StatusChangeButton from '../../components/StatusChangeButton';
import ApplicationStatusTag, { JobStatusTag } from '../../components/StatusTag';
import { formatDateTime, skillLabeler } from '../../components/jobFormat';
import { EMPLOYER_STATUS_LABEL } from '../../constants';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

const SORTS = [
  { value: 'score', label: 'Điểm phù hợp cao nhất' },
  { value: 'rating', label: 'Đánh giá sao cao nhất' },
  { value: 'newest', label: 'Mới nộp nhất' },
];
const RATING_FILTERS = [5, 4, 3, 2, 1].map((n) => ({ value: n, label: n === 5 ? '5 sao' : `Từ ${n} sao` }));
const BOARD_LIMIT = 50; // giới hạn phân trang tối đa của hợp đồng

function SkillSummary({ breakdown }) {
  if (!breakdown) return <span className="muted">—</span>;
  const label = skillLabeler(breakdown);
  const matched = breakdown.matchedSkills || [];
  const missing = breakdown.missingRequiredSkills || [];
  return (
    <div className="chip-list">
      {matched.slice(0, 4).map((s) => (
        <Chip key={s} tone="accent">
          {label(s)}
        </Chip>
      ))}
      {matched.length > 4 && <Chip>+{matched.length - 4}</Chip>}
      {missing.slice(0, 3).map((s) => (
        <Chip key={s} tone="danger">
          Thiếu {label(s)}
        </Chip>
      ))}
      {missing.length > 3 && <Chip tone="danger">+{missing.length - 3}</Chip>}
    </div>
  );
}

export default function JobApplicationsPage() {
  usePageMeta('Ứng viên của tin');
  const { id } = useParams();
  const enums = useEnums();
  const [searchParams, setSearchParams] = useSearchParams();
  const status = searchParams.get('status') || undefined;
  const sort = searchParams.get('sort') || 'score';
  const minScore = searchParams.get('minScore') ? Number(searchParams.get('minScore')) : undefined;
  const minRating = searchParams.get('minRating') ? Number(searchParams.get('minRating')) : undefined;
  const page = Number(searchParams.get('page')) || 1;
  // Màn hình hẹp (< 768px) chỉ dùng bảng; dạng cột kéo thả cần chỗ rộng
  const wide = Grid.useBreakpoint().md !== false;
  const board = wide && searchParams.get('view') === 'board';
  const limit = board ? BOARD_LIMIT : 10;

  const setParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => (v !== undefined && v !== null && v !== '' ? next.set(k, v) : next.delete(k)));
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next);
  };

  const job = useQuery({ queryKey: ['job', 'edit', id, 'header'], queryFn: () => getJob(id) });
  const apps = useQuery({
    queryKey: ['employer-applications', id, { status, sort, minScore, minRating, page, limit }],
    queryFn: () => listJobApplications(id, { status, sort, minScore, minRating, page, limit }),
    placeholderData: (prev) => prev,
  });

  const offset = ((apps.data?.meta?.page || page) - 1) * limit;

  const columns = [
    ...(sort === 'score' ? [{ title: '#', key: 'rank', width: 48, render: (_, __, i) => <span className="num muted">{offset + i + 1}</span> }] : []),
    {
      title: 'Ứng viên',
      key: 'candidate',
      width: 300,
      render: (_, a) => (
        <div className="cand-row" style={{ maxWidth: 300 }}>
          <CandidateAvatar candidate={a.candidate} size={36} />
          <div className="cand-row__main">
          <Link to={`/employer/applications/${a.id}`} className="cell-main">
            {a.candidate?.fullName || 'Ứng viên'}
          </Link>
          <span className="cell-sub">
            {[a.candidate?.headline, a.candidate?.location, a.candidate?.totalYearsExperience != null && `${a.candidate.totalYearsExperience} năm kinh nghiệm`]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="cell-sub">Nộp {formatDateTime(a.createdAt)}</span>
          {a.messages?.unread > 0 && (
            <Link to={`/employer/applications/${a.id}`} className="unread-chip">
              <MessageOutlined /> {a.messages.unread} tin mới
            </Link>
          )}
          </div>
        </div>
      ),
    },
    {
      title: 'Điểm',
      dataIndex: 'matchScore',
      width: 120,
      render: (score, a) => <ScoreTag score={score} label={a.matchBreakdown?.label} showText={false} />,
    },
    {
      title: 'Đánh giá',
      dataIndex: 'rating',
      width: 130,
      render: (rating) => (rating ? <Rate disabled value={rating} style={{ fontSize: 13 }} /> : <span className="muted">Chưa chấm</span>),
    },
    {
      title: 'Kỹ năng',
      key: 'skills',
      render: (_, a) => (
        <div style={{ maxWidth: 240 }}>
          <SkillSummary breakdown={a.matchBreakdown} />
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 170,
      render: (s, a) => (
        <div>
          <ApplicationStatusTag status={s} audience="employer" />
          {s === 'interview' && a.interview?.scheduledAt && (
            <span className="cell-sub">
              {formatDateTime(a.interview.scheduledAt)}
              {a.interview.confirmation === 'confirmed' ? ' · đã xác nhận' : a.interview.confirmation === 'reschedule_requested' ? ' · xin đổi giờ' : ''}
            </span>
          )}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 190,
      render: (_, a) => (
        <div className="cell-actions" style={{ maxWidth: 190 }}>
          <Link to={`/employer/applications/${a.id}`}>
            <Button size="small" type="primary" ghost>
              Chi tiết
            </Button>
          </Link>
          <StatusChangeButton application={a} />
        </div>
      ),
    },
  ];

  if (job.isError) return <ErrorState error={job.error} onRetry={job.refetch} />;

  return (
    <div>
      <PageHeader
        title={job.data ? `Ứng viên: ${job.data.title}` : 'Ứng viên đã ứng tuyển'}
        subtitle={
          job.data && (
            <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <JobStatusTag status={job.data.status} />
              <span>Xếp theo điểm phù hợp do AI chấm lúc nộp đơn</span>
            </span>
          )
        }
        extra={
          <div className="head-row__actions">
            <Link to="/employer/jobs">
              <Button>Về danh sách tin</Button>
            </Link>
            <Link to={`/employer/jobs/${id}/suggested-candidates`}>
              <Button icon={<RobotOutlined />}>Gợi ý ứng viên từ kho hồ sơ</Button>
            </Link>
          </div>
        }
      />
      <div className="panel panel__body">
        <div className="toolbar">
          <Select
            allowClear
            placeholder="Trạng thái"
            style={{ width: 170 }}
            value={status}
            onChange={(v) => setParams({ status: v })}
            options={enums.APPLICATION_STATUS.map((s) => ({ value: s, label: EMPLOYER_STATUS_LABEL[s] || s }))}
          />
          <label className="toolbar__field">
            Điểm tối thiểu
            <InputNumber
              min={0}
              max={100}
              placeholder="0"
              value={minScore}
              style={{ width: 80 }}
              onChange={(v) => setParams({ minScore: v })}
            />
          </label>
          <Select
            allowClear
            placeholder="Số sao"
            style={{ width: 120 }}
            value={minRating}
            onChange={(v) => setParams({ minRating: v })}
            options={RATING_FILTERS}
            aria-label="Lọc theo số sao tối thiểu"
          />
          <Select value={sort} style={{ width: 210 }} options={SORTS} onChange={(v) => setParams({ sort: v })} aria-label="Sắp xếp" />
          {wide && (
            <Segmented
              value={board ? 'board' : 'table'}
              onChange={(v) => setParams({ view: v === 'board' ? 'board' : undefined })}
              options={[
                { value: 'table', label: 'Bảng' },
                { value: 'board', label: 'Cột' },
              ]}
              aria-label="Chế độ xem"
            />
          )}
          {apps.data && <span className="toolbar__count">{apps.data.meta.total} đơn</span>}
        </div>
        {apps.isError ? (
          <ErrorState error={apps.error} onRetry={apps.refetch} />
        ) : board ? (
          <div style={{ opacity: apps.isFetching ? 0.6 : 1 }}>
            {apps.data && apps.data.items.length === 0 ? (
              <EmptyState
                title={status || minScore || minRating ? 'Không có đơn nào khớp bộ lọc' : 'Tin này chưa có đơn ứng tuyển'}
                description={status || minScore || minRating ? 'Thử bỏ bớt bộ lọc.' : 'Khi có ứng viên nộp đơn, đơn sẽ hiện ở đây theo từng bước tuyển dụng.'}
              />
            ) : (
              <ApplicationBoard items={apps.data?.items || []} statusCounts={apps.data?.meta?.statusCounts} />
            )}
            {apps.data && apps.data.meta.total > BOARD_LIMIT && (
              <Pagination
                style={{ marginTop: 16, textAlign: 'center' }}
                current={apps.data.meta.page}
                pageSize={BOARD_LIMIT}
                total={apps.data.meta.total}
                showSizeChanger={false}
                onChange={(p) => setParams({ page: p > 1 ? String(p) : undefined })}
              />
            )}
          </div>
        ) : (
          <Table
            rowKey="id"
            columns={columns}
            dataSource={apps.data?.items || []}
            loading={apps.isFetching && !apps.isLoading}
            scroll={{ x: 'max-content' }}
            locale={{
              emptyText: apps.isLoading ? (
                <TableSkeleton />
              ) : (
                <EmptyState
                  title={status || minScore || minRating ? 'Không có đơn nào khớp bộ lọc' : 'Tin này chưa có đơn ứng tuyển'}
                  description={status || minScore || minRating ? 'Thử bỏ bớt bộ lọc.' : 'Khi có ứng viên nộp đơn, đơn sẽ hiện ở đây theo điểm phù hợp.'}
                />
              ),
            }}
            pagination={{
              current: apps.data?.meta?.page || page,
              pageSize: limit,
              total: apps.data?.meta?.total || 0,
              showSizeChanger: false,
              hideOnSinglePage: true,
              onChange: (p) => setParams({ page: p > 1 ? String(p) : undefined }),
            }}
          />
        )}
      </div>
    </div>
  );
}
