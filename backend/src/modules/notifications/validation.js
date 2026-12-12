import { z } from 'zod';
import { objectIdSchema, paginationFields } from '../../utils/queryHelpers.js';

export const listQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'], { errorMap: () => ({ message: 'unreadOnly phải là true hoặc false' }) })
    .optional()
    .transform((v) => v === 'true'),
  ...paginationFields,
});

export const idParamsSchema = z.object({ id: objectIdSchema });
