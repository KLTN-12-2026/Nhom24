import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { Company, Job } from '../src/models/index.js';
import { findProvince, normalizeCity, PROVINCES, REMOTE_NAME } from '../src/utils/provinces.js';
import { API, app, clearDb, createJob, createPublishedJob, registerUser, request, startDb, stopDb } from './helpers.js';

beforeAll(startDb, 120_000);
afterAll(stopDb);
beforeEach(clearDb);

/** Ghi thẳng vào DB để giả lập dữ liệu cũ (bỏ qua hook chuẩn hóa) */
const setRawCity = (id, city) => Job.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { city } });

describe('data/provinces.json', () => {
  const file = JSON.parse(fs.readFileSync(path.resolve(env.backendDir, '../data/provinces.json'), 'utf8'));

  it('đủ 34 đơn vị cấp tỉnh (6 thành phố + 28 tỉnh), mã và tên không trùng', () => {
    expect(file.provinces).toHaveLength(34);
    expect(file.provinces.filter((p) => p.group === 'city')).toHaveLength(6);
    expect(file.provinces.filter((p) => p.group === 'province')).toHaveLength(28);
    expect(new Set(file.provinces.map((p) => p.code)).size).toBe(34);
    expect(new Set(file.provinces.map((p) => p.name)).size).toBe(34);
    expect(file.provinces.filter((p) => p.popular).map((p) => p.name).sort()).toEqual(
      ['Cần Thơ', 'Hà Nội', 'Hải Phòng', 'TP. Hồ Chí Minh', 'Đà Nẵng'].sort(),
    );
  });

  it('không có tên cũ (alias) nào thuộc về hai đơn vị khác nhau', () => {
    const seen = new Map();
    for (const p of PROVINCES) {
      for (const label of [p.name, ...p.aliases]) {
        const key = label.toLowerCase();
        expect(seen.has(key) && seen.get(key) !== p.name, `${label} trùng`).toBe(false);
        seen.set(key, p.name);
      }
    }
  });
});

describe('chuẩn hóa tên thành phố', () => {
  it.each([
    ['TP.HCM', 'TP. Hồ Chí Minh'],
    ['tp hcm', 'TP. Hồ Chí Minh'],
    ['Hồ Chí Minh', 'TP. Hồ Chí Minh'],
    ['HCM', 'TP. Hồ Chí Minh'],
    ['Sài Gòn', 'TP. Hồ Chí Minh'],
    ['sai gon', 'TP. Hồ Chí Minh'],
    ['Thành phố Hồ Chí Minh', 'TP. Hồ Chí Minh'],
    ['Bình Dương', 'TP. Hồ Chí Minh'],
    ['ha noi', 'Hà Nội'],
    ['TP. Hà Nội', 'Hà Nội'],
    ['da nang', 'Đà Nẵng'],
    ['Thừa Thiên Huế', 'Huế'],
    ['tỉnh Nghệ An', 'Nghệ An'],
    ['  Hải   Phòng ', 'Hải Phòng'],
    ['remote', REMOTE_NAME],
    ['Toàn quốc', REMOTE_NAME],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeCity(input)).toBe(expected);
  });

  it('tên lạ trả null', () => {
    expect(findProvince('Gotham')).toBeNull();
    expect(normalizeCity('')).toBeNull();
    expect(normalizeCity(undefined)).toBeNull();
  });
});

describe('validation city của tin', () => {
  it('tên cũ được lưu về tên chuẩn, cả khi tạo lẫn sửa', async () => {
    const employer = await registerUser('employer');
    const job = await createJob(employer, { city: 'TP.HCM' });
    expect(job.city).toBe('TP. Hồ Chí Minh');
    const res = await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ city: 'Hà Nội' });
    expect(res.body.data.city).toBe('Hà Nội');
    const again = await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ city: 'Sài Gòn' });
    expect(again.status).toBe(200);
    expect(again.body.data.city).toBe('TP. Hồ Chí Minh');
  });

  it('thành phố ngoài danh sách bị từ chối bằng tiếng Việt', async () => {
    const employer = await registerUser('employer');
    await expect(createJob(employer, { city: 'Gotham' })).rejects.toThrow(/Thành phố không hợp lệ/);
    const job = await createJob(employer, { city: 'Hà Nội' });
    const patch = await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ city: 'Gotham' });
    expect(patch.status).toBe(400);
    expect(patch.body.error.code).toBe('VALIDATION_ERROR');
    expect(patch.body.error.message).toMatch(/Thành phố không hợp lệ/);
    expect(patch.body.error.details[0].field).toBe('city');
  });

  it('chọn "Làm việc từ xa / Toàn quốc" được', async () => {
    const employer = await registerUser('employer');
    const job = await createJob(employer, { city: REMOTE_NAME, workMode: 'remote' });
    expect(job.city).toBe(REMOTE_NAME);
  });

  it('tin cũ có thành phố lạ vẫn sửa được trường khác, nhưng không đổi sang tên lạ khác', async () => {
    const employer = await registerUser('employer');
    const job = await createJob(employer);
    await setRawCity(job.id, 'Thành phố cũ lạ');

    const keep = await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ title: 'Mới', city: 'Thành phố cũ lạ' });
    expect(keep.status).toBe(200);
    expect(keep.body.data.city).toBe('Thành phố cũ lạ');

    const other = await request(app).put(`${API}/jobs/${job.id}`).set(employer.auth).send({ city: 'Nơi khác lạ' });
    expect(other.status).toBe(400);
  });
});

describe('validation city của công ty', () => {
  it('chuẩn hóa, từ chối tên lạ, cho phép bỏ trống', async () => {
    const employer = await registerUser('employer');
    const ok = await request(app).put(`${API}/companies/me`).set(employer.auth).send({ city: 'hồ chí minh' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.city).toBe('TP. Hồ Chí Minh');

    const bad = await request(app).put(`${API}/companies/me`).set(employer.auth).send({ city: 'Gotham' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/Thành phố không hợp lệ/);

    const empty = await request(app).put(`${API}/companies/me`).set(employer.auth).send({ city: '' });
    expect(empty.status).toBe(200);
  });

  it('công ty cũ giữ nguyên thành phố lạ khi sửa các trường khác', async () => {
    const employer = await registerUser('employer');
    await Company.collection.updateMany({}, { $set: { city: 'Nơi lạ' } });
    const res = await request(app).put(`${API}/companies/me`).set(employer.auth).send({ name: 'Tên mới', city: 'Nơi lạ' });
    expect(res.status).toBe(200);
    expect(res.body.data.city).toBe('Nơi lạ');
  });
});

describe('GET /meta/provinces', () => {
  it('trả đủ 34 + từ xa kèm số tin đang tuyển (published, còn hạn), gộp tên cũ', async () => {
    const employer = await registerUser('employer');
    await createPublishedJob(employer, { city: 'Hà Nội' });
    await createPublishedJob(employer, { city: 'Hà Nội' });
    await createPublishedJob(employer, { city: REMOTE_NAME, workMode: 'remote' });
    const legacy = await createPublishedJob(employer, { city: 'Đà Nẵng' });
    await setRawCity(legacy.id, 'TP.HCM');
    await createJob(employer, { city: 'Cần Thơ' }); // draft
    const expired = await createPublishedJob(employer, { city: 'Huế' });
    await Job.updateOne({ _id: expired.id }, { deadline: new Date(Date.now() - 86_400_000) });

    const res = await request(app).get(`${API}/meta/provinces`); // public
    expect(res.status).toBe(200);
    const list = res.body.data;
    expect(list).toHaveLength(35);
    expect(list[0]).toEqual(
      expect.objectContaining({ code: expect.any(String), name: expect.any(String), nameSearch: expect.any(String), group: expect.any(String), popular: expect.any(Boolean), jobCount: expect.any(Number) }),
    );
    const find = (name) => list.find((p) => p.name === name);
    expect(find('Hà Nội').jobCount).toBe(2);
    expect(find('TP. Hồ Chí Minh').jobCount).toBe(1);
    expect(find(REMOTE_NAME)).toMatchObject({ jobCount: 1, group: 'remote' });
    expect(find('Cần Thơ').jobCount).toBe(0);
    expect(find('Huế').jobCount).toBe(0);
  });

  it('/meta/cities dùng cùng tên chuẩn', async () => {
    const employer = await registerUser('employer');
    await createPublishedJob(employer, { city: 'Hà Nội' });
    const legacy = await createPublishedJob(employer, { city: 'Hà Nội' });
    await setRawCity(legacy.id, 'Hồ Chí Minh');
    const res = await request(app).get(`${API}/meta/cities`);
    expect(res.body.data).toEqual(['Hà Nội', 'TP. Hồ Chí Minh']);
  });
});

describe('bộ lọc city theo tên chuẩn, không dấu', () => {
  it('GET /jobs khớp tên cũ lẫn tên chuẩn, gõ không dấu cũng được', async () => {
    const employer = await registerUser('employer');
    await createPublishedJob(employer, { title: 'A', city: 'TP. Hồ Chí Minh' });
    const legacy = await createPublishedJob(employer, { title: 'B', city: 'Hà Nội' });
    await setRawCity(legacy.id, 'Sài Gòn');
    await createPublishedJob(employer, { title: 'C', city: 'Đà Nẵng' });
    await createPublishedJob(employer, { title: 'D', city: REMOTE_NAME, workMode: 'remote' });

    const titles = async (city) => (await request(app).get(`${API}/jobs`).query({ city })).body.data.map((j) => j.title).sort();
    expect(await titles('TP. Hồ Chí Minh')).toEqual(['A', 'B']);
    expect(await titles('ho chi minh')).toEqual(['A', 'B']);
    expect(await titles('TPHCM')).toEqual(['A', 'B']);
    expect(await titles('da nang')).toEqual(['C']);
    expect(await titles(REMOTE_NAME)).toEqual(['D']);
    expect(await titles('Cần Thơ')).toEqual([]);
  });

  it('GET /companies lọc theo tên chuẩn', async () => {
    const a = await registerUser('employer');
    const b = await registerUser('employer', 2);
    await request(app).put(`${API}/companies/me`).set(a.auth).send({ name: 'An', city: 'Hà Nội' });
    await request(app).put(`${API}/companies/me`).set(b.auth).send({ name: 'Bình', city: 'Hồ Chí Minh' });
    await createPublishedJob(a);
    await createPublishedJob(b);
    const names = async (city) => (await request(app).get(`${API}/companies`).query({ city })).body.data.map((c) => c.name);
    expect(await names('ha noi')).toEqual(['An']);
    expect(await names('Sài Gòn')).toEqual(['Bình']);
  });
});
