import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import * as controller from './controller.js';
import { skillsQuerySchema } from './validation.js';

const router = Router();

router.get('/meta/skills', validate({ query: skillsQuerySchema }), controller.skills);
router.get('/meta/cities', controller.cities);
router.get('/meta/provinces', controller.provinces);
router.get('/meta/industries', controller.industries);
router.get('/meta/stats', controller.stats);
router.get('/meta/enums', controller.enums);
router.get('/health', controller.health);

export default router;
