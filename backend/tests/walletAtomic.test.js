import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransactionsUnsupportedError, assertTransactionSupport } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { Wallet, WalletHold, WalletOrder, WalletTransaction } from '../src/models/index.js';
import { walletGate, abortHold } from '../src/modules/wallet/gate.js';
import { applyEntry, getBalance, verifyWallets } from '../src/modules/wallet/ledger.js';
import { runWalletMaintenance } from '../src/modules/wallet/maintenance.js';
import { processCallback } from '../src/modules/wallet/orders.js';
import { closeWallet } from '../src/modules/wallet/service.js';
import { mockProvider } from '../src/providers/payment/mock.js';
import { vnpayProvider } from '../src/providers/payment/vnpay.js';
import { verifySignature } from '../src/providers/payment/vnpayCore.js';
import { API, app, clearDb, registerUser, request, startDb, stopDb } from './helpers.js';

// v1.26: số dư và sổ cái đổi trong cùng một transaction; test chạy trên replica set (helpers.startDb)
beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const saved = {};
const KEYS = ['AI_TOOLS_DAILY_LIMIT', 'WALLET_ENABLED', 'WALLET_HOLD_STALE_MINUTES', 'PAYMENT_PROVIDER', 'VNPAY_TMN_CODE', 'VNPAY_HASH_SECRET', 'WALLET_MAX_PENDING_ORDERS'];
beforeEach(() => {
  for (const k of KEYS) saved[k] ??= env[k];
  env.PAYMENT_PROVIDER = 'mock';
  env.AI_TOOLS_DAILY_LIMIT = 0;
  env.WALLET_ENABLED = true;
});
afterEach(() => {
  Object.assign(env, saved);
  vi.restoreAllMocks();
});

const boom = () => Promise.reject(new Error('lỗi giữa chừng (test)'));
const rows = (userId) => WalletTransaction.find({ userId }).lean();
const topup = (userId, points, key = `t:${Math.random()}`) => applyEntry({ userId, type: 'topup', points, key, refType: 'admin', refId: 'test' });
const post = (user, path) => request(app).post(`${API}/wallet/${path}`).set(user.auth).send({});
const createOrder = (user, packageId = 'p50') => request(app).post(`${API}/wallet/orders`).set(user.auth).send({ packageId });

describe('kiểm tra hỗ trợ transaction lúc khởi động', () => {
  it('replica set của test thì qua', async () => {
    await expect(assertTransactionSupport()).resolves.toBeUndefined();
  });

  it('MongoDB đơn lẻ bị từ chối với thông báo rõ ràng', async () => {
    const standalone = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    const conn = await mongoose.createConnection(standalone.getUri('x')).asPromise();
    try {
      const err = await assertTransactionSupport(conn).catch((e) => e);
      expect(err).toBeInstanceOf(TransactionsUnsupportedError);
      expect(err.message).toMatch(/replica set/);
      expect(err.message).toMatch(/Atlas/);
    } finally {
      await conn.close();
      await standalone.stop();
    }
  }, 120_000);
});

describe('applyEntry: cả hai nửa cùng có hoặc cùng không', () => {
  it('ghi sổ cái lỗi thì số dư đã cộng cũng bị hủy (không để lệch)', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    vi.spyOn(WalletTransaction, 'create').mockImplementationOnce(boom);
    await expect(topup(c.id, 5)).rejects.toThrow('lỗi giữa chừng');
    expect(await getBalance(c.id)).toBe(10);
    expect(await rows(c.id)).toHaveLength(1);
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('ghi sổ cái lỗi thì số dư đã trừ cũng được trả lại', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    vi.spyOn(WalletTransaction, 'create').mockImplementationOnce(boom);
    await expect(applyEntry({ userId: c.id, type: 'spend', points: -4, key: 's1' })).rejects.toThrow('lỗi giữa chừng');
    expect(await getBalance(c.id)).toBe(10);
    expect(await rows(c.id)).toHaveLength(1);
  });

  it('lỗi ở bước đổi số dư thì không có dòng sổ cái nào', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    vi.spyOn(Wallet, 'findOneAndUpdate').mockImplementationOnce(boom);
    await expect(applyEntry({ userId: c.id, type: 'spend', points: -4, key: 's1' })).rejects.toThrow('lỗi giữa chừng');
    expect(await getBalance(c.id)).toBe(10);
    expect(await rows(c.id)).toHaveLength(1);
  });

  it('chạy lại sau lỗi thì thành công đúng một lần', async () => {
    const c = await registerUser('candidate');
    vi.spyOn(WalletTransaction, 'create').mockImplementationOnce(boom);
    await expect(topup(c.id, 5, 'k')).rejects.toThrow();
    expect((await topup(c.id, 5, 'k')).created).toBe(true);
    expect((await topup(c.id, 5, 'k')).created).toBe(false);
    expect(await getBalance(c.id)).toBe(5);
  });
});

describe('nạp tiền: điểm gốc, điểm thưởng và trạng thái đơn cùng thành bại', () => {
  async function pendingOrder(c) {
    const res = await createOrder(c); // p50: có điểm thưởng
    expect(res.status).toBe(201);
    expect(res.body.data.order.bonusPoints).toBeGreaterThan(0);
    return res.body.data.order;
  }
  const mockCallback = (order, outcome = 'success') => mockProvider.buildCallbackParams({ order: { id: order.id, txnRef: order.id, amountVnd: order.amountVnd }, outcome });

  it('lỗi khi ghi điểm thưởng: không cộng gì, đơn vẫn chờ; cổng gọi lại thì cộng đủ', async () => {
    const c = await registerUser('candidate');
    const order = await pendingOrder(c);
    const real = WalletTransaction.create.bind(WalletTransaction);
    let calls = 0;
    vi.spyOn(WalletTransaction, 'create').mockImplementation((...args) => (++calls === 2 ? boom() : real(...args)));

    await expect(processCallback('mock', mockCallback(order))).rejects.toThrow('lỗi giữa chừng');
    expect(await getBalance(c.id)).toBe(0);
    expect(await rows(c.id)).toHaveLength(0);
    expect((await WalletOrder.findById(order.id)).status).toBe('pending');

    vi.restoreAllMocks();
    expect(await processCallback('mock', mockCallback(order))).toMatchObject({ RspCode: '00' });
    expect(await getBalance(c.id)).toBe(order.points + order.bonusPoints);
    expect((await WalletOrder.findById(order.id)).status).toBe('success');
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('gọi lại nhiều lần song song chỉ cộng một lần', async () => {
    const c = await registerUser('candidate');
    const order = await pendingOrder(c);
    const results = await Promise.all(Array.from({ length: 5 }, () => processCallback('mock', mockCallback(order))));
    expect(results.filter((r) => r.RspCode === '00')).toHaveLength(1);
    expect(results.filter((r) => r.RspCode === '02')).toHaveLength(4);
    expect(await getBalance(c.id)).toBe(order.points + order.bonusPoints);
    expect(await rows(c.id)).toHaveLength(2);
  });
});

describe('giữ chỗ, chốt và hoàn', () => {
  const stalePointsHold = async (userId) => {
    const hold = await WalletHold.create({ userId, tool: 'cv_review', source: 'points', points: 2, lockKey: `lk:${Math.random()}` });
    await applyEntry({ userId, type: 'spend', points: -2, key: `spend:${hold._id}`, refType: 'hold', refId: String(hold._id), tool: 'cv_review' });
    await WalletHold.collection.updateOne({ _id: hold._id }, { $set: { createdAt: new Date(Date.now() - 3600 * 1000) } });
    return hold;
  };

  it('giữ chỗ: lỗi khi ghi dòng trừ điểm thì không còn giữ chỗ và không mất điểm', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    vi.spyOn(WalletTransaction, 'create').mockImplementationOnce(boom);
    const gate = walletGate({ userId: c.id, tool: 'cv_review', lockKey: 'lk1' });
    await expect(gate.acquire()).rejects.toThrow('lỗi giữa chừng');
    vi.restoreAllMocks();
    expect(await getBalance(c.id)).toBe(10);
    expect(await WalletHold.countDocuments({ userId: c.id })).toBe(0);
    expect(await rows(c.id)).toHaveLength(1);
  });

  it('hoàn: lỗi khi ghi dòng hoàn thì giữ chỗ vẫn mở (chưa released) và điểm vẫn chưa trả; hoàn lại lần sau thì đủ một lần', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    const hold = await stalePointsHold(c.id);
    expect(await getBalance(c.id)).toBe(8);

    vi.spyOn(WalletTransaction, 'create').mockImplementationOnce(boom);
    await expect(abortHold(hold)).rejects.toThrow('lỗi giữa chừng');
    vi.restoreAllMocks();
    expect((await WalletHold.findById(hold._id)).status).toBe('held');
    expect(await getBalance(c.id)).toBe(8);

    expect(await abortHold(hold)).toBe(true);
    expect(await abortHold(hold)).toBe(false);
    expect(await getBalance(c.id)).toBe(10);
    expect((await verifyWallets()).ok).toBe(true);
  });
});

describe('xóa tài khoản', () => {
  it('lỗi khi ghi dòng xóa điểm thì số dư và giữ chỗ còn nguyên', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 7);
    await WalletHold.create({ userId: c.id, tool: 'cv_review', source: 'free', lockKey: 'lk-free' });
    vi.spyOn(WalletTransaction, 'create').mockImplementationOnce(boom);
    await expect(closeWallet(c.id)).rejects.toThrow('lỗi giữa chừng');
    vi.restoreAllMocks();
    expect(await getBalance(c.id)).toBe(7);
    expect(await WalletHold.countDocuments({ userId: c.id })).toBe(1);

    await closeWallet(c.id);
    expect(await getBalance(c.id)).toBe(0);
    expect(await WalletHold.countDocuments({ userId: c.id })).toBe(0);
    expect((await verifyWallets()).ok).toBe(true);
  });
});

describe('tác vụ nền', () => {
  it('hoàn giữ chỗ bỏ dở và đánh dấu đơn quá hạn mà không cần ai mở ví', async () => {
    const c = await registerUser('candidate');
    await topup(c.id, 10);
    const hold = await WalletHold.create({ userId: c.id, tool: 'cv_review', source: 'points', points: 2, lockKey: 'lk-bg' });
    await applyEntry({ userId: c.id, type: 'spend', points: -2, key: `spend:${hold._id}`, refType: 'hold', refId: String(hold._id), tool: 'cv_review' });
    await WalletHold.collection.updateOne({ _id: hold._id }, { $set: { createdAt: new Date(Date.now() - 3600 * 1000) } });
    const order = (await createOrder(c)).body.data.order;
    await WalletOrder.updateOne({ _id: order.id }, { expiresAt: new Date(Date.now() - 1000) });

    expect(await runWalletMaintenance()).toEqual({ holdsReleased: 1, ordersExpired: 1 });
    expect(await getBalance(c.id)).toBe(10);
    expect((await WalletOrder.findById(order.id)).status).toBe('expired');
    expect(await runWalletMaintenance()).toEqual({ holdsReleased: 0, ordersExpired: 0 });
  });
});

describe('cấp lại đường dẫn và hủy đơn', () => {
  it('đơn chờ cấp lại được đường dẫn (mock), đơn của người khác là NOT_FOUND', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    const order = (await createOrder(a)).body.data.order;
    const res = await post(a, `orders/${order.id}/pay`);
    expect(res.status).toBe(200);
    expect(res.body.data.payUrl).toContain(`order=${order.id}`);
    expect(res.body.data.order.status).toBe('pending');
    expect((await post(b, `orders/${order.id}/pay`)).status).toBe(404);
    expect((await post(b, `orders/${order.id}/cancel`)).status).toBe(404);
    expect((await WalletOrder.findById(order.id)).status).toBe('pending');
  });

  it('VNPAY: đường dẫn cấp lại có chữ ký hợp lệ, cùng mã tham chiếu và cùng hạn đơn', async () => {
    env.PAYMENT_PROVIDER = 'vnpay';
    env.VNPAY_TMN_CODE = 'TESTTMN1';
    env.VNPAY_HASH_SECRET = 'khoa-gia-chi-dung-trong-test-0123456789';
    const c = await registerUser('candidate');
    const first = (await createOrder(c)).body.data;
    const again = (await post(c, `orders/${first.order.id}/pay`)).body.data;
    const q = (url) => Object.fromEntries(new URL(url).searchParams);
    expect(verifySignature(q(again.payUrl), env.VNPAY_HASH_SECRET)).toBe(true);
    expect(q(again.payUrl)).toMatchObject({ vnp_TxnRef: first.order.id, vnp_Amount: String(first.order.amountVnd * 100) });
    expect(q(again.payUrl).vnp_ExpireDate).toBe(q(first.payUrl).vnp_ExpireDate);
    expect(q(again.payUrl).vnp_CreateDate).toBe(q(first.payUrl).vnp_CreateDate);
    expect(vnpayProvider.name).toBe('vnpay');
  });

  it('đơn đã quá hạn hoặc không còn chờ: cấp lại và hủy đều CONFLICT', async () => {
    const c = await registerUser('candidate');
    const order = (await createOrder(c)).body.data.order;
    await WalletOrder.updateOne({ _id: order.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await post(c, `orders/${order.id}/pay`)).status).toBe(409);
    expect((await post(c, `orders/${order.id}/cancel`)).status).toBe(409);
    expect((await WalletOrder.findById(order.id)).status).toBe('expired');
  });

  it('hủy đơn: thành cancelled, hủy lần hai CONFLICT, không cấp lại được, giải phóng chỗ đơn chờ', async () => {
    env.WALLET_MAX_PENDING_ORDERS = 1;
    const c = await registerUser('candidate');
    const order = (await createOrder(c)).body.data.order;
    expect((await createOrder(c)).status).toBe(429); // RATE_LIMITED: đã đủ đơn chờ
    const res = await post(c, `orders/${order.id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.data.order.status).toBe('cancelled');
    expect((await post(c, `orders/${order.id}/cancel`)).status).toBe(409);
    expect((await post(c, `orders/${order.id}/pay`)).status).toBe(409);
    expect((await createOrder(c)).status).toBe(201);
    expect(await getBalance(c.id)).toBe(0);
  });

  it('đơn đã hủy mà cổng vẫn báo thành công đã xác minh: vẫn cộng điểm (tiền đã thu); báo thất bại thì giữ nguyên đã hủy', async () => {
    const c = await registerUser('candidate');
    const order = (await createOrder(c)).body.data.order;
    await post(c, `orders/${order.id}/cancel`);
    const cb = (outcome) => mockProvider.buildCallbackParams({ order: { id: order.id, txnRef: order.id, amountVnd: order.amountVnd }, outcome });

    expect(await processCallback('mock', cb('failed'))).toMatchObject({ RspCode: '00' });
    expect((await WalletOrder.findById(order.id)).status).toBe('cancelled');
    expect(await getBalance(c.id)).toBe(0);

    expect(await processCallback('mock', cb('success'))).toMatchObject({ RspCode: '00' });
    expect((await WalletOrder.findById(order.id)).status).toBe('success');
    expect(await getBalance(c.id)).toBe(order.points + order.bonusPoints);
    expect(await processCallback('mock', cb('success'))).toMatchObject({ RspCode: '02' });
    expect(await getBalance(c.id)).toBe(order.points + order.bonusPoints);
  });
});
