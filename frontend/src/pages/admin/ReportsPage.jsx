import { App, Button, Checkbox, Form, Input, Modal, Segmented, Table } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { listReports, resolveReport } from '../../api/admin';
import { getErrorMessage } from '../../api/axios';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import TableSkeleton from '../../components/TableSkeleton';
import ErrorState from '../../components/ErrorState';
import PageHeader from '../../components/PageHeader';
import { JobStatusTag } from '../../components/StatusTag';
import { formatDateTime } from '../../components/jobFormat';
import { REPORT_REASON_LABEL, REPORT_STATUS_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

const STATUSES = ['open', 'dismissed', 'resolved', 'all'];
const TAB_LABEL = { ...REPORT_STATUS_LABEL, all: 'Tất cả' };
const REASON_TONE = { scam: 'danger', incorrect: 'warn', duplicate: 'plain', other: 'plain' };

export default function AdminReportsPage() {
  usePageMeta('Báo cáo tin');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const status = searchParams.get('status') || 'open';
  const page = Number(searchParams.get('page')) || 1;
  const limit = 10;
  const [removing, setRemoving] = useState(null);
  const [form] = Form.useForm();

  const setParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setSearchParams(next);
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-reports', { status, page, limit }],
    queryFn: () => listReports({ status, page, limit }),
    placeholderData: (prev) => prev,
  });

  const resolve = useMutation({
    mutationFn: ({ id, ...body }) => resolveReport(id, body),
    onSuccess: (res, { action }) => {
      message.success(
        action === 'dismiss'
          ? 'Đã bỏ qua báo cáo'
          : res.lockedAccount
            ? 'Đã gỡ tin và khóa tài khoản nhà tuyển dụng'
            : 'Đã gỡ tin và gửi ghi chú cho nhà tuyển dụng',
      );
      setRemoving(null);
      ['admin-reports', 'admin-jobs', 'admin-dashboard'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không xử lý được báo cáo'));
      queryClient.invalidateQueries({ queryKey: ['admin-reports'] });
    },
  });

  const columns = [
    {
      title: 'Tin bị báo cáo',
      key: 'job',
      render: (_, r) =>
        r.job ? (
          <div>
            <Link to={`/jobs/${r.job.id}`} className="cell-main" target="_blank" rel="noopener noreferrer">
              {r.job.title}
            </Link>
            <span className="cell-sub">
              {r.job.company?.name || '—'} · <JobStatusTag status={r.job.status} />
            </span>
            {r.employer && (
              <span className="cell-sub">
                Đăng bởi {r.employer.email}
                {r.employer.status === 'locked' && ' (đã khóa)'}
              </span>
            )}
            {r.job.openReportCount > 1 && <span className="cell-sub">{r.job.openReportCount} báo cáo đang chờ xử lý</span>}
          </div>
        ) : (
          <span className="muted">Tin đã bị xóa</span>
        ),
    },
    {
      title: 'Lý do',
      key: 'reason',
      render: (_, r) => (
        <div>
          <Chip tone={REASON_TONE[r.reason]}>{REPORT_REASON_LABEL[r.reason] || r.reason}</Chip>
          {r.detail && <span className="cell-sub report-detail">{r.detail}</span>}
          {r.adminNote && <span className="cell-sub">Ghi chú: {r.adminNote}</span>}
        </div>
      ),
    },
    {
      title: 'Người báo cáo',
      key: 'reporter',
      render: (_, r) =>
        r.reporter ? (
          <div>
            {r.reporter.fullName}
            <span className="cell-sub">{r.reporter.email}</span>
            <span className="cell-sub">{formatDateTime(r.createdAt)}</span>
          </div>
        ) : (
          '—'
        ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 160,
      render: (_, r) =>
        r.status === 'open' ? (
          <div className="cell-actions">
            <Button
              size="small"
              disabled={resolve.isPending}
              loading={resolve.isPending && resolve.variables?.id === r.id && resolve.variables?.action === 'dismiss'}
              onClick={() => resolve.mutate({ id: r.id, action: 'dismiss' })}
            >
              Bỏ qua
            </Button>
            <Button
              size="small"
              danger
              disabled={resolve.isPending || !r.job}
              onClick={() => {
                form.resetFields();
                setRemoving(r);
              }}
            >
              Gỡ tin
            </Button>
          </div>
        ) : (
          <Chip tone={r.status === 'resolved' ? 'danger' : 'plain'}>{REPORT_STATUS_LABEL[r.status]}</Chip>
        ),
    },
  ];

  return (
    <div>
      <PageHeader title="Báo cáo tin" subtitle="Xem các tin bị người dùng báo cáo, bỏ qua hoặc gỡ tin và khóa tài khoản vi phạm" />
      <div className="panel panel__body">
        <div className="toolbar">
          <Segmented
            value={status}
            onChange={(v) => setParams({ status: v === 'open' ? undefined : v, page: undefined })}
            options={STATUSES.map((s) => ({ value: s, label: TAB_LABEL[s] }))}
          />
          {data && <span className="toolbar__count">{data.meta.total} báo cáo</span>}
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
            locale={{
              emptyText: isLoading ? (
                <TableSkeleton />
              ) : (
                <EmptyState
                  title={status === 'open' ? 'Không có báo cáo nào chờ xử lý' : 'Không có báo cáo nào'}
                  description={status === 'open' ? 'Báo cáo của người dùng về tin tuyển dụng sẽ hiện ở đây.' : `Chưa có báo cáo "${TAB_LABEL[status]}".`}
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

      <Modal
        open={!!removing}
        title={removing?.job ? `Gỡ tin "${removing.job.title}"` : ''}
        okText="Gỡ tin"
        cancelText="Hủy"
        okButtonProps={{ danger: true, loading: resolve.isPending }}
        onCancel={() => !resolve.isPending && setRemoving(null)}
        onOk={() =>
          form.validateFields().then((v) =>
            resolve.mutate({ id: removing.id, action: 'remove', note: v.note.trim(), lockAccount: !!v.lockAccount }),
          )
        }
        destroyOnHidden
      >
        <p style={{ marginTop: 0 }}>Tin chuyển sang trạng thái bị từ chối và biến mất khỏi trang công khai. Mọi báo cáo đang chờ của tin này được xử lý cùng lúc.</p>
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="note"
            label="Ghi chú (gửi cho nhà tuyển dụng)"
            rules={[
              { required: true, whitespace: true, message: 'Vui lòng nhập ghi chú' },
              { max: 1000, message: 'Ghi chú tối đa 1000 ký tự' },
            ]}
          >
            <Input.TextArea rows={4} showCount maxLength={1000} placeholder="Ví dụ: Tin thu phí hồ sơ của ứng viên, vi phạm điều khoản sử dụng" />
          </Form.Item>
          <Form.Item name="lockAccount" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Checkbox>Khóa luôn tài khoản của nhà tuyển dụng này</Checkbox>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
