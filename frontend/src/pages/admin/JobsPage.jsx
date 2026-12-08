import { CheckOutlined, CloseOutlined, DeleteOutlined, HistoryOutlined } from '@ant-design/icons';
import { App, Button, Checkbox, Descriptions, Drawer, Form, Input, Modal, Popconfirm, Segmented, Select, Table, Timeline } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getJobEvents, listAdminJobs, reviewJob, takedownJob } from '../../api/admin';
import { getErrorMessage } from '../../api/axios';
import Chip, { ChipList } from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import TableSkeleton from '../../components/TableSkeleton';
import ErrorState from '../../components/ErrorState';
import PageHeader from '../../components/PageHeader';
import VerifiedBadge from '../../components/VerifiedBadge';
import { JobStatusTag } from '../../components/StatusTag';
import { educationText, formatDate, formatDateTime, formatSalary } from '../../components/jobFormat';
a
import {
  AUTO_FLAG,
  AUTO_FLAG_LABEL,
  EMPLOYMENT_TYPE_LABEL,
  JOB_CATEGORY_LABEL,
  JOB_STATUS_LABEL,
  LEVEL_LABEL,
  MODERATION_ACTION_LABEL,
  PENDING_REASON,
  PENDING_REASON_LABEL,
  PUBLISH_SOURCE_LABEL,
  WORK_MODE_LABEL,
} from '../../constants';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

function JobDetail({ job }) {
  const text = (v) => (v ? <span style={{ whiteSpace: 'pre-line' }}>{v}</span> : '—');
  return (
    <Descriptions size="small" bordered column={{ xs: 1, md: 2 }}>
      <Descriptions.Item label="Ngành nghề">{JOB_CATEGORY_LABEL[job.category] || job.category}</Descriptions.Item>
      <Descriptions.Item label="Cấp bậc / Loại hình">
        {LEVEL_LABEL[job.level] || job.level} · {EMPLOYMENT_TYPE_LABEL[job.employmentType] || job.employmentType} · {WORK_MODE_LABEL[job.workMode] || job.workMode}
      </Descriptions.Item>
      <Descriptions.Item label="Lương">{formatSalary(job.salary)}</Descriptions.Item>
      <Descriptions.Item label="Kinh nghiệm / Học vấn">
        {job.minYearsExperience ?? 0} năm · {educationText(job.minEducation)}
      </Descriptions.Item>
      <Descriptions.Item label="Kỹ năng bắt buộc" span="filled">
        <ChipList>
          {(job.requiredSkills || []).map((s) => (
            <Chip key={s.normalized || s.name} tone="accent">
              {s.name}
            </Chip>
          ))}
        </ChipList>
      </Descriptions.Item>
      {job.niceToHaveSkills?.length > 0 && (
        <Descriptions.Item label="Kỹ năng ưu tiên" span="filled">
          <ChipList>
            {job.niceToHaveSkills.map((s) => (
              <Chip key={s.normalized || s.name}>{s.name}</Chip>
            ))}
          </ChipList>
        </Descriptions.Item>
      )}
      <Descriptions.Item label="Mô tả công việc" span="filled">
        {text(job.description)}
      </Descriptions.Item>
      <Descriptions.Item label="Yêu cầu" span="filled">
        {text(job.requirements)}
      </Descriptions.Item>
      <Descriptions.Item label="Quyền lợi" span="filled">
        {text(job.benefits)}
      </Descriptions.Item>
      {job.reviewNote && (
        <Descriptions.Item label="Lý do từ chối" span="filled">
          {job.reviewNote}
        </Descriptions.Item>
      )}
    </Descriptions>
  );
}

// Dấu hiệu tự động, lý do chờ duyệt và nguồn đăng của một tin (chỉ admin thấy)
function ModerationCell({ job }) {
  const m = job.moderation;
  if (!m) return <span className="muted">—</span>;
  return (
    <div>
      {m.pendingReason && <Chip tone="warn">{PENDING_REASON_LABEL[m.pendingReason] || m.pendingReason}</Chip>}
      {m.source && (
        <span className="cell-sub">
          <Chip tone={m.source === 'auto' ? 'accent' : 'plain'}>{PUBLISH_SOURCE_LABEL[m.source]}</Chip>
        </span>
      )}
      {m.flags?.length > 0 && (
        <span className="cell-sub">
          <ChipList>
            {m.flags.map((f) => (
              <Chip key={f} tone="danger">
                {AUTO_FLAG_LABEL[f] || f}
              </Chip>
            ))}
          </ChipList>
        </span>
      )}
      {m.companyAlwaysManual && (
        <span className="cell-sub">
          <Chip tone="plain">Công ty luôn duyệt tay</Chip>
        </span>
      )}
    </div>
  );
}

// Nhật ký kiểm duyệt của một tin: ai làm gì, lúc nào, dấu hiệu và lý do
function EventsDrawer({ job, onClose }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-job-events', job?.id],
    queryFn: () => getJobEvents(job.id),
    enabled: !!job,
  });
  return (
    <Drawer open={!!job} onClose={onClose} width={420} title={job ? `Nhật ký: ${job.title}` : ''} destroyOnHidden>
      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : isLoading ? (
        <TableSkeleton />
      ) : !data?.length ? (
        <EmptyState title="Chưa có nhật ký" description="Tin này chưa có thao tác kiểm duyệt nào được ghi lại." />
      ) : (
        <Timeline
          items={data.map((e) => ({
            children: (
              <div>
                <strong>{MODERATION_ACTION_LABEL[e.action] || e.action}</strong>
                <span className="cell-sub">
                  {formatDateTime(e.createdAt)} · {e.actor?.fullName || (e.actorRole === 'system' ? 'Hệ thống' : e.actorRole)}
                </span>
                {e.reason && <span className="cell-sub">Lý do: {PENDING_REASON_LABEL[e.reason] || e.reason}</span>}
                {e.fields?.length > 0 && <span className="cell-sub">Trường đã sửa: {e.fields.join(', ')}</span>}
                {e.flags?.length > 0 && <span className="cell-sub">Dấu hiệu: {e.flags.map((f) => AUTO_FLAG_LABEL[f] || f).join(', ')}</span>}
                {e.note && <span className="cell-sub">Ghi chú: {e.note}</span>}
              </div>
            ),
          }))}
        />
      )}
    </Drawer>
  );
}

export default function AdminJobsPage() {
  usePageMeta('Duyệt tin tuyển dụng');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const enums = useEnums();
  const [searchParams, setSearchParams] = useSearchParams();
  const status = searchParams.get('status') || 'pending'; // mặc định
  const page = Number(searchParams.get('page')) || 1;
  const reason = searchParams.get('reason') || undefined;
  const flag = searchParams.get('flag') || undefined;
  const source = searchParams.get('source') || undefined;
  const limit = 10;
  const [rejecting, setRejecting] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [history, setHistory] = useState(null);
  const [form] = Form.useForm();
  const [removeForm] = Form.useForm();

  const setParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setSearchParams(next);
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-jobs', { status, reason, flag, source, page, limit }],
    queryFn: () => listAdminJobs({ status, reason, flag, source, page, limit }),
    placeholderData: (prev) => prev,
  });

  const review = useMutation({
    mutationFn: ({ id, decision, reviewNote }) => reviewJob(id, { decision, reviewNote }),
    onSuccess: (_, { decision }) => {
      message.success(decision === 'approve' ? 'Đã duyệt tin, tin được hiển thị công khai' : 'Đã từ chối tin và gửi lý do cho nhà tuyển dụng');
      setRejecting(null);
      ['admin-jobs', 'admin-dashboard'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không xử lý được tin'));
      queryClient.invalidateQueries({ queryKey: ['admin-jobs'] });
    },
  });

  const takedown = useMutation({
    mutationFn: ({ id, note, flagCompany }) => takedownJob(id, { note, flagCompany }),
    onSuccess: () => {
      message.success('Đã gỡ tin và gửi ghi chú cho nhà tuyển dụng');
      setRemoving(null);
      ['admin-jobs', 'admin-dashboard'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không gỡ được tin'));
      queryClient.invalidateQueries({ queryKey: ['admin-jobs'] });
    },
  });

  const columns = [
    {
      title: 'Tin tuyển dụng',
      dataIndex: 'title',
      render: (title, job) => (
        <div>
          <span className="cell-main">{title}</span>
          <span className="cell-sub">
            {job.company?.name || '—'} · {job.city}
          </span>
          <span className="cell-sub">
            {job.company?.verified ? <VerifiedBadge small /> : <Chip tone="warn">Công ty chưa xác minh</Chip>}
          </span>
        </div>
      ),
    },
    {
      title: 'Nhà tuyển dụng',
      key: 'employer',
      render: (_, job) =>
        job.employer ? (
          <div>
            {job.employer.fullName}
            <span className="cell-sub">{job.employer.email}</span>
            {job.employer.freeEmail && (
              <span className="cell-sub">
                <Chip tone="warn">Email miễn phí</Chip>
              </span>
            )}
          </div>
        ) : (
          '—'
        ),
    },
    { title: 'Trạng thái', dataIndex: 'status', width: 120, render: (s) => <JobStatusTag status={s} /> },
    { title: 'Kiểm duyệt', key: 'moderation', width: 200, render: (_, job) => <ModerationCell job={job} /> },
    { title: 'Hạn nộp', dataIndex: 'deadline', width: 110, render: formatDate },
    { title: 'Tạo lúc', dataIndex: 'createdAt', width: 110, render: formatDate },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 200,
      render: (_, job) => (
        <div className="cell-actions">
          <Button size="small" icon={<HistoryOutlined />} onClick={() => setHistory(job)}>
            Nhật ký
          </Button>
          {['published', 'pending'].includes(job.status) && (
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              disabled={takedown.isPending}
              onClick={() => {
                removeForm.resetFields();
                setRemoving(job);
              }}
            >
              Gỡ tin
            </Button>
          )}
          {job.status === 'pending' && (
            <>
            <Popconfirm
              title="Duyệt tin này?"
              description="Tin sẽ hiển thị công khai cho ứng viên."
              okText="Duyệt"
              cancelText="Hủy"
              onConfirm={() => review.mutate({ id: job.id, decision: 'approve' })}
            >
              <Button
                size="small"
                type="primary"
                icon={<CheckOutlined />}
                loading={review.isPending && review.variables?.id === job.id && review.variables?.decision === 'approve'}
                disabled={review.isPending}
              >
                Duyệt
              </Button>
            </Popconfirm>
            <Button
              size="small"
              danger
              icon={<CloseOutlined />}
              disabled={review.isPending}
              onClick={() => {
                form.resetFields();
                setRejecting(job);
              }}
            >
              Từ chối
            </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader title="Duyệt tin tuyển dụng" subtitle="Xem nội dung và duyệt hoặc từ chối tin do nhà tuyển dụng gửi" />
      <div className="panel panel__body">
        <div className="toolbar">
          <Segmented
            value={status}
            onChange={(v) => setParams({ status: v === 'pending' ? undefined : v })}
            options={enums.JOB_STATUS.map((s) => ({ value: s, label: JOB_STATUS_LABEL[s] || s }))}
          />
          <Select
            allowClear
            placeholder="Lý do chờ duyệt"
            value={reason}
            style={{ minWidth: 190 }}
            onChange={(v) => setParams({ reason: v, page: undefined })}
            options={PENDING_REASON.map((r) => ({ value: r, label: PENDING_REASON_LABEL[r] }))}
          />
          <Select
            allowClear
            placeholder="Dấu hiệu tự động"
            value={flag}
            style={{ minWidth: 190 }}
            onChange={(v) => setParams({ flag: v, page: undefined })}
            options={AUTO_FLAG.map((f) => ({ value: f, label: AUTO_FLAG_LABEL[f] }))}
          />
          <Select
            allowClear
            placeholder="Nguồn đăng"
            value={source}
            style={{ minWidth: 150 }}
            onChange={(v) => setParams({ source: v, page: undefined })}
            options={Object.entries(PUBLISH_SOURCE_LABEL).map(([value, label]) => ({ value, label }))}
          />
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
            scroll={{ x: 'max-content' }}
            expandable={{ expandedRowRender: (job) => <JobDetail job={job} /> }}
            locale={{
              emptyText: isLoading ? (
                <TableSkeleton />
              ) : (
                <EmptyState
                  title={status === 'pending' ? 'Không có tin nào chờ duyệt' : 'Không có tin nào'}
                  description={status === 'pending' ? 'Tin do nhà tuyển dụng gửi duyệt sẽ hiện ở đây.' : `Chưa có tin ở trạng thái "${JOB_STATUS_LABEL[status]}".`}
                />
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
      </div>

      <EventsDrawer job={history} onClose={() => setHistory(null)} />
      <Modal
        open={!!removing}
        title={removing ? `Gỡ tin "${removing.title}"` : ''}
        okText="Gỡ tin"
        cancelText="Hủy"
        okButtonProps={{ danger: true, loading: takedown.isPending }}
        onCancel={() => !takedown.isPending && setRemoving(null)}
        onOk={() =>
          removeForm.validateFields().then((v) => takedown.mutate({ id: removing.id, note: v.note.trim(), flagCompany: !!v.flagCompany }))
        }
        destroyOnHidden
      >
        <Form form={removeForm} layout="vertical" preserve={false}>
          <Form.Item
            name="note"
            label="Ghi chú (gửi cho nhà tuyển dụng, tính là một lần vi phạm)"
            rules={[
              { required: true, whitespace: true, message: 'Vui lòng nhập ghi chú' },
              { max: 1000, message: 'Ghi chú tối đa 1000 ký tự' },
            ]}
          >
            <Input.TextArea rows={4} showCount maxLength={1000} placeholder="Ví dụ: Tin yêu cầu đặt cọc trước khi nhận việc." />
          </Form.Item>
          <Form.Item name="flagCompany" valuePropName="checked">
            <Checkbox>Đặt công ty ở chế độ "luôn duyệt tay" từ nay</Checkbox>
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        open={!!rejecting}
        title={rejecting ? `Từ chối tin "${rejecting.title}"` : ''}
        okText="Từ chối tin"
        cancelText="Hủy"
        okButtonProps={{ danger: true, loading: review.isPending }}
        onCancel={() => !review.isPending && setRejecting(null)}
        onOk={() =>
          form.validateFields().then((v) => review.mutate({ id: rejecting.id, decision: 'reject', reviewNote: v.reviewNote.trim() }))
        }
        destroyOnHidden
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="reviewNote"
            label="Lý do từ chối (gửi cho nhà tuyển dụng)"
            rules={[
              { required: true, whitespace: true, message: 'Vui lòng nhập lý do từ chối' },
              { max: 1000, message: 'Lý do tối đa 1000 ký tự' },
            ]}
          >
            <Input.TextArea rows={4} showCount maxLength={1000} placeholder="Ví dụ: Mô tả công việc chưa rõ, thiếu mức lương..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
