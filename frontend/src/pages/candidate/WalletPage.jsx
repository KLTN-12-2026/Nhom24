import { Alert, App, Button, Select, Table } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getErrorMessage } from '../../api/axios';
import { cancelOrder, createOrder, getPricing, getWallet, listOrders, listTransactions, resumeOrder } from '../../api/wallet';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { formatDateTime, formatMoney } from '../../components/jobFormat';
import {
  WALLET_ORDER_STATUS_LABEL,
  WALLET_ORDER_STATUS_TONE,
  WALLET_SANDBOX_NOTICE,
  WALLET_TOOL_LABEL,
  WALLET_TX_LABEL,
} from '../../constants';
import { AI_USAGE_KEY } from '../../hooks/useCharge';
import usePageMeta from '../../hooks/usePageMeta';
import BankPayModal from './BankPayModal';

const TX_PAGE = 10;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

// Cảnh báo cố định ở nơi nạp tiền: mock và VNPAY sandbox đều không thu tiền thật
export function SandboxNotice({ pricing, style }) {
  if (pricing && pricing.sandbox === false) return null;
  return (
    <Alert
      type="warning"
      showIcon
      style={style}
      message={pricing?.sandboxNotice || WALLET_SANDBOX_NOTICE}
      description={
        pricing?.provider === 'bank'
          ? 'Chế độ giả lập nạp bằng chuyển khoản. Không cần chuyển tiền thật.'
          : pricing?.provider === 'vnpay'
          ? 'Bạn sẽ được chuyển sang trang thanh toán thử nghiệm (sandbox) của VNPAY. Hãy dùng thẻ thử do VNPAY cung cấp, không nhập thẻ thật.'
          : 'Đây là cổng thanh toán giả lập để dùng thử. Không có khoản tiền nào bị trừ.'
      }
    />
  );
}

function Packages({ pricing, onShowQr }) {
  const { modal, message } = App.useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(null);

  const create = useMutation({
    mutationFn: createOrder,
    onSuccess: ({ order, payUrl }) => {
      queryClient.invalidateQueries({ queryKey: ['wallet', 'orders'] });
      // Chuyển khoản hiện QR tại chỗ; cổng giả lập ở trong ứng dụng; VNPAY thì chuyển sang trang thanh toán của họ
      if (order.provider === 'bank') onShowQr(order.id);
      else if (order.provider === 'mock') navigate(`/candidate/wallet/mock-pay?order=${order.id}`);
      else window.location.assign(payUrl);
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không tạo được đơn nạp, vui lòng thử lại')),
    onSettled: () => setBusy(null),
  });

  const confirm = (pkg) =>
    modal.confirm({
      title: `Nạp ${pkg.points} điểm?`,
      content: (
        <div>
          <p style={{ marginTop: 0 }}>
            Số tiền {formatMoney(pkg.amountVnd)}
            {pkg.bonusPoints > 0 ? `, nhận ${pkg.points} điểm và thưởng thêm ${pkg.bonusPoints} điểm (tổng ${pkg.totalPoints} điểm).` : `, nhận ${pkg.points} điểm.`}
          </p>
          <p style={{ marginBottom: 0 }}>
            {pricing.sandboxNotice && <strong>{pricing.sandboxNotice}. </strong>}Điểm không hết hạn, không quy đổi ra tiền và không chuyển nhượng.
          </p>
        </div>
      ),
      okText: 'Tạo đơn nạp',
      cancelText: 'Hủy',
      onOk: () => {
        setBusy(pkg.id);
        create.mutate(pkg.id);
      },
    });

  return (
    <div className="wallet-packages" role="list" aria-label="Các gói nạp điểm">
      {pricing.packages.map((pkg) => (
        <div className="wallet-package" role="listitem" key={pkg.id}>
          <span className="wallet-package__points num">{pkg.points} điểm</span>
          {pkg.bonusPoints > 0 ? <Chip tone="accent">Thưởng {pkg.bonusPoints} điểm</Chip> : <span className="wallet-package__nobonus muted">Không thưởng</span>}
          <span className="wallet-package__price">{formatMoney(pkg.amountVnd)}</span>
          <Button type="primary" block loading={busy === pkg.id} disabled={create.isPending && busy !== pkg.id} onClick={() => confirm(pkg)}>
            Nạp gói này
          </Button>
        </div>
      ))}
    </div>
  );
}

function OrdersTable({ onShowQr }) {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState(null);

  const resume = useMutation({
    mutationFn: resumeOrder,
    onSuccess: ({ order, payUrl }) => {
      if (order.provider === 'bank') onShowQr(order.id);
      else if (order.provider === 'mock') navigate(`/candidate/wallet/mock-pay?order=${order.id}`);
      else window.location.assign(payUrl);
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không mở lại được trang thanh toán, vui lòng thử lại'));
      queryClient.invalidateQueries({ queryKey: ['wallet', 'orders'] });
    },
    onSettled: () => setBusyId(null),
  });
  const cancel = useMutation({
    mutationFn: cancelOrder,
    onSuccess: () => {
      message.success('Đã hủy đơn nạp');
      queryClient.invalidateQueries({ queryKey: ['wallet', 'orders'] });
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không hủy được đơn, vui lòng thử lại'));
      queryClient.invalidateQueries({ queryKey: ['wallet', 'orders'] });
    },
    onSettled: () => setBusyId(null),
  });
  const confirmCancel = (o) =>
    modal.confirm({
      title: 'Hủy đơn nạp này?',
      content:
        o.provider === 'bank'
          ? 'Nếu bạn đã chuyển khoản, đừng hủy: tiền chuyển cho đơn đã hủy không tự cộng điểm.'
          : 'Nếu bạn đã thanh toán ở cổng thanh toán, điểm vẫn được cộng khi cổng xác nhận.',
      okText: 'Hủy đơn',
      cancelText: 'Giữ đơn',
      onOk: () => {
        setBusyId(o.id);
        return cancel.mutateAsync(o.id).catch(() => {});
      },
    });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['wallet', 'orders'],
    queryFn: () => listOrders({ limit: 5 }),
  });
  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;
  if (!data.items.length) return <EmptyState description="Bạn chưa có đơn nạp nào." />;
  return (
    <Table
      size="small"
      pagination={false}
      rowKey="id"
      dataSource={data.items}
      scroll={{ x: 'max-content' }}
      columns={[
        { title: 'Thời gian', dataIndex: 'createdAt', render: formatDateTime },
        { title: 'Gói', key: 'pkg', render: (_, o) => `${o.points}${o.bonusPoints ? ` + ${o.bonusPoints}` : ''} điểm` },
        { title: 'Số tiền', dataIndex: 'amountVnd', align: 'right', render: (v) => <span className="num">{formatMoney(v)}</span> },
        { title: 'Trạng thái', dataIndex: 'status', render: (s) => <Chip tone={WALLET_ORDER_STATUS_TONE[s]}>{WALLET_ORDER_STATUS_LABEL[s] || s}</Chip> },
        {
          title: '',
          key: 'pay',
          render: (_, o) =>
            o.status === 'pending' ? (
              <span style={{ display: 'inline-flex', gap: 8 }}>
                <Button
                  size="small"
                  type="primary"
                  loading={busyId === o.id && resume.isPending}
                  onClick={() => {
                    setBusyId(o.id);
                    resume.mutate(o.id);
                  }}
                >
                  Tiếp tục thanh toán
                </Button>
                <Button size="small" onClick={() => confirmCancel(o)}>
                  Hủy đơn
                </Button>
              </span>
            ) : null,
        },
      ]}
    />
  );
}

function Transactions() {
  const [page, setPage] = useState(1);
  const [type, setType] = useState();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['wallet', 'transactions', { page, type }],
    queryFn: () => listTransactions({ page, limit: TX_PAGE, type }),
    placeholderData: (prev) => prev,
  });

  return (
    <div>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <Select
          allowClear
          placeholder="Tất cả loại giao dịch"
          value={type}
          onChange={(v) => {
            setType(v);
            setPage(1);
          }}
          options={Object.entries(WALLET_TX_LABEL).map(([value, label]) => ({ value, label }))}
          style={{ minWidth: 220 }}
          aria-label="Lọc theo loại giao dịch"
        />
      </div>
      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <Table
          size="small"
          loading={isLoading}
          rowKey="id"
          dataSource={data?.items ?? []}
          locale={{ emptyText: <EmptyState description="Chưa có giao dịch nào." /> }}
          scroll={{ x: 'max-content' }}
          pagination={{
            current: page,
            pageSize: TX_PAGE,
            total: data?.meta?.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: setPage,
          }}
          columns={[
            { title: 'Thời gian', dataIndex: 'createdAt', render: formatDateTime },
            { title: 'Loại', dataIndex: 'type', render: (t) => WALLET_TX_LABEL[t] || t },
            {
              title: 'Nội dung',
              key: 'note',
              render: (_, t) => (t.tool ? WALLET_TOOL_LABEL[t.tool] || t.tool : t.reason === 'account_deleted' ? 'Xóa tài khoản' : t.reason || (t.type === 'topup' ? 'Nạp qua cổng thanh toán' : '—')),
            },
            {
              title: 'Điểm',
              dataIndex: 'points',
              align: 'right',
              render: (n) => <strong className={`num wallet-points wallet-points--${n > 0 ? 'in' : 'out'}`}>{signed(n)}</strong>,
            },
            { title: 'Số dư sau', dataIndex: 'balanceAfter', align: 'right', render: (n) => <span className="num">{n}</span> },
          ]}
        />
      )}
    </div>
  );
}

export default function WalletPage() {
  usePageMeta('Ví điểm');
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const qrOrderId = searchParams.get('order'); // đơn chuyển khoản đang mở QR
  const showQr = (id) => setSearchParams(id ? { order: id } : {}, { replace: true });
  const pricing = useQuery({ queryKey: ['wallet', 'pricing'], queryFn: getPricing, staleTime: 5 * 60 * 1000 });
  const wallet = useQuery({ queryKey: ['wallet', 'balance'], queryFn: getWallet, staleTime: 0 });

  if (pricing.isLoading || wallet.isLoading) return <Loading />;
  if (pricing.isError) return <ErrorState error={pricing.error} onRetry={pricing.refetch} />;
  if (wallet.isError) return <ErrorState error={wallet.error} onRetry={wallet.refetch} />;
  const p = pricing.data;
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['wallet'] });
    queryClient.invalidateQueries({ queryKey: AI_USAGE_KEY });
  };

  return (
    <div>
      <PageHeader
        title="Ví điểm"
        subtitle="Nạp điểm để dùng công cụ AI khi đã hết lượt miễn phí trong ngày."
        extra={
          <Button onClick={refresh} aria-label="Tải lại số dư và lịch sử">
            Tải lại
          </Button>
        }
      />
      <SandboxNotice pricing={p} style={{ marginBottom: 16 }} />
      <BankPayModal orderId={qrOrderId} onClose={() => showQr(null)} />

      <div className="grid-2">
        <section className="panel" aria-labelledby="wallet-balance-title">
          <div className="panel__head">
            <span className="label" id="wallet-balance-title">
              Số dư hiện tại
            </span>
          </div>
          <div className="panel__body">
            <div className="wallet-balance-big">
              <strong className="num" aria-live="polite">
                {wallet.data.balance}
              </strong>
              <span>điểm</span>
            </div>
            <p className="muted" style={{ marginBottom: 0 }}>
              1 điểm = {formatMoney(p.vndPerPoint)}. Mỗi ngày có {p.freePerDay} lượt AI miễn phí; hết lượt thì mới trừ điểm.
            </p>
          </div>
        </section>

        <section className="panel" aria-labelledby="wallet-prices-title">
          <div className="panel__head">
            <span className="label" id="wallet-prices-title">
              Giá mỗi lượt khi hết lượt miễn phí
            </span>
          </div>
          <div className="panel__body">
            <ul className="wallet-prices">
              {Object.entries(p.prices).map(([tool, price]) => (
                <li key={tool}>
                  <span>{WALLET_TOOL_LABEL[tool] || tool}</span>
                  <strong className="num">{price} điểm</strong>
                </li>
              ))}
            </ul>
            <p className="form-note" style={{ marginBottom: 0 }}>
              Kết quả đã lưu được dùng lại miễn phí. AI lỗi, hết ngân sách hoặc chỉ trả bản mẫu thì điểm được hoàn lại đủ.
            </p>
          </div>
        </section>
      </div>

      <section className="panel gap-top" aria-labelledby="wallet-pkg-title">
        <div className="panel__head">
          <span className="label" id="wallet-pkg-title">
            Nạp điểm
          </span>
        </div>
        <div className="panel__body">
          <Packages pricing={p} onShowQr={showQr} />
          <ul className="wallet-policy bullet-list">
            <li>Điểm không hết hạn, không quy đổi ra tiền, không chuyển nhượng và không hoàn tiền.</li>
            <li>
              Điểm chỉ được cộng khi cổng thanh toán xác nhận thành công với máy chủ. Trang kết quả chỉ hiển thị trạng thái. Xem thêm{' '}
              <Link to="/terms">Điều khoản sử dụng</Link>.
            </li>
            <li>Đơn chờ thanh toán tự hết hạn sau ít phút; bạn có thể tạo đơn mới.</li>
          </ul>
        </div>
      </section>

      <section className="panel gap-top" aria-labelledby="wallet-orders-title">
        <div className="panel__head">
          <span className="label" id="wallet-orders-title">
            Đơn nạp gần đây
          </span>
        </div>
        <div className="panel__body">
          <OrdersTable onShowQr={showQr} />
        </div>
      </section>

      <section className="panel gap-top" aria-labelledby="wallet-tx-title">
        <div className="panel__head">
          <span className="label" id="wallet-tx-title">
            Lịch sử giao dịch
          </span>
        </div>
        <div className="panel__body">
          <Transactions />
        </div>
      </section>
    </div>
  );
}
