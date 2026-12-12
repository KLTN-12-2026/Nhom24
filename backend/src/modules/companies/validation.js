import { z } from 'zod';
import { COMPANY_SIZE } from '../../config/constants.js';
import { emptyToUndefined, objectIdSchema, paginationFields } from '../../utils/queryHelpers.js';

const optionalText = (max) => z.string().trim().max(max, `Tối đa ${max} ký tự`).optional();

export const updateCompanySchema = z.object({
  name: z.string().trim().min(1, 'Tên công ty là bắt buộc').max(200, 'Tên công ty tối đa 200 ký tự').optional(),
  description: optionalText(10000),
  industry: optionalText(100),
  size: z.enum(COMPANY_SIZE, { errorMap: () => ({ message: 'Quy mô công ty không hợp lệ' }) }).optional(),
  website: optionalText(200),
  address: optionalText(300),
  city: optionalText(100),
  foundedYear: z
    .number()
    .int('Năm thành lập phải là số nguyên')
    .min(1800, 'Năm thành lập không hợp lệ')
    .max(new Date().getFullYear(), 'Năm thành lập không được ở tương lai')
    .nullish(),
  benefits: z.array(z.string().trim().min(1).max(300, 'Mỗi phúc lợi tối đa 300 ký tự')).max(30, 'Tối đa 30 phúc lợi').optional(),
  tags: z.array(z.string().trim().min(1).max(40, 'Mỗi thẻ tối đa 40 ký tự')).max(20, 'Tối đa 20 thẻ').optional(),
  contactEmail: z.union([z.literal(''), z.string().trim().email('Email liên hệ không hợp lệ')]).optional(),
});

export const idParamsSchema = z.object({ id: objectIdSchema });

export const listQuerySchema = z.object({
  q: z.string().trim().max(100, 'Từ khóa tối đa 100 ký tự').optional(),
  industry: emptyToUndefined(z.string().trim().max(100).optional()),
  city: emptyToUndefined(z.string().trim().max(100).optional()),
  sort: emptyToUndefined(z.enum(['relevance', 'jobs'], { errorMap: () => ({ message: 'Cách sắp xếp không hợp lệ' }) }).optional()),
  ...paginationFields,
});

// Mã số thuế Việt Nam: 10 chữ số (doanh nghiệp) hoặc 13 chữ số (đơn vị phụ thuộc, dạng 0123456789-001); bỏ khoảng trắng và dấu gạch
export const taxCodeSchema = z
  .string({ required_error: 'Mã số thuế là bắt buộc', invalid_type_error: 'Mã số thuế không hợp lệ' })
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .refine((v) => /^(\d{10}|\d{13})$/.test(v), 'Mã số thuế gồm 10 hoặc 13 chữ số');

export const verificationBodySchema = z.object({ taxCode: taxCodeSchema });
