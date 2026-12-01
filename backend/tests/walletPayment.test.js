import crypto from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { walletCallbackLimiter, walletOrderLimiter } from '../src/middlewares/rateLimit.js';
import { Notification, WalletOrder, WalletTransaction } from '../src/models/index.js';
import { runCleanup } from '../src/modules/privacy/cleanup.js';
import { getBalance, verifyWallets } from '../src/modules/wallet/ledger.js';
import { mockSecret } from '../src/providers/payment/mock.js';
import { sign, signData, vnpDate } from '../src/providers/payment/vnpayCore.js';
import { API, app, clearDb, registerAdmin, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const saved = {};
const KEYS = ['PAYMENT_PROVIDER', 'VNPAY_TMN_CODE', 'VNPAY_HASH_SECRET', 'WALLET_MAX_PENDING_ORDERS', 'WALLET_ORDERS_PER_HOUR', 'WALLET_CALLBACK_PER_MINUTE', 'WALLET_ORDER_TTL_MINUTES', 'isTest', 'isProd'];
beforeEach(() => {
  for (const k of KEYS) saved[k] ??= env[k];
  env.PAYMENT_PROVIDER = 'mock';
});
afterEach(() => {
  Object.assign(env, saved);
  vi.restoreAllMocks();
});

// Khóa giả dựng ngay trong test: không phải khóa thật của VNPAY
const TMN = 'TESTTMN1';
const SECRET = 'khoa-gia-chi-dung-trong-test-0123456789';
const useVnpay = () => {
  env.PAYMENT_PROVIDER = 'vnpay';
  env.VNPAY_TMN_CODE = TMN;
  env.VNPAY_HASH_SECRET = SECRET;
};

const createOrder = (user, packageId = 'p50') => request(app).post(`${API}/wallet/orders`).set(user.auth).send({ packageId });
const getOrder = (user, id) => request(app).get(`${API}/wallet/orders/${id}`).set(user.auth);
const mockPay = (user, orderId, outcome = 'success') => request(app).post(`${API}/wallet/mock/pay`).set(user.auth).send({ orderId, outcome });
const ipn = (path, params) => request(app).get(`${API}/wallet/${path}`).query(params);

/** Cách ký theo tài liệu VNPAY, viết lại độc lập với mã nguồn để kiểm cách ký */
function referenceSign(params, secret) {
  const encode = (v) => encodeURIComponent(v).replace(/%20/g, '+');
  const data = Object.keys(params)
    .filter((k) => k.startsWith('vnp_') && k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType' && params[k] !== '')
    .sort()
    .map((k) => `${encode(k)}=${encode(params[k])}`)
    .join('&');
  return crypto.createHmac('sha512', secret).update(data, 'utf-8').digest('hex');
}

/** Callback giả của VNPAY cho một đơn */
function vnpayCallback(order, over = {}, secret = SECRET) {
  const params = {
    vnp_TmnCode: TMN,
    vnp_Amount: String(order.amountVnd * 100),
    vnp_BankCode: 'NCB',
    vnp_BankTranNo: 'VNP01234567',
    vnp_CardType: 'ATM',
    vnp_OrderInfo: `Nap diem vi ${order.id}`,
    vnp_PayDate: '20261026101500',
    vnp_ResponseCode: '00',
    vnp_TransactionNo: '14012345',
    vnp_TransactionStatus: '00',
    vnp_TxnRef: order.id,
    ...over,
  };
  return { ...params, vnp_SecureHash: referenceSign(params, secret) };
}

describe('tạo đơn nạp', () => {
  it('cổng mock: 201, số tiền và điểm lấy từ bảng giá của server, đường dẫn tới trang giả lập, ở trạng thái chờ', async () => {
    const c = await registerUser('candidate');
    const res = await createOrder(c);
    expect(res.status).toBe(201);
    const { order, payUrl, sandbox } = res.body.data;
    expect(order).toMatchObject({ packageId: 'p50', amountVnd: 50 * env.WALLET_VND_PER_POINT, points: 50, bonusPoints: 5, status: 'pending', provider: 'mock' });
    expect(payUrl).toContain(`/candidate/wallet/mock-pay?order=${order.id}`);
    expect(sandbox).toBe(true);
    expect(new Date(order.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(await getBalance(c.id)).toBe(0); // chưa thanh toán thì chưa có điểm
  });

  it('client không quyết định được số tiền: chỉ nhận packageId; gói lạ bị từ chối', async () => {
    const c = await registerUser('candidate');
    expect((await createOrder(c, 'khong-co')).status).toBe(400);
    expect((await request(app).post(`${API}/wallet/orders`).set(c.auth).send({})).status).toBe(400);
    const res = await request(app).post(`${API}/wallet/orders`).set(c.auth).send({ packageId: 'p20', amountVnd: 1, points: 99999 });
    expect(res.body.data.order).toMatchObject({ amountVnd: 20 * env.WALLET_VND_PER_POINT, points: 20 });
  });

  it('chỉ ứng viên đã đăng nhập tạo được đơn', async () => {
    const employer = await registerUser('employer');
    expect((await request(app).post(`${API}/wallet/orders`).send({ packageId: 'p20' })).status).toBe(401);
    expect((await createOrder(employer)).status).toBe(403);
  });

  it('giới hạn số đơn đang chờ; đơn hết hạn không tính', async () => {
    const c = await registerUser('candidate');
    env.WALLET_MAX_PENDING_ORDERS = 2;
    expect((await createOrder(c)).status).toBe(201);
    expect((await createOrder(c)).status).toBe(201);
    const third = await createOrder(c);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMITED');
    await WalletOrder.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    expect((await createOrder(c)).status).toBe(201);
  });

  it('giới hạn tần suất tạo đơn theo tài khoản', async () => {
    const c = await registerUser('candidate');
    const other = await registerUser('candidate', 2);
    env.isTest = false; // các bộ giới hạn bỏ qua khi chạy test; bật lại để thử việc gắn middleware
    env.WALLET_ORDERS_PER_HOUR = 2;
    env.WALLET_MAX_PENDING_ORDERS = 50;
    const limiter = walletOrderLimiter;
    expect(limiter).toBeTypeOf('function');
    expect((await createOrder(c)).status).toBe(201);
    expect((await createOrder(c)).status).toBe(201);
    expect((await createOrder(c)).status).toBe(429);
    expect((await createOrder(other)).status).toBe(201); // theo từng tài khoản
  });

  it('mock bị từ chối ở production; VNPAY chưa cấu hình thì NOT_IMPLEMENTED', async () => {
    const c = await registerUser('candidate');
    env.isProd = true;
    const prod = await createOrder(c);
    expect(prod.status).toBe(501);
    expect(prod.body.error.code).toBe('NOT_IMPLEMENTED');
    env.isProd = false;
    env.PAYMENT_PROVIDER = 'vnpay';
    env.VNPAY_TMN_CODE = '';
    env.VNPAY_HASH_SECRET = '';
    expect((await createOrder(c)).status).toBe(501);
    expect(await WalletOrder.countDocuments({})).toBe(0);
  });
});

describe('cổng mock: callback hợp lệ cộng đúng một lần', () => {
  it('thanh toán thành công: cộng điểm gốc và điểm thưởng, đơn thành công, có thông báo và sổ cái', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    const paid = await mockPay(c, order.id);
    expect(paid.status).toBe(200);
    expect(paid.body.data.order).toMatchObject({ id: order.id, status: 'success' });
    expect(paid.body.data.order.paidAt).toBeTruthy();
    expect(await getBalance(c.id)).toBe(55);
    const rows = await WalletTransaction.find({ userId: c.id }).sort({ createdAt: 1, _id: 1 }).lean();
    expect(rows.map((r) => [r.type, r.points, r.refType, r.refId])).toEqual([['topup', 50, 'order', order.id], ['bonus', 5, 'order', order.id]]);
    expect(await Notification.countDocuments({ userId: c.id, type: 'system' })).toBe(1);
    expect((await verifyWallets()).ok).toBe(true);
    expect((await getOrder(c, order.id)).body.data.status).toBe('success');
  });

  it('gói không thưởng chỉ có một dòng nạp', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c, 'p20')).body.data;
    await mockPay(c, order.id);
    expect(await getBalance(c.id)).toBe(20);
    expect(await WalletTransaction.countDocuments({ userId: c.id })).toBe(1);
  });

  it('gọi lại nhiều lần (kể cả song song) vẫn chỉ cộng một lần', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    const params = (await mockPay(c, order.id)).body.data.returnQuery;
    const codes = await Promise.all(Array.from({ length: 8 }, () => ipn('mock/ipn', params)));
    for (const r of codes) expect(r.body).toMatchObject({ RspCode: '02' });
    expect(await getBalance(c.id)).toBe(55);
    // bấm "thanh toán" lần nữa cũng không cộng thêm
    await mockPay(c, order.id);
    expect(await getBalance(c.id)).toBe(55);
  });

  it('nhiều callback song song cho đơn chưa xử lý: đúng một lần cộng, một lần trả 00', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    const row = await WalletOrder.findById(order.id);
    const { mockProvider } = await import('../src/providers/payment/mock.js');
    const params = mockProvider.buildCallbackParams({ order: { id: order.id, txnRef: row.txnRef, amountVnd: row.amountVnd }, outcome: 'success' });
    const results = await Promise.all(Array.from({ length: 8 }, () => ipn('mock/ipn', params)));
    expect(results.filter((r) => r.body.RspCode === '00')).toHaveLength(1);
    expect(results.filter((r) => r.body.RspCode === '02')).toHaveLength(7);
    expect(await getBalance(c.id)).toBe(55);
    expect(await WalletTransaction.countDocuments({ userId: c.id })).toBe(2);
    expect(await Notification.countDocuments({ userId: c.id })).toBe(1);
  });

  it('thanh toán thất bại: đơn failed, không cộng điểm, không thể "cứu" bằng callback thành công sau đó', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    expect((await mockPay(c, order.id, 'failed')).body.data.order.status).toBe('failed');
    expect(await getBalance(c.id)).toBe(0);
    await mockPay(c, order.id, 'success');
    expect((await getOrder(c, order.id)).body.data.status).toBe('failed');
    expect(await getBalance(c.id)).toBe(0);
  });

  it('chỉ chủ đơn giả lập thanh toán; id lạ và người khác nhận NOT_FOUND', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    const { order } = (await createOrder(a)).body.data;
    expect((await mockPay(b, order.id)).status).toBe(404);
    expect((await mockPay(a, '64b000000000000000000000')).status).toBe(404);
    expect((await request(app).post(`${API}/wallet/mock/pay`).set(a.auth).send({ orderId: order.id, outcome: 'x' })).status).toBe(400);
    expect(await getBalance(a.id)).toBe(0);
  });

  it('mock không dùng được ở production hay khi cổng khác đang bật', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    env.PAYMENT_PROVIDER = 'vnpay';
    expect((await mockPay(c, order.id)).status).toBe(404);
    expect((await ipn('mock/ipn', {})).body.RspCode).toBe('99');
    env.PAYMENT_PROVIDER = 'mock';
    env.isProd = true;
    expect((await mockPay(c, order.id)).status).toBe(404);
    expect((await ipn('mock/ipn', {})).status).toBe(404);
  });
});

describe('callback giả mạo hoặc sai lệch bị từ chối', () => {
  async function pending() {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    const row = await WalletOrder.findById(order.id);
    return { c, order, row };
  }
  const mockParams = async (row, over = {}) => {
    const { mockProvider } = await import('../src/providers/payment/mock.js');
    const base = mockProvider.buildCallbackParams({ order: { id: String(row._id), txnRef: row.txnRef, amountVnd: row.amountVnd }, outcome: 'success' });
    const { vnp_SecureHash, ...rest } = base;
    void vnp_SecureHash;
    const params = { ...rest, ...over };
    return { ...params, vnp_SecureHash: sign(params, mockSecret()) };
  };

  it('sai chữ ký (97): không cộng, đơn vẫn chờ', async () => {
    const { c, row } = await pending();
    const good = await mockParams(row);
    const forged = { ...good, vnp_SecureHash: '0'.repeat(128) };
    expect((await ipn('mock/ipn', forged)).body.RspCode).toBe('97');
    expect((await ipn('mock/ipn', { ...good, vnp_SecureHash: undefined })).body.RspCode).toBe('97');
    expect((await ipn('mock/ipn', { ...good, vnp_SecureHash: 'abc' })).body.RspCode).toBe('97');
    // sửa tham số sau khi ký
    expect((await ipn('mock/ipn', { ...good, vnp_Amount: String(100 * 100) })).body.RspCode).toBe('97');
    expect((await ipn('mock/ipn', { ...good, vnp_ResponseCode: '00', vnp_TxnRef: 'x' + good.vnp_TxnRef })).body.RspCode).toBe('97');
    // ký bằng khóa khác
    const wrongKey = { ...good, vnp_SecureHash: sign(good, 'khoa-sai') };
    expect((await ipn('mock/ipn', wrongKey)).body.RspCode).toBe('97');
    expect(await getBalance(c.id)).toBe(0);
    expect((await WalletOrder.findById(row._id)).status).toBe('pending');
  });

  it('sai số tiền (04): chữ ký đúng nhưng số tiền khác đơn thì không cộng', async () => {
    const { c, row } = await pending();
    const cheap = await mockParams(row, { vnp_Amount: String(1000 * 100) });
    expect((await ipn('mock/ipn', cheap)).body.RspCode).toBe('04');
    const fractional = await mockParams(row, { vnp_Amount: String(row.amountVnd * 100 + 1) });
    expect((await ipn('mock/ipn', fractional)).body.RspCode).toBe('04');
    expect(await getBalance(c.id)).toBe(0);
    expect((await WalletOrder.findById(row._id)).status).toBe('pending');
  });

  it('sai mã đơn (01): không có đơn, mã lạ, hoặc đơn của cổng khác', async () => {
    const { c, row } = await pending();
    expect((await ipn('mock/ipn', await mockParams(row, { vnp_TxnRef: '64b000000000000000000000' }))).body.RspCode).toBe('01');
    expect((await ipn('mock/ipn', await mockParams(row, { vnp_TxnRef: 'abc' }))).body.RspCode).toBe('01');
    expect((await ipn('mock/ipn', await mockParams(row, { vnp_TxnRef: { $ne: '1' } }))).body.RspCode).not.toBe('00'); // không phải chuỗi
    await WalletOrder.updateOne({ _id: row._id }, { provider: 'vnpay' });
    expect((await ipn('mock/ipn', await mockParams(row))).body.RspCode).toBe('01');
    expect(await getBalance(c.id)).toBe(0);
  });

  it('callback thành công cần cả mã phản hồi 00 lẫn trạng thái giao dịch 00', async () => {
    const { c, row } = await pending();
    const half = await mockParams(row, { vnp_TransactionStatus: '02' });
    expect((await ipn('mock/ipn', half)).body.RspCode).toBe('00');
    expect((await WalletOrder.findById(row._id)).status).toBe('failed');
    expect(await getBalance(c.id)).toBe(0);
  });

  it('đơn hết hạn (02): callback thành công đến muộn không cộng điểm', async () => {
    const { c, order, row } = await pending();
    await WalletOrder.updateOne({ _id: row._id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await ipn('mock/ipn', await mockParams(row))).body.RspCode).toBe('02');
    expect(await getBalance(c.id)).toBe(0);
    expect((await getOrder(c, order.id)).body.data.status).toBe('expired');
  });

  it('khóa bí mật không bao giờ lộ ra phản hồi hay log', async () => {
    const { row } = await pending();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    env.isTest = false;
    const good = await mockParams(row);
    const res = await ipn('mock/ipn', { ...good, vnp_SecureHash: '1'.repeat(128) });
    env.isTest = true;
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain(mockSecret());
    expect(logged).not.toContain(good.vnp_SecureHash);
    expect(JSON.stringify(res.body)).not.toContain(mockSecret());
    expect(logged).toContain('chữ ký không hợp lệ');
  });
});

describe('hết hạn đơn chờ', () => {
  it('đơn chờ quá hạn tự chuyển expired khi đọc, khi liệt kê và khi cleanup; không bao giờ ngược lại', async () => {
    const c = await registerUser('candidate');
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await createOrder(c)).body.data.order.id);
    await WalletOrder.updateMany({ _id: { $in: ids.slice(0, 2) } }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await getOrder(c, ids[0])).body.data.status).toBe('expired');
    const list = await request(app).get(`${API}/wallet/orders`).set(c.auth);
    expect(list.body.data.map((o) => o.status).sort()).toEqual(['expired', 'expired', 'pending']);
    await WalletOrder.updateOne({ _id: ids[2] }, { expiresAt: new Date(Date.now() - 1000) });
    const removed = await runCleanup();
    expect(removed.walletOrdersExpired).toBe(1);
    expect((await request(app).get(`${API}/wallet/orders?status=expired`).set(c.auth)).body.meta.total).toBe(3);
  });

  it('đơn thành công không bị đánh dấu hết hạn', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    await mockPay(c, order.id);
    await WalletOrder.updateOne({ _id: order.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await getOrder(c, order.id)).body.data.status).toBe('success');
  });
});

describe('trang quay lại chỉ hiển thị', () => {
  it('xác minh chữ ký, hiện trạng thái đơn, không bao giờ cộng điểm hay đổi đơn', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    const row = await WalletOrder.findById(order.id);
    const { mockProvider } = await import('../src/providers/payment/mock.js');
    const success = mockProvider.buildCallbackParams({ order: { id: order.id, txnRef: row.txnRef, amountVnd: row.amountVnd }, outcome: 'success' });

    // người dùng bị chuyển về trang kết quả với tham số hợp lệ nhưng IPN chưa tới
    const res = await request(app).get(`${API}/wallet/return`).query(success);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ valid: true, order: { id: order.id, status: 'pending' } });
    expect(res.body.data.message).toContain('đang xác nhận');
    expect(await getBalance(c.id)).toBe(0);
    expect((await WalletOrder.findById(order.id)).status).toBe('pending');
    expect(await WalletTransaction.countDocuments({})).toBe(0);

    // sau khi callback máy chủ xử lý thì trang hiển thị thành công
    await ipn('mock/ipn', success);
    const after = await request(app).get(`${API}/wallet/return`).query(success);
    expect(after.body.data).toMatchObject({ valid: true, order: { status: 'success', points: 50, bonusPoints: 5 } });
  });

  it('tham số sai chữ ký hoặc sai số tiền: valid=false, không lộ đơn', async () => {
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    const row = await WalletOrder.findById(order.id);
    const { mockProvider } = await import('../src/providers/payment/mock.js');
    const p = mockProvider.buildCallbackParams({ order: { id: order.id, txnRef: row.txnRef, amountVnd: row.amountVnd }, outcome: 'success' });
    const forged = await request(app).get(`${API}/wallet/return`).query({ ...p, vnp_Amount: '100' });
    expect(forged.body.data).toEqual({ valid: false, order: null, message: expect.any(String) });
    const none = await request(app).get(`${API}/wallet/return`);
    expect(none.body.data.valid).toBe(false);
    expect(await getBalance(c.id)).toBe(0);
  });
});

describe('quyền truy cập đơn', () => {
  it('chỉ thấy đơn của mình; đơn của người khác NOT_FOUND; danh sách chỉ có đơn của mình', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    const { order } = (await createOrder(a)).body.data;
    await createOrder(b);
    expect((await getOrder(b, order.id)).status).toBe(404);
    expect((await getOrder(a, order.id)).status).toBe(200);
    expect((await request(app).get(`${API}/wallet/orders/abc`).set(a.auth)).status).toBe(400);
    const list = await request(app).get(`${API}/wallet/orders`).set(a.auth);
    expect(list.body.data.map((o) => o.id)).toEqual([order.id]);
    expect(list.body.data[0]).not.toHaveProperty('userId');
    expect(list.body.data[0]).not.toHaveProperty('txnRef');
  });

  it('admin xem được mọi đơn, lọc theo trạng thái, người dùng, ngày; người thường thì không', async () => {
    const admin = await registerAdmin();
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    const o1 = (await createOrder(a)).body.data.order;
    await createOrder(b, 'p20');
    await mockPay(a, o1.id);
    const get = (q) => request(app).get(`${API}/admin/wallet/orders?${q}`).set(admin.auth);
    expect((await get('')).body.meta.total).toBe(2);
    expect((await get('status=success')).body.data).toMatchObject([{ id: o1.id, user: { email: 'candidate1@test.com' }, gatewayTxnId: expect.any(String) }]);
    expect((await get(`userId=${b.id}`)).body.data).toHaveLength(1);
    expect((await get('q=candidate2')).body.data).toHaveLength(1);
    const today = new Date().toISOString().slice(0, 10);
    expect((await get(`from=${today}&to=${today}`)).body.data).toHaveLength(2);
    expect((await get('from=2000-01-01&to=2000-01-31')).body.data).toHaveLength(0);
    expect((await get('status=lalala')).status).toBe(400);
    expect((await request(app).get(`${API}/admin/wallet/orders`).set(a.auth)).status).toBe(403);
  });
});

describe('giới hạn tần suất callback theo IP', () => {
  it('quá WALLET_CALLBACK_PER_MINUTE thì 429, theo IP đã băm', async () => {
    expect(walletCallbackLimiter).toBeTypeOf('function');
    env.isTest = false;
    env.WALLET_CALLBACK_PER_MINUTE = 3;
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await ipn('vnpay/ipn', {})).status);
    // bộ đếm theo IP đã băm dùng chung toàn file test nên có thể đã có vài lượt từ test trước: chỉ cần đến ngưỡng là chặn
    const firstBlocked = codes.indexOf(429);
    expect(firstBlocked).toBeGreaterThanOrEqual(1);
    expect(firstBlocked).toBeLessThanOrEqual(3);
    expect(codes.slice(0, firstBlocked).every((c) => c === 200)).toBe(true);
    expect(codes.slice(firstBlocked).every((c) => c === 429)).toBe(true);
    expect((await request(app).get(`${API}/wallet/return`)).status).toBe(429); // return dùng chung bộ đếm theo IP
  });
});

describe('cổng VNPAY (khóa giả, chưa gọi sandbox thật)', () => {
  it('đường dẫn thanh toán đúng địa chỉ sandbox, đủ tham số, số tiền × 100, chữ ký khớp cách ký trong tài liệu', async () => {
    useVnpay();
    const c = await registerUser('candidate');
    const res = await createOrder(c);
    expect(res.status).toBe(201);
    const { order, payUrl } = res.body.data;
    expect(payUrl.startsWith('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?')).toBe(true);
    const url = new URL(payUrl);
    const q = Object.fromEntries(url.searchParams.entries());
    expect(q).toMatchObject({
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: TMN,
      vnp_Amount: String(order.amountVnd * 100),
      vnp_CurrCode: 'VND',
      vnp_Locale: 'vn',
      vnp_OrderType: 'other',
      vnp_TxnRef: order.id,
      vnp_OrderInfo: `Nap diem vi ${order.id}`,
    });
    expect(q.vnp_CreateDate).toMatch(/^\d{14}$/);
    expect(q.vnp_ExpireDate).toMatch(/^\d{14}$/);
    expect(q.vnp_ExpireDate > q.vnp_CreateDate).toBe(true);
    expect(q.vnp_IpAddr).toBeTruthy();
    expect(q.vnp_ReturnUrl).toBe(`${env.CLIENT_URL}/candidate/wallet/result`);
    expect(q.vnp_SecureHash).toBe(referenceSign(q, SECRET));
    expect(q.vnp_SecureHash).toMatch(/^[0-9a-f]{128}$/);
    // khóa bí mật không nằm trong đường dẫn hay phản hồi
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
  });

  it('ngày giờ theo GMT+7 dạng yyyyMMddHHmmss', () => {
    expect(vnpDate(new Date('2026-10-26T03:04:05Z'))).toBe('20261026100405');
    expect(vnpDate(new Date('2026-12-31T20:00:00Z'))).toBe('20270101030000');
  });

  it('chuỗi ký: sắp tên tăng dần, bỏ giá trị rỗng, bỏ vnp_SecureHash, khoảng trắng thành +', () => {
    expect(signData({ vnp_b: 'x y', vnp_a: 'é&=', vnp_c: '', vnp_SecureHash: 'zzz', other: '1' })).toBe('vnp_a=%C3%A9%26%3D&vnp_b=x+y');
  });

  it('IPN hợp lệ (00) cộng điểm đúng một lần; gọi lại trả 02', async () => {
    useVnpay();
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c, 'p100')).body.data;
    const params = vnpayCallback(order);
    const first = await ipn('vnpay/ipn', params);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });
    expect(await getBalance(c.id)).toBe(115);
    const again = await Promise.all([ipn('vnpay/ipn', params), ipn('vnpay/ipn', params), ipn('vnpay/ipn', params)]);
    for (const r of again) expect(r.body.RspCode).toBe('02');
    expect(await getBalance(c.id)).toBe(115);
    expect(await WalletTransaction.countDocuments({ userId: c.id })).toBe(2);
    const saved = await WalletOrder.findById(order.id);
    expect(saved).toMatchObject({ status: 'success', gatewayTxnId: '14012345', gatewayResponseCode: '00' });
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('IPN giả mạo: sai chữ ký 97, ký bằng khóa khác 97, sai mã website 97, sai số tiền 04, không thấy đơn 01', async () => {
    useVnpay();
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    expect((await ipn('vnpay/ipn', { ...vnpayCallback(order), vnp_SecureHash: 'f'.repeat(128) })).body.RspCode).toBe('97');
    expect((await ipn('vnpay/ipn', vnpayCallback(order, {}, 'khoa-cua-ke-gian'))).body.RspCode).toBe('97');
    expect((await ipn('vnpay/ipn', vnpayCallback(order, { vnp_TmnCode: 'OTHER001' }))).body.RspCode).toBe('97');
    expect((await ipn('vnpay/ipn', { ...vnpayCallback(order), vnp_Amount: '100' })).body.RspCode).toBe('97');
    expect((await ipn('vnpay/ipn', vnpayCallback(order, { vnp_Amount: '100' }))).body.RspCode).toBe('04');
    expect((await ipn('vnpay/ipn', vnpayCallback(order, { vnp_TxnRef: '64b000000000000000000000' }))).body.RspCode).toBe('01');
    expect((await ipn('vnpay/ipn', {})).body.RspCode).toBe('97');
    expect(await getBalance(c.id)).toBe(0);
    expect((await WalletOrder.findById(order.id)).status).toBe('pending');
  });

  it('thanh toán không thành công (mã 24 hoặc trạng thái 02): đơn failed, không cộng', async () => {
    useVnpay();
    const c = await registerUser('candidate');
    const a = (await createOrder(c)).body.data.order;
    expect((await ipn('vnpay/ipn', vnpayCallback(a, { vnp_ResponseCode: '24', vnp_TransactionStatus: '02' }))).body.RspCode).toBe('00');
    expect((await WalletOrder.findById(a.id)).status).toBe('failed');
    const b = (await createOrder(c)).body.data.order;
    expect((await ipn('vnpay/ipn', vnpayCallback(b, { vnp_TransactionStatus: '01' }))).body.RspCode).toBe('00'); // chỉ một trong hai là 00: không đủ
    expect((await WalletOrder.findById(b.id)).status).toBe('failed');
    expect(await getBalance(c.id)).toBe(0);
  });

  it('IPN của VNPAY không dùng được khi cổng đang bật là mock (và ngược lại)', async () => {
    useVnpay();
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    env.PAYMENT_PROVIDER = 'mock';
    expect((await ipn('vnpay/ipn', vnpayCallback(order))).body.RspCode).toBe('99');
    expect(await getBalance(c.id)).toBe(0);
  });

  it('trang quay lại với tham số VNPAY chỉ hiển thị', async () => {
    useVnpay();
    const c = await registerUser('candidate');
    const { order } = (await createOrder(c)).body.data;
    const params = vnpayCallback(order);
    const res = await request(app).get(`${API}/wallet/return`).query(params);
    expect(res.body.data).toMatchObject({ valid: true, order: { id: order.id, status: 'pending' } });
    expect(await getBalance(c.id)).toBe(0);
    expect((await request(app).get(`${API}/wallet/return`).query({ ...params, vnp_SecureHash: 'a'.repeat(128) })).body.data.valid).toBe(false);
  });
});
