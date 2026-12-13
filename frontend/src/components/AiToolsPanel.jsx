import { Button } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createCvReview } from '../api/aiTools';
import AiErrorAlert from './AiErrorAlert';
import AiQuotaTag, { AI_USAGE_KEY } from './AiQuotaTag';
import { useConfirmCharge } from '../hooks/useCharge';
import { AiAction } from './AiPriceTag';
import CoverLetterDialog from './CoverLetterDialog';
import CvReviewView from './CvReviewView';

// Khối "Công cụ AI cho tin này" trên trang chi tiết việc làm (ứng viên đăng nhập, tin còn mở)
export default function AiToolsPanel({ job, onInsertLetter }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [letterOpen, setLetterOpen] = useState(false);
  const confirmReview = useConfirmCharge('cv_review');

  const review = useMutation({
    mutationFn: (refresh) => createCvReview({ jobId: job.id, ...(refresh && { refresh: true }) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: AI_USAGE_KEY }),
  });


  return (
    <section className="panel" style={{ marginTop: 16 }} aria-label="Công cụ AI cho tin này">
      <div className="panel__head ai-panel__head">
        <span className="label">Công cụ AI cho tin này</span>
        <AiQuotaTag />
      </div>
      <div className="panel__body">
        <p className="form-note" style={{ marginTop: 0 }}>
          Dùng lượt miễn phí trước, hết thì trừ điểm trong ví. Kết quả được lưu lại; hồ sơ và tin không đổi thì mở lại không tốn lượt hay điểm, và AI lỗi thì điểm được hoàn.
        </p>
        <div className="ai-panel__actions">
          <AiAction tool="cv_review">
            <Button type="primary" onClick={() => confirmReview(() => review.mutate(false))} loading={review.isPending}>
              Đánh giá CV cho tin này
            </Button>
          </AiAction>
          <AiAction tool="cover_letter">
            <Button onClick={() => setLetterOpen(true)}>Viết thư xin việc</Button>
          </AiAction>
          <AiAction tool="interview_set">
            <Button onClick={() => navigate(`/candidate/interview-practice?jobId=${job.id}`)}>Luyện phỏng vấn</Button>
          </AiAction>
        </div>

        <AiErrorAlert error={review.isError ? review.error : null} style={{ marginTop: 14 }} />
        {review.isPending && <p className="muted">AI đang đối chiếu CV với tin, có thể mất vài chục giây.</p>}
        {review.data && (
          <>
            <CvReviewView review={review.data} />
            <div style={{ marginTop: 12 }}>
              <AiAction tool="cv_review">
                <Button size="small" onClick={() => confirmReview(() => review.mutate(true))} loading={review.isPending}>
                  Đánh giá lại
                </Button>
              </AiAction>
            </div>
          </>
        )}
      </div>
      <CoverLetterDialog
        job={job}
        open={letterOpen}
        onClose={() => setLetterOpen(false)}
        onInsert={onInsertLetter}
        insertLabel="Dùng thư này để ứng tuyển"
      />
    </section>
  );
}
