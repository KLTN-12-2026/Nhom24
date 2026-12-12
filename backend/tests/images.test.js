import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/error.js';
import { createLimiter, imageUploadLimiter, imageUploadLimiterOptions } from '../src/middlewares/rateLimit.js';
import { Company, User } from '../src/models/index.js';
import candidateRoutes from '../src/modules/candidates/route.js';
import companyRoutes from '../src/modules/companies/route.js';
import { imageFilePath, removeImage, sniffImageType } from '../src/utils/images.js';
import { seedCompanyImages } from '../scripts/seedImages.js';
import { API, app, clearDb, registerAdmin, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

const solid = (width, height, background = '#0f766e') => sharp({ create: { width, height, channels: 3, background } });
const png = (w = 300, h = 200) => solid(w, h).png().toBuffer();
const jpeg = (w = 300, h = 200) => solid(w, h).jpeg().toBuffer();
const webp = (w = 300, h = 200) => solid(w, h).webp().toBuffer();
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><script>alert(1)</script><rect width="200" height="200"/></svg>');

const abs = (rel) => path.join(env.UPLOAD_DIR, rel);
const exists = (rel) => fs.existsSync(abs(rel));
// Đọc qua buffer: sharp giữ khóa file theo đường dẫn trên Windows nên sẽ chặn việc xóa ảnh cũ trong chính test
const meta = (rel) => sharp(fs.readFileSync(abs(rel))).metadata();

const upload = (url, auth, field, buf, filename = 'anh.png', contentType = 'image/png') =>
  request(app).post(`${API}${url}`).set(auth).attach(field, buf, { filename, contentType });

const uploadLogo = (emp, buf, ...rest) => upload('/companies/me/logo', emp.auth, 'logo', buf, ...rest);
const uploadCover = (emp, buf, ...rest) => upload('/companies/me/cover', emp.auth, 'cover', buf, ...rest);
const uploadAvatar = (cand, buf, ...rest) => upload('/candidates/me/avatar', cand.auth, 'avatar', buf, ...rest);

describe('nhận dạng ảnh bằng magic bytes', () => {
  it('nhận jpeg / png / webp, từ chối svg, gif, pdf, rỗng', async () => {
    expect(sniffImageType(await jpeg())).toBe('jpeg');
    expect(sniffImageType(await png())).toBe('png');
    expect(sniffImageType(await webp())).toBe('webp');
    expect(sniffImageType(SVG)).toBeNull();
    expect(sniffImageType(Buffer.from('GIF89a......'))).toBeNull();
    expect(sniffImageType(Buffer.from('%PDF-1.7 .........'))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
  });
});

describe('logo công ty', () => {
  it('nhận jpg, png, webp; lưu .webp tên ngẫu nhiên không lộ tên gốc; đổi cỡ về tối đa 512', async () => {
    const employer = await registerUser('employer');
    for (const [buf, name, type] of [
      [await jpeg(1600, 900), 'cong-ty-bi-mat.jpg', 'image/jpeg'],
      [await png(80, 80), 'logo.png', 'image/png'],
      [await webp(700, 700), 'logo.webp', 'image/webp'],
    ]) {
      const res = await uploadLogo(employer, buf, name, type);
      expect(res.status).toBe(200);
      const { logoPath } = res.body.data;
      expect(logoPath).toMatch(/^logos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/);
      expect(logoPath).not.toContain('bi-mat');
      const m = await meta(logoPath);
      expect(m.format).toBe('webp');
      expect(Math.max(m.width, m.height)).toBeLessThanOrEqual(512);
    }
    const big = await meta((await Company.findOne({ ownerId: employer.id })).logoPath);
    expect(big.width).toBe(512); // 700x700 thu về 512; 80x80 không bị phóng to ở lần trước
  });

  it('không phóng to ảnh nhỏ và giữ tỉ lệ', async () => {
    const employer = await registerUser('employer');
    const res = await uploadLogo(employer, await png(120, 80));
    const m = await meta(res.body.data.logoPath);
    expect([m.width, m.height]).toEqual([120, 80]);
  });

  it('thay logo mới thì xóa file cũ; xóa logo thì xóa file', async () => {
    const employer = await registerUser('employer');
    const first = (await uploadLogo(employer, await png())).body.data.logoPath;
    const second = (await uploadLogo(employer, await png())).body.data.logoPath;
    expect(second).not.toBe(first);
    expect(exists(first)).toBe(false);
    expect(exists(second)).toBe(true);

    const del = await request(app).delete(`${API}/companies/me/logo`).set(employer.auth);
    expect(del.status).toBe(200);
    expect(del.body.data.logoPath).toBeUndefined();
    expect(exists(second)).toBe(false);
    expect((await request(app).delete(`${API}/companies/me/logo`).set(employer.auth)).status).toBe(404);
  });

  it('file giả mạo đuôi / mimetype bị từ chối và không để lại file', async () => {
    const employer = await registerUser('employer');
    const before = fs.existsSync(abs('logos')) ? fs.readdirSync(abs('logos')).length : 0;
    const fakes = [
      [Buffer.from('MZ\x90\x00 chương trình giả ảnh'.padEnd(200, 'x')), 'logo.png', 'image/png'], // exe đặt tên .png
      [Buffer.from('%PDF-1.7 giả ảnh '.padEnd(200, 'x')), 'logo.jpg', 'image/jpeg'],
      [Buffer.from('<?php echo 1; ?>'.padEnd(200, ' ')), 'logo.webp', 'image/webp'],
      [SVG, 'logo.png', 'image/png'], // SVG đổi đuôi thành png
      [SVG, 'logo.svg', 'image/svg+xml'],
      [Buffer.from('GIF89a'.padEnd(200, '\0')), 'logo.png', 'image/png'],
    ];
    for (const [buf, name, type] of fakes) {
      const res = await uploadLogo(employer, buf, name, type);
      expect(res.status, name).toBe(415);
      expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
      expect(res.body.error.message).toBe('Chỉ chấp nhận ảnh JPG, PNG hoặc WEBP');
    }
    // đuôi .jpg nhưng thật ra PNG thì vẫn được nhận vì nội dung hợp lệ, và lưu thành .webp
    const real = await uploadLogo(employer, await png(), 'that-ra-la-png.jpg', 'image/jpeg');
    expect(real.status).toBe(200);
    expect(real.body.data.logoPath).toMatch(/\.webp$/);
    expect(fs.readdirSync(abs('logos')).length).toBe(before + 1);
  });

  it('đầu file hợp lệ nhưng thân hỏng: VALIDATION_ERROR', async () => {
    const employer = await registerUser('employer');
    const broken = Buffer.concat([(await png()).subarray(0, 60), Buffer.alloc(200, 7)]);
    const res = await uploadLogo(employer, broken);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('quá cỡ (> MAX_LOGO_SIZE_MB): FILE_TOO_LARGE; ảnh quá nhỏ: VALIDATION_ERROR; thiếu file: VALIDATION_ERROR', async () => {
    const employer = await registerUser('employer');
    const huge = Buffer.concat([await png(), Buffer.alloc(env.MAX_LOGO_SIZE_MB * 1024 * 1024 + 10, 1)]);
    const tooLarge = await uploadLogo(employer, huge);
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error.code).toBe('FILE_TOO_LARGE');

    const tiny = await uploadLogo(employer, await png(20, 20));
    expect(tiny.status).toBe(400);
    expect(tiny.body.error.message).toMatch(/quá nhỏ/);

    const none = await request(app).post(`${API}/companies/me/logo`).set(employer.auth);
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('bỏ EXIF (GPS, tác giả) và xoay đúng theo hướng chụp', async () => {
    const employer = await registerUser('employer');
    const withExif = await solid(400, 200)
      .jpeg()
      .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'bi-mat' }, IFD3: { GPSLatitudeRef: 'N' } } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeTruthy(); // ảnh gốc có EXIF
    const res = await uploadLogo(employer, withExif, 'chup.jpg', 'image/jpeg');
    expect(res.status).toBe(200);
    const stored = fs.readFileSync(abs(res.body.data.logoPath));
    const m = await sharp(stored).metadata();
    expect(m.exif).toBeUndefined();
    expect(stored.includes(Buffer.from('bi-mat'))).toBe(false);
    expect([m.width, m.height]).toEqual([200, 400]); // hướng 6 xoay 90 độ
  });

  it('công ty đã xác minh vẫn đổi được logo, thay đổi được ghi nhận và admin xem được', async () => {
    const employer = await registerUser('employer');
    const admin = await registerAdmin();
    await Company.updateOne({ ownerId: employer.id }, { verificationStatus: 'verified' });
    const res = await uploadLogo(employer, await png());
    expect(res.status).toBe(200);
    expect(res.body.data.verified).toBe(true);
    expect(res.body.data.imageChanges).toMatchObject([{ kind: 'logo', action: 'set', wasVerified: true }]);

    await request(app).delete(`${API}/companies/me/logo`).set(employer.auth);
    const list = await request(app).get(`${API}/admin/companies`).query({ status: 'verified' }).set(admin.auth);
    expect(list.status).toBe(200);
    const item = list.body.data.find((c) => c.id === res.body.data.id);
    expect(item.imageChanges.map((c) => c.action)).toEqual(['set', 'remove']);

    // API công khai không lộ nhật ký
    const publicView = await request(app).get(`${API}/companies/${res.body.data.id}`);
    expect(publicView.body.data).not.toHaveProperty('imageChanges');
  });
});

describe('ảnh bìa công ty', () => {
  it('cắt giữa về đúng tỉ lệ 3:1 và tối đa 1500 rộng', async () => {
    const employer = await registerUser('employer');
    const res = await uploadCover(employer, await jpeg(3000, 2000), 'bia.jpg', 'image/jpeg');
    expect(res.status).toBe(200);
    expect(res.body.data.coverPath).toMatch(/^covers\/[0-9a-f-]+\.webp$/);
    const m = await meta(res.body.data.coverPath);
    expect([m.width, m.height]).toEqual([1500, 500]);

    const small = await uploadCover(employer, await png(800, 800));
    const ms = await meta(small.body.data.coverPath);
    expect([ms.width, ms.height]).toEqual([800, 267]); // không phóng to, vẫn đúng 3:1
    expect(exists(res.body.data.coverPath)).toBe(false); // ảnh cũ đã bị xóa
  });

  it('ảnh quá hẹp bị từ chối; xóa ảnh bìa; công khai trả coverPath', async () => {
    const employer = await registerUser('employer');
    expect((await uploadCover(employer, await png(400, 300))).status).toBe(400);

    const ok = await uploadCover(employer, await png(1200, 600));
    const pub = await request(app).get(`${API}/companies/${ok.body.data.id}`);
    expect(pub.body.data.coverPath).toBe(ok.body.data.coverPath);

    expect((await request(app).delete(`${API}/companies/me/cover`).set(employer.auth)).status).toBe(200);
    expect(exists(ok.body.data.coverPath)).toBe(false);
    expect((await request(app).delete(`${API}/companies/me/cover`).set(employer.auth)).status).toBe(404);
  });
});

describe('ảnh đại diện ứng viên', () => {
  it('cắt vuông tối đa 512, lưu trong user và hồ sơ của chính chủ, thay ảnh thì xóa ảnh cũ', async () => {
    const candidate = await registerUser('candidate');
    const first = await uploadAvatar(candidate, await jpeg(1200, 800), 'toi.jpg', 'image/jpeg');
    expect(first.status).toBe(200);
    const { avatarPath } = first.body.data;
    expect(avatarPath).toMatch(/^avatars\/[0-9a-f-]+\.webp$/);
    const m = await meta(avatarPath);
    expect([m.width, m.height]).toEqual([512, 512]);

    const me = await request(app).get(`${API}/auth/me`).set(candidate.auth);
    expect(me.body.data.user.avatarPath).toBe(avatarPath);
    const profile = await request(app).get(`${API}/candidates/me`).set(candidate.auth);
    expect(profile.body.data.avatarPath).toBe(avatarPath);

    const second = await uploadAvatar(candidate, await png(300, 300));
    expect(second.body.data.avatarPath).not.toBe(avatarPath);
    expect(exists(avatarPath)).toBe(false);

    const del = await request(app).delete(`${API}/candidates/me/avatar`).set(candidate.auth);
    expect(del.body.data).toEqual({ avatarPath: null });
    expect(exists(second.body.data.avatarPath)).toBe(false);
    expect((await request(app).delete(`${API}/candidates/me/avatar`).set(candidate.auth)).status).toBe(404);
    expect((await User.findById(candidate.id)).avatarPath).toBeUndefined();
  });

  it('từ chối SVG và file giả mạo', async () => {
    const candidate = await registerUser('candidate');
    expect((await uploadAvatar(candidate, SVG, 'a.svg', 'image/svg+xml')).status).toBe(415);
    expect((await uploadAvatar(candidate, SVG, 'a.png', 'image/png')).status).toBe(415);
    expect((await uploadAvatar(candidate, Buffer.from('not an image at all'), 'a.jpg', 'image/jpeg')).status).toBe(415);
  });

  it('ảnh đại diện không lộ ở API công khai của công ty hay người khác', async () => {
    const a = await registerUser('candidate', 1);
    const b = await registerUser('candidate', 2);
    await uploadAvatar(a, await png());
    const meB = await request(app).get(`${API}/candidates/me`).set(b.auth);
    expect(meB.body.data.avatarPath).toBeNull();
  });
});

describe('quyền sở hữu', () => {
  it('chỉ đúng vai trò: không token 401; ứng viên không đụng ảnh công ty; nhà tuyển dụng và admin không đụng ảnh đại diện', async () => {
    const employer = await registerUser('employer');
    const candidate = await registerUser('candidate');
    const admin = await registerAdmin();
    const img = await png();

    expect((await request(app).post(`${API}/companies/me/logo`).attach('logo', img, 'a.png')).status).toBe(401);
    expect((await request(app).post(`${API}/candidates/me/avatar`).attach('avatar', img, 'a.png')).status).toBe(401);
    expect((await request(app).delete(`${API}/companies/me/cover`)).status).toBe(401);

    expect((await uploadLogo(candidate, img)).status).toBe(403);
    expect((await uploadCover(candidate, img)).status).toBe(403);
    expect((await request(app).delete(`${API}/companies/me/logo`).set(candidate.auth)).status).toBe(403);
    expect((await uploadAvatar(employer, img)).status).toBe(403);
    expect((await request(app).delete(`${API}/candidates/me/avatar`).set(employer.auth)).status).toBe(403);
    expect((await uploadLogo(admin, img)).status).toBe(403);
    expect((await uploadAvatar(admin, img)).status).toBe(403);
    expect((await request(app).delete(`${API}/candidates/me/avatar`).set(admin.auth)).status).toBe(403);
  });

  it('hai nhà tuyển dụng: mỗi người chỉ thao tác ảnh công ty của mình, không có tham số id để lách', async () => {
    const e1 = await registerUser('employer', 1);
    const e2 = await registerUser('employer', 2);
    const c1 = await Company.findOne({ ownerId: e1.id });
    const r1 = await uploadLogo(e1, await png());
    expect(r1.body.data.id).toBe(c1.id);

    // e2 gửi thêm id công ty của e1 qua query / body / form: vẫn chỉ tác động công ty của e2
    const sneaky = await request(app)
      .post(`${API}/companies/me/logo?id=${c1.id}&companyId=${c1.id}`)
      .set(e2.auth)
      .field('companyId', c1.id)
      .attach('logo', await png(), 'a.png');
    expect(sneaky.status).toBe(200);
    expect(sneaky.body.data.id).not.toBe(c1.id);
    expect((await Company.findById(c1.id)).logoPath).toBe(r1.body.data.logoPath);
    expect(exists(r1.body.data.logoPath)).toBe(true);

    // e2 xóa logo của mình không đụng logo của e1
    await request(app).delete(`${API}/companies/me/logo`).set(e2.auth);
    expect(exists(r1.body.data.logoPath)).toBe(true);
    // đường dẫn có id công ty khác không tồn tại cho thao tác ghi
    expect((await request(app).delete(`${API}/companies/${c1.id}/logo`).set(e2.auth)).status).toBe(404);
    expect((await request(app).post(`${API}/companies/${c1.id}/logo`).set(e2.auth)).status).toBe(404);
  });

  it('PUT /companies/me không đặt được logoPath / coverPath / imageChanges', async () => {
    const employer = await registerUser('employer');
    const res = await request(app)
      .put(`${API}/companies/me`)
      .set(employer.auth)
      .send({ name: 'ACME', logoPath: 'cv/x.pdf', coverPath: '../x', imageChanges: [{ kind: 'logo' }] });
    expect(res.status).toBe(200);
    expect(res.body.data.logoPath).toBeUndefined();
    expect(res.body.data.coverPath).toBeUndefined();
    expect(res.body.data.imageChanges).toEqual([]);
  });
});

describe('giới hạn tần suất tải ảnh', () => {
  it('các tuyến tải ảnh đều gắn imageUploadLimiter, cấu hình theo giờ / tài khoản', () => {
    const hasLimiter = (router, routePath) => {
      const layer = router.stack.find((l) => l.route?.path === routePath && l.route.methods.post);
      return layer.route.stack.map((s) => s.handle).includes(imageUploadLimiter);
    };
    expect(hasLimiter(companyRoutes, '/me/logo')).toBe(true);
    expect(hasLimiter(companyRoutes, '/me/cover')).toBe(true);
    expect(hasLimiter(candidateRoutes, '/me/avatar')).toBe(true);
    expect(imageUploadLimiterOptions).toMatchObject({ windowMs: 3_600_000, limit: env.IMAGE_UPLOADS_PER_HOUR });
  });

  it('vượt hạn mức thì RATE_LIMITED (bật lại bộ giới hạn đang bị tắt khi test)', async () => {
    const mini = express();
    mini.post('/upload', (req, res, next) => ((req.user = { id: 'u1' }), next()), createLimiter({ ...imageUploadLimiterOptions, limit: 3, skip: () => false }), (req, res) =>
      res.json({ ok: true }),
    );
    mini.use(errorHandler);
    for (let i = 0; i < 3; i++) expect((await request(mini).post('/upload')).status).toBe(200);
    const blocked = await request(mini).post('/upload');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('GET /media/:kind/:filename', () => {
  it('phục vụ ảnh đã tải với header an toàn', async () => {
    const employer = await registerUser('employer');
    const { logoPath } = (await uploadLogo(employer, await png())).body.data;
    const res = await request(app).get(`${API}/media/${logoPath}`); // công khai, không token
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['cache-control']).toContain('immutable');
    expect(sniffImageType(res.body)).toBe('webp');
  });

  it('không phục vụ file khác: tên lạ, thư mục lạ, traversal, CV, giấy phép, ảnh ở thư mục khác', async () => {
    const employer = await registerUser('employer');
    const { logoPath } = (await uploadLogo(employer, await png())).body.data;
    const [, name] = logoPath.split('/');
    fs.mkdirSync(abs('cv'), { recursive: true });
    fs.writeFileSync(abs('cv/secret.pdf'), '%PDF-1.4 secret');
    fs.writeFileSync(abs('logos/ghi-chu.txt'), 'hello');
    fs.writeFileSync(abs('logos/index.html'), '<script>1</script>');

    const get = (url) => request(app).get(`${API}${url}`);
    const targets = [
      '/media/cv/secret.pdf',
      '/media/logos/secret.pdf',
      '/media/logos/ghi-chu.txt',
      '/media/logos/index.html',
      '/media/private/' + name,
      '/media/avatars/' + name, // ảnh logo nhưng sai thư mục
      '/media/logos/..%2Fcv%2Fsecret.pdf',
      '/media/logos/%2E%2E%2Fcv%2Fsecret.pdf',
      '/media/..%2Fcv/secret.pdf',
      '/media/logos/..%5Ccv%5Csecret.pdf',
      '/media/logos/' + name + '%00.png',
      '/media/logos/' + name.replace('.webp', '.svg'),
      '/media/logos/' + name.toUpperCase(),
      '/media/logos/',
      '/media/logos',
    ];
    for (const url of targets) expect((await get(url)).status, url).toBe(404);
    expect((await get(`/media/${logoPath}`)).status).toBe(200);
  });

  it('không theo symlink ra ngoài thư mục ảnh', async () => {
    const outside = path.join(env.UPLOAD_DIR, 'outside-secret.webp');
    fs.mkdirSync(abs('logos'), { recursive: true });
    fs.writeFileSync(outside, await webp());
    const link = abs('logos/11111111-1111-4111-8111-111111111111.webp');
    try {
      fs.symlinkSync(outside, link);
    } catch {
      return; // máy không cho tạo symlink (Windows không quyền): bỏ qua ca này
    }
    expect((await request(app).get(`${API}/media/logos/11111111-1111-4111-8111-111111111111.webp`)).status).toBe(404);
    fs.rmSync(link, { force: true });
  });

  it('imageFilePath và removeImage chặn traversal, removeImage không xóa file ngoài thư mục loại', async () => {
    expect(imageFilePath('logos', '../cv/x.webp')).toBeNull();
    expect(imageFilePath('cv', '11111111-1111-4111-8111-111111111111.webp')).toBeNull();
    const victim = abs('cv/keep.pdf');
    fs.mkdirSync(abs('cv'), { recursive: true });
    fs.writeFileSync(victim, 'x');
    for (const p of ['cv/keep.pdf', 'logos/../cv/keep.pdf', '../cv/keep.pdf', abs('cv/keep.pdf'), 'covers/11111111-1111-4111-8111-111111111111.webp/..']) {
      await removeImage('logos', p);
    }
    expect(fs.existsSync(victim)).toBe(true);
  });

  it('logo cũ dạng .png trước v1.22 vẫn được phục vụ và xóa khi thay', async () => {
    const employer = await registerUser('employer');
    const legacy = 'logos/22222222-2222-4222-8222-222222222222.png';
    fs.mkdirSync(abs('logos'), { recursive: true });
    fs.writeFileSync(abs(legacy), await png());
    const company = await Company.findOneAndUpdate({ ownerId: employer.id }, { logoPath: legacy }, { new: true });
    const res = await request(app).get(`${API}/media/${legacy}`);
    expect(res.headers['content-type']).toBe('image/png');
    expect((await request(app).get(`${API}/companies/${company.id}/logo`)).status).toBe(200);

    const next = await uploadLogo(employer, await png());
    expect(next.status).toBe(200);
    expect(exists(legacy)).toBe(false);
  });
});

describe('seed ảnh mẫu', () => {
  it('vẽ logo và ảnh bìa hợp lệ, chạy lại không tạo thêm file và không đè ảnh chủ công ty tự tải', async () => {
    const owners = [];
    for (let n = 1; n <= 12; n++) owners.push(await registerUser('employer', n));
    const mine = await Company.findOne({ ownerId: owners[0].id });
    const own = (await uploadLogo(owners[0], await png())).body.data.logoPath;

    const first = await seedCompanyImages();
    expect(first.logos).toBeGreaterThan(0);
    const companies = await Company.find({});
    const withLogo = companies.filter((c) => c.logoPath);
    expect(withLogo.length).toBeLessThan(companies.length); // vẫn có công ty dùng chữ cái đầu
    for (const c of withLogo) {
      expect(exists(c.logoPath)).toBe(true);
      expect((await meta(c.logoPath)).format).toBe('webp');
      expect(c.logoPath).toMatch(/^logos\/[0-9a-f-]+\.webp$/);
    }
    for (const c of companies.filter((c) => c.coverPath)) {
      const m = await meta(c.coverPath);
      expect([m.width, m.height]).toEqual([1500, 500]);
    }
    expect((await Company.findById(mine.id)).logoPath).toBe(own);

    const count = () => fs.readdirSync(abs('logos')).length + (fs.existsSync(abs('covers')) ? fs.readdirSync(abs('covers')).length : 0);
    const filesBefore = count();
    const second = await seedCompanyImages();
    expect(second).toEqual({ logos: 0, covers: 0 });
    expect(count()).toBe(filesBefore);

    // Sau --reset (xóa DB, giữ file) tên file cố định nên ghi đè đúng file cũ, không phình thêm
    const names = companies.map((c) => c.name);
    await Company.updateMany({}, { $unset: { logoPath: '', coverPath: '' } });
    await seedCompanyImages();
    expect(count()).toBeLessThanOrEqual(filesBefore + 1); // chỉ công ty có ảnh tự tải nay được vẽ thêm một logo mẫu
    expect(names.length).toBe(12);
  });
});
