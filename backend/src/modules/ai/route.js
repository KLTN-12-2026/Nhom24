import { Router } from 'express';
import { auth } from '../../middlewares/auth.js';
import { aiLimiter } from '../../middlewares/rateLimit.js';
import { role } from '../../middlewares/role.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './controller.js';
import {
  adviceIdParamsSchema,
  candidatesForJobQuerySchema,
  createAdviceBodySchema,
  jobIdParamsSchema,
  recommendationsQuerySchema,
} from './validation.js';
import {
  answerBodySchema,
  coverLetterBodySchema,
  cvReviewBodySchema,
  interviewSetBodySchema,
  interviewSetIdParamsSchema,
  interviewSetQuerySchema,
} from './tools.validation.js';

const router = Router();

router.use(auth);

// Kiểm tra vai trò trước aiLimiter để request sai quyền không tốn lượt dùng AI (aiLimiter cần req.user nên đặt sau auth)
router.get(
  '/recommendations',
  role('candidate'),
  aiLimiter,
  validate({ query: recommendationsQuerySchema }),
  controller.recommendations,
);
router.get(
  '/match/:jobId',
  role('candidate'),
  aiLimiter,
  validate({ params: jobIdParamsSchema }),
  controller.matchJob,
);
router.get(
  '/candidates-for-job/:jobId',
  role('employer'),
  aiLimiter,
  validate({ params: jobIdParamsSchema, query: candidatesForJobQuerySchema }),
  controller.candidatesForJob,
);

// Chỉ POST tốn lượt AI nên chỉ POST gắn aiLimiter; xem lịch sử vẫn dùng được khi đã hết lượt
router.post(
  '/advice',
  role('candidate'),
  aiLimiter,
  validate({ body: createAdviceBodySchema }),
  controller.createAdvice,
);
router.get('/advice', role('candidate'), controller.listAdvice);
router.get('/advice/:id', role('candidate'), validate({ params: adviceIdParamsSchema }), controller.getAdvice);

// Công cụ AI cho ứng viên (v1.21, mục 8.13). POST: hạn mức giờ (aiLimiter) rồi hạn mức ngày (trong service, chỉ tính khi gọi LLM).
// GET chỉ đọc dữ liệu đã lưu nên không tốn lượt.
router.get('/usage', role('candidate'), controller.aiUsage);
router.post('/cv-reviews', role('candidate'), aiLimiter, validate({ body: cvReviewBodySchema }), controller.createCvReview);
router.post(
  '/cover-letters',
  role('candidate'),
  aiLimiter,
  validate({ body: coverLetterBodySchema }),
  controller.createCoverLetter,
);
router.post(
  '/interview-sets',
  role('candidate'),
  aiLimiter,
  validate({ body: interviewSetBodySchema }),
  controller.createInterviewSet,
);
router.get('/interview-sets', role('candidate'), validate({ query: interviewSetQuerySchema }), controller.listInterviewSets);
router.get(
  '/interview-sets/:id',
  role('candidate'),
  validate({ params: interviewSetIdParamsSchema }),
  controller.getInterviewSet,
);
router.post(
  '/interview-sets/:id/answers',
  role('candidate'),
  aiLimiter,
  validate({ params: interviewSetIdParamsSchema, body: answerBodySchema }),
  controller.answerQuestion,
);

export default router;
