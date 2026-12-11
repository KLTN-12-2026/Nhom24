import { Alert, App, Button, Input, Modal, Select } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createCoverLetter } from '../api/aiTools';
import { AI_LENGTHS, AI_TONES } from '../constants';
import AiErrorAlert from './AiErrorAlert';
import AiQuotaTag, { AI_USAGE_KEY } from './AiQuotaTag';
import { AiAction } from './AiPriceTag';
import { useConfirmCharge } from '../hooks/useCharge';
import AiSourceTag from './AiSourceTag';
import Chip, { ChipList } from './Chip';

const MAX_LETTER = 5000; // khớp giới hạn coverLetter của đơn ứng tuyển

// Viết thư xin việc bằng AI (CONTRACT 7.8): chọn giọng văn và độ dài, sửa tại chỗ, chèn vào đơn ứng tuyển
export default function CoverLetterDialog({ job, open, onClose, onInsert, insertLabel = 'Chèn vào đơn ứng tuyển' }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [tone, setTone] = useState('formal');
  const [length, setLength] = useState('medium');
  const [text, setText] = useState('');
  const [letter, setLetter] = useState(null);
  const confirmCharge = useConfirmCharge('cover_letter');

  const mutation = useMutation({
    mutationFn: (refresh) => createCoverLetter({ jobId: job.id, tone, length, ...(refresh && { refresh: true }) }),
    onSuccess: (data) => {
      setLetter(data);
      setText(data.text);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: AI_USAGE_KEY }),
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      message.success('Đã sao chép thư');
    } catch {
      message.error('Không sao chép được, hãy chọn và copy thủ công');
    }
  };
  const insert = () => {
    onInsert(text.trim().slice(0, MAX_LETTER));
    onClose();
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="Viết thư xin việc bằng AI"
      width={680}
      destroyOnHidden
      footer={
        letter
          ? [
              <Button key="copy" onClick={copy}>
                Sao chép
              </Button>,
              onInsert && (
                <Button key="insert" type="primary" onClick={insert} disabled={!text.trim()}>
                  {insertLabel}
                </Button>
              ),
            ].filter(Boolean)
          : null
      }
    >
      <p className="form-note" style={{ marginTop: 0 }}>
        Thư được viết từ hồ sơ của bạn và tin <strong>{job.title}</strong>. AI không được thêm số liệu hay kinh nghiệm không có trong hồ sơ; hãy đọc
        và chỉnh lại trước khi gửi.
      </p>
      <div className="ai-controls">
        <label>
          <span className="label">Giọng văn</span>
          <Select value={tone} onChange={setTone} options={AI_TONES} style={{ width: '100%' }} />
        </label>
        <label>
          <span className="label">Độ dài</span>
          <Select value={length} onChange={setLength} options={AI_LENGTHS} style={{ width: '100%' }} />
        </label>
        <AiAction tool="cover_letter">
          <Button type="primary" onClick={() => confirmCharge(() => mutation.mutate(false))} loading={mutation.isPending}>
            {letter ? 'Viết lại theo tùy chọn' : 'Viết thư'}
          </Button>
        </AiAction>
      </div>
      <div style={{ margin: '10px 0' }}>
        <AiQuotaTag />
      </div>

      <AiErrorAlert error={mutation.isError ? mutation.error : null} style={{ marginBottom: 12 }} />
      {mutation.isPending && <p className="muted">AI đang viết thư, có thể mất vài chục giây.</p>}

      {letter && (
        <>
          <ChipList>
            <AiSourceTag aiGenerated={letter.aiGenerated} reason={letter.aiFailureReason} />
            {letter.cached && <Chip>Dùng lại bản đã lưu, không tốn lượt hay điểm</Chip>}
            {letter.billing?.points > 0 && <Chip>Đã dùng {letter.billing.points} điểm</Chip>}
            <Chip>{letter.wordCount} từ</Chip>
          </ChipList>
          {letter.notes?.map((n) => (
            <Alert key={n} type={letter.aiGenerated ? 'info' : 'warning'} message={n} style={{ marginTop: 10 }} />
          ))}
          <Input.TextArea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={12}
            maxLength={MAX_LETTER}
            showCount
            aria-label="Nội dung thư xin việc"
            style={{ marginTop: 10 }}
          />
          <div style={{ marginTop: 8 }}>
            <AiAction tool="cover_letter">
              <Button size="small" onClick={() => confirmCharge(() => mutation.mutate(true))} loading={mutation.isPending}>
                Tạo bản khác
              </Button>
            </AiAction>
          </div>
        </>
      )}
    </Modal>
  );
}
