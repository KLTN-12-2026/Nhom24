import { z } from 'zod';
import { AI, JOB_CATEGORY } from '../../config/constants.js';
import { emptyToUndefined, objectIdSchema } from '../../utils/queryHelpers.js';

const limitField = z.coerce
  .number({ invalid_type_error: 'limit không hợp lệ' })
  .int('limit không hợp lệ')
  .min(1, 'limit tối thiểu là 1')
  .default(AI.DEFAULT_LIMIT)
  .transform((n) => Math.min(n, AI.MAX_LIMIT));

export const jobIdParamsSchema = z.object({ jobId: objectIdSchema });

export const recommendationsQuerySchema = z.object({
  limit: limitField,
  category: emptyToUndefined(
    z.enum(JOB_CATEGORY, { errorMap: () => ({ message: 'Ngành nghề không hợp lệ' }) }).optional(),
  ),
  city: emptyToUndefined(z.string().trim().max(100).optional()),
});

export const candidatesForJobQuerySchema = z.object({
  limit: limitField,
  minScore: emptyToUndefined(
    z.coerce
      .number({ invalid_type_error: 'minScore không hợp lệ' })
      .min(0, 'minScore tối thiểu là 0')
      .max(100, 'minScore tối đa là 100')
      .default(0),
  ),
});

export const adviceIdParamsSchema = z.object({ id: objectIdSchema });

const optionalText = (max, label) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string({ invalid_type_error: `${label} không hợp lệ` }).trim().max(max, `${label} tối đa ${max} ký tự`).optional(),
  );

export const createAdviceBodySchema = z.object({
  targetRole: optionalText(100, 'Vị trí mục tiêu'),
  targetCategory: emptyToUndefined(
    z.enum(JOB_CATEGORY, { errorMap: () => ({ message: 'Ngành nghề không hợp lệ' }) }).optional(),
  ),
  refresh: z.boolean({ invalid_type_error: 'refresh không hợp lệ' }).optional(),
});
