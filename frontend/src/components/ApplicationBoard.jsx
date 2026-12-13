import { MessageOutlined } from '@ant-design/icons';
import { App, Rate } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { updateApplicationStatus } from '../api/applications';
import { getErrorMessage } from '../api/axios';
import { EMPLOYER_APPLICATION_TRANSITIONS, EMPLOYER_STATUS_LABEL, INTERVIEW_CONFIRMATION_LABEL, PIPELINE_COLUMNS } from '../constants';
import CandidateAvatar from './CandidateAvatar';
import Chip from './Chip';
import ScoreTag from './ScoreTag';
import StatusChangeButton from './StatusChangeButton';
import StatusDialog from './StatusDialog';
import { formatDateTimeShort, formatDayMonth } from './jobFormat';

const REFRESH_KEYS = ['employer-applications', 'application', 'employer-dashboard', 'interviews', 'notifications'];

/** Trạng thái đích khi thả một thẻ vào cột; null nếu thả lại đúng cột đang ở */
function targetStatus(application, column) {
  if (column.statuses.includes(application.status)) return null;
  return column.statuses[0];
}

/** Lý do tiếng Việt khi không chuyển được, hoặc null nếu hợp lệ */
function invalidReason(application, target) {
  if (EMPLOYER_APPLICATION_TRANSITIONS[application.status]?.includes(target)) return null;
  if (['hired', 'rejected', 'withdrawn'].includes(application.status)) {
    return `Đơn ở trạng thái "${EMPLOYER_STATUS_LABEL[application.status]}" là bước cuối, không chuyển được nữa`;
  }
  const order = PIPELINE_COLUMNS.findIndex((c) => c.statuses.includes(application.status));
  const to = PIPELINE_COLUMNS.findIndex((c) => c.statuses.includes(target));
  if (to < order) return 'Không chuyển ngược về bước trước được';
  return `Chưa thể chuyển thẳng từ "${EMPLOYER_STATUS_LABEL[application.status]}" sang "${EMPLOYER_STATUS_LABEL[target]}", hãy qua bước phỏng vấn trước`;
}

function BoardCard({ application, dragging, onDragStart, onDragEnd }) {
  const c = application.candidate || {};
  const i = application.interview;
  const unread = application.messages?.unread || 0;
  return (
    <article
      className={`board-card${dragging ? ' board-card--dragging' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', application.id);
        onDragStart(application.id);
      }}
      onDragEnd={onDragEnd}
    >
      <div className="cand-row" style={{ alignItems: 'center' }}>
        <CandidateAvatar candidate={c} size={28} />
        <Link to={`/employer/applications/${application.id}`} className="board-card__name">
          {c.fullName || 'Ứng viên'}
        </Link>
      </div>
      {c.headline && <span className="board-card__sub">{c.headline}</span>}
      <div className="board-card__row">
        <ScoreTag score={application.matchScore} label={application.matchBreakdown?.label} showText={false} />
        {application.rating ? <Rate disabled value={application.rating} style={{ fontSize: 12 }} /> : <span className="muted">Chưa chấm sao</span>}
      </div>
      <div className="board-card__chips">
        {application.status === 'shortlisted' && <Chip tone="accent">Danh sách ngắn</Chip>}
        {application.status === 'interview' && i?.scheduledAt && (
          <Chip tone={i.confirmation === 'confirmed' ? 'accent' : 'warn'} title={INTERVIEW_CONFIRMATION_LABEL[i.confirmation]}>
            {formatDateTimeShort(i.scheduledAt)}
          </Chip>
        )}
        {unread > 0 && (
          <Chip tone="accent">
            <MessageOutlined /> {unread} tin mới
          </Chip>
        )}
      </div>
      <div className="board-card__foot">
        <span className="muted">Nộp {formatDayMonth(application.createdAt)}</span>
        <StatusChangeButton application={application} compact />
      </div>
    </article>
  );
}

/**
 * Dạng cột kéo thả của danh sách hồ sơ (CONTRACT 11). Kéo thẻ sang cột khác để đổi trạng thái; chuyển ngược
 * hoặc nhảy bước bị chặn kèm lý do. Thẻ nào cũng có nút "Đổi trạng thái" cho người không dùng chuột.
 * Chuyển sang cột có thông tin cần nhập (phỏng vấn, từ chối...) thì mở hộp thoại trước khi lưu.
 */
export default function ApplicationBoard({ items, statusCounts = {} }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [dragId, setDragId] = useState(null);
  const [overKey, setOverKey] = useState(null);
  const [pending, setPending] = useState(null); // { application, target } đang chờ hộp thoại

  const quickMove = useMutation({
    mutationFn: ({ application, target }) => updateApplicationStatus(application.id, { status: target }),
    onSuccess: (data) => {
      message.success(`Đã chuyển đơn sang "${EMPLOYER_STATUS_LABEL[data.status]}"`);
      REFRESH_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không đổi được trạng thái đơn'));
      REFRESH_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
  });

  const drop = (column) => {
    const application = items.find((a) => a.id === dragId);
    setDragId(null);
    setOverKey(null);
    if (!application) return;
    const target = targetStatus(application, column);
    if (!target) return;
    const reason = invalidReason(application, target);
    if (reason) {
      message.warning(reason);
      return;
    }
    // Chuyển sang "Đang xem" không cần nhập gì thêm nên lưu luôn; các cột còn lại mở hộp thoại
    if (target === 'viewed') quickMove.mutate({ application, target });
    else setPending({ application, target });
  };

  const withdrawn = statusCounts.withdrawn || 0;

  return (
    <>
      <div className="board" role="group" aria-label="Hồ sơ theo bước tuyển dụng">
        {PIPELINE_COLUMNS.map((column) => {
          const cards = items.filter((a) => column.statuses.includes(a.status));
          const total = column.statuses.reduce((sum, s) => sum + (statusCounts[s] || 0), 0);
          const dragged = items.find((a) => a.id === dragId);
          const target = dragged && targetStatus(dragged, column);
          const allowed = target && !invalidReason(dragged, target);
          return (
            <section
              key={column.key}
              className={`board-col${overKey === column.key ? (allowed ? ' board-col--ok' : ' board-col--no') : ''}`}
              aria-label={column.label}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = allowed ? 'move' : 'none';
                setOverKey(column.key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setOverKey((k) => (k === column.key ? null : k));
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(column);
              }}
            >
              <header className="board-col__head">
                <h3>{column.label}</h3>
                <span className="num">{total > cards.length ? `${cards.length}/${total}` : cards.length}</span>
              </header>
              <div className="board-col__body">
                {cards.length === 0 && <p className="board-col__empty">{dragId ? 'Thả vào đây' : 'Chưa có hồ sơ'}</p>}
                {cards.map((a) => (
                  <BoardCard key={a.id} application={a} dragging={dragId === a.id} onDragStart={setDragId} onDragEnd={() => { setDragId(null); setOverKey(null); }} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {withdrawn > 0 && (
        <p className="muted" style={{ marginTop: 10 }}>
          {withdrawn} đơn ứng viên đã rút không hiện trên cột. Xem ở dạng bảng với bộ lọc "Ứng viên rút".
        </p>
      )}
      <StatusDialog application={pending?.application} target={pending?.target} onClose={() => setPending(null)} />
    </>
  );
}
