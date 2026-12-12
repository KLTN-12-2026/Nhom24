import { z } from 'zod';

export const skillsQuerySchema = z.object({
  q: z.string().trim().max(100, 'Từ khóa tối đa 100 ký tự').optional(),
});
