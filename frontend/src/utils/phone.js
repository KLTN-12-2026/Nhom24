// Số điện thoại Việt Nam: 10 số, đầu 03/05/07/08/09; chấp nhận +84, 84, khoảng trắng, dấu chấm, gạch.
// Đồng bộ với backend/src/utils/phone.js (CONTRACT 14.x, v1.14).
export function normalizePhone(input) {
  if (input === undefined || input === null) return null;
  let digits = String(input).trim().replace(/[\s.\-()]/g, '');
  if (digits.startsWith('+84')) digits = `0${digits.slice(3)}`;
  else if (/^84\d{9}$/.test(digits)) digits = `0${digits.slice(2)}`;
  return /^0[35789]\d{8}$/.test(digits) ? digits : null;
}

export const PHONE_ERROR = 'Số điện thoại không hợp lệ (10 số, đầu 03, 05, 07, 08 hoặc 09)';

// Rule cho Form.Item của antd: trống thì bỏ qua (dùng kèm { required: true } khi bắt buộc)
export const phoneRule = {
  validator: (_, value) =>
    !value || !String(value).trim() || normalizePhone(value) ? Promise.resolve() : Promise.reject(new Error(PHONE_ERROR)),
};
