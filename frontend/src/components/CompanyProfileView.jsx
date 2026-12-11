import { GlobalOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { mediaUrl } from '../api/media';
import Chip, { ChipList } from './Chip';
import CompanyLogo from './CompanyLogo';
import VerifiedBadge from './VerifiedBadge';
import EmptyState from './EmptyState';
import FollowCompanyButton from './FollowCompanyButton';
import JobCard from './JobCard';

// Chỉ cho phép liên kết http/https (tránh javascript: từ dữ liệu người dùng nhập)
const safeUrl = (url) => (/^https?:\/\//i.test(url || '') ? url : null);

const JOBS_PAGE = 10; // trang công ty có thể có tới 100 tin: chỉ vẽ 10 tin đầu rồi "Xem thêm" để không dựng cả trăm thẻ một lúc

/**
 * Nội dung trang công ty (đầu trang, giới thiệu, phúc lợi, thẻ công nghệ, thông tin chung, tin đang tuyển).
 * Dùng chung cho trang công khai và bản xem trước trong hồ sơ công ty của nhà tuyển dụng (`preview` ẩn nút Theo dõi).
 */
export default function CompanyProfileView({ company, jobs = [], preview = false }) {
  const [shown, setShown] = useState(JOBS_PAGE);
  const website = safeUrl(company.website);
  const location = [company.address, company.city].filter(Boolean).join(', ');
  // Tin của trang công ty không kèm `company`, dùng tóm tắt từ chính trang này
  const summary = { id: company.id, name: company.name, logoPath: company.logoPath, city: company.city, industry: company.industry };
  const info = [
    ['Ngành', company.industry],
    ['Quy mô', company.size && `${company.size} nhân sự`],
    ['Năm thành lập', company.foundedYear],
    ['Website', website && { href: website, text: company.website }],
    ['Địa chỉ', location],
    ['Email liên hệ', company.contactEmail],
  ].filter(([, v]) => v);

  return (
    <>
      <section className="panel">
        {company.coverPath && (
          <div className="co-cover">
            <img src={mediaUrl(company.coverPath)} alt={`Ảnh bìa của ${company.name}`} width={1500} height={500} decoding="async" fetchPriority="high" />
          </div>
        )}
        <div className="panel__body job-head">
          <CompanyLogo company={company} size={80} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="job-card__titlerow">
              <h1>{company.name}</h1>
              {company.verified && <VerifiedBadge />}
            </div>
            <div className="co-meta">
              {company.industry && <span>{company.industry}</span>}
              {company.size && <span>{company.size} nhân sự</span>}
              {company.city && <span>{company.city}</span>}
              <span>
                <strong className="num">{company.openJobsCount ?? jobs.length}</strong> vị trí đang tuyển
              </span>
            </div>
            <div className="co-actions">
              {!preview && <FollowCompanyButton companyId={company.id} followed={company.followedByMe} />}
              {website && (
                <a href={website} target="_blank" rel="noopener noreferrer">
                  <Button icon={<GlobalOutlined />}>Truy cập website</Button>
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="company-layout">
        <div>
          {company.description && (
            <section className="job-section" style={{ marginTop: 0 }}>
              <h2>Giới thiệu</h2>
              <p>{company.description}</p>
            </section>
          )}
          {company.benefits?.length > 0 && (
            <section className="job-section">
              <h2>Phúc lợi</h2>
              <ul className="bullet-list">
                {company.benefits.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </section>
          )}
          {company.tags?.length > 0 && (
            <section className="job-section">
              <h2>Công nghệ và lĩnh vực nổi bật</h2>
              <ChipList>
                {company.tags.map((t) => (
                  <Chip key={t}>{t}</Chip>
                ))}
              </ChipList>
            </section>
          )}
        </div>

        <aside>
          <section className="panel">
            <div className="panel__head">
              <span className="label">Thông tin chung</span>
            </div>
            <dl className="dl panel__body" style={{ paddingTop: 8, paddingBottom: 8 }}>
              {info.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {typeof value === 'object' ? (
                      <a href={value.href} target="_blank" rel="noopener noreferrer">
                        {value.text}
                      </a>
                    ) : (
                      value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </aside>
      </div>

      <section className="home-section" aria-labelledby="open-jobs-title">
        <div className="section-head">
          <h2 id="open-jobs-title">
            Đang tuyển <span className="num muted">({jobs.length})</span>
          </h2>
        </div>
        {jobs.length === 0 ? (
          <EmptyState
            boxed
            title="Công ty chưa có tin nào đang mở"
            description="Xem các tin tuyển dụng khác trong lúc chờ công ty đăng tin mới."
          >
            <Link to="/jobs">
              <Button>Xem tất cả việc làm</Button>
            </Link>
          </EmptyState>
        ) : (
          <div className="stack">
            {jobs.slice(0, shown).map((job) => (
              <JobCard key={job.id} job={job} company={summary} />
            ))}
            {jobs.length > shown && (
              <div style={{ textAlign: 'center' }}>
                <Button onClick={() => setShown((n) => n + JOBS_PAGE)}>
                  Xem thêm {Math.min(JOBS_PAGE, jobs.length - shown)} tin (còn {jobs.length - shown})
                </Button>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}
