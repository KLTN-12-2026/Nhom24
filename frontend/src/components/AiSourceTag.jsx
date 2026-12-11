import { AI_FAILURE_REASON_TEXT } from '../constants';
import Chip from './Chip';

const NOTE_REASON = {
  ...AI_FAILURE_REASON_TEXT,
  sample: 'dữ liệu mẫu để xem thử',
  blocked: 'câu trả lời không hợp lệ',
};

// Nhãn nguồn nội dung của công cụ AI (CONTRACT 7.8): "Do AI viết" hoặc "Bản mẫu (...)" kèm lý do
export default function AiSourceTag({ aiGenerated, reason }) {
  if (aiGenerated) return <Chip tone="accent">Do AI viết</Chip>;
  if (reason === 'sample' || reason === 'blocked') return <Chip tone="warn">Bản mẫu ({NOTE_REASON[reason]})</Chip>;
  return (
    <Chip tone="warn">
      Bản mẫu (AI tạm thời không dùng được){NOTE_REASON[reason] ? `: ${NOTE_REASON[reason]}` : ''}
    </Chip>
  );
}
