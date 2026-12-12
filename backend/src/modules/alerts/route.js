import { Router } from 'express';
import { verifyLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './controller.js';
import { unsubscribeSchema } from './validation.js';

// Gắn tại /alerts. Theo dõi công ty, tìm kiếm đã lưu và cài đặt thông báo nằm ở route của companies, candidates, notifications.
const router = Router();

// Công khai: người nhận thư bấm liên kết, không cần đăng nhập
router.post('/unsubscribe', verifyLimiter, validate({ body: unsubscribeSchema }), controller.unsubscribe);

export default router;
