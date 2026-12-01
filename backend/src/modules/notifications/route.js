import { Router } from 'express';
import { auth } from '../../middlewares/auth.js';
import { engagementLimiter } from '../../middlewares/rateLimit.js';
import * as alertsController from '../alerts/controller.js';
import { settingsSchema } from '../alerts/validation.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './controller.js';
import { idParamsSchema, listQuerySchema } from './validation.js';

const router = Router();

router.use(auth);
router.get('/', validate({ query: listQuerySchema }), controller.list);
router.patch('/read-all', controller.markAllRead);
// v1.19: cài đặt thông báo của chính mình
router.get('/settings', alertsController.getSettings);
router.patch('/settings', engagementLimiter, validate({ body: settingsSchema }), alertsController.updateSettings);
router.patch('/:id/read', validate({ params: idParamsSchema }), controller.markRead);

export default router;
