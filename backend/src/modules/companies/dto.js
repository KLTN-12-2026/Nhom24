import { toDto } from '../../utils/serialize.js';

// Trường xác minh chỉ chủ công ty và admin được thấy; công khai chỉ có cờ `verified`
const PRIVATE_FIELDS = [
  'taxCode',
  'businessLicense',
  'verificationStatus',
  'verificationNote',
  'verificationSubmittedAt',
  'verificationReviewedAt',
  'verificationReviewedBy',
  'imageChanges',
];

const withoutSearchFields = (dto) => {
  delete dto.ownerId;
  delete dto.nameSearch;
  delete dto.descriptionSearch;
  return dto;
};

const safeLicense = (license) =>
  license?.storedPath || license?.originalName
    ? {
        originalName: license.originalName ?? null,
        mimeType: license.mimeType ?? null,
        size: license.size ?? null,
        uploadedAt: license.uploadedAt ?? null,
      }
    : null;

/** Thông tin công ty công khai: không lộ ownerId, mã số thuế, giấy phép; chỉ có cờ `verified` */
export function toCompanyDto(company) {
  const dto = withoutSearchFields(toDto(company));
  dto.verified = dto.verificationStatus === 'verified';
  for (const field of PRIVATE_FIELDS) delete dto[field];
  return dto;
}

/** Dành cho chủ công ty và admin: có trạng thái xác minh, mã số thuế, thông tin giấy phép (không có đường dẫn file) */
export function toPrivateCompanyDto(company) {
  const dto = withoutSearchFields(toDto(company));
  dto.verified = dto.verificationStatus === 'verified';
  dto.verificationStatus ??= 'unverified';
  dto.imageChanges ??= [];
  dto.businessLicense = safeLicense(dto.businessLicense);
  delete dto.verificationReviewedBy;
  return dto;
}

/** Bản tóm tắt gắn vào tin tuyển dụng / đơn ứng tuyển */
export const toCompanySummary = (company) =>
  company
    ? {
        id: company.id,
        name: company.name,
        logoPath: company.logoPath ?? null,
        city: company.city ?? null,
        industry: company.industry ?? null,
        verified: company.verificationStatus === 'verified',
      }
    : null;
