import { SITEMAP } from '../../config/constants.js';
import { buildRobots, buildSitemap } from './service.js';

const cache = () => `public, max-age=${SITEMAP.CACHE_SECONDS}`;

// Lỗi CSDL: 503 để công cụ tìm kiếm thử lại sau, không làm sập server
export async function sitemap(req, res) {
  try {
    const xml = await buildSitemap();
    res.type('application/xml').set('Cache-Control', cache()).send(xml);
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') console.error(`[seo] không dựng được sitemap: ${err.message}`);
    res.status(503).type('text/plain').set('Retry-After', '300').send('Sitemap tạm thời chưa sẵn sàng');
  }
}

export const robots = (req, res) => res.type('text/plain').set('Cache-Control', cache()).send(buildRobots());
