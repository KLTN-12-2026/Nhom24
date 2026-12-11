import { Router } from 'express';
import * as controller from './controller.js';

const router = Router();

// Chỉ ở gốc máy chủ, không có tiền tố /api/v1 (CONTRACT 8.10)
router.get('/sitemap.xml', controller.sitemap);
router.get('/robots.txt', controller.robots);

export default router;
