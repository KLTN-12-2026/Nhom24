import { SITEMAP } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { Company, Job } from '../../models/index.js';
import { openJobFilter } from '../jobs/service.js';

// Sơ đồ trang và robots.txt (CONTRACT 8.10, v1.24). Chỉ liệt kê trang công khai; tin hết hạn / chưa duyệt không có mặt.

export const siteUrl = () => (env.SITE_URL || env.CLIENT_URL).replace(/\/+$/, '');

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = (s) => String(s).replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);

const entry = (path, { lastmod, changefreq, priority } = {}) =>
  [
    '  <url>',
    `    <loc>${escapeXml(siteUrl() + path)}</loc>`,
    lastmod ? `    <lastmod>${new Date(lastmod).toISOString()}</lastmod>` : null,
    changefreq ? `    <changefreq>${changefreq}</changefreq>` : null,
    priority ? `    <priority>${priority}</priority>` : null,
    '  </url>',
  ]
    .filter(Boolean)
    .join('\n');

/** Mọi địa chỉ công khai, tối đa SITEMAP.MAX_URLS: trang tĩnh, cẩm nang, công ty đang tuyển, tin còn hạn (mới nhất trước) */
export async function collectUrls() {
  const fixed = [
    ...SITEMAP.STATIC_PATHS.map((path) => ({ path, changefreq: path === '/' || path === '/jobs' ? 'daily' : 'weekly', priority: path === '/' ? '1.0' : '0.6' })),
    ...SITEMAP.GUIDE_SLUGS.map((slug) => ({ path: `/guides/${slug}`, changefreq: 'monthly', priority: '0.5' })),
  ];
  const room = Math.max(0, SITEMAP.MAX_URLS - fixed.length);

  const jobs = await Job.find(openJobFilter()).select('updatedAt companyId').sort({ publishedAt: -1, createdAt: -1 }).limit(room).lean();
  const companyIds = [...new Set(jobs.map((j) => String(j.companyId)))];
  const companies = await Company.find({ _id: { $in: companyIds } }).select('updatedAt').lean();

  const urls = [
    ...fixed,
    ...companies.map((c) => ({ path: `/companies/${c._id}`, lastmod: c.updatedAt, changefreq: 'weekly', priority: '0.6' })),
    ...jobs.map((j) => ({ path: `/jobs/${j._id}`, lastmod: j.updatedAt, changefreq: 'daily', priority: '0.8' })),
  ];
  return urls.slice(0, SITEMAP.MAX_URLS);
}

// Truy vấn tới 45.000 tin cho mỗi lần bot ghé là tốn: giữ bản dựng gần nhất vài phút (test không dùng cache)
const MEMO_MS = 5 * 60 * 1000;
let memo = null;

export async function buildSitemap() {
  if (!env.isTest && memo && Date.now() - memo.at < MEMO_MS) return memo.xml;
  const urls = await collectUrls();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => entry(u.path, u)).join('\n')}\n</urlset>\n`;
  memo = { xml, at: Date.now() };
  return xml;
}

export function buildRobots() {
  return [
    'User-agent: *',
    'Allow: /',
    ...SITEMAP.DISALLOW.map((p) => `Disallow: ${p}`),
    '',
    `Sitemap: ${siteUrl()}/sitemap.xml`,
    '',
  ].join('\n');
}
