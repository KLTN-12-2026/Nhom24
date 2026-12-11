import { Tag } from 'antd';
import { MATCH_LABEL_TEXT } from '../constants';
import { SCORE_COLOR } from './ScoreTag';
import { educationText, skillLabeler } from './jobFormat';

const PARTS = [
  { key: 'skillMatch', title: 'Kỹ năng' },
  { key: 'semantic', title: 'Nội dung CV so với mô tả tin' },
  { key: 'experienceEducation', title: 'Kinh nghiệm và học vấn' },
];

function Bar({ value, color, label }) {
  const pct = Math.max(0, Math.min(100, value ?? 0));
  return (
    <span className="bar" role="img" aria-label={label ? `${label}: ${pct} trên 100` : `${pct} trên 100`}>
      <i style={{ width: `${pct}%`, background: color }} />
    </span>
  );
}

function SkillGroup({ title, skills, tone, nameOf }) {
  if (!skills?.length) return null;
  return (
    <div className="skill-group">
      <span className="label">{title}</span>
      {skills.map((s) => (
        <Tag key={s} className={tone}>
          {nameOf(s)}
        </Tag>
      ))}
    </div>
  );
}

function CheckRow({ ok, children }) {
  return (
    <div className={`check-row ${ok ? 'check-row--ok' : 'check-row--no'}`}>
      <b>{ok ? 'Đạt' : 'Chưa đạt'}</b>
      <span style={{ color: 'var(--c-ink)' }}>{children}</span>
    </div>
  );
}

// Hiển thị MatchResult (CONTRACT 7.2): điểm, nhãn, 3 thành phần, skill khớp/thiếu, kinh nghiệm, học vấn, giải thích.
// nameOf: tên hiển thị dự phòng khi result.skillLabels thiếu (đơn nộp trước v1.6).
// perspective: 'candidate' (mặc định, "bạn") hoặc 'employer' (nói về ứng viên).
export default function MatchPanel({ result, nameOf, perspective = 'candidate' }) {
  const label = skillLabeler(result, nameOf);
  const isEmployer = perspective === 'employer';
  const color = SCORE_COLOR[result.label] || SCORE_COLOR.low;
  const weights = result.breakdown?.weights || {};
  const exp = result.experience;
  const edu = result.education;

  return (
    <div className="match-panel">
      <div className="score-big">
        <b className="num">{result.totalScore}</b>
        <span className="muted num">/100</span>
        <span style={{ marginLeft: 8, fontWeight: 600 }}>{MATCH_LABEL_TEXT[result.label] || ''}</span>
      </div>
      <div style={{ marginTop: 10 }}>
        <Bar value={result.totalScore} color={color} label="Điểm phù hợp" />
      </div>

      {PARTS.map(({ key, title }) => {
        // v1.24: thiếu phần ngữ nghĩa (AI tạm dừng hoặc hết ngân sách) thì nói rõ thay vì hiện số 0 như một điểm thật
        const skipped = key === 'semantic' && result.semanticAvailable === false;
        return (
          <div key={key} className="part-row">
            <div className="part-row__head">
              <span>{title}</span>
              {skipped ? (
                <span className="muted">Chưa tính phần ngữ nghĩa</span>
              ) : (
                <span className="muted num">
                  {result.breakdown?.[key] ?? 0} · trọng số {Math.round((weights[key] ?? 0) * 100)}%
                </span>
              )}
            </div>
            <Bar value={skipped ? 0 : result.breakdown?.[key]} color={color} label={title} />
          </div>
        );
      })}
      {result.semanticAvailable === false && (
        <p className="muted" style={{ fontSize: 12.5, margin: '10px 0 0' }}>
          Điểm này chưa gồm phần so khớp nội dung CV với mô tả tin vì tính năng đó đang tạm dừng. Điểm có thể thay đổi khi có đủ dữ liệu.
        </p>
      )}

      {result.explanation && (
        <div className="quote">
          <span className="label">Nhận xét</span>
          <p>{result.explanation}</p>
        </div>
      )}

      <SkillGroup
        title={isEmployer ? 'Kỹ năng ứng viên có, khớp với tin' : 'Kỹ năng bạn có, khớp với tin'}
        skills={result.matchedSkills}
        tone="chip-accent"
        nameOf={label}
      />
      <SkillGroup title="Thiếu kỹ năng bắt buộc" skills={result.missingRequiredSkills} tone="chip-danger" nameOf={label} />
      <SkillGroup title="Thiếu kỹ năng ưu tiên" skills={result.missingNiceToHave} tone="chip-warn" nameOf={label} />
      <SkillGroup
        title={isEmployer ? 'Kỹ năng khác của ứng viên' : 'Kỹ năng khác của bạn'}
        skills={result.extraSkills}
        tone="chip-plain"
        nameOf={label}
      />

      <div style={{ marginTop: 14 }}>
        {exp && (
          <CheckRow ok={exp.met}>
            Kinh nghiệm {exp.candidateYears ?? 0} năm, yêu cầu {exp.requiredYears ?? 0} năm
          </CheckRow>
        )}
        {edu && (
          <CheckRow ok={edu.met}>
            Học vấn {educationText(edu.candidate)}, yêu cầu {educationText(edu.required)}
          </CheckRow>
        )}
        {result.notes?.filter((n) => !/embedding|ngữ nghĩa/i.test(n)).map((n) => (
          <div key={n} className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
            Lưu ý: {n}
          </div>
        ))}
      </div>
    </div>
  );
}
