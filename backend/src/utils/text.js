/** Bỏ dấu tiếng Việt, chữ thường, gộp khoảng trắng: "Kế toán" -> "ke toan" (dùng cho tìm kiếm không dấu) */
export const foldText = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Trạng thái tin trong câu báo lỗi, khớp nhãn trên giao diện */
export const JOB_STATUS_TEXT = { draft: 'Nháp', pending: 'Chờ duyệt', published: 'Đang tuyển', closed: 'Đã đóng', rejected: 'Bị từ chối' };

/** Câu "Lý do: ..." ghép từ chữ người dùng nhập: luôn kết thúc bằng đúng một dấu câu (giữ ! ? nếu có) */
export const reasonSentence = (label, value) => {
  const text = String(value ?? '').trim().replace(/[\s.]+$/, '');
  if (!text) return '';
  return `${label}: ${text}${/[!?…]$/.test(text) ? '' : '.'}`;
};
