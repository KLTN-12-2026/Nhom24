import { App, Button, Input, Rate } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getErrorMessage } from '../api/axios';
import { reviewApplication } from '../api/hiring';

const REFRESH_KEYS = ['employer-applications', 'application'];

/**
 * Đánh giá sao (1-5) và ghi chú nội bộ của nhà tuyển dụng cho một hồ sơ (CONTRACT 8.12).
 * Sao lưu ngay khi chọn; ghi chú lưu khi bấm nút. Ứng viên không bao giờ thấy phần này.
 */
export default function RatingNote({ application }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const saved = application.employerNote || '';
  const [note, setNote] = useState(saved);
  useEffect(() => setNote(saved), [saved]);

  const mutation = useMutation({
    mutationFn: (body) => reviewApplication(application.id, body),
    onSuccess: (_, body) => {
      message.success('note' in body ? 'Đã lưu ghi chú' : 'Đã lưu đánh giá');
      REFRESH_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không lưu được đánh giá')),
  });

  const dirty = note.trim() !== saved.trim();

  return (
    <div className="rating-note">
      <div className="rating-note__stars">
        <Rate
          value={application.rating || 0}
          allowClear
          disabled={mutation.isPending}
          aria-label="Đánh giá hồ sơ từ 1 đến 5 sao"
          onChange={(value) => mutation.mutate({ rating: value || null })}
        />
        <span className="muted">{application.rating ? `${application.rating}/5 sao` : 'Chưa đánh giá'}</span>
      </div>
      <Input.TextArea
        rows={4}
        value={note}
        maxLength={2000}
        showCount
        onChange={(e) => setNote(e.target.value)}
        placeholder="Ghi chú riêng về ứng viên: điểm mạnh, câu cần hỏi thêm, nhận xét sau phỏng vấn"
        aria-label="Ghi chú nội bộ"
      />
      <div className="rating-note__foot">
        <span className="form-note">Chỉ nhà tuyển dụng thấy. Ứng viên không nhìn thấy sao và ghi chú này.</span>
        <Button
          size="small"
          type="primary"
          disabled={!dirty}
          loading={mutation.isPending && mutation.variables && 'note' in mutation.variables}
          onClick={() => mutation.mutate({ note: note.trim() })}
        >
          Lưu ghi chú
        </Button>
      </div>
    </div>
  );
}
