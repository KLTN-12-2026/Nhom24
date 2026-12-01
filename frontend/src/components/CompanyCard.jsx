import { Link } from 'react-router-dom';
import CompanyLogo from './CompanyLogo';
import FollowCompanyButton from './FollowCompanyButton';
import VerifiedBadge from './VerifiedBadge';

// Thẻ công ty trong danh sách / trang chủ: logo, tên, ngành, quy mô, thành phố, số tin đang tuyển
export default function CompanyCard({ company }) {
  const facts = [company.size && `${company.size} nhân sự`, company.city].filter(Boolean);
  return (
    <article className="co-card">
      <div className="co-card__head">
        <CompanyLogo company={company} size={52} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/companies/${company.id}`} className="co-card__name">
            {company.name}
          </Link>
          {company.industry && <span className="co-card__industry">{company.industry}</span>}
          {company.verified && <VerifiedBadge small />}
        </div>
      </div>
      {facts.length > 0 && <p className="co-card__facts">{facts.join(' · ')}</p>}
      <div className="co-card__foot">
        <Link to={`/companies/${company.id}`} className="co-card__jobs">
          <strong className="num">{company.openJobsCount ?? 0}</strong> vị trí đang tuyển
        </Link>
        <FollowCompanyButton companyId={company.id} followed={company.followedByMe} size="small" />
      </div>
    </article>
  );
}
