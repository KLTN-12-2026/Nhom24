import { Button } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getReturnStatus } from '../../api/wallet';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { formatMoney } from '../../components/jobFormat';
import { WALLET_ORDER_STATUS_LABEL } from '../../constants';
import { AI_USAGE_KEY } from '../../hooks/useCharge';
import usePageMeta from '../../hooks/usePageMeta';

const MAX_POLLS = 8; // đơn còn chờ: tự tải lại vài lần (IPN của cổng thường đến sau vài giây)

// Kết quả thanh toán. CHỈ HIỂN THỊ: máy chủ xác minh chữ ký rồi trả trạng thái đơn; việc cộng điểm chỉ xảy ra ở callback phía máy chủ.
export default function WalletResultPage() {
  usePageMeta('Kết quả thanh toán');
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const polls = useRef(0);
  const query = Object.fromEntries(searchParams.entries());
  const hasParams = Object.keys(query).some((k) => k.startsWith('vnp_'));

  const result = useQuery({
    queryKey: ['wallet', 'return', query],
    queryFn: () => getReturnStatus(query),
    enabled: hasParams,
    retry: false,
    refetchInterval: (q) => (q.state.data?.order?.status === 'pending' && ++polls.current <= MAX_POLLS ? 3000 : false),
  });

  const status = result.data?.order?.status;
  useEffect(() => {
    if (status === 'success') {
      queryClient.invalidateQueries({ queryKey: ['wallet'] });
      queryClient.invalidateQueries({ queryKey: AI_USAGE_KEY });
    }
  }, [status, queryClient]);

  if (!hasParams) {
    return (
      <div>
        <PageHeader title="Kết quả thanh toán" />
        <ErrorState title="Không có thông tin thanh toán" message="Trang này chỉ hiển thị kết quả sau khi thanh toán. Hãy xem trạng thái đơn trong Ví điểm.">
          <Link to="/candidate/wallet">
            <Button type="primary">Về ví điểm</Button>
          </Link>
        </ErrorState>
      </div>
    );
  }
  if (result.isLoading) return <Loading />;
  if (result.isError) return <ErrorState error={result.error} onRetry={result.refetch} />;

  const { valid, order, message } = result.data;
  const tone = !valid || status === 'failed' || status === 'expired' ? 'danger' : status === 'success' ? 'ok' : 'warn';
  const title = !valid
    ? 'Không xác minh được kết quả'
    : status === 'success'
      ? 'Thanh toán thành công'
      : status === 'pending'
        ? 'Đang chờ xác nhận'
        : status === 'failed'
          ? 'Thanh toán không thành công'
          : 'Đơn nạp đã hết hạn';

  return (
    <div>
      <PageHeader title="Kết quả thanh toán" />
      <section className={`panel wallet-result wallet-result--${tone}`} aria-live="polite">
        <div className="panel__body">
          <h2 className="wallet-result__title">{title}</h2>
          <p>{message}</p>
          {valid && order && (
            <dl className="wallet-result__facts">
              <div>
                <dt>Số tiền</dt>
                <dd className="num">{formatMoney(order.amountVnd)}</dd>
              </div>
              <div>
                <dt>Điểm</dt>
                <dd className="num">
                  {order.points}
                  {order.bonusPoints ? ` + ${order.bonusPoints} thưởng` : ''}
                </dd>
              </div>
              <div>
                <dt>Trạng thái đơn</dt>
                <dd>{WALLET_ORDER_STATUS_LABEL[order.status]}</dd>
              </div>
            </dl>
          )}
          <p className="form-note">Môi trường thử nghiệm, không thu tiền thật. Trang này chỉ hiển thị kết quả; điểm chỉ được cộng khi máy chủ nhận xác nhận từ cổng thanh toán.</p>
          <div className="wallet-result__actions">
            {status === 'pending' && (
              <Button onClick={() => result.refetch()} loading={result.isFetching}>
                Tải lại trạng thái
              </Button>
            )}
            <Link to="/candidate/wallet">
              <Button type="primary">Về ví điểm</Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
