// 8 bài cẩm nang nghề nghiệp. Mỗi bài: { slug, title, summary, tag, publishedAt, sections: [{ heading, body }] }
// `body` là mảng khối: chuỗi (đoạn văn), { ul: [...] } (danh sách chấm) hoặc { ol: [...] } (danh sách số).
import kyNangSinhVien from './kyNangSinhVien';
import loTrinhBackend from './loTrinhBackend';
import loTrinhDataAi from './loTrinhDataAi';
import loTrinhFrontend from './loTrinhFrontend';
import luaDao from './luaDao';
import phongVan from './phongVan';
import thuongLuong from './thuongLuong';
import vietCv from './vietCv';

const WORDS_PER_MINUTE = 200;

const blockText = (block) => (typeof block === 'string' ? block : (block.ul || block.ol || []).join(' '));

export const sectionId = (index) => `muc-${index + 1}`;

function withMeta(guide) {
  const text = guide.sections.flatMap((s) => [s.heading, ...s.body.map(blockText)]).join(' ');
  const words = text.split(/\s+/).filter(Boolean).length;
  return { ...guide, words, readMinutes: Math.max(1, Math.round(words / WORDS_PER_MINUTE)) };
}

// Mới nhất trước
export const GUIDES = [vietCv, phongVan, thuongLuong, loTrinhFrontend, loTrinhBackend, loTrinhDataAi, luaDao, kyNangSinhVien]
  .map(withMeta)
  .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

export const getGuide = (slug) => GUIDES.find((g) => g.slug === slug);

// Bài liên quan: ưu tiên cùng nhóm, sau đó theo thứ tự mới nhất
export function relatedGuides(slug, count = 3) {
  const current = getGuide(slug);
  return GUIDES.filter((g) => g.slug !== slug)
    .sort((a, b) => Number(b.tag === current?.tag) - Number(a.tag === current?.tag))
    .slice(0, count);
}
