import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { BankTransaction } from '../src/models/bankTransaction.js';
import { Job, Notification, WalletOrder, WalletTransaction } from '../src/models/index.js';
import { getBalance, verifyWallets } from '../src/modules/wallet/ledger.js';
import {
  API,
  app,
  clearDb,
  createPublishedJob,
  registerAdmin,
  registerCandidateWithCv,
  registerUser,
  request,
  startDb,
  stopDb,
} from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);

// Giá trị giả chỉ dùng trong test
const KEY = 'khoa-webhook-gia-trong-test';
const FAKE = {
  PAYMENT_PROVIDER: 'bank',
  PAYMENT_SIMULATE: false,
  BANK_CODE: 'TESTBANK',
  BANK_ACCOUNT_NUMBER: '000011112222',
  BANK_ACCOUNT_NAME: 'TAI KHOAN THU',
  BANK_WEBHOOK_PROVIDER: 'sepay',
  BANK_WEBHOOK_API_KEY: KEY,
  isProd: false,
};
const saved = Object.fromEntries(Object.keys(FAKE).map((k) => [k, env[k]]));
beforeEach(async () => {
  await clearDb();
  Object.assign(env, FAKE);
});
afterEach(() => Object.assign(env, saved));

const createOrder = (user, body = { packageId: 'p50' }) => request(app).post(`${API}/wallet/orders`).set(user.auth).send(body);
const getOrder = (user, id) => request(app).get(`${API}/wallet/orders/${id}`).set(user.auth);
const simulate = (user, id) => request(app).post(`${API}/wallet/bank/simulate/${id}`).set(user.auth);

let txnId = 1000;
/** Thân webhook theo định dạng SePay mà adapter giả định */
const payload = (order, over = {}) => ({
  id: ++txnId,
  gateway: 'TESTBANK',
  transactionDate: '2026-12-11 10:00:00',
  accountNumber: FAKE.BANK_ACCOUNT_NUMBER,
  content: `MBVCB.123.${order.code.toLowerCase()}.CT tu nguoi chuyen`,
  transferType: 'in',
  transferAmount: order.amountVnd,
  subAccount: null,
  code: null,
  description: 'BankAPINotify',
  accumulated: 0,
  referenceCode: 'FT123',
  ...over,
});
const webhook = (body, key = KEY, scheme = 'Apikey') =>
  request(app).post(`${API}/wallet/bank/webhook`).set('Authorization', `${scheme} ${key}`).send(body);

async function setup() {
  const candidate = await registerUser('candidate');
  const res = await createOrder(candidate);
  return { candidate, order: res.body.data.order };
}

describe('Đơn nạp chuyển khoản', () => {
  it('server tính tiền, mã NAP khó đoán, trả thông tin QR; chỉ chủ đơn xem được', async () => {
    const candidate = await registerUser('candidate');
    const res = await createOrder(candidate, { packageId: 'p50', amountVnd: 1, points: 9999 });
    expect(res.status).toBe(201);
    const { order, sandbox } = res.body.data;
    expect(order).toMatchObject({ amountVnd: 50 * env.WALLET_VND_PER_POINT, points: 50, status: 'pending', provider: 'bank' });
    expect(order.code).toMatch(/^NAP[2-9A-HJ-NP-Z]{8}$/);
    expect(sandbox).toBe(false);

    const { payment } = (await getOrder(candidate, order.id)).body.data;
    expect(payment).toMatchObject({ accountNumber: FAKE.BANK_ACCOUNT_NUMBER, amountVnd: order.amountVnd, content: order.code, simulate: false });
    expect(payment.qrImageUrl).toContain(`addInfo=${order.code}`);

    const other = await registerUser('candidate', 2);
    expect((await getOrder(other, order.id)).status).toBe(404);
  });

  it('thiếu cấu hình khóa webhook thì không tạo được đơn', async () => {
    const candidate = await registerUser('candidate');
    env.BANK_WEBHOOK_API_KEY = '';
    expect((await createOrder(candidate)).status).toBe(501);
    expect(await WalletOrder.countDocuments()).toBe(0);
  });
});

describe('Webhook đối soát', () => {
  it('sai khóa hoặc không có khóa: 401, không cộng, không ghi', async () => {
    const { candidate, order } = await setup();
    expect((await webhook(payload(order), 'sai-khoa')).status).toBe(401);
    expect((await request(app).post(`${API}/wallet/bank/webhook`).send(payload(order))).status).toBe(401);
    env.BANK_WEBHOOK_API_KEY = '';
    expect((await webhook(payload(order), '')).status).toBe(401);
    expect(await getBalance(candidate.id)).toBe(0);
    expect(await BankTransaction.countDocuments()).toBe(0);
  });

  it('chấp nhận cả "Apikey <khóa>" và "Bearer <khóa>"; khóa sai ở dạng nào cũng 401', async () => {
    const { candidate, order } = await setup();
    const wrong = await webhook(payload(order), 'sai-khoa', 'Bearer');
    expect(wrong.status).toBe(401);
    expect(await BankTransaction.countDocuments()).toBe(0);
    const ok = await webhook(payload(order), KEY, 'Bearer');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true });
    expect(await getBalance(candidate.id)).toBe(55);
  });

  it('mã đơn chỉ có ở trường code: vẫn cộng; content có mã thì content là nguồn chính', async () => {
    const { candidate, order } = await setup();
    const res = await webhook(payload(order, { content: 'chuyen tien', code: order.code }));
    expect(res.body).toEqual({ success: true });
    expect(await getBalance(candidate.id)).toBe(55);

    const second = (await createOrder(candidate)).body.data.order;
    await webhook(payload(second, { code: order.code })); // content khớp đơn thứ hai, code trỏ đơn cũ
    expect((await getOrder(candidate, second.id)).body.data.status).toBe('success');
  });

  it('đúng khóa: cộng một lần; gọi lại cùng giao dịch không cộng đôi', async () => {
    const { candidate, order } = await setup();
    const body = payload(order);
    const first = await webhook(body);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ success: true });
    expect((await webhook(body)).body).toEqual({ success: true });
    expect(await getBalance(candidate.id)).toBe(55);
    expect((await getOrder(candidate, order.id)).body.data.status).toBe('success');
    expect(await Notification.countDocuments({ userId: candidate.id })).toBe(1);
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('gọi song song cùng giao dịch, và thêm hai giao dịch khác cho cùng đơn: chỉ cộng một lần', async () => {
    const { candidate, order } = await setup();
    const same = payload(order);
    const results = await Promise.all([...Array.from({ length: 6 }, () => webhook(same)), webhook(payload(order)), webhook(payload(order))]);
    for (const r of results) expect(r.status).toBe(200);
    expect(await getBalance(candidate.id)).toBe(55);
    expect(await WalletTransaction.countDocuments({ userId: candidate.id })).toBe(2); // điểm gốc + thưởng
    expect(await BankTransaction.countDocuments({ outcome: 'credited' })).toBe(1);
    expect(await BankTransaction.countDocuments({ outcome: 'order_closed' })).toBe(2);
  });

  it('thiếu tiền, tiền ra, sai tài khoản, sai nội dung: ghi nhật ký, không cộng, đơn vẫn chờ', async () => {
    const { candidate, order } = await setup();
    const cases = [
      [{ transferAmount: order.amountVnd - 1 }, 'amount_short'],
      [{ transferType: 'out' }, 'not_incoming'],
      [{ accountNumber: '999999999999' }, 'wrong_account'],
      [{ content: 'chuyen tien an trua' }, 'no_order'],
    ];
    for (const [over, outcome] of cases) {
      const body = payload(order, over);
      const res = await webhook(body);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true });
      expect((await BankTransaction.findOne({ providerTxnId: String(body.id) })).outcome).toBe(outcome);
    }
    expect((await webhook({ hello: 'world' })).status).toBe(200);
    expect(await getBalance(candidate.id)).toBe(0);
    expect((await getOrder(candidate, order.id)).body.data.status).toBe('pending');
  });

  describe('mã đơn bị biến dạng trong nội dung', () => {
    const variants = {
      'chữ thường': (c) => c.toLowerCase(),
      'khoảng trắng chen giữa': (c) => `${c.slice(0, 3)} ${c.slice(3, 7)} ${c.slice(7)}`,
      'kèm chữ khác': (c) => `CHUYỂN TIỀN ${c} CẢM ƠN`,
      'dấu gạch và chấm': (c) => `${c.slice(0, 3)}-${c.slice(3, 7)}.${c.slice(7, 9)}_${c.slice(9)}`,
      'bị dính vào chữ khác': (c) => `ck.${c.toLowerCase()}.tu nguyen van a`,
    };
    for (const [name, make] of Object.entries(variants)) {
      it(`${name}: vẫn cộng đúng đơn, một lần`, async () => {
        const { candidate, order } = await setup();
        const body = payload(order, { content: make(order.code) });
        expect((await webhook(body)).body).toEqual({ success: true });
        expect((await webhook(body)).body).toEqual({ success: true });
        expect(await getBalance(candidate.id)).toBe(55);
        expect(await BankTransaction.countDocuments({ outcome: 'credited' })).toBe(1);
      });
    }

    it('không có mã, hoặc mã không phải đơn nào: không khớp, không cộng', async () => {
      const { candidate, order } = await setup();
      for (const content of ['chuyen tien an trua', 'NAP', 'NAP7K2M9XQ4', 'NAP ABCDEFGH']) {
        await webhook(payload(order, { content }));
      }
      expect(await getBalance(candidate.id)).toBe(0);
      expect((await BankTransaction.find()).every((t) => t.outcome === 'no_order')).toBe(true);
      expect((await getOrder(candidate, order.id)).body.data.status).toBe('pending');
    });

    it('nhiều mã trong cùng nội dung: chọn mã của đơn còn hạn', async () => {
      const { candidate, order } = await setup();
      const old = (await createOrder(candidate)).body.data.order;
      await WalletOrder.updateOne({ _id: old.id }, { expiresAt: new Date(Date.now() - 1000) });
      await webhook(payload(order, { content: `${old.code} ${order.code}` }));
      expect((await getOrder(candidate, order.id)).body.data.status).toBe('success');
      expect(await getBalance(candidate.id)).toBe(55);
      expect((await getOrder(candidate, old.id)).body.data.status).not.toBe('success');
    });

    it('vẫn giữ quy tắc cũ: thiếu tiền hoặc hết hạn thì không cộng dù mã bị biến dạng', async () => {
      const { candidate, order } = await setup();
      await webhook(payload(order, { content: order.code.toLowerCase(), transferAmount: order.amountVnd - 1 }));
      expect(await getBalance(candidate.id)).toBe(0);
      await WalletOrder.updateOne({ _id: order.id }, { expiresAt: new Date(Date.now() - 1000) });
      await webhook(payload(order, { content: `${order.code.slice(0, 3)} ${order.code.slice(3)}` }));
      expect(await getBalance(candidate.id)).toBe(0);
      expect((await BankTransaction.find().sort({ createdAt: 1 })).map((t) => t.outcome)).toEqual(['amount_short', 'order_expired']);
    });
  });

  it('chuyển thừa: cộng đúng điểm của gói, ghi phần thừa', async () => {
    const { candidate, order } = await setup();
    await webhook(payload(order, { transferAmount: order.amountVnd + 7000 }));
    expect(await getBalance(candidate.id)).toBe(55);
    expect((await BankTransaction.findOne()).excessVnd).toBe(7000);
  });

  it('đơn hết hạn hoặc đã hủy: không tự cộng', async () => {
    const { candidate, order } = await setup();
    await WalletOrder.updateOne({ _id: order.id }, { expiresAt: new Date(Date.now() - 1000) });
    await webhook(payload(order));
    expect((await getOrder(candidate, order.id)).body.data.status).toBe('expired');

    const second = (await createOrder(candidate)).body.data.order;
    await request(app).post(`${API}/wallet/orders/${second.id}/cancel`).set(candidate.auth);
    await webhook(payload(second));
    expect(await getBalance(candidate.id)).toBe(0);
    expect((await BankTransaction.find().sort({ createdAt: 1 })).map((t) => t.outcome)).toEqual(['order_expired', 'order_closed']);
  });
});

describe('Chế độ giả lập', () => {
  it('bật: chủ đơn hoặc admin giả lập được, đi qua cùng đối soát; người khác 404', async () => {
    env.PAYMENT_SIMULATE = true;
    const { candidate, order } = await setup();
    const other = await registerUser('candidate', 2);
    expect((await simulate(other, order.id)).status).toBe(404);
    const res = await simulate(candidate, order.id);
    expect(res.body.data).toMatchObject({ outcome: 'credited', order: { status: 'success' } });
    expect((await simulate(candidate, order.id)).body.data.outcome).toBe('order_closed');
    expect(await getBalance(candidate.id)).toBe(55);
    expect(await BankTransaction.countDocuments({ provider: 'simulate', outcome: 'credited' })).toBe(1);

    const second = (await createOrder(candidate)).body.data.order;
    expect((await simulate(await registerAdmin(), second.id)).body.data.outcome).toBe('credited');
    expect((await request(app).get(`${API}/wallet/pricing`)).body.data).toMatchObject({ simulate: true, sandbox: true });
  });

  it('production hoặc chưa bật: endpoint không tồn tại', async () => {
    const { candidate, order } = await setup();
    for (const [isProd, flag] of [[true, true], [false, false]]) {
      Object.assign(env, { isProd, PAYMENT_SIMULATE: flag });
      const res = await simulate(candidate, order.id);
      expect(res.status).toBe(404);
      expect(res.body.error.message).toContain('Không tìm thấy đường dẫn');
      expect((await request(app).post(`${API}/wallet/bank/simulate/${order.id}`)).status).toBe(404); // không lộ qua 401
      expect((await request(app).get(`${API}/wallet/pricing`)).body.data.simulate).toBe(false);
    }
    expect(await getBalance(candidate.id)).toBe(0);
  });
});

describe('Đơn ứng tuyển khi tin chờ duyệt lại', () => {
  it('ứng viên không thấy lương và thành phố; nhà tuyển dụng vẫn thấy', async () => {
    const employer = await registerUser('employer');
    const job = await createPublishedJob(employer);
    const candidate = await registerCandidateWithCv(1);
    const { id } = (await request(app).post(`${API}/jobs/${job.id}/apply`).set(candidate.auth).send({})).body.data;
    await Job.updateOne({ _id: job.id }, { status: 'pending' });

    const [item] = (await request(app).get(`${API}/applications/me`).set(candidate.auth)).body.data;
    expect(item.job).toMatchObject({ title: job.title, salary: null, city: null });
    const detail = (await request(app).get(`${API}/applications/${id}`).set(candidate.auth)).body.data;
    expect(detail.job).toMatchObject({ salary: null, city: null });
    const owner = (await request(app).get(`${API}/applications/${id}`).set(employer.auth)).body.data;
    expect(owner.job.city).toBe(job.city);
    expect(owner.job.salary).toBeTruthy();
  });
});
