import { Alert, App, Button } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getErrorMessage } from '../../api/axios';
import { getOrder, mockPay } from '../../api/wallet';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { formatDateTime, formatMoney } from '../../components/jobFormat';
import { WALLET_ORDER_STATUS_LABEL, WALLET_SANDBOX_NOTICE } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

// Trang giả lập cổng thanh toán (chỉ khi máy chủ chạy PAYMENT_PROVIDER=mock). Hai nút gọi POST /wallet/mock/pay, máy chủ dựng
// callback đã ký rồi xử lý đúng như cổng thật; trang này sau đó chuyển sang trang kết quả.
export default function MockPayPage() {
  usePageMeta('Thanh toán thử nghiệm');
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const orderId = searchParams.get('order') || '';

  const order = useQuery({ queryKey: ['wallet', 'order', orderId], queryFn: () => getOrder(orderId), enabled: !!orderId, retry: false });
  const pay = useMutation({
    mutationFn: (outcome) => mockPay({ orderId, outcome }),
    onSuccess: ({ returnQuery }) => navigate(`/candidate/wallet/result?${new URLSearchParams(returnQuery).toString()}`, { replace: true }),
    onError: (err) => message.error(getErrorMessage(err, 'Không xử lý được thanh toán thử nghiệm')),
  });

  if (!orderId) return <ErrorState title="Thiếu mã đơn" message="Hãy tạo đơn nạp từ trang Ví điểm.">
      <Link to="/candidate/wallet"><Button type="primary">Về ví điểm</Button></Link>
    </ErrorState>;
  if (order.isLoading) return <Loading />;
  if (order.isError) return <ErrorState error={order.error} onRetry={order.refetch} />;
  const o = order.data;
  const open = o.status === 'pending' && o.provider === 'mock';

  return (
    <div>
      <PageHeader title="Thanh toán thử nghiệm" subtitle="Cổng thanh toán giả lập, dùng để thử luồng nạp điểm." />
      <Alert type="warning" showIcon message={WALLET_SANDBOX_NOTICE} description="Đây là trang giả lập. Không có khoản tiền thật nào được thu." style={{ marginBottom: 16 }} />
      <section className="panel wallet-mockpay">
        <div className="panel__body">
          <dl className="wallet-result__facts">
            <div>
              <dt>Số tiền</dt>
              <dd className="num">{formatMoney(o.amountVnd)}</dd>
            </div>
            <div>
              <dt>Điểm sẽ nhận</dt>
              <dd className="num">
                {o.points}
                {o.bonusPoints ? ` + ${o.bonusPoints} thưởng` : ''}
              </dd>
            </div>
            <div>
              <dt>Trạng thái</dt>
              <dd>{WALLET_ORDER_STATUS_LABEL[o.status]}</dd>
            </div>
            <div>
              <dt>Hết hạn lúc</dt>
              <dd>{formatDateTime(o.expiresAt)}</dd>
            </div>
          </dl>
          {open ? (
            <div className="wallet-result__actions">
              <Button type="primary" loading={pay.isPending && pay.variables === 'success'} disabled={pay.isPending} onClick={() => pay.mutate('success')}>
                Thanh toán thành công
              </Button>
              <Button danger loading={pay.isPending && pay.variables === 'failed'} disabled={pay.isPending} onClick={() => pay.mutate('failed')}>
                Thanh toán thất bại
              </Button>
            </div>
          ) : (
            <Alert type="info" showIcon message={`Đơn này đang ở trạng thái "${WALLET_ORDER_STATUS_LABEL[o.status]}" nên không thanh toán được nữa.`} />
          )}
          <p style={{ marginTop: 16, marginBottom: 0 }}>
            <Link to="/candidate/wallet">Quay lại ví điểm</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
