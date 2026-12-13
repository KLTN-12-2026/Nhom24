import { Alert, App, Button, Modal, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import api, { getErrorMessage, unwrap } from '../../api/axios';
import { getOrder } from '../../api/wallet';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import { formatMoney } from '../../components/jobFormat';
import { AI_USAGE_KEY } from '../../hooks/useCharge';

const POLL_MS = 4000;
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const DONE = {
  success: { type: 'success', message: 'Đã nhận được tiền, điểm đã vào ví của bạn.' },
  expired: {
    type: 'warning',
    message: 'Đơn nạp đã hết hạn.',
    description: 'Hãy tạo đơn mới. Nếu bạn đã chuyển tiền cho đơn này, điểm không tự cộng: hãy liên hệ hỗ trợ qua trang Liên hệ.',
  },
  cancelled: { type: 'info', message: 'Đơn nạp đã được hủy.' },
  failed: { type: 'error', message: 'Đơn nạp không thành công.' },
};

/** QR chuyển khoản cho một đơn: đếm ngược hạn và tự hỏi lại trạng thái. Điểm do máy chủ cộng khi ngân hàng báo có tiền. */
export default function BankPayModal({ orderId, onClose }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => Date.now());

  const order = useQuery({
    queryKey: ['wallet', 'order', orderId],
    queryFn: () => getOrder(orderId),
    enabled: Boolean(orderId),
    retry: false,
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? POLL_MS : false),
  });
  const o = order.data;
  const status = o?.status;

  useEffect(() => {
    if (!orderId) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [orderId]);

  useEffect(() => {
    if (status && status !== 'pending') {
      queryClient.invalidateQueries({ queryKey: ['wallet'] });
      queryClient.invalidateQueries({ queryKey: AI_USAGE_KEY });
    }
  }, [status, queryClient]);

  const simulate = useMutation({
    mutationFn: () => api.post(`/wallet/bank/simulate/${orderId}`).then(unwrap),
    onSuccess: () => order.refetch(),
    onError: (err) => message.error(getErrorMessage(err, 'Không giả lập được, vui lòng thử lại')),
  });

  const left = o ? Math.max(0, Math.floor((new Date(o.expiresAt).getTime() - now) / 1000)) : 0;
  const payment = o?.payment;

  let body = null;
  if (order.isLoading) body = <Loading />;
  else if (order.isError) body = <ErrorState error={order.error} onRetry={order.refetch} />;
  else if (o && status !== 'pending') body = <Alert showIcon {...DONE[status]} />;
  else if (o && !payment) body = <Alert type="info" showIcon message="Đơn này không thanh toán bằng chuyển khoản." />;
  else if (o) {
    body = (
      <>
        {payment.simulate && (
          <Alert type="warning" showIcon message="Chế độ giả lập: không chuyển tiền thật." style={{ marginBottom: 12 }} />
        )}
        {payment.qrImageUrl && (
          <img
            src={payment.qrImageUrl}
            alt={`Mã QR chuyển ${formatMoney(payment.amountVnd)} với nội dung ${payment.content}`}
            style={{ display: 'block', width: '100%', maxWidth: 280, margin: '0 auto 12px' }}
          />
        )}
        <dl className="wallet-result__facts">
          <div>
            <dt>Ngân hàng</dt>
            <dd>{payment.bankCode}</dd>
          </div>
          <div>
            <dt>Số tài khoản</dt>
            <dd>
              <Typography.Text copyable>{payment.accountNumber}</Typography.Text>
            </dd>
          </div>
          <div>
            <dt>Chủ tài khoản</dt>
            <dd>{payment.accountName}</dd>
          </div>
          <div>
            <dt>Số tiền</dt>
            <dd className="num">{formatMoney(payment.amountVnd)}</dd>
          </div>
          <div>
            <dt>Nội dung chuyển khoản</dt>
            <dd>
              <Typography.Text strong copyable>
                {payment.content}
              </Typography.Text>
            </dd>
          </div>
        </dl>
        <p className="form-note">Giữ đúng nội dung và chuyển đủ số tiền trong một lần. Điểm được cộng khi ngân hàng báo đã nhận tiền.</p>
        <p role="status">
          {left > 0 ? `Còn ${clock(left)} để chuyển khoản. Đang chờ ngân hàng xác nhận...` : 'Đã quá hạn, đang kiểm tra lại đơn...'}
        </p>
        {payment.simulate && (
          <Button block loading={simulate.isPending} onClick={() => simulate.mutate()}>
            Giả lập: ngân hàng báo đã nhận tiền
          </Button>
        )}
      </>
    );
  }

  return (
    <Modal title="Nạp điểm bằng chuyển khoản" open={Boolean(orderId)} onCancel={onClose} footer={<Button onClick={onClose}>Đóng</Button>}>
      {body}
    </Modal>
  );
}
