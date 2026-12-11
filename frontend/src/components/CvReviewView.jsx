import { Alert } from 'antd';
import { MATCH_LABEL_TEXT } from '../constants';
import AiSourceTag from './AiSourceTag';
import Chip, { ChipList } from './Chip';
import { SCORE_COLOR } from './ScoreTag';

const PARTS = [
  { key: 'requiredSkills', title: 'Kỹ năng bắt buộc', weight: 40 },
  { key: 'keywords', title: 'Từ khóa của tin', weight: 20 },
  { key: 'sections', title: 'Các mục trong hồ sơ', weight: 25 },
  { key: 'length', title: 'Độ dài nội dung', weight: 15 },
];
const SEVERITY = { high: { text: 'Quan trọng', tone: 'danger' }, medium: { text: 'Nên sửa', tone: 'warn' }, low: { text: 'Có thể cải thiện', tone: 'plain' } };
const LENGTH_TEXT = { short: 'Hơi ngắn', ok: 'Vừa đủ', long: 'Hơi dài' };

const Bar = ({ value, color }) => (
  <span className="bar">
    <i style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%`, background: color }} />
  </span>
);

function SkillRow({ title, keys, tone, labels }) {
  if (!keys?.length) return null;
  return (
    <div className="skill-group">
      <span className="label">{title}</span>
      <ChipList>
        {keys.map((k) => (
          <Chip key={k} tone={tone}>
            {labels?.[k] ?? k}
          </Chip>
        ))}
      </ChipList>
    </div>
  );
}

// Kết quả "Đánh giá CV cho tin này" (CONTRACT 7.8): điểm sẵn sàng, việc cần sửa, gợi ý trỏ vào đoạn CV
export default function CvReviewView({ review }) {
  const color = SCORE_COLOR[review.label] || SCORE_COLOR.low;
  return (
    <div className="ai-result">
      <div className="ai-result__head">
        <div className="score-big">
          <b className="num">{review.readinessScore}</b>
          <span className="muted num">/100</span>
          <span style={{ marginLeft: 8, fontWeight: 600 }}>Mức sẵn sàng: {MATCH_LABEL_TEXT[review.label] || ''}</span>
        </div>
        <ChipList>
          <AiSourceTag aiGenerated={review.aiGenerated} reason={review.aiFailureReason} />
          {review.cached && <Chip>Dùng lại kết quả đã lưu, không tốn lượt AI</Chip>}
        </ChipList>
      </div>
      <div style={{ marginTop: 10 }}>
        <Bar value={review.readinessScore} color={color} />
      </div>

      {review.notes?.map((n) => (
        <Alert key={n} type={review.aiGenerated ? 'info' : 'warning'} message={n} style={{ marginTop: 12 }} />
      ))}

      {PARTS.map(({ key, title, weight }) => (
        <div key={key} className="part-row">
          <div className="part-row__head">
            <span>{title}</span>
            <span className="muted num">
              {review.breakdown?.[key] ?? 0} · trọng số {weight}%
            </span>
          </div>
          <Bar value={review.breakdown?.[key]} color={color} />
        </div>
      ))}

      <h3 className="ai-h3">Việc cần sửa</h3>
      {review.issues.length ? (
        <ul className="ai-issues">
          {review.issues.map((i) => (
            <li key={i.id}>
              <Chip tone={SEVERITY[i.severity]?.tone}>{SEVERITY[i.severity]?.text}</Chip>
              <span>{i.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Không có việc nào cần sửa theo tin này.</p>
      )}

      <SkillRow title="Thiếu kỹ năng bắt buộc" keys={review.missingRequiredSkills} tone="danger" labels={review.skillLabels} />
      <SkillRow title="Thiếu kỹ năng ưu tiên" keys={review.missingNiceToHave} tone="warn" labels={review.skillLabels} />
      <SkillRow title="Từ khóa trong tin chưa có trong CV" keys={review.missingKeywords} tone="plain" labels={review.skillLabels} />

      <h3 className="ai-h3">Các mục trong hồ sơ</h3>
      <div>
        {review.sections.map((s) => (
          <div key={s.key} className={`check-row ${s.present ? 'check-row--ok' : 'check-row--no'}`}>
            <b>{s.present ? 'Có' : 'Chưa có'}</b>
            <span style={{ color: 'var(--c-ink)' }}>
              {s.label}
              {s.note && !s.present ? ` · ${s.note}` : ''}
            </span>
          </div>
        ))}
        <div className={`check-row ${review.length.status === 'ok' ? 'check-row--ok' : 'check-row--no'}`}>
          <b>{LENGTH_TEXT[review.length.status]}</b>
          <span style={{ color: 'var(--c-ink)' }}>
            Khoảng {review.length.words} từ (nên từ {review.length.min} đến {review.length.max} từ)
          </span>
        </div>
      </div>

      <h3 className="ai-h3">Gợi ý sửa cụ thể</h3>
      <ol className="ai-suggestions">
        {review.suggestions.map((s) => (
          <li key={`${s.segmentId}-${s.suggestion}`}>
            <span className="label">{s.segmentLabel}</span>
            <p>{s.suggestion}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
