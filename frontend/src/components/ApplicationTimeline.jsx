import { APPLICATION_STATUS_LABEL, EMPLOYER_STATUS_LABEL } from '../constants';
import { formatDateTime } from './jobFormat';

// Các mốc tiến trình theo thứ tự (CONTRACT 5.4). Đơn bị từ chối / rút thì dừng ở các mốc đã đạt, kèm mốc kết thúc.
const STAGES = ['submitted', 'viewed', 'shortlisted', 'interview', 'offered', 'hired'];

/**
 * Lịch sử chuyển trạng thái (v1.20): từ đâu sang đâu, lúc nào, ai làm, lý do từ chối.
 * Dòng cũ thiếu `from` thì suy ra từ dòng liền trước. `audience="employer"` dùng tên cột của nhà tuyển dụng và hiện tên người đổi.
 */
export function StatusHistory({ history = [], audience = 'candidate' }) {
  const labels = audience === 'employer' ? EMPLOYER_STATUS_LABEL : APPLICATION_STATUS_LABEL;
  const actor = (h) => {
    if (audience === 'employer') return h.changedByName || (h.actorRole === 'candidate' ? 'Ứng viên' : 'Nhà tuyển dụng');
    return h.actorRole === 'candidate' || (!h.actorRole && h.status === 'submitted') ? 'Bạn' : 'Nhà tuyển dụng';
  };
  const rows = [...history].map((h, i) => ({ ...h, from: h.from ?? history[i - 1]?.status ?? null })).reverse();
  if (!rows.length) return <span className="muted">Chưa có lịch sử.</span>;
  return (
    <ul className="history">
      {rows.map((h, i) => (
        <li key={i}>
          <strong>{h.from ? `${labels[h.from] || h.from} → ${labels[h.status] || h.status}` : labels[h.status] || h.status}</strong>
          <span className="cell-sub">
            {formatDateTime(h.changedAt)} · {actor(h)}
          </span>
          {h.reason && <span className="history__reason">Lý do: {h.reason}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Tiến trình đơn ứng tuyển dạng timeline ngang (dọc ở màn hình hẹp). Thời điểm lấy từ `statusHistory`.
 */
export default function ApplicationTimeline({ status, history = [] }) {
  const at = new Map();
  history.forEach((h) => at.set(h.status, h.changedAt)); // trạng thái xuất hiện nhiều lần thì lấy lần cuối
  const ended = status === 'rejected' || status === 'withdrawn';
  // Đã kết thúc: chỉ các mốc có trong lịch sử; đang xử lý: mọi mốc tới trạng thái hiện tại
  const reached = ended ? STAGES.filter((s) => at.has(s)) : STAGES.slice(0, STAGES.indexOf(status) + 1);

  return (
    <ol className="timeline" aria-label="Tiến trình đơn ứng tuyển">
      {STAGES.map((s) => {
        const done = reached.includes(s);
        const current = !ended && s === status;
        const state = done ? (current ? 'current' : 'done') : 'todo';
        return (
          <li key={s} className={`timeline__step timeline__step--${state}`} aria-current={current ? 'step' : undefined}>
            <span className="timeline__dot" aria-hidden="true" />
            <span className="timeline__name">{APPLICATION_STATUS_LABEL[s]}</span>
            <span className="timeline__time">{at.has(s) ? formatDateTime(at.get(s)) : done ? 'Không qua bước này' : ''}</span>
          </li>
        );
      })}
      {ended && (
        <li className={`timeline__step timeline__step--end timeline__step--${status}`} aria-current="step">
          <span className="timeline__dot" aria-hidden="true" />
          <span className="timeline__name">{APPLICATION_STATUS_LABEL[status]}</span>
          <span className="timeline__time">{formatDateTime(at.get(status))}</span>
        </li>
      )}
    </ol>
  );
}
