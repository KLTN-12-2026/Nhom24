import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

// Nạp điểm bằng QR chuyển khoản (docs/THANH_TOAN.md). Gồm cổng `bank` (tạo thông tin chuyển khoản) và các adapter
// webhook báo biến động số dư. Điểm chỉ được cộng ở modules/wallet/bank.js khi webhook (hoặc giả lập) báo tiền vào.

/** Giả lập chỉ chạy khi KHÔNG phải production và bật PAYMENT_SIMULATE=true */
export const simulationEnabled = () => !env.isProd && env.PAYMENT_SIMULATE;

const hasAccount = () => Boolean(env.BANK_CODE && env.BANK_ACCOUNT_NUMBER && env.BANK_ACCOUNT_NAME);

// Bỏ các ký tự dễ nhầm (0 O 1 I). 8 ký tự = 40 bit ngẫu nhiên.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
const CODE_IN_TEXT = new RegExp(`(?=(NAP[${ALPHABET}]{${CODE_LENGTH}}))`, 'g'); // lookahead: bắt cả mã chồng nhau

export const newOrderCode = () => `NAP${Array.from({ length: CODE_LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')}`;

/** Chữ hoa, bỏ dấu tiếng Việt */
const normalizeText = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase();

/**
 * Mọi chuỗi giống mã đơn trong nội dung, theo thứ tự xuất hiện, không trùng. Ngân hàng và app thường đổi hoa thường,
 * bỏ dấu, chèn khoảng trắng hoặc dấu gạch vào giữa mã, nên tìm trên cả bản chuẩn hóa lẫn bản đã bỏ hết ký tự phân cách.
 * Chuỗi tìm được CHƯA đáng tin: người gọi phải đối chiếu với đơn thật trong database.
 */
export function findOrderCodes(content) {
  const text = normalizeText(content);
  const found = new Set();
  for (const variant of [text, text.replace(/[^A-Z0-9]/g, '')]) {
    for (const m of variant.matchAll(CODE_IN_TEXT)) found.add(m[1]);
  }
  return [...found];
}

export const findOrderCode = (content) => findOrderCodes(content)[0] ?? null;

/**
 * Thông tin hiển thị cho người chuyển tiền. Ảnh QR dựng qua dịch vụ công khai img.vietqr.io (phụ thuộc bên ngoài: dịch vụ
 * lỗi thì không có ảnh, người dùng vẫn chuyển tay theo thông tin). Chưa cấu hình tài khoản (chỉ xảy ra khi giả lập) thì
 * trả thông tin giả và không dựng QR, để không ai chuyển tiền thật vào số không tồn tại.
 */
export function transferInfo({ amountVnd, code }) {
  const real = hasAccount();
  const info = {
    bankCode: real ? env.BANK_CODE : 'GIALAP',
    accountNumber: real ? env.BANK_ACCOUNT_NUMBER : '0000000000',
    accountName: real ? env.BANK_ACCOUNT_NAME : 'TAI KHOAN GIA LAP',
    amountVnd,
    content: code,
    qrImageUrl: null,
    simulate: simulationEnabled(),
  };
  if (real) {
    const query = new URLSearchParams({ amount: String(amountVnd), addInfo: code, accountName: info.accountName });
    info.qrImageUrl = `https://img.vietqr.io/image/${encodeURIComponent(info.bankCode)}-${encodeURIComponent(info.accountNumber)}-compact2.png?${query}`;
  }
  return info;
}

export const bankProvider = {
  name: 'bank',

  assertReady() {
    if (simulationEnabled()) return;
    if (!hasAccount() || !env.BANK_WEBHOOK_API_KEY) throw new ApiError('NOT_IMPLEMENTED', 'Nạp bằng chuyển khoản chưa được cấu hình');
  },

  createPayment({ order }) {
    return { payUrl: `${env.CLIENT_URL.replace(/\/$/, '')}/candidate/wallet?order=${order.id}` };
  },

  // Không có callback qua trình duyệt: trang web không bao giờ được tin là đã trả tiền
  verifyCallback: () => ({ valid: false }),
};

// ---------- Adapter webhook ----------
// Một adapter là:
//   { name,
//     authenticate(headers) -> boolean,
//     normalize(body) -> { providerTxnId, amount, content, direction: 'in'|'out', paidAt, accountNumber? } | null,
//     ack: { status, body } }   // phản hồi báo "đã nhận, đừng gọi lại"
// Đổi nhà cung cấp: viết thêm adapter, registerBankAdapter, đặt BANK_WEBHOOK_PROVIDER.

const digest = (text) => crypto.createHash('sha256').update(String(text)).digest();
/** So sánh thời gian hằng định (băm trước để hai chuỗi khác độ dài vẫn so được) */
const safeEqual = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

/*
 * SePay (https://docs.sepay.vn). Webhook "Có tiền vào" gửi POST JSON:
 *   id (số, mã giao dịch: khóa chống trùng), gateway, transactionDate ("YYYY-MM-DD HH:mm:ss", giờ Việt Nam),
 *   accountNumber, subAccount, code (mã thanh toán SePay tự rút theo tiền tố cấu hình, có thể null), content,
 *   transferType ("in" | "out"), description, transferAmount (số nguyên VND, luôn dương), accumulated, referenceCode.
 * SePay chỉ coi là thành công khi HTTP 200/201 và thân đúng { "success": true } trong 30 giây; khác đi thì gửi lại.
 * Xác thực kiểu API Key: khóa nằm trong header Authorization. CẦN ĐỐI CHIẾU với màn hình tạo webhook của SePay xem họ
 * gửi dạng nào, nên chấp nhận cả `Apikey <khóa>` lẫn `Bearer <khóa>`. Chưa cài HMAC vì chưa biết cách ký.
 */
const AUTH_HEADER = /^(?:apikey|bearer)\s+(\S+)$/i;

export const sepayAdapter = {
  name: 'sepay',

  authenticate(headers) {
    if (!env.BANK_WEBHOOK_API_KEY) return false; // chưa đặt khóa thì từ chối tất cả
    const token = AUTH_HEADER.exec(String(headers?.authorization ?? '').trim())?.[1] ?? '';
    return safeEqual(token, env.BANK_WEBHOOK_API_KEY) && token !== '';
  },

  normalize(body) {
    const amount = Number(body?.transferAmount);
    const id = body?.id;
    if (!['string', 'number'].includes(typeof id) || id === '' || !Number.isInteger(amount) || amount <= 0) return null;
    const paidAt = new Date(`${String(body.transactionDate ?? '').replace(' ', 'T')}+07:00`);
    return {
      providerTxnId: String(id),
      amount,
      content: String(body.content ?? '').slice(0, 500),
      code: body.code ? String(body.code).slice(0, 100) : undefined, // nguồn phụ để tìm mã đơn
      direction: body.transferType === 'in' ? 'in' : 'out',
      paidAt: Number.isNaN(paidAt.getTime()) ? new Date() : paidAt,
      accountNumber: body.accountNumber ? String(body.accountNumber) : undefined,
    };
  },

  ack: { status: 200, body: { success: true } },
};

const adapters = { sepay: sepayAdapter };

export const registerBankAdapter = (name, adapter) => {
  adapters[name] = { name, ...adapter };
};

export const findBankAdapter = (name) => adapters[name] ?? null;
