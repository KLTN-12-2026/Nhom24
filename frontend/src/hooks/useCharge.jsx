import { useQuery } from '@tanstack/react-query';
import { App } from 'antd';
import { useNavigate } from 'react-router-dom';
import { getAiUsage } from '../api/aiTools';

export const AI_USAGE_KEY = ['ai', 'usage'];

/** Lượt miễn phí còn lại, số dư điểm và giá điểm từng công cụ (CONTRACT 8.13, 7.10). Tải lỗi thì trả undefined để không che chức năng chính. */
export const useAiUsage = ({ enabled = true } = {}) => useQuery({ queryKey: AI_USAGE_KEY, queryFn: getAiUsage, retry: false, staleTime: 15000, enabled });

/** Giá của một lượt dùng công cụ: miễn phí (còn lượt) hay trừ điểm, và ví có đủ không */
export function useChargeInfo(tool) {
  const { data } = useAiUsage();
  if (!data) return { loaded: false };
  const price = data.prices?.[tool] ?? 0;
  const free = data.remaining > 0;
  const balance = data.balance ?? 0;
  const charge = !free && price > 0;
  return { loaded: true, free, charge, price, balance, remaining: data.remaining, enough: !charge || balance >= price };
}

/**
 * Hộp xác nhận trước khi một lượt dùng AI sẽ trừ điểm; hết điểm thì dẫn tới trang nạp. Còn lượt miễn phí thì chạy ngay.
 * Dùng: const confirmCharge = useConfirmCharge('cv_review'); onClick={() => confirmCharge(() => mutate())}
 */
export function useConfirmCharge(tool) {
  const { modal } = App.useApp();
  const navigate = useNavigate();
  const info = useChargeInfo(tool);

  return (action) => {
    if (!info.loaded || !info.charge) return action();
    if (!info.enough) {
      modal.confirm({
        title: 'Không đủ điểm',
        content: `Bạn đã hết lượt miễn phí hôm nay. Lượt này cần ${info.price} điểm nhưng ví của bạn còn ${info.balance} điểm.`,
        okText: 'Nạp điểm',
        cancelText: 'Để sau',
        onOk: () => navigate('/candidate/wallet'),
      });
      return undefined;
    }
    modal.confirm({
      title: `Dùng ${info.price} điểm cho lượt này?`,
      content: (
        <div>
          <p style={{ marginTop: 0 }}>
            Bạn đã hết lượt miễn phí hôm nay. Ví của bạn có {info.balance} điểm, sau lượt này còn {info.balance - info.price} điểm.
          </p>
          <p style={{ marginBottom: 0 }}>
            Nếu đã có kết quả lưu cho cùng hồ sơ và tin thì hệ thống dùng lại mà không tính điểm. Nếu AI gặp lỗi hoặc chỉ trả bản mẫu, điểm được hoàn lại đủ.
          </p>
        </div>
      ),
      okText: `Dùng ${info.price} điểm`,
      cancelText: 'Hủy',
      onOk: () => action(),
    });
    return undefined;
  };
}
