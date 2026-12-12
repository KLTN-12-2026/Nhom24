import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  LockOutlined,
  PlusOutlined,
  SendOutlined,
  UndoOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import { Alert, App, Button, DatePicker, Dropdown, Modal, Popconfirm, Segmented, Table } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import { deleteJob, getEmployerStats, listMyJobs, updateJob, updateJobStatus } from '../../api/jobs';
import EmptyState from '../../components/EmptyState';
import TableSkeleton from '../../components/TableSkeleton';
import ErrorState from '../../components/ErrorState';
import OtpModal from '../../components/OtpModal';
import JobLabels from '../../components/JobLabels';
import PageHeader from '../../components/PageHeader';
import { JobStatusTag } from '../../components/StatusTag';
import { deadlineText, formatDate, formatSalary, isExpired } from '../../components/jobFormat';
import { JOB_STATUS_LABEL } from '../../constants';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

const SUCCESS_TEXT = {
  pending: 'Đã gửi tin đi duyệt',
  published: 'Đã mở lại tin',
  closed: 'Đã đóng tin',
  draft: 'Đã chuyển tin về bản nháp, bạn có thể chỉnh sửa rồi gửi duyệt lại',
};

const EXTEND_STEPS = [7, 14, 30];

// Hộp thoại gia hạn: chọn ngày mới (hoặc cộng nhanh) rồi lưu bằng PUT { deadline }
function ExtendDialog({ job, onClose, onSave, saving }) {
  const base = job && dayjs(job.deadline).isAfter(dayjs()) ? dayjs(job.deadline) : dayjs();
  const [value, setValue] = useState(null);
  const picked = value || base.add(14, 'day');

  return (
    <Modal
      open={!!job}
      title="Gia hạn nộp hồ sơ"
      okText="Lưu hạn mới"
      cancelText="Hủy"
      onCancel={onClose}
      onOk={() => onSave(picked)}
      confirmLoading={saving}
      afterClose={() => setValue(null)}
      destroyOnHidden
    >
      {job && (
        <div>
          <p style={{ marginTop: 0 }}>
            <strong>{job.title}</strong>
            <br />
            <span className="muted">
              Hạn hiện tại: {formatDate(job.deadline)} ({deadlineText(job.deadline).toLowerCase()})
            </span>
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {EXTEND_STEPS.map((d) => (
              <Button key={d} size="small" onClick={() => setValue(base.add(d, 'day'))}>
                +{d} ngày
              </Button>
            ))}
          </div>
          <DatePicker
            value={picked}
            onChange={(d) => d && setValue(d)}
            format="DD/MM/YYYY"
            allowClear={false}
            style={{ width: '100%' }}
            disabledDate={(d) => d.endOf('day').isBefore(dayjs())}
          />
          {job.status === 'closed' && (
            <p className="form-note" style={{ marginBottom: 0 }}>
              Tin đang đóng. Sau khi gia hạn, bấm Mở lại để ứng viên thấy tin.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function EmployerJobsPage() {
  usePageMeta('Tin tuyển dụng của tôi');
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const enums = useEnums();
  const [searchParams, setSearchParams] = useSearchParams();
  const [extending, setExtending] = useState(null);
  const [otpOpen, setOtpOpen] = useState(false);
  const status = searchParams.get('status') || undefined;
  const page = Number(searchParams.get('page')) || 1;
  const limit = 10;

  const setParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setSearchParams(next);
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['jobs', 'mine', { status, page, limit }],
    queryFn: () => listMyJobs({ status, page, limit }),
    placeholderData: (prev) => prev,
  });
  // Số tin theo trạng thái để hiện trên bộ lọc
  const counts = useQuery({ queryKey: ['employer-dashboard', 'stats'], queryFn: getEmployerStats }).data?.jobsByStatus;

  const refresh = () => {
    ['jobs', 'job', 'employer-dashboard'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
  };

  const changeStatus = useMutation({
    mutationFn: ({ id, to }) => updateJobStatus(id, to),
    onSuccess: (job, { to }) => {
      // v1.27: gửi duyệt hoặc mở lại có thể được đăng ngay hoặc chờ duyệt; chỉ nói kết quả
      if (['pending', 'published'].includes(to) && job?.status === 'pending') {
        message.info(`Tin đang chờ duyệt. ${job.reviewInfo?.message ?? ''}`.trim(), 6);
      } else {
        message.success(to === 'pending' && job?.status === 'published' ? 'Tin đã được đăng, ứng viên có thể thấy ngay' : SUCCESS_TEXT[to]);
      }
      refresh();
    },
    onError: (err) => {
      // REQUIRE_PHONE_OTP bật mà số chưa xác minh: mở hộp thoại nhập mã thay vì chỉ báo lỗi
      if (['PHONE_NOT_VERIFIED', 'PHONE_REQUIRED'].includes(getErrorCode(err))) setOtpOpen(true);
      else message.error(getErrorMessage(err, 'Không đổi được trạng thái tin'));
      refresh();
    },
  });

  const extend = useMutation({
    mutationFn: ({ id, deadline }) => updateJob(id, { deadline: deadline.endOf('day').toISOString() }),
    onSuccess: (_, { deadline }) => {
      message.success(`Đã gia hạn đến ${formatDate(deadline)}`);
      setExtending(null);
      refresh();
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không gia hạn được tin')),
  });

  const remove = useMutation({
    mutationFn: deleteJob,
    onSuccess: () => {
      message.success('Đã xóa tin tuyển dụng');
      refresh();
    },
    onError: (err) => {
      message.error(
        getErrorCode(err) === 'CONFLICT'
          ? 'Tin đã có đơn ứng tuyển nên không thể xóa. Hãy đóng tin thay vì xóa.'
          : getErrorMessage(err, 'Không xóa được tin'),
      );
      refresh();
    },
  });

  const busyId = changeStatus.isPending ? changeStatus.variables?.id : remove.isPending ? remove.variables : null;

  const statusButton = (job, to, label, icon, opts = {}) => {
    const button = (
      <Button size="small" icon={icon} loading={busyId === job.id && changeStatus.variables?.to === to} disabled={!!busyId} {...opts.buttonProps}>
        {label}
      </Button>
    );
    return opts.confirm ? (
      <Popconfirm
        key={to}
        title={opts.confirm.title}
        description={opts.confirm.description}
        okText={label}
        cancelText="Hủy"
        onConfirm={() => changeStatus.mutate({ id: job.id, to })}
      >
        {button}
      </Popconfirm>
    ) : (
      <span key={to} onClick={() => !opts.buttonProps?.disabled && changeStatus.mutate({ id: job.id, to })}>
        {button}
      </span>
    );
  };

  const moreMenu = (job) => {
    const items = [
      { key: 'preview', label: 'Xem trước' },
      { key: 'applications', label: `Xem đơn ứng tuyển (${job.applicationsCount ?? 0})` },
      job.status === 'published' && { key: 'suggested', label: 'Gợi ý ứng viên' },
      { key: 'copy', icon: <CopyOutlined />, label: 'Nhân bản tin' },
      ['published', 'closed'].includes(job.status) && { key: 'extend', label: 'Gia hạn hạn nộp' },
      { type: 'divider' },
      { key: 'delete', icon: <DeleteOutlined />, label: 'Xóa tin', danger: true },
    ].filter(Boolean);
    return {
      items,
      onClick: ({ key }) => {
        if (key === 'preview') navigate(`/employer/jobs/${job.id}/edit?tab=preview`);
        else if (key === 'applications') navigate(`/employer/jobs/${job.id}/applications`);
        else if (key === 'suggested') navigate(`/employer/jobs/${job.id}/suggested-candidates`);
        else if (key === 'copy') navigate(`/employer/jobs/new?from=${job.id}`);
        else if (key === 'extend') setExtending(job);
        else if (key === 'delete') {
          modal.confirm({
            title: 'Xóa tin tuyển dụng?',
            content: 'Chỉ xóa được tin chưa có đơn ứng tuyển. Thao tác không thể hoàn tác.',
            okText: 'Xóa',
            cancelText: 'Hủy',
            okButtonProps: { danger: true },
            onOk: () => remove.mutateAsync(job.id).catch(() => {}),
          });
        }
      },
    };
  };

  const actions = (job) => {
    const items = [
      <Link key="edit" to={`/employer/jobs/${job.id}/edit`}>
        <Button size="small" icon={<EditOutlined />}>
          Sửa
        </Button>
      </Link>,
    ];
    if (job.status === 'draft') {
      items.push(
        statusButton(job, 'pending', 'Gửi duyệt', <SendOutlined />, {
          confirm: {
            title: 'Gửi tin đi duyệt?',
            description: 'Sau khi gửi, tin sẽ được quản trị viên xem xét trước khi hiển thị công khai.',
          },
          buttonProps: { type: 'primary' },
        }),
      );
    }
    if (job.status === 'rejected') items.push(statusButton(job, 'draft', 'Sửa lại', <UndoOutlined />));
    if (job.status === 'published') {
      items.push(
        statusButton(job, 'closed', 'Đóng tin', <LockOutlined />, {
          confirm: { title: 'Đóng tin tuyển dụng?', description: 'Tin sẽ không còn hiển thị với ứng viên. Bạn có thể mở lại nếu chưa quá hạn.' },
        }),
      );
    }
    if (job.status === 'closed') {
      items.push(
        statusButton(job, 'published', 'Mở lại', <UnlockOutlined />, {
          buttonProps: isExpired(job.deadline) ? { disabled: true, title: 'Tin đã quá hạn, hãy gia hạn trước' } : {},
        }),
      );
    }
    items.push(
      <Dropdown key="more" trigger={['click']} menu={moreMenu(job)}>
        <Button size="small" icon={<EllipsisOutlined />} aria-label="Thêm thao tác" disabled={!!busyId} />
      </Dropdown>,
    );
    return <div className="cell-actions">{items}</div>;
  };

  const columns = [
    {
      title: 'Tin tuyển dụng',
      dataIndex: 'title',
      width: 280,
      render: (title, job) => (
        <div>
          <div className="job-row-title">
            {job.status === 'published' ? (
              <Link to={`/jobs/${job.id}`} className="cell-main">
                {title}
              </Link>
            ) : (
              <span className="cell-main">{title}</span>
            )}
            <JobLabels labels={job.labels} />
          </div>
          <span className="cell-sub">
            {job.city} · {formatSalary(job.salary)}
          </span>
          {job.status === 'rejected' && job.reviewNote && (
            <span className="cell-sub text-danger">Lý do từ chối: {job.reviewNote}</span>
          )}
          {job.status === 'pending' && job.reviewInfo && <span className="cell-sub">{job.reviewInfo.message}</span>}
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 120,
      render: (s) => <JobStatusTag status={s} />,
    },
    {
      title: 'Hạn nộp',
      dataIndex: 'deadline',
      width: 130,
      render: (d, job) => (
        <div>
          {formatDate(d)}
          {['published', 'closed'].includes(job.status) && (
            <span className={`cell-sub${isExpired(d) ? ' text-danger' : ''}`}>{deadlineText(d)}</span>
          )}
        </div>
      ),
    },
    { title: 'Lượt xem', dataIndex: 'viewsCount', width: 90, align: 'right', render: (v) => v ?? 0 },
    {
      title: 'Số đơn',
      dataIndex: 'applicationsCount',
      width: 80,
      align: 'right',
      render: (n, job) => <Link to={`/employer/jobs/${job.id}/applications`}>{n ?? 0}</Link>,
    },
    { title: 'Thao tác', key: 'actions', width: 260, render: (_, job) => actions(job) },
  ];

  const statusLabel = (s) => `${JOB_STATUS_LABEL[s] || s}${counts ? ` (${counts[s] ?? 0})` : ''}`;
  const totalAll = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;

  return (
    <div>
      <PageHeader
        title="Tin tuyển dụng"
        subtitle="Quản lý các tin bạn đã đăng"
        extra={
          <Link to="/employer/jobs/new">
            <Button type="primary" icon={<PlusOutlined />}>
              Đăng tin mới
            </Button>
          </Link>
        }
      />
      <div className="panel panel__body">
        <div className="toolbar">
          <div className="filter-seg" style={{ margin: 0, maxWidth: '100%' }}>
            <Segmented
              value={status || 'all'}
              onChange={(v) => setParams({ status: v === 'all' ? undefined : v, page: undefined })}
              options={[
                { value: 'all', label: `Tất cả${totalAll != null ? ` (${totalAll})` : ''}` },
                ...enums.JOB_STATUS.map((s) => ({ value: s, label: statusLabel(s) })),
              ]}
            />
          </div>
          {data && <span className="toolbar__count">{data.meta.total} tin</span>}
        </div>
        {isError ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : (
          <Table
            rowKey="id"
            columns={columns}
            dataSource={data?.items || []}
            loading={isFetching && !isLoading}
            scroll={{ x: 960 }}
            locale={{
              emptyText: isLoading ? (
                <TableSkeleton />
              ) : (
                <EmptyState
                  title={status ? 'Không có tin nào ở trạng thái này' : 'Bạn chưa đăng tin nào'}
                  description={status ? `Chưa có tin ở trạng thái "${JOB_STATUS_LABEL[status]}".` : 'Đăng tin đầu tiên để bắt đầu nhận hồ sơ.'}
                >
                  {!status && (
                    <Link to="/employer/jobs/new">
                      <Button type="primary">Đăng tin đầu tiên</Button>
                    </Link>
                  )}
                </EmptyState>
              ),
            }}
            pagination={{
              current: data?.meta?.page || page,
              pageSize: limit,
              total: data?.meta?.total || 0,
              showSizeChanger: false,
              hideOnSinglePage: true,
              onChange: (p) => setParams({ page: p > 1 ? String(p) : undefined }),
            }}
          />
        )}
        {status === 'pending' && data?.items?.length > 0 && (
          <Alert style={{ marginTop: 12 }} type="info" message="Các tin này đang chờ quản trị viên duyệt." />
        )}
      </div>
      <OtpModal
        open={otpOpen}
        onClose={() => setOtpOpen(false)}
        onVerified={() => message.success('Số điện thoại đã xác minh, hãy gửi duyệt lại tin')}
        reason="Cần xác minh số điện thoại bằng mã OTP trước khi đăng hoặc gửi duyệt tin."
      />
      <ExtendDialog
        job={extending}
        onClose={() => setExtending(null)}
        saving={extend.isPending}
        onSave={(deadline) => extend.mutate({ id: extending.id, deadline })}
      />
    </div>
  );
}
