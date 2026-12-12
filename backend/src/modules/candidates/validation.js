import { z } from 'zod';
import { EDUCATION, JOB_CATEGORY, LEVEL, SKILL_LEVEL, SKILL_TYPE } from '../../config/constants.js';
import { phoneSchema } from '../../utils/phone.js';
import { objectIdSchema, paginationFields } from '../../utils/queryHelpers.js';

const required = (label) => ({
  required_error: `${label} là bắt buộc`,
  invalid_type_error: `${label} không hợp lệ`,
});

// null nghĩa là "xóa giá trị" (service sẽ bỏ trường đó)
const str = (max) => z.string().trim().max(max, `Tối đa ${max} ký tự`).nullish();
const enumOf = (label, values) => z.enum(values, { errorMap: () => ({ message: `${label} không hợp lệ` }) });
const yearMonth = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Thời gian phải có dạng YYYY-MM')
  .nullish();
const year = z.number().int('Năm không hợp lệ').min(1950, 'Năm không hợp lệ').max(2100, 'Năm không hợp lệ').nullish();

const skillSchema = z.object({
  name: z.string(required('Tên kỹ năng')).trim().min(1, 'Tên kỹ năng là bắt buộc').max(60),
  type: enumOf('Loại kỹ năng', SKILL_TYPE).nullish(),
  level: enumOf('Mức độ kỹ năng', SKILL_LEVEL).nullish(),
});

const experienceSchema = z.object({
  company: str(200),
  title: str(200),
  startDate: yearMonth,
  endDate: yearMonth,
  isCurrent: z.boolean().optional(),
  description: str(5000),
  technologies: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
});

const educationSchema = z.object({
  school: str(200),
  degree: enumOf('Bằng cấp', EDUCATION).nullish(),
  major: str(200),
  startYear: year,
  endYear: year,
  gpa: str(20),
});

const certificationSchema = z.object({
  name: z.string(required('Tên chứng chỉ')).trim().min(1, 'Tên chứng chỉ là bắt buộc').max(200),
  issuer: str(200),
  year,
});

const languageSchema = z.object({
  name: z.string(required('Tên ngôn ngữ')).trim().min(1, 'Tên ngôn ngữ là bắt buộc').max(60),
  level: str(60),
});

// Ngày sinh: không ở tương lai, tuổi 15 đến 80. So theo ngày ở Việt Nam (UTC+7), chuỗi YYYY-MM-DD so sánh được trực tiếp
const dateOfBirth = z.coerce.date({ errorMap: () => ({ message: 'Ngày sinh không hợp lệ' }) }).superRefine((value, ctx) => {
  const date = value.toISOString().slice(0, 10);
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const yearsAgo = (n) => `${Number(today.slice(0, 4)) - n}${today.slice(4)}`;
  let message;
  if (date > today) message = 'Ngày sinh không được ở tương lai';
  else if (date > yearsAgo(15) || date <= yearsAgo(81)) message = 'Ngày sinh không hợp lệ: tuổi phải từ 15 đến 80';
  if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
});

// Không có cv, profileEmbedding, savedJobIds: key lạ bị zod loại bỏ (mục 8.2)
export const updateProfileSchema = z.object({
  // Lưu ở tài khoản (users.fullName); cùng quy tắc với đăng ký, không cho xóa
  fullName: z.string(required('Họ tên')).trim().min(1, 'Họ tên là bắt buộc').max(100, 'Họ tên tối đa 100 ký tự').optional(),
  headline: str(150),
  about: str(5000),
  location: str(100),
  dateOfBirth: dateOfBirth.nullish(),
  targetRole: str(150),
  targetCategory: enumOf('Ngành nghề mục tiêu', JOB_CATEGORY).nullish(),
  expectedSalary: z
    .object({
      min: z.number().min(0).nullish(),
      max: z.number().min(0).nullish(),
      currency: z.string().trim().min(1).max(10).optional(),
    })
    .refine((s) => s.min == null || s.max == null || s.min <= s.max, {
      message: 'Lương mong muốn tối thiểu không được lớn hơn tối đa',
    })
    .nullish(),
  skills: z.array(skillSchema).max(50, 'Tối đa 50 kỹ năng').optional(),
  experiences: z.array(experienceSchema).max(30).optional(),
  educations: z.array(educationSchema).max(20).optional(),
  certifications: z.array(certificationSchema).max(30).optional(),
  languages: z.array(languageSchema).max(20).optional(),
  totalYearsExperience: z.number().min(0, 'Số năm kinh nghiệm không được âm').max(60).nullish(),
  highestEducation: enumOf('Trình độ học vấn', EDUCATION).nullish(),
  primaryField: enumOf('Lĩnh vực chính', JOB_CATEGORY).nullish(),
  seniority: enumOf('Cấp bậc', LEVEL).nullish(),
  isPublic: z.boolean().optional(),
  // v1.14: lưu ở tài khoản (users.phone), không nằm trong hồ sơ; chuỗi rỗng bị bỏ qua
  phone: z.preprocess((v) => (v === '' || v === null ? undefined : v), phoneSchema.optional()),
});

export const jobIdParamsSchema = z.object({ jobId: objectIdSchema });

export const savedJobsQuerySchema = z.object({ ...paginationFields });

// Cờ ghi đè hồ sơ bằng kết quả AI. Nhận true/'true'/'1'; giá trị khác (hoặc thiếu) là false, không bao giờ lỗi
// vì với upload multipart, file đã được lưu trước khi validate chạy.
const flag = z.unknown().transform((v) => v === true || v === 'true' || v === '1');
export const cvOptionsSchema = z.object({ overwrite: flag.optional() });
