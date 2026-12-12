import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertMailConfig, env } from '../src/config/env.js';
import { mailOutbox, registerMailProvider, sendMail } from '../src/providers/mail/index.js';
import { API, app, clearDb, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  mailOutbox.clear();
});

describe('Cấu hình SMTP lúc khởi động', () => {
  it('log và memory không yêu cầu SMTP_*', () => {
    expect(() => assertMailConfig({ MAIL_PROVIDER: 'log' })).not.toThrow();
    expect(() => assertMailConfig({ MAIL_PROVIDER: 'memory' })).not.toThrow();
  });

  it('smtp thiếu biến thì báo rõ tên biến thiếu, không in giá trị', () => {
    let message = '';
    try {
      assertMailConfig({ MAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'me@gmail.com', SMTP_PASS: '' });
    } catch (err) {
      message = err.message;
    }
    expect(message).toContain('SMTP_PASS');
    expect(message).not.toContain('SMTP_HOST,');
    expect(message).not.toContain('me@gmail.com');
  });

  it('smtp đủ biến thì qua', () => {
    expect(() =>
      assertMailConfig({ MAIL_PROVIDER: 'smtp', SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p' }),
    ).not.toThrow();
  });
});

describe('Gửi thư lỗi không làm hỏng luồng chính (provider giả, không gọi mạng)', () => {
  const originals = {};
  afterEach(() => {
    Object.assign(env, originals);
    vi.restoreAllMocks();
  });
  const patchEnv = (values) => {
    for (const key of Object.keys(values)) originals[key] ??= env[key];
    Object.assign(env, values);
  };

  it('lỗi provider: sendMail trả false và log không lộ mật khẩu', async () => {
    const secret = 'abcd efgh ijkl mnop';
    registerMailProvider('fake-fail', {
      async send() {
        throw new Error(`535 auth failed for pass ${secret} / ${secret.replace(/\s+/g, '')}`);
      },
    });
    patchEnv({ MAIL_PROVIDER: 'fake-fail', SMTP_PASS: secret, isTest: false });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendMail({ to: 'a@b.com', subject: 's', text: 't' })).toBe(false);
    const out = err.mock.calls.flat().join('\n');
    expect(out).toContain('a@b.com');
    expect(out).not.toContain(secret);
    expect(out).not.toContain('abcdefghijklmnop');
  });

  it('forgot-password vẫn trả cùng kết quả khi gửi thư lỗi, kể cả email không tồn tại', async () => {
    registerMailProvider('fake-fail', {
      async send() {
        throw new Error('boom');
      },
    });
    await registerUser('candidate');
    patchEnv({ MAIL_PROVIDER: 'fake-fail' });
    const known = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'candidate1@test.com' });
    const unknown = await request(app).post(`${API}/auth/forgot-password`).send({ email: 'ghost@test.com' });
    expect(known.status).toBe(unknown.status);
    expect(known.body).toEqual(unknown.body);
  });
});
