import { apiBaseURL } from './axios';

// URL ảnh công khai (logo, ảnh bìa, ảnh đại diện) từ đường dẫn lưu trong dữ liệu, ví dụ `logos/{uuid}.webp`.
// Đây là điểm duy nhất dựng URL ảnh: khi chuyển sang CDN / lưu trữ đám mây chỉ cần đổi hàm này.
export const mediaUrl = (path) => (path ? `${apiBaseURL}/media/${path}` : undefined);
