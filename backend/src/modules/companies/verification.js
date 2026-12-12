import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { Company, User } from '../../models/index.js';
import { assertEmailVerified } from '../../middlewares/verified.js';
import { ApiError } from '../../utils/ApiError.js';
import { toPrivateCompanyDto } from './dto.js';
import { createNotification } from '../notifications/service.js';

const LICENSE_DIR = path.join(env.UPLOAD_DIR, 'private', 'licenses');
const MAX_ADMINS_NOTIFIED = 20;

/** Chỉ xóa / phục vụ file nằm trong thư mục giấy phép (chặn đường dẫn lạ trong DB) */
export function licenseFileOf(storedPath) {
  if (!storedPath) return null;
  const file = path.resolve(env.UPLOAD_DIR, storedPath);
  return file.startsWith(LICENSE_DIR + path.sep) ? file : null;
}

export async function removeLicenseFile(storedPath) {
  const file = licenseFileOf(storedPath);
  if (file) await fs.rm(file, { force: true });
}

const toStoredPath = (absolute) => path.relative(env.UPLOAD_DIR, absolute).split(path.sep).join('/');

/**
 * POST /companies/me/verification: gửi mã số thuế + giấy phép kinh doanh để admin duyệt.
 * Trạng thái unverified | rejected -> pending; đang pending thì được thay hồ sơ. Công ty đã verified không gửi lại.
 */
export async function submitVerification(user, { taxCode }, file) {
  try {
    assertEmailVerified(user);
    const company = await Company.findOne({ ownerId: user.id });
    if (!company) throw new ApiError('NOT_FOUND', 'Không tìm thấy hồ sơ công ty của bạn');
    if (company.verificationStatus === 'verified') {
      throw new ApiError('CONFLICT', 'Công ty đã được xác minh, không cần gửi lại hồ sơ');
    }
    if (!file && !company.businessLicense?.storedPath) {
      throw new ApiError('VALIDATION_ERROR', 'Vui lòng tải lên giấy phép kinh doanh', [
        { field: 'license', message: 'Giấy phép kinh doanh là bắt buộc' },
      ]);
    }
    const duplicate = await Company.exists({
      _id: { $ne: company._id },
      taxCode,
      verificationStatus: { $in: ['pending', 'verified'] },
    });
    if (duplicate) {
      throw new ApiError('CONFLICT', 'Mã số thuế này đã được dùng bởi một công ty khác', [
        { field: 'taxCode', message: 'Mã số thuế đã được đăng ký' },
      ]);
    }

    const oldPath = company.businessLicense?.storedPath;
    company.taxCode = taxCode;
    if (file) {
      company.businessLicense = {
        originalName: file.originalname,
        storedPath: toStoredPath(file.path),
        mimeType: file.mimetype,
        size: file.size,
        uploadedAt: new Date(),
      };
    }
    company.verificationStatus = 'pending';
    company.verificationNote = undefined;
    company.verificationSubmittedAt = new Date();
    company.verificationReviewedAt = undefined;
    company.verificationReviewedBy = undefined;
    await company.save();
    if (file && oldPath) await removeLicenseFile(oldPath);

    const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').limit(MAX_ADMINS_NOTIFIED);
    await Promise.all(
      admins.map((admin) =>
        createNotification({
          userId: admin._id,
          type: 'system',
          title: 'Có hồ sơ xác minh công ty mới',
          message: `Công ty "${company.name}" vừa gửi hồ sơ xác minh, đang chờ duyệt.`,
          link: '/admin/companies',
          meta: { companyId: company.id },
        }),
      ),
    );
    return toPrivateCompanyDto(company);
  } catch (err) {
    // Hồ sơ không được nhận thì không để lại file mồ côi
    if (file) await fs.rm(file.path, { force: true }).catch(() => {});
    throw err;
  }
}
