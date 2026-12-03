import { Alert, App, Button, DatePicker, Form, Input, InputNumber, Popconfirm, Segmented, Select, Table, Tabs } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { adjustWallet, getUserWallet, getWalletReport, listUsers, listWalletOrders, listWalletTransactions } from '../../api/admin';
import { getErrorMessage } from '../../api/axios';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import MiniBarChart from '../../components/MiniBarChart';
import PageHeader from '../../components/PageHeader';
import StatTile, { StatGrid } from '../../components/StatTile';
import { formatDateTime, formatMoney } from '../../components/jobFormat';
import { WALLET_ORDER_STATUS_LABEL, WALLET_ORDER_STATUS_TONE, WALLET_TOOL_LABEL, WALLET_TX_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

const { RangePicker } = DatePicker;
const PAGE = 10;
const day = (d) => (d ? d.format('YYYY-MM-DD') : undefined);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const toolOptions = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));

// ---------------------------------------------------------------------------------------------------------------------
// Báo cáo
// ---------------------------------------------------------------------------------------------------------------------
function ReportTab() {
  const [granularity, setGranularity] = useState('day');
  const [range, setRange] = useState(null);
  const params = { granularity, from: day(range?.[0]), to: day(range?.[1]) };
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['admin-wallet', 'report', params], queryFn: () => getWalletReport(params) });

  const chart = useMemo(() => (data?.rows ?? []).map((r) => ({ date: granularity === 'month' ? `${r.period}-01` : r.period, count: r.topupVnd })), [data, granularity]);

  return (
    <div>
      <div className="toolbar" style={{ marginBottom: 16 }}>
        <Segmented
          value={granularity}
          onChange={(v) => {
            setGranularity(v);
            setRange(null);
          }}
          options={[
            { value: 'day', label: 'Theo ngày' },
            { value: 'month', label: 'Theo tháng' },
          ]}
          aria-label="Chu kỳ báo cáo"
        />
        <RangePicker
          value={range}
          onChange={setRange}
          picker={granularity === 'month' ? 'month' : 'date'}
          format={granularity === 'month' ? 'MM/YYYY' : 'DD/MM/YYYY'}
          placeholder={['Từ ngày', 'Đến ngày']}
          allowClear
          style={{ maxWidth: '100%' }}
        />
      </div>
      {isLoading ? (
        <Loading />
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <>
          <StatGrid min={190}>
            <StatTile label="Tiền nạp thành công" value={formatMoney(data.totals.topupVnd)} hint={`${data.totals.orders} đơn`} />
            <StatTile label="Điểm đã bán" value={data.totals.pointsSold} hint={`thưởng thêm ${data.totals.bonusPoints}`} />
            <StatTile label="Điểm đã tiêu" value={data.totals.pointsSpent} hint="đã trừ phần hoàn" />
            <StatTile label="Doanh thu ghi nhận" value={formatMoney(data.totals.recognizedRevenueVnd)} hint={`điểm tiêu × ${formatMoney(data.vndPerPoint)}`} />
            <StatTile
              label="Chi phí AI ước tính"
              value={formatMoney(data.totals.estimatedAiCostVnd)}
              tone={data.totals.estimatedAiCostVnd > data.totals.recognizedRevenueVnd ? 'warn' : undefined}
              hint={`${data.totals.aiCalls} lượt × ${formatMoney(data.aiCostVnd)}`}
            />
            <StatTile
              label="Doanh thu trừ chi phí AI"
              value={formatMoney(data.totals.recognizedRevenueVnd - data.totals.estimatedAiCostVnd)}
              tone={data.totals.recognizedRevenueVnd - data.totals.estimatedAiCostVnd < 0 ? 'warn' : 'accent'}
              hint="chỉ tính bốn công cụ có điểm"
            />
          </StatGrid>
          <p className="muted" style={{ fontSize: 13 }}>
            Chi phí AI chỉ là ước tính (số lượt gọi LLM thật của bốn công cụ × chi phí cấu hình mỗi lượt) và gồm cả lượt miễn phí; thống kê AI chỉ giữ 90 ngày. Doanh thu ghi nhận
            tính theo điểm đã tiêu, tiền nạp là tiền thu được lúc nạp.
          </p>

          <section className="panel gap-top">
            <div className="panel__head">
              <span className="label">Tiền nạp thành công (đồng)</span>
            </div>
            <div className="panel__body">
              <MiniBarChart data={chart} unit="đồng" />
            </div>
          </section>

          <section className="panel gap-top panel--flush-card">
            <Table
              size="small"
              rowKey="period"
              pagination={{ pageSize: 15, hideOnSinglePage: true, showSizeChanger: false }}
              dataSource={[...data.rows].reverse()}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: granularity === 'month' ? 'Tháng' : 'Ngày', dataIndex: 'period' },
                { title: 'Tiền nạp', dataIndex: 'topupVnd', align: 'right', render: (n) => <span className="num">{formatMoney(n)}</span> },
                { title: 'Điểm bán', dataIndex: 'pointsSold', align: 'right', render: (n) => <span className="num">{n}</span> },
                { title: 'Điểm tiêu', dataIndex: 'pointsSpent', align: 'right', render: (n) => <span className="num">{n}</span> },
                {
                  title: 'Theo công cụ',
                  dataIndex: 'pointsSpentByTool',
                  render: (m) =>
                    Object.keys(m).length ? (
                      Object.entries(m)
                        .map(([t, n]) => `${WALLET_TOOL_LABEL[t] || t}: ${n}`)
                        .join(' · ')
                    ) : (
                      <span className="muted">—</span>
                    ),
                },
                { title: 'Doanh thu ghi nhận', dataIndex: 'recognizedRevenueVnd', align: 'right', render: (n) => <span className="num">{formatMoney(n)}</span> },
                { title: 'Chi phí AI ước tính', dataIndex: 'estimatedAiCostVnd', align: 'right', render: (n) => <span className="num">{formatMoney(n)}</span> },
                { title: 'Admin điều chỉnh', dataIndex: 'adminAdjust', align: 'right', render: (n) => <span className="num">{n ? signed(n) : 0}</span> },
              ]}
            />
          </section>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Bộ lọc dùng chung cho đơn nạp và giao dịch
// ---------------------------------------------------------------------------------------------------------------------
function Filters({ value, onChange, kind }) {
  return (
    <div className="toolbar" style={{ marginBottom: 12 }}>
      <Input.Search
        allowClear
        placeholder="Email hoặc họ tên người dùng"
        defaultValue={value.q}
        onSearch={(q) => onChange({ q: q || undefined })}
        style={{ flex: '1 1 220px', maxWidth: 320 }}
        aria-label="Tìm theo người dùng"
      />
      <Select
        allowClear
        placeholder={kind === 'orders' ? 'Mọi trạng thái' : 'Mọi loại giao dịch'}
        value={kind === 'orders' ? value.status : value.type}
        onChange={(v) => onChange(kind === 'orders' ? { status: v } : { type: v })}
        options={toolOptions(kind === 'orders' ? WALLET_ORDER_STATUS_LABEL : WALLET_TX_LABEL)}
        style={{ minWidth: 180 }}
        aria-label={kind === 'orders' ? 'Lọc theo trạng thái' : 'Lọc theo loại'}
      />
      <RangePicker
        value={value.range}
        onChange={(range) => onChange({ range })}
        format="DD/MM/YYYY"
        placeholder={['Từ ngày', 'Đến ngày']}
        style={{ maxWidth: '100%' }}
      />
    </div>
  );
}

const userCell = (u) =>
  u ? (
    <div>
      <span className="cell-main">{u.fullName}</span>
      <span className="cell-sub">{u.email}</span>
    </div>
  ) : (
    <span className="muted">—</span>
  );

function useListState() {
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const change = (patch) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const query = { q: filters.q, status: filters.status, type: filters.type, from: day(filters.range?.[0]), to: day(filters.range?.[1]), page, limit: PAGE };
  return { filters, change, page, setPage, query };
}

function OrdersTab() {
  const { filters, change, page, setPage, query } = useListState();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-wallet', 'orders', query],
    queryFn: () => listWalletOrders(query),
    placeholderData: (prev) => prev,
  });
  return (
    <div>
      <Filters value={filters} onChange={change} kind="orders" />
      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <Table
          size="small"
          loading={isLoading}
          rowKey="id"
          dataSource={data?.items ?? []}
          locale={{ emptyText: <EmptyState description="Không có đơn nạp nào khớp bộ lọc." /> }}
          scroll={{ x: 'max-content' }}
          pagination={{ current: page, pageSize: PAGE, total: data?.meta?.total ?? 0, showSizeChanger: false, hideOnSinglePage: true, onChange: setPage }}
          columns={[
            { title: 'Thời gian', dataIndex: 'createdAt', render: formatDateTime },
            { title: 'Người dùng', dataIndex: 'user', render: userCell },
            { title: 'Gói', key: 'pkg', render: (_, o) => `${o.points}${o.bonusPoints ? ` + ${o.bonusPoints}` : ''} điểm` },
            { title: 'Số tiền', dataIndex: 'amountVnd', align: 'right', render: (n) => <span className="num">{formatMoney(n)}</span> },
            { title: 'Cổng', dataIndex: 'provider', render: (p) => <Chip>{p}</Chip> },
            { title: 'Trạng thái', dataIndex: 'status', render: (s) => <Chip tone={WALLET_ORDER_STATUS_TONE[s]}>{WALLET_ORDER_STATUS_LABEL[s] || s}</Chip> },
            { title: 'Mã giao dịch cổng', dataIndex: 'gatewayTxnId', render: (v) => v || <span className="muted">—</span> },
          ]}
        />
      )}
    </div>
  );
}

function TransactionsTab() {
  const { filters, change, page, setPage, query } = useListState();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-wallet', 'transactions', query],
    queryFn: () => listWalletTransactions(query),
    placeholderData: (prev) => prev,
  });
  return (
    <div>
      <Filters value={filters} onChange={change} kind="transactions" />
      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <Table
          size="small"
          loading={isLoading}
          rowKey="id"
          dataSource={data?.items ?? []}
          locale={{ emptyText: <EmptyState description="Không có giao dịch nào khớp bộ lọc." /> }}
          scroll={{ x: 'max-content' }}
          pagination={{ current: page, pageSize: PAGE, total: data?.meta?.total ?? 0, showSizeChanger: false, hideOnSinglePage: true, onChange: setPage }}
          columns={[
            { title: 'Thời gian', dataIndex: 'createdAt', render: formatDateTime },
            { title: 'Người dùng', dataIndex: 'user', render: userCell },
            { title: 'Loại', dataIndex: 'type', render: (t) => WALLET_TX_LABEL[t] || t },
            {
              title: 'Nội dung',
              key: 'note',
              render: (_, t) => (
                <div>
                  {t.tool ? WALLET_TOOL_LABEL[t.tool] || t.tool : t.reason || (t.type === 'topup' ? 'Nạp qua cổng thanh toán' : '—')}
                  {t.actor && <span className="cell-sub">Admin: {t.actor.fullName}</span>}
                  {t.tool && t.reason && <span className="cell-sub">{t.reason}</span>}
                </div>
              ),
            },
            { title: 'Điểm', dataIndex: 'points', align: 'right', render: (n) => <strong className={`num wallet-points wallet-points--${n > 0 ? 'in' : 'out'}`}>{signed(n)}</strong> },
            { title: 'Số dư sau', dataIndex: 'balanceAfter', align: 'right', render: (n) => <span className="num">{n}</span> },
          ]}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Điều chỉnh điểm
// ---------------------------------------------------------------------------------------------------------------------
function AdjustTab() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState(null);

  const users = useQuery({
    queryKey: ['admin-wallet', 'user-search', search],
    queryFn: () => listUsers({ role: 'candidate', q: search || undefined, limit: 10 }),
    placeholderData: (prev) => prev,
  });
  const wallet = useQuery({ queryKey: ['admin-wallet', 'user', userId], queryFn: () => getUserWallet(userId), enabled: !!userId });

  const adjust = useMutation({
    mutationFn: adjustWallet,
    onSuccess: (tx) => {
      message.success(`Đã ${tx.points > 0 ? 'cộng' : 'trừ'} ${Math.abs(tx.points)} điểm, số dư mới ${tx.balanceAfter}`);
      form.resetFields(['points', 'reason']);
      queryClient.invalidateQueries({ queryKey: ['admin-wallet'] });
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không điều chỉnh được điểm')),
  });

  const points = Form.useWatch('points', form);
  const reason = Form.useWatch('reason', form);
  const ready = userId && Number.isInteger(points) && points !== 0 && (reason || '').trim().length >= 3;

  return (
    <div className="wallet-adjust">
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="Mọi điều chỉnh đều ghi vào sổ cái kèm tên bạn và lý do, và người dùng nhận thông báo. Không sửa hay xóa được sau khi ghi."
      />
      <Form form={form} layout="vertical" requiredMark={false} onFinish={(v) => adjust.mutate({ userId, points: v.points, reason: v.reason.trim() })}>
        <Form.Item label="Người dùng (ứng viên)" required>
          <Select
            showSearch
            filterOption={false}
            onSearch={setSearch}
            value={userId}
            onChange={setUserId}
            placeholder="Gõ email hoặc họ tên để tìm"
            loading={users.isFetching}
            notFoundContent={users.isFetching ? 'Đang tìm...' : 'Không thấy ứng viên nào'}
            options={(users.data?.items ?? []).filter((u) => !u.deleted).map((u) => ({ value: u.id, label: `${u.fullName} (${u.email})` }))}
            aria-label="Chọn người dùng"
          />
        </Form.Item>
        {userId && wallet.data && (
          <p className="wallet-adjust__balance">
            Số dư hiện tại của <strong>{wallet.data.user.fullName}</strong>: <strong className="num">{wallet.data.balance} điểm</strong>
          </p>
        )}
        <Form.Item
          label="Số điểm (dương để cộng, âm để trừ)"
          name="points"
          rules={[
            { required: true, message: 'Hãy nhập số điểm' },
            { type: 'integer', message: 'Số điểm phải là số nguyên' },
            { validator: (_, v) => (v === 0 ? Promise.reject(new Error('Số điểm phải khác 0')) : Promise.resolve()) },
          ]}
        >
          <InputNumber precision={0} min={-100000} max={100000} style={{ width: '100%' }} inputMode="numeric" />
        </Form.Item>
        <Form.Item label="Lý do (bắt buộc)" name="reason" rules={[{ required: true, whitespace: true, message: 'Bắt buộc nhập lý do' }, { min: 3, message: 'Lý do tối thiểu 3 ký tự' }]}>
          <Input.TextArea rows={3} maxLength={300} showCount placeholder="Ví dụ: Bù điểm do lỗi hệ thống ngày 20/10" />
        </Form.Item>
        <Popconfirm
          title={`${points > 0 ? 'Cộng' : 'Trừ'} ${Math.abs(points || 0)} điểm?`}
          description="Thao tác được ghi vào sổ cái và không hoàn tác được."
          okText="Xác nhận"
          cancelText="Hủy"
          disabled={!ready}
          onConfirm={() => form.submit()}
        >
          <Button type="primary" disabled={!ready} loading={adjust.isPending}>
            Điều chỉnh điểm
          </Button>
        </Popconfirm>
      </Form>
    </div>
  );
}

export default function AdminWalletPage() {
  usePageMeta('Ví và doanh thu');
  return (
    <div>
      <PageHeader title="Ví và doanh thu" subtitle="Đơn nạp, giao dịch điểm, điều chỉnh điểm và báo cáo doanh thu so với chi phí AI (giờ Việt Nam)." />
      <Tabs
        destroyInactiveTabPane
        items={[
          { key: 'report', label: 'Báo cáo', children: <ReportTab /> },
          { key: 'orders', label: 'Đơn nạp', children: <OrdersTab /> },
          { key: 'transactions', label: 'Giao dịch', children: <TransactionsTab /> },
          { key: 'adjust', label: 'Điều chỉnh điểm', children: <AdjustTab /> },
        ]}
      />
    </div>
  );
}
