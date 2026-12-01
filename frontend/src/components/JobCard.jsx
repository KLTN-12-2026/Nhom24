import { Tag } from 'antd';
import { Link } from 'react-router-dom';
import CompanyLogo from './CompanyLogo';
import JobLabels from './JobLabels';
import SaveJobButton from './SaveJobButton';
import VerifiedBadge from './VerifiedBadge';
import ScoreTag from './ScoreTag';
import { deadlineText, experienceText, formatSalary, isExpired, postedText } from './jobFormat';
import { EMPLOYMENT_TYPE_LABEL, LEVEL_LABEL, WORK_MODE_LABEL } from '../constants';

const MAX_SKILLS = 5;

/**
 * Thẻ tin tuyển dụng dùng cho trang chủ, danh sách, gợi ý, tin đã lưu, trang công ty.
 * - company: ghi đè công ty (trang công ty: tin không kèm `company`)
 * - saved: ghi đè trạng thái lưu (gợi ý AI không trả savedByMe)
 * - score: MatchResult ({ totalScore, label }) hiển thị điểm phù hợp; children: nội dung thêm bên dưới
 * - compact: bỏ dòng kỹ năng (dùng ở cột phụ)
 */
export default function JobCard({ job, company, saved, score, compact = false, children }) {
  const co = company || job.company;
  const skills = job.requiredSkills || [];
  const expired = isExpired(job.deadline);
  const meta = [
    job.city,
    job.minYearsExperience != null ? experienceText(job) : null,
    LEVEL_LABEL[job.level] || job.level,
    EMPLOYMENT_TYPE_LABEL[job.employmentType] || job.employmentType,
    WORK_MODE_LABEL[job.workMode] || job.workMode,
  ].filter(Boolean);
  const posted = postedText(job.postedAt);

  return (
    <article className="job-card">
      <CompanyLogo company={co} size={compact ? 40 : 48} />
      <div className="job-card__body">
        <div className="job-card__top">
          <div style={{ minWidth: 0 }}>
            <div className="job-card__titlerow">
              <Link to={`/jobs/${job.id}`} className="job-card__title">
                {job.title}
              </Link>
              <JobLabels labels={job.labels} />
            </div>
            {co && (
              <span className="job-card__companyrow">
                <Link to={`/companies/${co.id}`} className="job-card__company">
                  {co.name}
                </Link>
                {co.verified && <VerifiedBadge small />}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
            {score && <ScoreTag score={score.totalScore} label={score.label} showText={false} />}
            <SaveJobButton jobId={job.id} saved={saved ?? job.savedByMe} />
          </div>
        </div>

        <div className="job-card__meta">
          <span className="job-card__salary">{formatSalary(job.salary)}</span>
          {meta.map((m) => (
            <span key={m}>{m}</span>
          ))}
          {job.matchedSavedSearch && (
            <Tag className="chip-accent" style={{ margin: 0 }}>
              Mới theo tìm kiếm
            </Tag>
          )}
          {job.appliedByMe && (
            <Tag className="chip-accent" style={{ margin: 0 }}>
              Đã ứng tuyển
            </Tag>
          )}
          {job.status && job.status !== 'published' && (
            <Tag className="chip-plain" style={{ margin: 0 }}>
              Đã đóng
            </Tag>
          )}
        </div>

        <div className="job-card__foot">
          {!compact && (
            <div className="job-card__skills">
              {skills.slice(0, MAX_SKILLS).map((s) => (
                <Tag key={s.normalized || s.name} className="chip-plain">
                  {s.name}
                </Tag>
              ))}
              {skills.length > MAX_SKILLS && <Tag className="chip-plain">+{skills.length - MAX_SKILLS}</Tag>}
            </div>
          )}
          <span className="job-card__dates">
            {posted && <span>{posted}</span>}
            {job.deadline && <span style={{ color: expired ? 'var(--c-danger)' : undefined }}>{deadlineText(job.deadline)}</span>}
          </span>
        </div>
        {children}
      </div>
    </article>
  );
}
