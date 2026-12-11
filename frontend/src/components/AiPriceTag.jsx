import { useChargeInfo } from '../hooks/useCharge';
import Chip from './Chip';

// Giá cạnh nút công cụ AI: "Còn 2 lượt miễn phí" hoặc "2 điểm" (CONTRACT 11). Chưa tải được thì không hiện gì.
export default function AiPriceTag({ tool, className = '' }) {
  const info = useChargeInfo(tool);
  if (!info.loaded) return null;
  if (info.free) {
    return (
      <Chip tone="accent" className={className}>
        Còn {info.remaining} lượt miễn phí
      </Chip>
    );
  }
  if (!info.charge) return <Chip className={className}>Miễn phí</Chip>;
  return info.enough ? (
    <Chip className={className} title={`Ví của bạn có ${info.balance} điểm`}>
      {info.price} điểm
    </Chip>
  ) : (
    <Chip tone="danger" className={className} title="Hết lượt miễn phí và không đủ điểm">
      {info.price} điểm · ví còn {info.balance}
    </Chip>
  );
}

// Nút công cụ AI kèm giá ngay cạnh
export function AiAction({ tool, children }) {
  return (
    <span className="ai-action">
      {children}
      <AiPriceTag tool={tool} />
    </span>
  );
}
