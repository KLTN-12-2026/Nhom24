import fs from 'node:fs/promises';
import { Router } from 'express';
import { auth, optionalAuth } from '../../middlewares/auth.js';
import { engagementLimiter, imageUploadLimiter } from '../../middlewares/rateLimit.js';
import * as alerts from '../alerts/controller.js';
import { role } from '../../middlewares/role.js';
import { processImageUpload, uploadCover, uploadLicense, uploadLogo } from '../../middlewares/upload.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './controller.js';
import { idParamsSchema, listQuerySchema, updateCompanySchema, verificationBodySchema } from './validation.js';

const router = Router();

// Validate hỏng sau khi multer đã ghi file thì xóa file rồi chuyển lỗi đi tiếp
// eslint-disable-next-line no-unused-vars
const removeUploadOnError = async (err, req, res, next) => {
  if (req.file) await fs.rm(req.file.path, { force: true }).catch(() => {});
  next(err);
};

router.get('/', optionalAuth, validate({ query: listQuerySchema }), controller.list);
// /me phải đứng trước /:id
router.get('/me', auth, role('employer'), controller.getMine);
router.put('/me', auth, role('employer'), validate({ body: updateCompanySchema }), controller.updateMine);
// v1.22: ảnh công khai (mục 8.14). Giới hạn tần suất đứng trước multer để request bị chặn không đọc file
router.post('/me/logo', auth, role('employer'), imageUploadLimiter, uploadLogo, processImageUpload('logos', 'logo'), controller.setLogo);
router.delete('/me/logo', auth, role('employer'), engagementLimiter, controller.removeLogo);
router.post('/me/cover', auth, role('employer'), imageUploadLimiter, uploadCover, processImageUpload('covers', 'cover'), controller.setCover);
router.delete('/me/cover', auth, role('employer'), engagementLimiter, controller.removeCover);
// Multer chạy trước nên taxCode nằm trong req.body; validate lỗi thì controller không chạy và file được dọn ở bước sau
router.post(
  '/me/verification',
  auth,
  role('employer'),
  uploadLicense,
  validate({ body: verificationBodySchema }),
  controller.submitVerification,
  removeUploadOnError,
);
router.get('/:id/logo', validate({ params: idParamsSchema }), controller.getLogo);
router.get('/:id', optionalAuth, validate({ params: idParamsSchema }), controller.getPublic);
// v1.19: theo dõi công ty
router.post('/:id/follow', auth, role('candidate'), engagementLimiter, validate({ params: idParamsSchema }), alerts.follow);
router.delete('/:id/follow', auth, role('candidate'), engagementLimiter, validate({ params: idParamsSchema }), alerts.unfollow);

/** Gắn tại /employer: GET /employer/stats */
export const employerRouter = Router();
employerRouter.get('/stats', auth, role('employer'), controller.employerStats);

export default router;
