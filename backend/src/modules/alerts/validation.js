import { z } from 'zod';
import {
  ALERTS,
  EMPLOYMENT_TYPE,
  JOB_CATEGORY,
  LEVEL,
  SAVED_SEARCH_FREQUENCY,
  WORK_MODE,
} from '../../config/constants.js';
import { objectIdSchema, paginationFields } from '../../utils/queryHelpers.js';

const enumOf = (label, values) => z.enum(values, { errorMap: () => ({ message: `${label} không hợp lệ` }) });
const multi = (label, values) => z.array(enumOf(label, values)).max(10, `Tối đa 10 giá trị cho ${label}`);

// Chỉ nhận các khóa lọc của GET /jobs mà tìm kiếm đã lưu hỗ trợ (CONTRACT 6.13); khóa lạ bị từ chối
export const filtersSchema = z
  .object({
    q: z.string().trim().max(100, 'Từ khóa tối đa 100 ký tự'),
    city: z.string().trim().max(100),
    category: multi('Ngành nghề', JOB_CATEGORY),
    level: multi('Cấp bậc', LEVEL),
    employmentType: multi('Loại hình công việc', EMPLOYMENT_TYPE),
    workMode: multi('Hình thức làm việc', WORK_MODE),
    salaryMin: z.number({ invalid_type_error: 'Mức lương không hợp lệ' }).min(0, 'Mức lương không được âm'),
    salaryMax: z.number({ invalid_type_error: 'Mức lương không hợp lệ' }).min(0, 'Mức lương không được âm'),
  })
  .partial()
  .strict('Bộ lọc có trường không được hỗ trợ');

const name = z
  .string({ required_error: 'Tên là bắt buộc', invalid_type_error: 'Tên không hợp lệ' })
  .trim()
  .min(1, 'Tên là bắt buộc')
  .max(ALERTS.SEARCH_NAME_MAX, `Tên tối đa ${ALERTS.SEARCH_NAME_MAX} ký tự`);
const frequency = enumOf('Tần suất', SAVED_SEARCH_FREQUENCY);

export const createSearchSchema = z.object({
  name,
  filters: filtersSchema,
  frequency: frequency.default('instant'),
});

export const updateSearchSchema = z
  .object({ name, filters: filtersSchema, frequency })
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const idParamsSchema = z.object({ id: objectIdSchema });
export const listQuerySchema = z.object({ ...paginationFields });

export const unsubscribeSchema = z.object({
  token: z.string({ required_error: 'Thiếu token' }).trim().min(20, 'Token không hợp lệ').max(200, 'Token không hợp lệ'),
});

export const settingsSchema = z
  .object({
    inApp: z.boolean(),
    email: z.boolean(),
    newJobs: z.boolean(),
    followedCompanies: z.boolean(),
  })
  .partial()
  .strict('Cài đặt có trường không được hỗ trợ')
  .refine((d) => Object.keys(d).length > 0, { message: 'Cần ít nhất một cài đặt để cập nhật' });
