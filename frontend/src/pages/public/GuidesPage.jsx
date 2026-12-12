import { useState } from 'react';
import GuideCard from '../../components/GuideCard';
import PageHeader from '../../components/PageHeader';
import { GUIDES } from '../../content/guides';
import usePageMeta from '../../hooks/usePageMeta';

const TAGS = [...new Set(GUIDES.map((g) => g.tag))];

export default function GuidesPage() {
  usePageMeta('Cẩm nang nghề nghiệp', 'Hướng dẫn viết CV, trả lời phỏng vấn, thương lượng lương, lộ trình nghề và cách nhận biết tin tuyển dụng lừa đảo.');
  const [tag, setTag] = useState(null);
  const list = tag ? GUIDES.filter((g) => g.tag === tag) : GUIDES;

  return (
    <div>
      <PageHeader
        title="Cẩm nang nghề nghiệp"
        subtitle="Những bài viết thực tế cho người tìm việc: từ viết CV đến thương lượng lương."
      />
      <div className="tag-filter" role="group" aria-label="Lọc theo nhóm">
        <button type="button" className={`tag-filter__btn${tag === null ? ' is-active' : ''}`} onClick={() => setTag(null)}>
          Tất cả ({GUIDES.length})
        </button>
        {TAGS.map((t) => (
          <button key={t} type="button" className={`tag-filter__btn${tag === t ? ' is-active' : ''}`} onClick={() => setTag(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="guide-grid guide-grid--wide">
        {list.map((g) => (
          <GuideCard key={g.slug} guide={g} />
        ))}
      </div>
    </div>
  );
}
