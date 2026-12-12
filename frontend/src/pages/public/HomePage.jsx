import { Button, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { listCompanies } from '../../api/companies';
import { listJobs } from '../../api/jobs';
import { getIndustries, getStats } from '../../api/meta';
import CompanyCard from '../../components/CompanyCard';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import GuideCard from '../../components/GuideCard';
import JobCard from '../../components/JobCard';
import { Bone, JobListSkeleton } from '../../components/Loading';
import { useAuth } from '../../context/AuthContext';
import { GUIDES } from '../../content/guides';
import CitySelect from '../../components/CitySelect';
import usePageMeta from '../../hooks/usePageMeta';
import useStructuredData from '../../hooks/useStructuredData';
import { siteOrigin } from '../../seo/site';
import { buildWebSite } from '../../seo/structuredData';

const LATEST_COUNT = 8;
const SPOTLIGHT_COUNT = 5;
const KEYWORD_COUNT = 12;
const EMPLOYER_COUNT = 6;
const GUIDE_COUNT = 3;
const API_MAX_LIMIT = 50;

const nf = new Intl.NumberFormat('vi-VN');

function Stat({ value, label }) {
  return (
    <div>
      <span className="stat__num">{nf.format(value)}</span>
      <span className="stat__label">{label}</span>
    </div>
  );
}

// Kỹ năng xuất hiện nhiều nhất trong các tin mới (đếm từ dữ liệu thật, không phải danh sách cố định)
function topSkills(jobs, count) {
  const tally = new Map();
  jobs.forEach((job) =>
    (job.requiredSkills || []).forEach((s) => {
      const key = s.normalized || s.name;
      const entry = tally.get(key) || { name: s.name, n: 0 };
      entry.n += 1;
      tally.set(key, entry);
    }),
  );
  return [...tally.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, count);
}

export default function HomePage() {
  usePageMeta();
  useStructuredData('website', buildWebSite({ origin: siteOrigin() }));
  const navigate = useNavigate();
  const { isAuthenticated, role } = useAuth();
  const [q, setQ] = useState('');
  const [city, setCity] = useState();

  const stats = useQuery({ queryKey: ['meta', 'stats'], queryFn: getStats, staleTime: 60_000 });
  const industries = useQuery({ queryKey: ['meta', 'industries'], queryFn: getIndustries, staleTime: 60_000 });
  const latest = useQuery({
    queryKey: ['jobs', 'home', 'newest'],
    queryFn: () => listJobs({ sort: 'newest', limit: API_MAX_LIMIT }),
  });
  const closing = useQuery({
    queryKey: ['jobs', 'home', 'deadline'],
    queryFn: () => listJobs({ sort: 'deadline', limit: 20 }),
  });
  const employers = useQuery({
    queryKey: ['companies', 'home'],
    queryFn: () => listCompanies({ limit: EMPLOYER_COUNT }),
    staleTime: 60_000,
  });

  const keywords = useMemo(() => (latest.data ? topSkills(latest.data.items, KEYWORD_COUNT) : []), [latest.data]);

  // Tin gấp / hot: lấy từ hai danh sách đã tải, bỏ trùng, ưu tiên tin có nhiều nhãn rồi tin mới hơn
  const spotlight = useMemo(() => {
    const seen = new Map();
    [...(latest.data?.items || []), ...(closing.data?.items || [])].forEach((job) => {
      if (job.labels?.some((l) => l === 'hot' || l === 'urgent') && !seen.has(job.id)) seen.set(job.id, job);
    });
    return [...seen.values()]
      .sort((a, b) => b.labels.length - a.labels.length)
      .slice(0, SPOTLIGHT_COUNT);
  }, [latest.data, closing.data]);

  const search = (e) => {
    e?.preventDefault();
    const sp = new URLSearchParams();
    if (q.trim()) sp.set('q', q.trim());
    if (city) sp.set('city', city);
    const qs = sp.toString();
    navigate(qs ? `/jobs?${qs}` : '/jobs');
  };

  const s = stats.data;

  return (
    <div>
      <section className="hero">
        <h1>Tìm việc theo đúng kỹ năng trong CV của bạn</h1>
        <p>Tải CV lên một lần. Với mỗi tin tuyển dụng, bạn thấy mình khớp những kỹ năng nào và còn thiếu gì.</p>
        <form className="searchbar" onSubmit={search} role="search">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Vị trí, kỹ năng hoặc tên công ty"
            aria-label="Từ khóa tìm việc"
          />
          <CitySelect
            className="searchbar__city"
            variant="borderless"
            placeholder="Mọi thành phố"
            aria-label="Thành phố"
            value={city}
            onChange={setCity}
            style={{ height: 46 }}
          />
          <Button type="primary" htmlType="submit">
            Tìm việc
          </Button>
        </form>

        {keywords.length > 0 && (
          <div className="keywords">
            <span className="keywords__label">Từ khóa phổ biến</span>
            {keywords.map((k) => (
              <Link key={k.name} to={`/jobs?skill=${encodeURIComponent(k.name)}`} className="keyword">
                {k.name}
              </Link>
            ))}
          </div>
        )}

        <div className="stats">
          {stats.isLoading ? (
            [0, 1, 2, 3].map((i) => (
              <div key={i}>
                <Bone w={56} h={26} />
                <Bone w={90} h={13} style={{ marginTop: 6 }} />
              </div>
            ))
          ) : s ? (
            <>
              <Stat value={s.openJobs} label="tin đang tuyển" />
              <Stat value={s.companies} label="công ty đang tuyển" />
              <Stat value={s.industries} label="ngành nghề có tin" />
              <Stat value={s.cities} label="thành phố có tin" />
            </>
          ) : null}
        </div>
      </section>

      <section className="home-section" aria-labelledby="industries-title">
        <div className="section-head">
          <h2 id="industries-title">Việc làm theo ngành nghề</h2>
          <Link to="/jobs">Xem tất cả việc làm</Link>
        </div>
        {industries.isLoading ? (
          <div className="industry-grid">
            {Array.from({ length: 8 }, (_, i) => (
              <Bone key={i} h={58} />
            ))}
          </div>
        ) : industries.isError ? (
          <ErrorState error={industries.error} onRetry={industries.refetch} />
        ) : industries.data.length === 0 ? (
          <p className="muted">Chưa có ngành nghề nào có tin đang tuyển.</p>
        ) : (
          <ul className="industry-grid">
            {industries.data.map((ind) => (
              <li key={ind.category}>
                <Link to={`/jobs?category=${ind.category}`} className="industry-tile">
                  <span>{ind.name}</span>
                  <span className="num muted">{ind.jobCount} tin</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="home-grid">
        <section aria-labelledby="latest-title">
          <div className="section-head">
            <h2 id="latest-title">Tin mới đăng</h2>
            <Link to="/jobs?sort=newest">Xem tất cả tin</Link>
          </div>
          {latest.isLoading ? (
            <JobListSkeleton count={4} />
          ) : latest.isError ? (
            <ErrorState error={latest.error} onRetry={latest.refetch} />
          ) : latest.data.items.length === 0 ? (
            <EmptyState
              boxed
              title="Chưa có tin tuyển dụng nào đang mở"
              description="Tin mới sẽ xuất hiện ở đây ngay khi nhà tuyển dụng đăng và được duyệt."
            >
              <Link to="/register">
                <Button>Tạo tài khoản</Button>
              </Link>
            </EmptyState>
          ) : (
            <div className="stack">
              {latest.data.items.slice(0, LATEST_COUNT).map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </div>
          )}
        </section>

        <aside>
          {!isAuthenticated && (
            <div className="note" style={{ marginBottom: 32 }}>
              <p>Có tài khoản ứng viên, bạn xem được điểm phù hợp với từng tin và nhận gợi ý việc từ hồ sơ.</p>
              <Link to="/register">
                <Button type="primary">Tạo tài khoản</Button>
              </Link>
            </div>
          )}
          {role === 'candidate' && (
            <div className="note" style={{ marginBottom: 32 }}>
              <p>Danh sách việc được sắp theo mức độ khớp với hồ sơ của bạn.</p>
              <Link to="/candidate/recommendations">
                <Button type="primary">Xem việc gợi ý</Button>
              </Link>
            </div>
          )}

          <div className="section-head">
            <h2>Tin gấp và tin hot</h2>
          </div>
          {latest.isLoading || closing.isLoading ? (
            <div className="stack" style={{ gap: 10 }}>
              {[0, 1, 2].map((i) => (
                <Bone key={i} h={64} />
              ))}
            </div>
          ) : spotlight.length === 0 ? (
            <p className="muted">Hiện chưa có tin nào sắp hết hạn hoặc được quan tâm nhiều.</p>
          ) : (
            <div className="stack">
              {spotlight.map((job) => (
                <JobCard key={job.id} job={job} compact />
              ))}
            </div>
          )}
          <p style={{ marginTop: 16 }}>
            <Link to="/jobs?sort=deadline">Xem tin sắp hết hạn</Link>
            <span className="muted"> · </span>
            <Link to="/jobs?sort=salary">Tin lương cao nhất</Link>
          </p>
        </aside>
      </div>

      <section className="home-section" aria-labelledby="employers-title">
        <div className="section-head">
          <h2 id="employers-title">Nhà tuyển dụng nổi bật</h2>
          <Link to="/companies">Xem tất cả công ty</Link>
        </div>
        {employers.isLoading ? (
          <div className="company-grid">
            {Array.from({ length: 3 }, (_, i) => (
              <Bone key={i} h={132} />
            ))}
          </div>
        ) : employers.isError ? (
          <ErrorState error={employers.error} onRetry={employers.refetch} />
        ) : employers.data.items.length === 0 ? (
          <p className="muted">Chưa có công ty nào đang tuyển.</p>
        ) : (
          <div className="company-grid">
            {employers.data.items.map((c) => (
              <CompanyCard key={c.id} company={c} />
            ))}
          </div>
        )}
      </section>

      <section className="home-section" aria-labelledby="guides-title">
        <div className="section-head">
          <h2 id="guides-title">Cẩm nang nghề nghiệp</h2>
          <Link to="/guides">Xem tất cả bài viết</Link>
        </div>
        <div className="guide-grid">
          {GUIDES.slice(0, GUIDE_COUNT).map((g) => (
            <GuideCard key={g.slug} guide={g} />
          ))}
        </div>
      </section>

      <section className="split-cta" aria-label="Bắt đầu">
        <div className="panel panel__body">
          <h2>Bạn đang tìm việc?</h2>
          <p>Tải CV lên để hệ thống tự điền hồ sơ, rồi xem mức độ phù hợp với từng tin trước khi ứng tuyển.</p>
          <Link to={isAuthenticated ? '/candidate/profile' : '/register'}>
            <Button type="primary">{isAuthenticated ? 'Mở hồ sơ của tôi' : 'Tạo tài khoản ứng viên'}</Button>
          </Link>
        </div>
        <div className="panel panel__body">
          <h2>Bạn đang tuyển người?</h2>
          <p>Đăng tin, nhận đơn và xem ứng viên xếp theo điểm phù hợp kèm lý do cho từng người.</p>
          <Link to="/employers">
            <Button>Tìm hiểu cho nhà tuyển dụng</Button>
          </Link>
        </div>
      </section>
    </div>
  );
}
