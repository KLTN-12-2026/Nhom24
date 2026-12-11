import { Alert, Col, Row, Tag, Typography } from 'antd';
import { Link } from 'react-router-dom';
import CompanyLogo from './CompanyLogo';
import JobLabels from './JobLabels';
import VerifiedBadge from './VerifiedBadge';
import {
  deadlineText,
  educationText,
  experienceText,
  formatDate,
  formatSalary,
  isExpired,
  postedText,
} from './jobFormat';
import { EMPLOYMENT_TYPE_LABEL, JOB_CATEGORY_LABEL, LEVEL_LABEL, WORK_MODE_LABEL } from '../constants';

function Section({ title, children }) {
  return (
    <section className="job-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function BulletList({ items }) {
  return (
    <ul className="bullet-list">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * Phần thân trang chi tiết tin (đầu tin, mô tả, yêu cầu, quyền lợi, cột thông tin chung, công ty).
 * Dùng chung cho trang công khai và bản xem trước của nhà tuyển dụng nên hai nơi luôn giống nhau.
 * `actions`: các nút dưới đầu tin; `afterHead`: khối chèn giữa đầu tin và mô tả (điểm phù hợp).
 */
export default function JobDetailView({ job, actions, afterHead }) {
  const company = job.company;
  const expired = isExpired(job.deadline);
  const open = job.status === 'published' && !expired;
  const categoryLabel = JOB_CATEGORY_LABEL[job.category] || job.category;
  const facts = [job.city, experienceText(job), EMPLOYMENT_TYPE_LABEL[job.employmentType] || job.employmentType].filter(Boolean);
  const workPlace = [job.address, job.city].filter(Boolean).join(', ');
  const benefits = job.benefitList || [];

  return (
      <Row gutter={[32, 24]}>
        <Col xs={24} lg={16}>
          <section className="panel panel__body">
            <div className="job-head">
              <CompanyLogo company={company} size={64} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="job-card__titlerow">
                  <h1>{job.title}</h1>
                  <JobLabels labels={job.labels} />
                </div>
                {company && (
                  <span className="job-card__companyrow">
                    <Link to={`/companies/${company.id}`} style={{ fontSize: 15 }}>
                      {company.name}
                    </Link>
                    {company.verified && <VerifiedBadge />}
                  </span>
                )}
              </div>
            </div>
            <div className="job-facts">
              <strong>{formatSalary(job.salary)}</strong>
              {facts.map((f) => (
                <span key={f}>{f}</span>
              ))}
            </div>
            <div className="job-facts job-facts--quiet">
              <span>{postedText(job.postedAt)}</span>
              <span style={{ color: expired ? 'var(--c-danger)' : undefined }}>
                Hạn nộp {formatDate(job.deadline)} ({deadlineText(job.deadline).toLowerCase()})
              </span>
            </div>

            <div className="job-actions">
              {actions}
            </div>
            {!open && (
              <Alert
                style={{ marginTop: 16 }}
                type="warning"
                showIcon={false}
                message={expired ? 'Tin đã hết hạn nộp hồ sơ.' : 'Tin hiện không nhận hồ sơ.'}
              />
            )}
          </section>

          {afterHead}

          <Section title="Mô tả công việc">
            <p>{job.description}</p>
          </Section>
          <Section title="Yêu cầu ứng viên">
            <p>{job.requirements}</p>
            <div style={{ marginTop: 16 }}>
              <span className="label" style={{ display: 'block', marginBottom: 6 }}>
                Kỹ năng bắt buộc
              </span>
              {job.requiredSkills?.map((s) => (
                <Tag key={s.normalized || s.name} className="chip-accent" style={{ marginBottom: 4 }}>
                  {s.name}
                </Tag>
              ))}
            </div>
            {job.niceToHaveSkills?.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <span className="label" style={{ display: 'block', marginBottom: 6 }}>
                  Ưu tiên có
                </span>
                {job.niceToHaveSkills.map((s) => (
                  <Tag key={s.normalized || s.name} className="chip-plain" style={{ marginBottom: 4 }}>
                    {s.name}
                  </Tag>
                ))}
              </div>
            )}
          </Section>
          {benefits.length > 0 && (
            <Section title="Quyền lợi">
              <BulletList items={benefits} />
            </Section>
          )}
          <Section title="Cách thức ứng tuyển">
            <p>
              {job.howToApply ||
                'Ứng viên nộp hồ sơ trực tuyến bằng nút Ứng tuyển trên trang này. Hệ thống gửi CV đã phân tích trong hồ sơ của bạn cho nhà tuyển dụng; bạn theo dõi trạng thái đơn trong mục Đơn ứng tuyển.'}
            </p>
            <p className="muted" style={{ marginTop: 8 }}>
              Hạn nộp hồ sơ: {formatDate(job.deadline)}.
            </p>
          </Section>
          {workPlace && (
            <Section title="Địa điểm làm việc">
              <p>{workPlace}</p>
              <p className="muted" style={{ marginTop: 4 }}>
                Hình thức: {WORK_MODE_LABEL[job.workMode] || job.workMode}
              </p>
            </Section>
          )}
        </Col>

        <Col xs={24} lg={8}>
          <section className="panel">
            <div className="panel__head">
              <span className="label">Thông tin chung</span>
            </div>
            <dl className="dl panel__body" style={{ paddingTop: 8, paddingBottom: 8 }}>
              <div>
                <dt>Ngành nghề</dt>
                <dd>{categoryLabel}</dd>
              </div>
              <div>
                <dt>Cấp bậc</dt>
                <dd>{LEVEL_LABEL[job.level] || job.level}</dd>
              </div>
              <div>
                <dt>Hợp đồng</dt>
                <dd>{EMPLOYMENT_TYPE_LABEL[job.employmentType] || job.employmentType}</dd>
              </div>
              <div>
                <dt>Hình thức làm việc</dt>
                <dd>{WORK_MODE_LABEL[job.workMode] || job.workMode}</dd>
              </div>
              <div>
                <dt>Số lượng tuyển</dt>
                <dd>{job.vacancies ?? 1}</dd>
              </div>
              <div>
                <dt>Kinh nghiệm</dt>
                <dd>{experienceText(job)}</dd>
              </div>
              <div>
                <dt>Học vấn</dt>
                <dd>{educationText(job.minEducation)}</dd>
              </div>
              <div>
                <dt>Ngày đăng</dt>
                <dd>{formatDate(job.postedAt)}</dd>
              </div>
              <div>
                <dt>Hạn nộp</dt>
                <dd>
                  {formatDate(job.deadline)}
                  <br />
                  <span style={{ color: expired ? 'var(--c-danger)' : 'var(--c-ink-3)', fontSize: 13 }}>
                    {deadlineText(job.deadline)}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Lượt xem</dt>
                <dd>{job.viewsCount ?? 0}</dd>
              </div>
              <div>
                <dt>Đã ứng tuyển</dt>
                <dd>{job.applicationsCount ?? 0}</dd>
              </div>
            </dl>
          </section>
          {company && (
            <section className="panel" style={{ marginTop: 16 }}>
              <div className="panel__head">
                <span className="label">Về công ty</span>
              </div>
              <div className="panel__body">
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <CompanyLogo company={company} size={44} />
                  <div>
                    <Link to={`/companies/${company.id}`} style={{ fontWeight: 600 }}>
                      {company.name}
                    </Link>
                    {company.verified && (
                      <div style={{ marginTop: 4 }}>
                        <VerifiedBadge small />
                      </div>
                    )}
                  </div>
                </div>
                {company.description && (
                  <Typography.Paragraph
                    type="secondary"
                    ellipsis={{ rows: 4, expandable: true, symbol: 'Xem thêm' }}
                    style={{ marginTop: 12, marginBottom: 0 }}
                  >
                    {company.description}
                  </Typography.Paragraph>
                )}
                <div className="muted" style={{ marginTop: 10, fontSize: 13 }}>
                  {[company.industry, company.size && `${company.size} nhân sự`, company.address]
                    .filter(Boolean)
                    .map((t) => (
                      <div key={t}>{t}</div>
                    ))}
                </div>
                <p style={{ margin: '12px 0 0' }}>
                  <Link to={`/companies/${company.id}`}>Xem {company.openJobsCount ?? 0} vị trí đang tuyển</Link>
                </p>
              </div>
            </section>
          )}
        </Col>
      </Row>
  );
}
