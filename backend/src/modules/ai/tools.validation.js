import { z } from 'zod';
import { AI_TOOLS } from '../../config/constants.js';
import { objectIdSchema } from '../../utils/queryHelpers.js';

const refresh = z.boolean({ invalid_type_error: 'refresh không hợp lệ' }).optional();

export const cvReviewBodySchema = z.object({ jobId: objectIdSchema, refresh });

export const coverLetterBodySchema = z.object({
  jobId: objectIdSchema,
  tone: z.enum(AI_TOOLS.TONES, { errorMap: () => ({ message: 'Giọng văn không hợp lệ' }) }).default('formal'),
  length: z.enum(AI_TOOLS.LENGTHS, { errorMap: () => ({ message: 'Độ dài không hợp lệ' }) }).default('medium'),
  refresh,
});

export const interviewSetBodySchema = z.object({ jobId: objectIdSchema, refresh });

export const interviewSetQuerySchema = z.object({
  jobId: z.preprocess((v) => (v === '' ? undefined : v), objectIdSchema.optional()),
});

export const interviewSetIdParamsSchema = z.object({ id: objectIdSchema });

export const answerBodySchema = z.object({
  questionId: z
    .string({ required_error: 'Thiếu mã câu hỏi' })
    .trim()
    .regex(/^q\d{1,2}$/, 'Mã câu hỏi không hợp lệ'),
  answer: z
    .string({ required_error: 'Hãy nhập câu trả lời' })
    .trim()
    .min(AI_TOOLS.ANSWER_MIN, `Câu trả lời tối thiểu ${AI_TOOLS.ANSWER_MIN} ký tự`)
    .max(AI_TOOLS.ANSWER_MAX, `Câu trả lời tối đa ${AI_TOOLS.ANSWER_MAX} ký tự`),
});
