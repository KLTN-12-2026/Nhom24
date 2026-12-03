import { CheckOutlined, CloseOutlined, DownloadOutlined } from '@ant-design/icons';
import { App, Button, Descriptions, Form, Input, Modal, Popconfirm, Segmented, Switch, Table } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { downloadLicense, listAdminCompanies, reviewCompany, revokeVerification, setCompanyTrust } from '../../api/admin';
import { getErrorMessage } from '../../api/axios';
import { mediaUrl } from '../../api/media';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import TableSkeleton from '../../components/TableSkeleton';
import ErrorState from '../../components/ErrorState';
import PageHeader from '../../components/PageHeader';
import downloadBlob from '../../components/downloadBlob';
import { formatBytes, formatDateTime } from '../../components/jobFormat';
import { COMPANY_VERIFICATION_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

const TONE = { unverified: 'plain', pending: 'warn', verified: 'accent', rejected: 'danger' };
const STATUSES = ['pending', 'verified', 'rejected', 'unverified', 'all'];
const TAB_LABEL = { ...COMPANY_VERIFICATION_LABEL, pending: 'Chờ duyệt', all: 'Tất cả' };

function CompanyDetail({ company }) {
  const text = (v) => (v ? <span style={{ whiteSpace: 'pre-line' }}>{v}</span> : '—');
  return (
    <Descriptions size="small" bordered column={{ xs: 1, md: 2 }}>
      <Descriptions.Item label="Ngành">{company.industry || '—'}</Descriptions.Item>
      <Descriptions.Item label="Quy mô">{company.size ? `${company.size} nhân sự` : '—'}</Descriptions.Item>
      <Descriptions.Item label="Địa chỉ">{[company.address, company.city].filter(Boolean).join(', ') || '—'}</Descriptions.Item>
      <Descriptions.Item label="Website">{company.website || '—'}</Descriptions.Item>
      <Descriptions.Item label="Điện thoại chủ tài khoản">{company.owner?.phone || '—'}</Descriptions.Item>
      <Descriptions.Item label="Email liên hệ">{company.contactEmail || '—'}</Descriptions.Item>
      <Descriptions.Item label="Giới thiệu" span="filled">
        {text(company.description)}
      </Descriptions.Item>
      {(company.logoPath || company.coverPath || company.imageChanges?.length > 0) && (
        <Descriptions.Item label="Hình ảnh" span="filled">
          <div className="img-admin">
            {company.logoPath && <img src={mediaUrl(company.logoPath)} alt="Logo công ty" className="img-admin__logo" width={64} height={64} loading="lazy" decoding="async" />}
            {company.coverPath && <img src={mediaUrl(company.coverPath)} alt="Ảnh bìa công ty" className="img-admin__cover" width={240} height={80} loading="lazy" decoding="async" />}
          </div>
          {company.imageChanges?.length > 0 && (
            <ul className="img-admin__log">
              {[...company.imageChanges].reverse().slice(0, 5).map((c) => (
                <li key={`${c.kind}-${c.at}-${c.action}`}>
                  {formatDateTime(c.at)}: {c.action === 'set' ? 'đổi' : 'xóa'} {c.kind === 'logo' ? 'logo' : 'ảnh bìa'}
                  {c.wasVerified && ' (công ty đã xác minh)'}
                </li>
              ))}
            </ul>
          )}
        </Descriptions.Item>
      )}
      {company.verificationNote && (
        <Descriptions.Item label="Lý do từ chối trước đó" span="filled">
          {company.verificationNote}
        </Descriptions.Item>
      )}
    </Descriptions>
  );
}

export default function AdminCompaniesPage() {
  usePageMeta('Duyệt công ty');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const status = searchParams.get('status') || 'pending';
  const page = Number(searchParams.get('page')) || 1;
  const limit = 10;
  const [rejecting, setRejecting] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [downloading, setDownloading] = useState(null);
  const [form] = Form.useForm();
  const [revokeForm] = Form.useForm();

  const setParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setSearchParams(next);
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-companies', { status, page, limit }],
    queryFn: () => listAdminCompanies({ status, page, limit }),
    placeholderData: (prev) => prev,
  });

  const review = useMutation({
    mutationFn: ({ id, decision, reason }) => reviewCompany(id, { decision, reason }),
    onSuccess: (_, { decision }) => {
      message.success(decision === 'approve' ? 'Đã xác minh công ty và gửi thông báo' : 'Đã từ chối hồ sơ và gửi lý do cho nhà tuyển dụng');
      setRejecting(null);
      queryClient.invalidateQueries({ queryKey: ['admin-companies'] });
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không xử lý được hồ sơ'));
      queryClient.invalidateQueries({ queryKey: ['admin-companies'] });
    },
  });

  // v1.27: cờ "luôn duyệt tay" và thu hồi xác minh
  const trust = useMutation({
    mutationFn: ({ id, alwaysManualReview }) => setCompanyTrust(id, { alwaysManualReview }),
    onSuccess: (_, { alwaysManualReview }) => {
      message.success(alwaysManualReview ? 'Đã đặt công ty luôn duyệt tay' : 'Đã bỏ chế độ luôn duyệt tay');
      queryClient.invalidateQueries({ queryKey: ['admin-companies'] });
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không đổi được cài đặt công ty'));
      queryClient.invalidateQueries({ queryKey: ['admin-companies'] });
    },
  });

  const revoke = useMutation({
    mutationFn: ({ id, reason }) => revokeVerification(id, reason),
    onSuccess: () => {
      message.success('Đã thu hồi xác minh và gửi lý do cho nhà tuyển dụng');
      setRevoking(null);
      queryClient.invalidateQueries({ queryKey: ['admin-companies'] });
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không thu hồi được xác minh'));
      queryClient.invalidateQueries({ queryKey: ['admin-companies'] });
    },
  });

  const openLicense = async (company) => {
    setDownloading(company.id);
    try {
      downloadBlob(await downloadLicense(company.id), company.businessLicense?.originalName || 'giay-phep');
    } catch (err) {
      message.error(getErrorMessage(err, 'Không tải được giấy phép'));
    } finally {
      setDownloading(null);
    }
  };

  const columns = [
    {
      title: 'Công ty',
      dataIndex: 'name',
      render: (name, c) => (
        <div>
          <span className="cell-main">{name}</span>
          <span className="cell-sub">
            MST <span className="num">{c.taxCode || '—'}</span>
            {c.city ? ` · ${c.city}` : ''}
          </span>
        </div>
      ),
    },
    {
      title: 'Chủ tài khoản',
      key: 'owner',
      render: (_, c) =>
        c.owner ? (
          <div>
            {c.owner.fullName}
            <span className="cell-sub">{c.owner.email}</span>
            {c.owner.freeEmail && (
              <span className="cell-sub">
                <Chip tone="warn">Email miễn phí</Chip>
              </span>
            )}
          </div>
        ) : (
          '—'
        ),
    },
    {
      title: 'Giấy phép',
      key: 'license',
      width: 130,
      render: (_, c) =>
        c.businessLicense ? (
          <div>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              loading={downloading === c.id}
              onClick={() => openLicense(c)}
            >
              Tải xuống
            </Button>
            <span className="cell-sub">{c.businessLicense.size ? formatBytes(c.businessLicense.size) : ''}</span>
          </div>
        ) : (
          <span className="muted">Chưa có</span>
        ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'verificationStatus',
      width: 150,
      render: (s, c) => (
        <div>
          <Chip tone={TONE[s || 'unverified']}>{COMPANY_VERIFICATION_LABEL[s || 'unverified']}</Chip>
          {c.alwaysManualReview && (
            <span className="cell-sub">
              <Chip tone="warn">Luôn duyệt tay</Chip>
            </span>
          )}
          {c.verificationSubmittedAt && <span className="cell-sub">{formatDateTime(c.verificationSubmittedAt)}</span>}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 230,
      render: (_, c) =>
        c.verificationStatus === 'verified' ? (
          <div className="cell-actions">
            <span className="toolbar__field">
              <Switch
                size="small"
                aria-label={`Luôn duyệt tay tin của ${c.name}`}
                checked={!!c.alwaysManualReview}
                loading={trust.isPending && trust.variables?.id === c.id}
                onChange={(v) => trust.mutate({ id: c.id, alwaysManualReview: v })}
              />
              Luôn duyệt tay
            </span>
            <Button
              size="small"
              danger
              disabled={revoke.isPending}
              onClick={() => {
                revokeForm.resetFields();
                setRevoking(c);
              }}
            >
              Thu hồi xác minh
            </Button>
          </div>
        ) : c.verificationStatus === 'pending' ? (
          <div className="cell-actions">
            <Popconfirm
              title="Xác minh công ty này?"
              description="Công ty nhận nhãn Đã xác minh và không bị giới hạn số tin gửi duyệt."
              okText="Xác minh"
              cancelText="Hủy"
              onConfirm={() => review.mutate({ id: c.id, decision: 'approve' })}
            >
              <Button
                size="small"
                type="primary"
                icon={<CheckOutlined />}
                loading={review.isPending && review.variables?.id === c.id && review.variables?.decision === 'approve'}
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
                setRejecting(c);
              }}
            >
              Từ chối
            </Button>
          </div>
        ) : (
          <span className="muted">—</span>
        ),
    },
  ];

  return (
    <div>
      <PageHeader title="Duyệt công ty" subtitle="Xem mã số thuế, giấy phép kinh doanh và xác minh công ty của nhà tuyển dụng" />
      <div className="panel panel__body">
        <div className="toolbar">
          <Segmented
            value={status}
            onChange={(v) => setParams({ status: v === 'pending' ? undefined : v, page: undefined })}
            options={STATUSES.map((s) => ({ value: s, label: TAB_LABEL[s] }))}
          />
          {data && <span className="toolbar__count">{data.meta.total} công ty</span>}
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
            expandable={{ expandedRowRender: (c) => <CompanyDetail company={c} /> }}
            locale={{
              emptyText: isLoading ? (
                <TableSkeleton />
              ) : (
                <EmptyState
                  title={status === 'pending' ? 'Không có hồ sơ nào chờ duyệt' : 'Không có công ty nào'}
                  description={
                    status === 'pending'
                      ? 'Hồ sơ do nhà tuyển dụng gửi sẽ hiện ở đây.'
                      : `Chưa có công ty ở trạng thái "${TAB_LABEL[status]}".`
                  }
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
        open={!!revoking}
        title={revoking ? `Thu hồi xác minh "${revoking.name}"` : ''}
        okText="Thu hồi"
        cancelText="Hủy"
        okButtonProps={{ danger: true, loading: revoke.isPending }}
        onCancel={() => !revoke.isPending && setRevoking(null)}
        onOk={() => revokeForm.validateFields().then((v) => revoke.mutate({ id: revoking.id, reason: v.reason.trim() }))}
        destroyOnHidden
      >
        <Form form={revokeForm} layout="vertical" preserve={false}>
          <Form.Item
            name="reason"
            label="Lý do (gửi cho nhà tuyển dụng)"
            extra="Tin đang đăng giữ nguyên; tin gửi sau đó phải chờ duyệt tay cho tới khi công ty được xác minh lại."
            rules={[
              { required: true, whitespace: true, message: 'Vui lòng nhập lý do' },
              { max: 1000, message: 'Lý do tối đa 1000 ký tự' },
            ]}
          >
            <Input.TextArea rows={4} showCount maxLength={1000} placeholder="Ví dụ: Giấy phép kinh doanh không còn hiệu lực." />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        open={!!rejecting}
        title={rejecting ? `Từ chối hồ sơ của "${rejecting.name}"` : ''}
        okText="Từ chối hồ sơ"
        cancelText="Hủy"
        okButtonProps={{ danger: true, loading: review.isPending }}
        onCancel={() => !review.isPending && setRejecting(null)}
        onOk={() =>
          form.validateFields().then((v) => review.mutate({ id: rejecting.id, decision: 'reject', reason: v.reason.trim() }))
        }
        destroyOnHidden
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="reason"
            label="Lý do từ chối (gửi cho nhà tuyển dụng)"
            rules={[
              { required: true, whitespace: true, message: 'Vui lòng nhập lý do từ chối' },
              { max: 1000, message: 'Lý do tối đa 1000 ký tự' },
            ]}
          >
            <Input.TextArea rows={4} showCount maxLength={1000} placeholder="Ví dụ: Ảnh giấy phép bị mờ, mã số thuế không khớp với giấy phép" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
