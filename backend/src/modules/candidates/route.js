import { Router } from 'express';
import { auth } from '../../middlewares/auth.js';
import { aiLimiter, engagementLimiter, imageUploadLimiter } from '../../middlewares/rateLimit.js';
import * as alerts from '../alerts/controller.js';
import { createSearchSchema, idParamsSchema, listQuerySchema, updateSearchSchema } from '../alerts/validation.js';
import { role } from '../../middlewares/role.js';
import { processImageUpload, uploadAvatar, uploadCv } from '../../middlewares/upload.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './controller.js';
import { cvOptionsSchema, jobIdParamsSchema, savedJobsQuerySchema, updateProfileSchema } from './validation.js';

const router = Router();

router.use(auth, role('candidate'));

router.get('/me', controller.getMe);
router.put('/me', validate({ body: updateProfileSchema }), controller.updateMe);

// CV (mục 7.6, 8.2). POST chịu AI_RATE_LIMIT_PER_HOUR; aiLimiter đứng trước uploadCv để request bị chặn không ghi file
router.post(
  '/me/cv',
  aiLimiter,
  uploadCv,
  validate({ query: cvOptionsSchema, body: cvOptionsSchema }),
  controller.uploadCv,
);
router.post(
  '/me/cv/reparse',
  aiLimiter,
  validate({ query: cvOptionsSchema, body: cvOptionsSchema }),
  controller.reparseCv,
);
router.get('/me/cv/parsed', controller.getParsedCv);
// Không gọi LLM nhưng tính lại embedding nên vẫn chịu aiLimiter như các route /me/cv*
router.post(
  '/me/cv/apply-parsed',
  aiLimiter,
  validate({ query: cvOptionsSchema, body: cvOptionsSchema }),
  controller.applyParsedCv,
);
router.delete('/me/cv', controller.deleteCv);
router.get('/me/cv/download', controller.downloadCv);

// v1.22: ảnh đại diện (mục 8.14); chỉ chủ hồ sơ vì chỉ có /me
router.post('/me/avatar', imageUploadLimiter, uploadAvatar, processImageUpload('avatars', 'avatar'), controller.setAvatar);
router.delete('/me/avatar', engagementLimiter, controller.removeAvatar);

router.get('/me/saved-jobs', validate({ query: savedJobsQuerySchema }), controller.listSavedJobs);
router.post('/me/saved-jobs/:jobId', validate({ params: jobIdParamsSchema }), controller.saveJob);
router.delete('/me/saved-jobs/:jobId', validate({ params: jobIdParamsSchema }), controller.unsaveJob);

// v1.19: công ty đang theo dõi và tìm kiếm đã lưu (báo việc mới)
router.get('/me/followed-companies', validate({ query: listQuerySchema }), alerts.listFollowed);
router.get('/me/saved-searches', validate({ query: listQuerySchema }), alerts.listSearches);
router.post('/me/saved-searches', engagementLimiter, validate({ body: createSearchSchema }), alerts.createSearch);
router.patch(
  '/me/saved-searches/:id',
  engagementLimiter,
  validate({ params: idParamsSchema, body: updateSearchSchema }),
  alerts.updateSearch,
);
router.delete('/me/saved-searches/:id', engagementLimiter, validate({ params: idParamsSchema }), alerts.deleteSearch);

export default router;
