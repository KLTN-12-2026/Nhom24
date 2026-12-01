import { describe, expect, it } from 'vitest';
import { buildPayUrl, sign, signData, verifySignature } from '../src/providers/payment/vnpayCore.js';

// Cách ký theo tài liệu sandbox VNPAY 2.1.0 (https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html).
// LƯU Ý về nguồn: trang tài liệu không công bố vector ký kèm khóa bí mật, nên KHÔNG có đáp án băm chính thức để đối chiếu.
// Những gì lấy từ tài liệu: sắp tên tăng dần, nối `name=value` bằng `&`, mã hóa khóa và giá trị (khoảng trắng thành `+`,
// ví dụ chính thức `vnp_OrderInfo=Thanh+toan+don+hang+%3A5`), HMAC-SHA512 hex. Giá trị băm dưới đây là vector hồi quy do
// chuỗi ký dựng tay theo các quy tắc đó, ký bằng khóa giả; nó chốt hành vi hiện tại, không phải đáp án của VNPAY.
const SECRET = 'SECRETDEMO0123456789';
const PARAMS = {
  vnp_Version: '2.1.0',
  vnp_Command: 'pay',
  vnp_TmnCode: 'DEMOV210',
  vnp_Amount: 1000000,
  vnp_CreateDate: '20260101100000',
  vnp_CurrCode: 'VND',
  vnp_IpAddr: '127.0.0.1',
  vnp_Locale: 'vn',
  vnp_OrderInfo: 'Thanh toan don hang :5',
  vnp_OrderType: 'other',
  vnp_ReturnUrl: 'https://example.com/return?a=1&b=2',
  vnp_TxnRef: '5',
};
const EXPECTED_DATA =
  'vnp_Amount=1000000&vnp_Command=pay&vnp_CreateDate=20260101100000&vnp_CurrCode=VND&vnp_IpAddr=127.0.0.1&vnp_Locale=vn' +
  '&vnp_OrderInfo=Thanh+toan+don+hang+%3A5&vnp_OrderType=other&vnp_ReturnUrl=https%3A%2F%2Fexample.com%2Freturn%3Fa%3D1%26b%3D2' +
  '&vnp_TmnCode=DEMOV210&vnp_TxnRef=5&vnp_Version=2.1.0';
const EXPECTED_HASH =
  'a55919521c646d40501099be0c314c339f7a0d636805b9cb6dbff18166bc34469e62bf4711f7b6764927b2d25dd92516248ea30f784302479ec1a8f718886dcd';

describe('chữ ký VNPAY 2.1.0', () => {
  it('chuỗi ký: tên tăng dần, khoảng trắng thành "+", ký tự đặc biệt mã hóa phần trăm, khớp ví dụ chính thức "Thanh+toan+don+hang+%3A5"', () => {
    expect(signData(PARAMS)).toBe(EXPECTED_DATA);
  });

  it('vector hồi quy: HMAC-SHA512 hex của chuỗi ký', () => {
    expect(sign(PARAMS, SECRET)).toBe(EXPECTED_HASH);
  });

  it('đường dẫn thanh toán dùng đúng chuỗi ký làm query và thêm vnp_SecureHash cuối cùng', () => {
    expect(buildPayUrl('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html', PARAMS, SECRET)).toBe(
      `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?${EXPECTED_DATA}&vnp_SecureHash=${EXPECTED_HASH}`,
    );
  });

  it('xác minh trên tham số đã được Express giải mã (khoảng trắng và ký tự đặc biệt dựng lại đúng)', () => {
    const received = Object.fromEntries(new URL(buildPayUrl('https://x.test/p', PARAMS, SECRET)).searchParams); // giải mã như req.query
    expect(received.vnp_OrderInfo).toBe('Thanh toan don hang :5');
    expect(verifySignature(received, SECRET)).toBe(true);
  });

  it('bỏ vnp_SecureHash và vnp_SecureHashType khi tính; đổi một ký tự hay sai khóa thì sai', () => {
    const base = { ...PARAMS, vnp_SecureHash: EXPECTED_HASH, vnp_SecureHashType: 'HmacSHA512' };
    expect(verifySignature(base, SECRET)).toBe(true);
    expect(verifySignature({ ...base, vnp_Amount: 1000001 }, SECRET)).toBe(false);
    expect(verifySignature(base, `${SECRET}x`)).toBe(false);
    expect(verifySignature({ ...base, vnp_SecureHash: EXPECTED_HASH.toUpperCase() }, SECRET)).toBe(true); // hex không phân biệt hoa thường
    expect(verifySignature({ ...PARAMS }, SECRET)).toBe(false); // thiếu chữ ký
  });

  it('tham số rỗng: mẫu Java bỏ, mẫu PHP / Node giữ "key=": chấp nhận cả hai cách tính, nhưng không chấp nhận chữ ký khác', () => {
    const withEmpty = { ...PARAMS, vnp_BankTranNo: '' };
    const skipEmpty = sign(withEmpty, SECRET);
    const keepEmpty = sign(withEmpty, SECRET, { keepEmpty: true });
    expect(skipEmpty).toBe(EXPECTED_HASH);
    expect(keepEmpty).not.toBe(skipEmpty);
    expect(verifySignature({ ...withEmpty, vnp_SecureHash: skipEmpty }, SECRET)).toBe(true);
    expect(verifySignature({ ...withEmpty, vnp_SecureHash: keepEmpty }, SECRET)).toBe(true);
    expect(verifySignature({ ...withEmpty, vnp_SecureHash: 'a'.repeat(128) }, SECRET)).toBe(false);
  });
});
