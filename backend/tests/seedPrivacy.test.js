import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PRIVACY } from '../src/config/constants.js';
import { AiDailyStat, AiUserDaily, User } from '../src/models/index.js';
import { usageDay } from '../src/modules/ai/quota.js';
import { seed, seedAiStats } from '../scripts/seed.js';
import { API, app, bearer, clearDb, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

describe('seed: quyền riêng tư và theo dõi AI (v1.23)', () => {
  it('mọi tài khoản mẫu đã đồng ý điều khoản hiện hành; có số liệu AI 7 ngày cho trang admin; chạy lại không trùng', async () => {
    const summary = await seed();
    expect(summary.aiStats.days).toBe(7);

    const users = await User.find({}).lean();
    expect(users.length).toBeGreaterThan(0);
    expect(users.every((u) => u.termsVersion === PRIVACY.TERMS_VERSION && u.termsAcceptedAt)).toBe(true);

    const stats = await AiDailyStat.find({}).sort({ day: 1 }).lean();
    expect(stats).toHaveLength(7);
    expect(stats.at(-1).day).toBe(usageDay());
    expect(stats.every((s) => s.calls > 0 && s.expiresAt > new Date())).toBe(true);
    expect(await AiUserDaily.countDocuments()).toBe(3);

    // số liệu thật không bị ghi đè khi seed lại
    await AiDailyStat.updateOne({ day: usageDay() }, { calls: 123 });
    expect((await seedAiStats()).days).toBe(0);
    expect((await AiDailyStat.findOne({ day: usageDay() })).calls).toBe(123);

    // admin mẫu xem được trang theo dõi
    const login = await request(app).post(`${API}/auth/admin/login`).send({ email: 'admin@demo.com', password: 'Admin@123' });
    expect(login.status).toBe(200);
    const res = await request(app).get(`${API}/admin/ai/stats`).set(bearer(login.body.data.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data.days.filter((d) => d.calls > 0)).toHaveLength(7);
    expect(res.body.data.topUsers).toHaveLength(3);
    expect(res.body.data.totals.templateRate).toBeGreaterThan(0);
  });
});
