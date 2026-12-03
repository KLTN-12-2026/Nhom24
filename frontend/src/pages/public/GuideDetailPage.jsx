import { Button } from 'antd';
import { Link, useParams } from 'react-router-dom';
import Breadcrumb from '../../components/Breadcrumb';
import Chip from '../../components/Chip';
import ErrorState from '../../components/ErrorState';
import GuideCard from '../../components/GuideCard';
import { getGuide, relatedGuides, sectionId } from '../../content/guides';
import usePageMeta from '../../hooks/usePageMeta';
import { formatDate } from '../../components/jobFormat';

function Block({ block }) {
  if (typeof block === 'string') return <p>{block}</p>;
  if (block.ol) {
    return (
      <ol>
        {block.ol.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ol>
    );
  }
  return (
    <ul>
      {block.ul.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

export default function GuideDetailPage() {
  const { slug } = useParams();
  const guide = getGuide(slug);
  usePageMeta(guide?.title || 'Không tìm thấy bài viết', guide?.summary, { noindex: !guide, type: guide ? 'article' : 'website' });

  if (!guide) {
    return (
      <ErrorState headingLevel={1} title="Không tìm thấy bài viết" message="Bài viết có thể đã đổi đường dẫn. Xem danh sách các bài trong cẩm nang.">
        <Link to="/guides">
          <Button type="primary">Về cẩm nang</Button>
        </Link>
      </ErrorState>
    );
  }

  return (
    <div>
      <Breadcrumb items={[{ label: 'Trang chủ', to: '/' }, { label: 'Cẩm nang', to: '/guides' }, { label: guide.title }]} />
      <div className="article-layout">
        <aside className="article-toc" aria-label="Mục lục">
          <span className="label">Mục lục</span>
          <ol>
            {guide.sections.map((s, i) => (
              <li key={s.heading}>
                <a href={`#${sectionId(i)}`}>{s.heading}</a>
              </li>
            ))}
          </ol>
        </aside>

        <article className="article">
          <header>
            <Chip>{guide.tag}</Chip>
            <h1>{guide.title}</h1>
            <p className="article__lead">{guide.summary}</p>
            <p className="muted">
              {formatDate(guide.publishedAt)} · {guide.readMinutes} phút đọc
            </p>
          </header>
          {guide.sections.map((s, i) => (
            <section key={s.heading} id={sectionId(i)}>
              <h2>{s.heading}</h2>
              {s.body.map((block, j) => (
                <Block key={j} block={block} />
              ))}
            </section>
          ))}
          <footer className="article__foot">
            <p>
              Sẵn sàng áp dụng? <Link to="/jobs">Xem các việc làm đang tuyển</Link> hoặc{' '}
              <Link to="/register">tạo tài khoản</Link> để xem điểm phù hợp với từng tin.
            </p>
          </footer>
        </article>
      </div>

      <section className="home-section" aria-labelledby="related-title">
        <div className="section-head">
          <h2 id="related-title">Bài viết liên quan</h2>
          <Link to="/guides">Xem tất cả</Link>
        </div>
        <div className="guide-grid">
          {relatedGuides(guide.slug).map((g) => (
            <GuideCard key={g.slug} guide={g} />
          ))}
        </div>
      </section>
    </div>
  );
}
