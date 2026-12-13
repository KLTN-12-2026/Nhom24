import { Alert, Button, Collapse, Pagination, Popconfirm, Segmented, App } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getErrorMessage } from '../../api/axios';
import { getApplication, listMyApplications, withdrawApplication } from '../../api/applications';
import ApplicationMessages from '../../components/ApplicationMessages';
import ApplicationTimeline, { StatusHistory } from '../../components/ApplicationTimeline';
import Chip from '../../components/Chip';
import CompanyLogo from '../../components/CompanyLogo';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import InterviewCard from '../../components/InterviewCard';
import { JobListSkeleton } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import ScoreTag from '../../components/ScoreTag';
import ApplicationStatusTag from '../../components/StatusTag';
import { formatDateTime, formatSalary } from '../../components/jobFormat';
import { APPLICATION_STATUS, APPLICATION_STATUS_LABEL, WITHDRAWABLE_STATUS } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

function ApplicationItem({ application, onWithdraw, withdrawing, focused, initialTab }) {
  const { job } = application;
  const company = job?.company;
  const ref = useRef(null);
  const unread = application.messages?.unread || 0;
  const [open, setOpen] = useState(focused && initialTab ? [initialTab] : []);

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [focused]);

  return (
    <article className={`app-item${focused ? ' app-item--focus' : ''}`} ref={ref} id={`app-${application.id}`}>
      <CompanyLogo company={company} size={48} />
      <div className="app-item__body">
        <div className="app-item__top">
          <div style={{ minWidth: 0 }}>
            {job ? (
              <Link to={`/jobs/${job.id}`} className="app-item__title">
                {job.title}
              </Link>
            ) : (
              <span className="muted">Tin tuyển dụng không còn tồn tại</span>
            )}
            {company && (
              <Link to={`/companies/${company.id}`} className="job-card__company">
                {company.name}
              </Link>
            )}
          </div>
          <div className="app-item__tags">
            <ApplicationStatusTag status={application.status} />
            <ScoreTag score={application.matchScore} label={application.matchBreakdown?.label} />
          </div>
        </div>

        <div className="app-item__foot">
          <span>
            Nộp lúc {formatDateTime(application.createdAt)}
            {job?.city ? ` · ${formatSalary(job.salary)} · ${job.city}` : ''}
          </span>
          {WITHDRAWABLE_STATUS.includes(application.status) && (
            <Popconfirm
              title="Rút đơn ứng tuyển?"
              description={
                application.interview?.scheduledAt
                  ? 'Lịch phỏng vấn sẽ bị hủy và bạn không thể khôi phục đơn này.'
                  : 'Sau khi rút, bạn không thể khôi phục đơn này.'
              }
              okText="Rút đơn"
              cancelText="Không"
              okButtonProps={{ danger: true }}
              onConfirm={() => onWithdraw(application.id)}
            >
              <Button size="small" danger loading={withdrawing}>
                Rút đơn
              </Button>
            </Popconfirm>
          )}
        </div>

        <div className="app-item__timeline">
          <ApplicationTimeline status={application.status} history={application.statusHistory} />
        </div>

        {application.status === 'rejected' && application.rejectionReason && (
          <div className="app-item__reason">
            <strong>Lý do từ nhà tuyển dụng</strong>
            <span style={{ whiteSpace: 'pre-line' }}>{application.rejectionReason}</span>
          </div>
        )}

        {application.interview?.scheduledAt && application.status === 'interview' && (
          <div className="app-item__interview">
            <h3 className="app-item__sub">Lịch phỏng vấn</h3>
            <InterviewCard application={application} role="candidate" />
          </div>
        )}

        <Collapse
          ghost
          size="small"
          style={{ marginTop: 4, marginLeft: -12 }}
          activeKey={open}
          onChange={(keys) => setOpen(Array.isArray(keys) ? keys : [keys])}
          items={[
            {
              key: 'messages',
              label: (
                <span>
                  Tin nhắn với nhà tuyển dụng{' '}
                  {unread > 0 ? <Chip tone="accent">{unread} mới</Chip> : application.messages?.total ? <span className="muted">({application.messages.total})</span> : null}
                </span>
              ),
              children: <ApplicationMessages applicationId={application.id} role="candidate" />,
            },
            {
              key: 'history',
              label: 'Lịch sử trạng thái',
              children: <StatusHistory history={application.statusHistory} audience="candidate" />,
            },
            ...(application.coverLetter
              ? [
                  {
                    key: 'cover',
                    label: 'Thư giới thiệu',
                    children: <p style={{ whiteSpace: 'pre-line', margin: 0 }}>{application.coverLetter}</p>,
                  },
                ]
              : []),
          ]}
        />
      </div>
    </article>
  );
}

export default function ApplicationsPage() {
  usePageMeta('Đơn ứng tuyển của tôi');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get('app'); // liên kết từ thông báo: mở sẵn đơn này
  const focusTab = searchParams.get('tab') === 'messages' ? 'messages' : null;
  const [status, setStatus] = useState();
  const [page, setPage] = useState(1);
  const limit = focusId ? 50 : 10; // có đơn cần mở sẵn thì lấy cả trang lớn để chắc chắn có nó

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['applications', { status, page, limit }],
    queryFn: () => listMyApplications({ status, page, limit }),
    placeholderData: (prev) => prev,
  });

  // Đơn trong liên kết cũ hơn 50 đơn mới nhất: tải riêng theo id (máy chủ chỉ trả đơn của chính mình) và đưa lên đầu
  const outsideList = Boolean(focusId) && !status && page === 1 && Boolean(data) && !data.items.some((a) => a.id === focusId);
  const focused = useQuery({
    queryKey: ['applications', 'one', focusId],
    queryFn: () => getApplication(focusId),
    enabled: outsideList,
    retry: false,
  });
  const items = outsideList && focused.data ? [focused.data, ...data.items] : (data?.items ?? []);

  const withdraw = useMutation({
    mutationFn: withdrawApplication,
    onSuccess: () => {
      message.success('Đã rút đơn ứng tuyển');
      ['applications', 'job', 'jobs', 'recommendations', 'interviews'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không rút được đơn'));
      queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
  });

  return (
    <div>
      <PageHeader title="Đơn ứng tuyển" subtitle="Theo dõi tiến trình các đơn bạn đã nộp" />
      <div className="filter-seg">
        <Segmented
          value={status || 'all'}
          onChange={(v) => {
            setStatus(v === 'all' ? undefined : v);
            setPage(1);
          }}
          options={[{ value: 'all', label: 'Tất cả' }, ...APPLICATION_STATUS.map((s) => ({ value: s, label: APPLICATION_STATUS_LABEL[s] }))]}
        />
      </div>
      {outsideList && focused.isError && (
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Không mở được đơn ứng tuyển trong liên kết." />
      )}
      {isLoading ? (
        <JobListSkeleton count={3} />
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : items.length === 0 ? (
        <EmptyState
          boxed
          title={status ? 'Không có đơn nào ở trạng thái này' : 'Bạn chưa nộp đơn ứng tuyển nào'}
          description={status ? 'Thử chọn trạng thái khác hoặc bỏ bộ lọc.' : 'Đơn đã nộp và trạng thái xử lý sẽ hiện ở đây.'}
        >
          {!status && (
            <Link to="/jobs">
              <Button type="primary">Tìm việc làm</Button>
            </Link>
          )}
        </EmptyState>
      ) : (
        <>
          <div className="stack" style={{ opacity: isFetching ? 0.6 : 1 }}>
            {items.map((a) => (
              <ApplicationItem
                key={a.id}
                application={a}
                onWithdraw={withdraw.mutate}
                withdrawing={withdraw.isPending && withdraw.variables === a.id}
                focused={focusId === a.id}
                initialTab={focusTab}
              />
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
