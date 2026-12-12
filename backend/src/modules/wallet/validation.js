import { z } from 'zod';
import { WALLET } from '../../config/constants.js';
import { emptyToUndefined, objectIdSchema, paginationFields } from '../../utils/queryHelpers.js';

const day = emptyToUndefined(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD').refine((v) => !Number.isNaN(Date.parse(v)), 'Ngày không hợp lệ').optional());
const orderStatus = emptyToUndefined(z.enum(WALLET.ORDER_STATUS, { errorMap: () => ({ message: 'Trạng thái đơn không hợp lệ' }) }).optional());
const txType = emptyToUndefined(z.enum(WALLET.TX_TYPES, { errorMap: () => ({ message: 'Loại giao dịch không hợp lệ' }) }).optional());

export const idParamsSchema = z.object({ id: objectIdSchema });

export const createOrderBodySchema = z.object({
  packageId: z.string({ required_error: 'Hãy chọn gói nạp' }).trim().min(1, 'Hãy chọn gói nạp').max(30, 'Gói nạp không hợp lệ'),
});

export const ordersQuerySchema = z.object({ status: orderStatus, ...paginationFields });
export const transactionsQuerySchema = z.object({ type: txType, ...paginationFields });

export const mockPayBodySchema = z.object({
  orderId: objectIdSchema,
  outcome: z.enum(['success', 'failed'], { errorMap: () => ({ message: 'outcome phải là success hoặc failed' }) }),
});

export const adminOrdersQuerySchema = z.object({
  userId: emptyToUndefined(objectIdSchema.optional()),
  q: z.string().trim().max(100, 'Từ khóa tối đa 100 ký tự').optional(),
  status: orderStatus,
  from: day,
  to: day,
  ...paginationFields,
});

export const adminTransactionsQuerySchema = z.object({
  userId: emptyToUndefined(objectIdSchema.optional()),
  q: z.string().trim().max(100, 'Từ khóa tối đa 100 ký tự').optional(),
  type: txType,
  from: day,
  to: day,
  ...paginationFields,
});

export const adjustBodySchema = z.object({
  userId: objectIdSchema,
  points: z
    .number({ required_error: 'Hãy nhập số điểm', invalid_type_error: 'Số điểm phải là số nguyên' })
    .int('Số điểm phải là số nguyên')
    .refine((n) => n !== 0, 'Số điểm phải khác 0')
    .refine((n) => Math.abs(n) <= WALLET.ADJUST_MAX_POINTS, `Tối đa ${WALLET.ADJUST_MAX_POINTS} điểm mỗi lần`),
  reason: z
    .string({ required_error: 'Bắt buộc nhập lý do' })
    .trim()
    .min(3, 'Lý do tối thiểu 3 ký tự')
    .max(300, 'Lý do tối đa 300 ký tự'),
});

export const reportQuerySchema = z.object({
  granularity: emptyToUndefined(z.enum(['day', 'month'], { errorMap: () => ({ message: 'granularity phải là day hoặc month' }) }).default('day')),
  from: day,
  to: day,
});
