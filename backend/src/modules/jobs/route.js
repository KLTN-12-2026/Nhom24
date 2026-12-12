import { Router } from 'express';
import { auth, optionalAuth } from '../../middlewares/auth.js';
import { role } from '../../middlewares/role.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './controller.js';
import {
  createJobSchema,
  employerListQuerySchema,
  idParamsSchema,
  listQuerySchema,
  reportBodySchema,
  statusBodySchema,
  updateJobSchema,
} from './validation.js';

const router = Router();

router.get('/', optionalAuth, validate({ query: listQuerySchema }), controller.list);
router.get('/:id', optionalAuth, validate({ params: idParamsSchema }), controller.getById);
router.post(
  '/:id/report',
  auth,
  validate({ params: idParamsSchema, body: reportBodySchema }),
  controller.report,
);
router.post('/', auth, role('employer'), validate({ body: createJobSchema }), controller.create);
router.put(
  '/:id',
  auth,
  role('employer'),
  validate({ params: idParamsSchema, body: updateJobSchema }),
  controller.update,
);
router.patch(
  '/:id/status',
  auth,
  role('employer'),
  validate({ params: idParamsSchema, body: statusBodySchema }),
  controller.changeStatus,
);
router.delete('/:id', auth, role('employer'), validate({ params: idParamsSchema }), controller.remove);

/** Gắn tại /employer: GET /employer/jobs */
export const employerRouter = Router();
employerRouter.get(
  '/jobs',
  auth,
  role('employer'),
  validate({ query: employerListQuerySchema }),
  controller.listMine,
);

export default router;
