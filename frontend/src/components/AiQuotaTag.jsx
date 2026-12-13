import { Link } from 'react-router-dom';
import { AI_USAGE_KEY, useAiUsage } from '../hooks/useCharge';
import Chip, { ChipList } from './Chip';

export { AI_USAGE_KEY };

// Lượt AI miễn phí còn lại hôm nay và số dư điểm (CONTRACT 8.13, 7.10). Tải lỗi thì không hiện gì để không che chức năng chính.
export default function AiQuotaTag() {
  const { data } = useAiUsage();
  if (!data) return null;
  // v1.23: AI bị admin tắt hoặc ngân sách ngày đã hết: mọi kết quả là bản mẫu (và điểm được hoàn)
  if (data.system && (!data.system.enabled || data.system.budgetExhausted)) {
    return (
      <Chip tone="warn" title="Kết quả hiện là bản mẫu, không gọi AI và không tính điểm">
        {data.system.enabled ? 'AI đã hết ngân sách hôm nay, đang dùng bản mẫu' : 'AI đang tạm tắt, đang dùng bản mẫu'}
      </Chip>
    );
  }
  const tone = data.remaining === 0 ? 'warn' : data.remaining <= 2 ? 'warn' : 'plain';
  const reset = new Date(data.resetAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return (
    <ChipList>
      <Chip tone={tone} title={`Lượt miễn phí được cấp lại lúc ${reset} (00:00 giờ Việt Nam)`}>
        {data.remaining === 0 ? 'Đã hết lượt miễn phí hôm nay' : `Còn ${data.remaining}/${data.limit} lượt miễn phí hôm nay`}
      </Chip>
      <Link to="/candidate/wallet" title="Xem ví điểm và nạp thêm">
        <Chip tone={data.balance > 0 ? 'accent' : 'plain'}>Ví: {data.balance ?? 0} điểm</Chip>
      </Link>
    </ChipList>
  );
}
