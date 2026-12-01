import { Link } from 'react-router-dom';
import Chip from './Chip';
import { formatDate } from './jobFormat';

// Thẻ bài cẩm nang: nhóm, tiêu đề, tóm tắt, thời gian đọc
export default function GuideCard({ guide }) {
  return (
    <article className="guide-card">
      <Chip tone="plain">{guide.tag}</Chip>
      <h3>
        <Link to={`/guides/${guide.slug}`}>{guide.title}</Link>
      </h3>
      <p>{guide.summary}</p>
      <span className="guide-card__meta">
        {formatDate(guide.publishedAt)} · {guide.readMinutes} phút đọc
      </span>
    </article>
  );
}
