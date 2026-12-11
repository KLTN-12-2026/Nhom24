import { useQuery } from '@tanstack/react-query';
import { Select } from 'antd';
import { listMessageTemplates } from '../api/hiring';

/**
 * Chọn mẫu phản hồi có sẵn (đã điền tên ứng viên, vị trí, công ty). Chỉ chèn văn bản vào ô soạn,
 * nhà tuyển dụng sửa được trước khi gửi. `purposes` giới hạn loại mẫu hiện ra.
 */
export default function TemplatePicker({ applicationId, purposes, onPick, disabled, style }) {
  const { data, isLoading } = useQuery({
    queryKey: ['message-templates', applicationId],
    queryFn: () => listMessageTemplates(applicationId),
    staleTime: 5 * 60 * 1000,
  });
  const templates = (data || []).filter((t) => !purposes || purposes.includes(t.purpose));
  if (!isLoading && templates.length === 0) return null;

  return (
    <Select
      size="small"
      value={null}
      placeholder="Chèn mẫu có sẵn"
      loading={isLoading}
      disabled={disabled}
      style={{ minWidth: 190, ...style }}
      aria-label="Chèn mẫu phản hồi có sẵn"
      options={templates.map((t) => ({ value: t.id, label: t.name }))}
      onChange={(id) => {
        const template = templates.find((t) => t.id === id);
        if (template) onPick(template.body);
      }}
    />
  );
}
