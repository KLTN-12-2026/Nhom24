// Quy tắc mật khẩu khớp backend (CONTRACT 5.2): 8-128 ký tự, có chữ cái và chữ số.
export const passwordRules = [
  { required: true, message: 'Vui lòng nhập mật khẩu' },
  { min: 8, message: 'Mật khẩu tối thiểu 8 ký tự' },
  { max: 128, message: 'Mật khẩu tối đa 128 ký tự' },
  { pattern: /[A-Za-z]/, message: 'Mật khẩu phải có ít nhất một chữ cái' },
  { pattern: /\d/, message: 'Mật khẩu phải có ít nhất một chữ số' },
];

// Quy tắc "nhập lại mật khẩu" cho field có tên `field`
export const confirmRule = (field, requiredMessage = 'Vui lòng nhập lại mật khẩu') => [
  { required: true, message: requiredMessage },
  ({ getFieldValue }) => ({
    validator: (_, v) =>
      !v || getFieldValue(field) === v ? Promise.resolve() : Promise.reject(new Error('Mật khẩu nhập lại không khớp')),
  }),
];

const LEVELS = [
  { label: 'Chưa đạt', tone: 'bad' },
  { label: 'Yếu', tone: 'bad' },
  { label: 'Trung bình', tone: 'mid' },
  { label: 'Khá', tone: 'good' },
  { label: 'Mạnh', tone: 'good' },
];

/**
 * Gợi ý độ mạnh cho người dùng (backend chỉ áp quy tắc tối thiểu ở trên).
 * `missing`: điều kiện bắt buộc còn thiếu; `tips`: gợi ý để mạnh hơn. `level` 0..4.
 */
export function evaluatePassword(value = '') {
  const checks = [
    { ok: value.length >= 8, text: 'ít nhất 8 ký tự' },
    { ok: /[A-Za-z]/.test(value), text: 'một chữ cái' },
    { ok: /\d/.test(value), text: 'một chữ số' },
  ];
  const missing = checks.filter((c) => !c.ok).map((c) => c.text);
  if (!value) return { level: 0, ...LEVELS[0], missing, tips: [], empty: true };
  if (missing.length) return { level: 0, ...LEVELS[0], missing, tips: [], empty: false };

  const extras = [
    { ok: value.length >= 12, text: 'dài từ 12 ký tự' },
    { ok: /[a-z]/.test(value) && /[A-Z]/.test(value), text: 'trộn chữ hoa và chữ thường' },
    { ok: /[^A-Za-z0-9]/.test(value), text: 'thêm ký tự đặc biệt (như ! @ #)' },
  ];
  const level = 1 + extras.filter((e) => e.ok).length;
  return { level, ...LEVELS[level], missing: [], tips: extras.filter((e) => !e.ok).map((e) => e.text), empty: false };
}
