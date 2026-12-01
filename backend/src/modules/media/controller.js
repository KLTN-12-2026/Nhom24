import path from 'node:path';
import fs from 'node:fs/promises';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { IMAGE_CONTENT_TYPE, imageFilePath } from '../../utils/images.js';

/** Header an toàn cho ảnh công khai (mục 8.14): không cho trình duyệt đoán kiểu, không chạy script, cache dài vì tên file ngẫu nhiên */
export function sendImageFile(res, file, next) {
  res.set({
    'Content-Type': IMAGE_CONTENT_TYPE[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Disposition': 'inline',
    'Cross-Origin-Resource-Policy': 'cross-origin', // helmet mặc định chặn <img> từ origin frontend
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
  res.sendFile(file, { dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) next(err);
  });
}

/** GET /media/:kind/:filename: chỉ ba thư mục ảnh, tên đúng mẫu uuid, và phải là file thường (không theo symlink) */
export const getImage = asyncHandler(async (req, res, next) => {
  const file = imageFilePath(req.params.kind, req.params.filename);
  const stat = file && (await fs.lstat(file).catch(() => null));
  if (!stat?.isFile()) throw new ApiError('NOT_FOUND', 'Không tìm thấy ảnh');
  sendImageFile(res, file, next);
});
