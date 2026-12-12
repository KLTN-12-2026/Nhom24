/**
 * Trả lại đường dẫn nếu là đường dẫn nội bộ an toàn, ngược lại null. Chỉ nhận chuỗi bắt đầu bằng một dấu "/":
 * "//host" và "/\\host" bị trình duyệt hiểu là địa chỉ ngoài; ký tự điều khiển (tab, xuống dòng) bị trình duyệt
 * bỏ đi nên "/\t/host" cũng thành "//host".
 */
export function safeRedirectPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return null;
  if (value[1] === '/' || value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

/** Đích sau đăng nhập: trang bị chặn (`state.from`, giữ cả query và hash) hoặc `?redirect=`; không hợp lệ thì null */
export function redirectTarget(location) {
  const from = location.state?.from;
  const wanted = from?.pathname
    ? `${from.pathname}${from.search || ''}${from.hash || ''}`
    : new URLSearchParams(location.search).get('redirect');
  const safe = safeRedirectPath(wanted);
  return safe && !/^\/login(?=$|[/?#])/.test(safe) ? safe : null;
}
