import { LockOutlined, UnlockOutlined } from '@ant-design/icons';
import { App, Button, Input, Modal, Popconfirm, Select, Table } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listUsers, updateUserStatus } from '../../api/admin';
import { getErrorMessage } from '../../api/axios';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import TableSkeleton from '../../components/TableSkeleton';
import ErrorState from '../../components/ErrorState';
import PageHeader from '../../components/PageHeader';
import { UserStatusTag } from '../../components/StatusTag';
import { formatDateTime } from '../../components/jobFormat';
import { ROLE_LABEL, USER_STATUS_LABEL } from '../../constants';
import { useAuth } from '../../context/AuthContext';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

export default function AdminUsersPage() {
  usePageMeta('Quản lý người dùng');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { user: me } = useAuth();
  const enums = useEnums();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = searchParams.get('role') || undefined;
  const status = searchParams.get('status') || undefined;
  const q = searchParams.get('q') || undefined;
  const page = Number(searchParams.get('page')) || 1;
  const limit = 10;
  const [lockTarget, setLockTarget] = useState(null); // người dùng đang được hỏi lý do khóa
  const [lockReason, setLockReason] = useState('');

  const setParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next);
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-users', { role, status, q, page, limit }],
    queryFn: () => listUsers({ role, status, q, page, limit }),
    placeholderData: (prev) => prev,
  });

  const toggle = useMutation({
    mutationFn: ({ id, to, reason }) => updateUserStatus(id, to, reason),
    onSuccess: (u, { to }) => {
      message.success(to === 'locked' ? `Đã khóa tài khoản ${u.email}` : `Đã mở khóa tài khoản ${u.email}`);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không đổi được trạng thái tài khoản'));
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  const columns = [
    {
      title: 'Người dùng',
      key: 'user',
      render: (_, u) => (
        <div>
          <span className="cell-main">{u.fullName}</span>{' '}
          {u.id === me?.id && <Chip tone="accent">Bạn</Chip>}
          <span className="cell-sub">
            {u.email}
            {u.phone ? ` · ${u.phone}` : ''}
          </span>
        </div>
      ),
    },
    { title: 'Vai trò', dataIndex: 'role', width: 150, render: (r) => ROLE_LABEL[r] || r },
    { title: 'Trạng thái', dataIndex: 'status', width: 120, render: (s, u) => (u.deleted ? <Chip tone="plain">Đã xóa</Chip> : <UserStatusTag status={s} />) },
    { title: 'Đăng nhập gần nhất', dataIndex: 'lastLoginAt', width: 170, render: (d) => (d ? formatDateTime(d) : 'Chưa đăng nhập') },
    { title: 'Ngày tạo', dataIndex: 'createdAt', width: 150, render: formatDateTime },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 130,
      render: (_, u) => {
        const locking = u.status === 'active';
        const loading = toggle.isPending && toggle.variables?.id === u.id;
        const button = (
          <Button
            size="small"
            danger={locking}
            icon={locking ? <LockOutlined /> : <UnlockOutlined />}
            loading={loading}
            disabled={u.id === me?.id || u.deleted || (toggle.isPending && !loading)}
            title={u.id === me?.id ? 'Không thể khóa chính mình' : u.deleted ? 'Tài khoản đã được xóa' : undefined}
            onClick={
              locking
                ? () => {
                    setLockReason('');
                    setLockTarget(u);
                  }
                : undefined
            }
          >
            {locking ? 'Khóa' : 'Mở khóa'}
          </Button>
        );
        if (locking) return button;
        return (
          <Popconfirm
            title="Mở khóa tài khoản này?"
            okText="Mở khóa"
            cancelText="Hủy"
            onConfirm={() => toggle.mutate({ id: u.id, to: 'active' })}
            disabled={u.id === me?.id}
          >
            {button}
          </Popconfirm>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader title="Quản lý người dùng" subtitle="Tìm kiếm, khóa và mở khóa tài khoản" />
      <Modal
        title="Khóa tài khoản này?"
        open={Boolean(lockTarget)}
        okText="Khóa"
        cancelText="Hủy"
        okButtonProps={{ danger: true }}
        onCancel={() => setLockTarget(null)}
        onOk={() => {
          toggle.mutate({ id: lockTarget.id, to: 'locked', reason: lockReason.trim() });
          setLockTarget(null);
        }}
      >
        <p>{lockTarget?.email} sẽ không đăng nhập hay dùng hệ thống được cho đến khi được mở khóa.</p>
        <label htmlFor="lock-reason">Lý do khóa (không bắt buộc). Người bị khóa sẽ thấy lý do này khi đăng nhập.</label>
        <Input.TextArea
          id="lock-reason"
          rows={3}
          maxLength={500}
          showCount
          value={lockReason}
          onChange={(e) => setLockReason(e.target.value)}
          style={{ marginTop: 8, marginBottom: 12 }}
        />
      </Modal>
      <div className="panel panel__body">
        <div className="toolbar">
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo tên hoặc email"
            style={{ width: 280 }}
            onSearch={(v) => setParams({ q: v.trim() })}
          />
          <Select
            allowClear
            placeholder="Vai trò"
            style={{ width: 170 }}
            value={role}
            onChange={(v) => setParams({ role: v, status, q })}
            options={enums.ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] || r }))}
          />
          <Select
            allowClear
            placeholder="Trạng thái"
            style={{ width: 150 }}
            value={status}
            onChange={(v) => setParams({ status: v, role, q })}
            options={enums.USER_STATUS.map((s) => ({ value: s, label: USER_STATUS_LABEL[s] || s }))}
          />
          {data && <span className="toolbar__count">{data.meta.total} người dùng</span>}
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
            locale={{ emptyText: isLoading ? <TableSkeleton /> : <EmptyState title="Không tìm thấy người dùng" description="Thử đổi từ khóa hoặc bỏ bớt bộ lọc." /> }}
            pagination={{
              current: data?.meta?.page || page,
              pageSize: limit,
              total: data?.meta?.total || 0,
              showSizeChanger: false,
              hideOnSinglePage: true,
              onChange: (p) => setParams({ page: p > 1 ? String(p) : undefined, role, status, q }),
            }}
          />
        )}
      </div>
    </div>
  );
}
