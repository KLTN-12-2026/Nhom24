import { z } from 'zod';
import { LIMITS, REPORT_REASON } from '../../config/constants.js';
import {
  EDUCATION,
  EMPLOYMENT_TYPE,
  JOB_CATEGORY,
  JOB_STATUS,
  LEVEL,
  POSTED_WITHIN_DAYS,
  WORK_MODE,
} from '../../config/constants.js';
import { emptyToUndefined, objectIdSchema, paginationFields } from '../../utils/queryHelpers.js';

const required = (label) => ({
  required_error: `${label} là bắt buộc`,
  invalid_type_error: `${label} không hợp lệ`,
});

const text = (label, max) =>
  z.string(required(label)).trim().min(1, `${label} là bắt buộc`).max(max, `${label} tối đa ${max} ký tự`);

const enumOf = (label, values) => z.enum(values, { errorMap: () => ({ message: `${label} không hợp lệ` }) });

const skillInput = z.object({ name: text('Tên kỹ năng', 60) }); // `normalized` do backend tự tính

const salarySchema = z
  .object({
    min: z.number(required('Lương tối thiểu')).min(0, 'Lương không được âm').nullish(),
    max: z.number(required('Lương tối đa')).min(0, 'Lương không được âm').nullish(),
    currency: z.string().trim().min(1).max(10).optional(),
    negotiable: z.boolean().optional(),
  })
  .refine((s) => s.negotiable || s.min == null || s.max == null || s.min <= s.max, {
    message: 'Lương tối thiểu không được lớn hơn lương tối đa',
  });

const jobFields = {
  title: text('Tiêu đề', 200),
  description: text('Mô tả công việc', 10000),
  requirements: text('Yêu cầu', 10000),
  benefits: z.string().trim().max(10000).optional(),
  benefitList: z.array(text('Quyền lợi', 300)).max(30, 'Tối đa 30 quyền lợi').optional(),
  howToApply: z.string().trim().max(2000, 'Cách thức ứng tuyển tối đa 2000 ký tự').optional(),
  category: enumOf('Ngành nghề', JOB_CATEGORY),
  level: enumOf('Cấp bậc', LEVEL),
  employmentType: enumOf('Loại hình công việc', EMPLOYMENT_TYPE),
  workMode: enumOf('Hình thức làm việc', WORK_MODE),
  city: text('Thành phố', 100),
  address: z.string().trim().max(300).optional(),
  salary: salarySchema.optional(),
  requiredSkills: z
    .array(skillInput, required('Kỹ năng bắt buộc'))
    .min(1, 'Cần ít nhất 1 kỹ năng bắt buộc')
    .max(30, 'Tối đa 30 kỹ năng bắt buộc'),
  niceToHaveSkills: z.array(skillInput).max(30, 'Tối đa 30 kỹ năng ưu tiên').optional(),
  minYearsExperience: z.number().min(0, 'Số năm kinh nghiệm không được âm').max(50).optional(),
  maxYearsExperience: z.number().min(0, 'Số năm kinh nghiệm không được âm').max(50).nullish(),
  minEducation: enumOf('Trình độ tối thiểu', EDUCATION).optional(),
  vacancies: z
    .number()
    .int('Số lượng tuyển phải là số nguyên')
    .min(1, 'Số lượng tuyển tối thiểu là 1')
    .max(10000)
    .optional(),
  deadline: z.coerce.date({ errorMap: () => ({ message: 'Hạn nộp hồ sơ không hợp lệ' }) }),
};

const experienceRange = {
  path: ['maxYearsExperience'],
  message: 'Kinh nghiệm tối đa không được nhỏ hơn kinh nghiệm tối thiểu',
};
const hasValidExperience = (d) => d.maxYearsExperience == null || d.minYearsExperience == null || d.maxYearsExperience >= d.minYearsExperience;

export const createJobSchema = z.object(jobFields).refine(hasValidExperience, experienceRange).refine((d) => d.deadline.getTime() > Date.now(), {
  path: ['deadline'],
  message: 'Hạn nộp hồ sơ phải ở tương lai',
});

// PUT: gửi trường nào sửa trường đó
export const updateJobSchema = z.object(jobFields).partial().refine(hasValidExperience, experienceRange);

export const idParamsSchema = z.object({ id: objectIdSchema });

export const statusBodySchema = z.object({
  status: enumOf('Trạng thái', JOB_STATUS),
});

const skillFilter = z.preprocess(
  (v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]),
  z.array(z.string().trim().min(1).max(60)).max(10, 'Tối đa 10 kỹ năng để lọc').optional(),
);

/** Lọc nhiều giá trị:  hoặc một giá trị đơn; chuỗi rỗng coi như không lọc */
const multiFilter = (schema) =>
  z.preprocess((v) => {
    if (v === undefined) return undefined;
    const arr = (Array.isArray(v) ? v : [v]).filter((x) => x !== '');
    return arr.length ? arr : undefined;
  }, z.array(schema).max(10, 'Tối đa 10 giá trị để lọc').optional());

const number = (label) =>
  emptyToUndefined(
    z.coerce
      .number({ invalid_type_error: `${label} không hợp lệ` })
      .min(0, `${label} không được âm`)
      .optional(),
  );

export const listQuerySchema = z
  .object({
    q: z.string().trim().max(100, 'Từ khóa tối đa 100 ký tự').optional(),
    category: multiFilter(enumOf('Ngành nghề', JOB_CATEGORY)),
    city: z.string().trim().max(100).optional(),
    level: multiFilter(enumOf('Cấp bậc', LEVEL)),
    employmentType: multiFilter(enumOf('Loại hình công việc', EMPLOYMENT_TYPE)),
    workMode: multiFilter(enumOf('Hình thức làm việc', WORK_MODE)),
    salaryMin: number('salaryMin'),
    salaryMax: number('salaryMax'),
    experienceMin: number('experienceMin'),
    experienceMax: number('experienceMax'),
    postedWithin: emptyToUndefined(enumOf('Ngày đăng', Object.keys(POSTED_WITHIN_DAYS)).optional()),
    skill: skillFilter,
    sort: emptyToUndefined(enumOf('Cách sắp xếp', ['relevance', 'newest', 'salary', 'deadline']).optional()),
    ...paginationFields,
  })
  .refine((d) => d.salaryMin == null || d.salaryMax == null || d.salaryMin <= d.salaryMax, {
    path: ['salaryMax'],
    message: 'salaryMax không được nhỏ hơn salaryMin',
  })
  .refine((d) => d.experienceMin == null || d.experienceMax == null || d.experienceMin <= d.experienceMax, {
    path: ['experienceMax'],
    message: 'experienceMax không được nhỏ hơn experienceMin',
  });

export const employerListQuerySchema = z.object({
  status: emptyToUndefined(enumOf('Trạng thái', JOB_STATUS).optional()),
  ...paginationFields,
});

export const reportBodySchema = z
  .object({
    reason: z.enum(REPORT_REASON, { errorMap: () => ({ message: 'Lý do báo cáo không hợp lệ' }) }),
    detail: z.string().trim().max(LIMITS.REPORT_DETAIL_MAX, `Chi tiết tối đa ${LIMITS.REPORT_DETAIL_MAX} ký tự`).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.reason === 'other' && !data.detail) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['detail'], message: 'Vui lòng mô tả vấn đề' });
    }
  });
