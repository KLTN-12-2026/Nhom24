import { MATCH_LABEL_TEXT } from '../constants';
import { scoreShade } from '../theme';

// Một màu xanh ngọc đậm nhạt theo mức (excellent > good > fair > low); không dùng nhiều màu
export const SCORE_COLOR = scoreShade;

// label: excellent | good | fair | low; không truyền thì suy ra từ score (>=80, >=65, >=50)
export function labelFromScore(score) {
  if (score >= 80) return 'excellent';
  if (score >= 65) return 'good';
  if (score >= 50) return 'fair';
  return 'low';
}

// Số + thanh mảnh; showText thêm tên mức ("Rất phù hợp")
export default function ScoreTag({ score, label, showText = true }) {
  if (score === null || score === undefined) return <span className="muted">Chưa có điểm</span>;
  const key = label || labelFromScore(score);
  const pct = Math.max(0, Math.min(100, score));
  return (
    <span className="score" title={`${score}/100`}>
      <span className="score__num">{score}</span>
      <span className="bar" aria-hidden="true">
        <i style={{ width: `${pct}%`, background: SCORE_COLOR[key] || SCORE_COLOR.low }} />
      </span>
      {showText && <span className="score__text">{MATCH_LABEL_TEXT[key] || ''}</span>}
    </span>
  );
}
