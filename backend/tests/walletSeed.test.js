import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seed, seedWallet } from '../scripts/seed.js';
import { User, Wallet, WalletHold, WalletOrder, WalletTransaction } from '../src/models/index.js';
import { verifyWallets } from '../src/modules/wallet/ledger.js';
import { API, app, bearer, clearDb, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

describe('seed: ví điểm mẫu (v1.25)', () => {
  it('candidate1 có số dư, đơn nạp thành công và vài giao dịch; candidate2 có đơn thất bại và đơn chờ', async () => {
    const summary = await seed();
    expect(summary.wallet.orders).toBe(4);
    expect(summary.wallet.entries).toBeGreaterThanOrEqual(6);

    const c1 = await User.findOne({ email: 'candidate1@demo.com' });
    // 50 + 5 thưởng - 2 (thư) - 3 (bộ câu hỏi); lượt chấm CV bị hoàn nên không tốn
    expect((await Wallet.findOne({ userId: c1._id })).balance).toBe(50);
    const types = (await WalletTransaction.find({ userId: c1._id })).map((t) => t.type).sort();
    expect(types).toEqual(['bonus', 'refund', 'spend', 'spend', 'spend', 'topup']);

    const c2 = await User.findOne({ email: 'candidate2@demo.com' });
    expect((await WalletOrder.find({ userId: c2._id })).map((o) => o.status).sort()).toEqual(['failed', 'pending', 'success']);
    expect((await Wallet.findOne({ userId: c2._id })).balance).toBe(20);
    expect(await WalletHold.countDocuments({ status: 'held' })).toBe(0);
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('chạy lại mọi chế độ seed không trùng và vẫn khớp sổ cái', async () => {
    await seed();
    const counts = async () => [await WalletOrder.countDocuments(), await WalletTransaction.countDocuments(), await WalletHold.countDocuments()];
    const before = await counts();
    const again = await seed();
    expect(again.wallet).toEqual({ orders: 0, entries: 0 });
    expect(await seedWallet()).toEqual({ orders: 0, entries: 0 });
    expect(await counts()).toEqual(before);
    await seed({ reset: true, demo: true });
    expect(await counts()).toEqual(before);
    expect((await verifyWallets()).ok).toBe(true);
  });

  it('tài khoản demo xem được số dư và đơn của mình qua API', async () => {
    await seed();
    const login = await request(app).post(`${API}/auth/login`).send({ email: 'candidate1@demo.com', password: 'Candidate@123' });
    expect(login.status).toBe(200);
    const auth = bearer(login.body.data.accessToken);
    expect((await request(app).get(`${API}/wallet`).set(auth)).body.data.balance).toBe(50);
    expect((await request(app).get(`${API}/wallet/orders`).set(auth)).body.meta.total).toBe(1);
  });
});
