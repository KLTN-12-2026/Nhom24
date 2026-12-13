/**
 * Tải hàng loạt CV thử qua API ứng viên và đo độ chính xác của bộ đọc CV. CHỈ DÙNG VỚI DATABASE DEV.
 * Cần backend đang chạy (npm run dev) cùng .env với script này.
 *
 *   node scripts/bulkCvTest.js --dry-run     chỉ in ra việc sẽ làm, không kết nối DB hay API
 *   node scripts/bulkCvTest.js               chạy thử 5 CV đầu (mặc định --limit 5)
 *   node scripts/bulkCvTest.js --limit 100   cả bộ
 *
 * Tham số: --limit N | --docx | --dry-run
 *   --resume            tài khoản đã phân tích xong đúng file đó thì lấy lại kết quả đã lưu, không gọi AI
 *   --delay <giây>      nghỉ giữa hai CV (mặc định 8)
 *   --dir <thư mục>     thư mục dữ liệu (mặc định D:\Project\cv_test_100)
 *   --api <url>         mặc định http://localhost:<PORT>/api/v1
 *   --allow-remote-db   cho phép MongoDB không nằm trên máy này (vd cluster dev trên Atlas)
 *
 * Mật khẩu chung của các tài khoản thử: biến môi trường BULK_CV_PASSWORD, không đặt thì dùng giá trị mặc định bên dưới.
 * Tài khoản được tạo thẳng bằng model (đăng ký qua API bị giới hạn 10 lần / giờ và gửi thư xác minh), hồ sơ để
 * isPublic=false để không lẫn vào kết quả tìm ứng viên. Đăng nhập và tải CV đi qua API thật; script tự giãn nhịp theo
 * giới hạn đăng nhập (10 / 15 phút / IP) và AI_IP_HOURLY_LIMIT, gặp 429 hoặc hết ngân sách AI thì dừng ngay.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { connectDB, describeConnection, disconnectDB, redactSecrets } from '../src/config/db.js';
import { PRIVACY } from '../src/config/constants.js';
import { env } from '../src/config/env.js';
import { getStats } from '../src/modules/ai/budget.js';
import { CandidateProfile, User } from '../src/models/index.js';
import { hashPassword } from '../src/utils/hash.js';

const DEFAULT_DIR = 'D:\\Project\\cv_test_100';
const DEFAULT_PASSWORD = 'CvTest@2026dev';
const DEFAULT_LIMIT = 5;
const MINUTE = 60 * 1000;
// Chừa một lượt so với loginLimiter (10 / 15 phút) và vài lượt so với giới hạn AI theo IP
const LOGIN_WINDOW = { ms: 15 * MINUTE, max: 9 };
const uploadWindow = () => ({ ms: 60 * MINUTE, max: Math.max(1, env.AI_IP_HOURLY_LIMIT - 2) });
const AI_CALLS_PER_CV = 2; // đọc CV + embedding hồ sơ
const REQUEST_TIMEOUT_MS = 5 * MINUTE;
const MAX_OVERLOADED_IN_A_ROW = 3;
const STOP_REASONS = ['quota', 'budget', 'disabled', 'config'];
const YEARS_TOLERANCE = 0.5; // AI làm tròn số năm theo bậc 0.5

const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/* ---------- Quy đổi đáp án sang enum của ứng dụng ---------- */

const FIELD_MAP = {
  Frontend: 'it-software',
  Backend: 'it-software',
  Fullstack: 'it-software',
  Mobile: 'it-software',
  QA: 'it-software',
  BA: 'it-software',
  Data: 'it-data-ai',
  DevOps: 'it-infra-security',
  UIUX: 'design',
  DoHoa: 'design',
  Marketing: 'marketing',
  KinhDoanh: 'sales',
  KeToan: 'finance-accounting',
  NhanSu: 'hr-admin',
  HanhChinh: 'hr-admin',
};
const LEVEL_MAP = { intern: 'intern', fresher: 'fresher', junior: 'junior', mid: 'middle', senior: 'senior', lead: 'lead', manager: 'manager' };
const EDUCATION_MAP = { 'Trung cấp': 'high_school', 'Cao đẳng': 'college', 'Đại học': 'bachelor', 'Thạc sĩ': 'master', 'Tiến sĩ': 'phd' };

const lookup = (map, value, column) => {
  const key = String(value ?? '').trim().normalize('NFC');
  if (!Object.hasOwn(map, key)) throw new Error(`Đáp án có giá trị lạ ở cột ${column}: "${key}", cần bổ sung bảng quy đổi`);
  return map[key];
};

export function expectedOf(row) {
  const years = Number(row.tong_so_nam_kn);
  if (!Number.isFinite(years)) throw new Error(`Cột tong_so_nam_kn không phải số: "${row.tong_so_nam_kn}"`);
  return {
    field: lookup(FIELD_MAP, row.nganh_chinh, 'nganh_chinh'),
    level: lookup(LEVEL_MAP, row.cap_bac, 'cap_bac'),
    education: lookup(EDUCATION_MAP, row.hoc_van_cao_nhat, 'hoc_van_cao_nhat'),
    years,
  };
}

/* ---------- File dữ liệu ---------- */

// Giải nén zip trên Windows có thể đọc tên UTF-8 thành CP437 ("Lê" -> "L├¬"): thử cả dạng đó thay vì đổi tên file
const CP437_HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
const asCp437 = (name) => Array.from(Buffer.from(name, 'utf8'), (b) => (b < 128 ? String.fromCharCode(b) : CP437_HIGH[b - 128])).join('');

export function findFile(dir, name) {
  return [name, asCp437(name)].map((n) => path.join(dir, n)).find((f) => fs.existsSync(f)) ?? null;
}

/* ---------- CSV ---------- */

export function parseCsv(text) {
  const records = [];
  let record = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') cell += src[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      record.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      record.push(cell);
      records.push(record);
      record = [];
      cell = '';
    } else cell += c;
  }
  if (cell || record.length) records.push([...record, cell]);
  const [header, ...rows] = records.filter((r) => r.some((v) => v.trim()));
  if (!header) return [];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ''])));
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const COLUMNS = [
  'stt', 'file', 'email', 'ho_ten', 'bo_cuc', 'chat_luong_cv', 'trang_thai', 'loi',
  'nganh_dap_an', 'linh_vuc_mong_doi', 'linh_vuc_ai', 'linh_vuc_dung',
  'cap_bac_dap_an', 'cap_bac_ai', 'cap_bac_dung',
  'so_nam_dap_an', 'so_nam_lien_quan_dap_an', 'so_nam_ai', 'so_nam_sai_so', 'so_nam_dung',
  'hoc_van_dap_an', 'hoc_van_ai', 'hoc_van_dung',
];
const mark = (ok) => (ok ? 'dung' : 'sai');

/** Một dòng kết quả. `parsed` null nghĩa là không đọc được CV: các cột đúng/sai để trống */
export function compareRow(row, expected, parsed) {
  const base = {
    ho_ten: row.ho_ten,
    bo_cuc: row.bo_cuc,
    chat_luong_cv: row.chat_luong_cv,
    nganh_dap_an: row.nganh_chinh,
    linh_vuc_mong_doi: expected.field,
    cap_bac_dap_an: row.cap_bac,
    so_nam_dap_an: row.tong_so_nam_kn,
    so_nam_lien_quan_dap_an: row.so_nam_kn_lien_quan,
    hoc_van_dap_an: row.hoc_van_cao_nhat,
  };
  if (!parsed) return base;
  const years = Number(parsed.totalYearsExperience);
  const diff = Number.isFinite(years) ? Math.round(Math.abs(years - expected.years) * 100) / 100 : null;
  return {
    ...base,
    linh_vuc_ai: parsed.primaryField,
    linh_vuc_dung: mark(parsed.primaryField === expected.field),
    cap_bac_ai: parsed.seniority,
    cap_bac_dung: mark(parsed.seniority === expected.level),
    so_nam_ai: Number.isFinite(years) ? years : '',
    so_nam_sai_so: diff ?? '',
    so_nam_dung: mark(diff !== null && diff <= YEARS_TOLERANCE + 1e-9),
    hoc_van_ai: parsed.highestEducation,
    hoc_van_dung: mark(parsed.highestEducation === expected.education),
  };
}

export function summarize(results) {
  const read = results.filter((r) => r.trang_thai === 'ok');
  const rate = (key) => {
    const ok = read.filter((r) => r[key] === 'dung').length;
    return `${ok}/${read.length}${read.length ? ` (${((ok / read.length) * 100).toFixed(1)}%)` : ''}`;
  };
  const diffs = read.map((r) => r.so_nam_sai_so).filter((d) => typeof d === 'number');
  return [
    `Đọc được ${read.length}/${results.length} CV, lỗi ${results.length - read.length}. Tỉ lệ đúng tính trên CV đọc được:`,
    `  Lĩnh vực chính : ${rate('linh_vuc_dung')}`,
    `  Cấp bậc        : ${rate('cap_bac_dung')}`,
    `  Số năm KN      : ${rate('so_nam_dung')} (lệch không quá ${YEARS_TOLERANCE} năm so với tong_so_nam_kn)`,
    `  Học vấn        : ${rate('hoc_van_dung')}`,
    `  Sai số trung bình số năm kinh nghiệm: ${diffs.length ? (diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(2) : '-'} năm`,
  ].join('\n');
}

function writeResults(file, results) {
  const lines = [COLUMNS.join(','), ...results.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(','))];
  try {
    fs.writeFileSync(file, `﻿${lines.join('\r\n')}\r\n`, 'utf8'); // BOM để Excel đọc đúng tiếng Việt
  } catch (err) {
    throw new StopRun(`Không ghi được ${file} (${err.code}), hãy đóng file nếu đang mở bằng Excel`);
  }
}

/* ---------- Giãn nhịp theo rate limit ---------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Lưu mốc thời gian ra file để chạy lại script không quên các lượt vừa dùng
function createPacer(stateFile) {
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    /* chưa có */
  }
  return async function take(name, { ms, max }) {
    for (;;) {
      const now = Date.now();
      const recent = (state[name] ?? []).filter((t) => now - t < ms);
      if (recent.length < max) {
        state[name] = [...recent, now];
        fs.writeFileSync(stateFile, JSON.stringify(state));
        return;
      }
      const wait = recent[recent.length - max] + ms - now + 1000;
      console.log(`  chờ ${Math.ceil(wait / MINUTE)} phút để không vượt giới hạn ${name === 'login' ? 'đăng nhập' : 'tải CV'}...`);
      await sleep(wait);
    }
  };
}

/* ---------- API và tài khoản ---------- */

class StopRun extends Error {}

async function call(api, route, { token, json, form, method = 'GET' } = {}) {
  let res;
  try {
    res = await fetch(`${api}${route}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(json && { 'Content-Type': 'application/json' }),
      },
      body: json ? JSON.stringify(json) : form,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new StopRun(`Không gọi được API ${route} (${err.name}), backend có đang chạy ở ${api} không?`);
  }
  const body = await res.json().catch(() => null);
  if (res.status === 429) throw new StopRun(`Lỗi 429 ở ${route}: ${body?.error?.message ?? 'vượt giới hạn tần suất'}`);
  if (body?.success) return { data: body.data };
  const error = body?.error ?? { code: `HTTP_${res.status}`, message: 'Phản hồi không đúng định dạng' };
  return { error: { ...error, reason: error.details?.find?.((d) => d.field === 'reason')?.message } };
}

async function ensureAccount(email, fullName, password) {
  let user = await User.findOne({ email });
  if (user && user.role !== 'candidate') throw new StopRun(`${email} đã tồn tại nhưng không phải ứng viên`);
  const created = !user;
  user ??= await User.create({
    email,
    passwordHash: await hashPassword(password),
    fullName,
    role: 'candidate',
    emailVerified: true,
    emailVerifiedAt: new Date(),
    termsVersion: PRIVACY.TERMS_VERSION,
    termsAcceptedAt: new Date(),
  });
  if (!(await CandidateProfile.exists({ userId: user._id }))) {
    await CandidateProfile.create({ userId: user._id, isPublic: false });
  }
  return created;
}

async function assertBudget() {
  const { today, enabled } = await getStats(1);
  if (!enabled) throw new StopRun('Công cụ AI đang bị quản trị viên tắt');
  const left = today.limit - today.calls;
  if (left < AI_CALLS_PER_CV) {
    throw new StopRun(`Hết ngân sách AI hôm nay (${today.calls}/${today.limit}), cấp lại lúc 00:00 giờ Việt Nam`);
  }
  return today;
}

/* ---------- Chạy ---------- */

function readOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      limit: { type: 'string', default: String(DEFAULT_LIMIT) },
      docx: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      resume: { type: 'boolean', default: false },
      delay: { type: 'string', default: '8' },
      dir: { type: 'string', default: DEFAULT_DIR },
      api: { type: 'string', default: `http://localhost:${env.PORT}/api/v1` },
      'allow-remote-db': { type: 'boolean', default: false },
    },
  });
  const limit = Number(values.limit);
  const delay = Number(values.delay);
  if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit phải là số nguyên dương');
  if (!Number.isFinite(delay) || delay < 0) throw new Error('--delay phải là số không âm');
  return { ...values, limit, delay };
}

function loadItems({ dir, limit, docx }) {
  const rows = parseCsv(fs.readFileSync(path.join(dir, '_dap_an.csv'), 'utf8'));
  return rows.slice(0, limit).map((row, i) => {
    const name = path.basename((docx ? row.file_docx : row.file_pdf).trim());
    const file = name && findFile(dir, name);
    if (!file) throw new Error(`Dòng ${i + 1}: không thấy file CV "${name}"`);
    return { stt: i + 1, row, name, file, email: `test.${i + 1}@example.com`, expected: expectedOf(row) };
  });
}

async function processItem(item, { api, password, ext, resume, take }) {
  await take('login', LOGIN_WINDOW);
  const login = await call(api, '/auth/login', { method: 'POST', json: { email: item.email, password } });
  if (login.error) {
    throw new StopRun(
      `Đăng nhập ${item.email} thất bại (${login.error.code}). Kiểm tra server dùng cùng database với script, ` +
        'và tài khoản có sẵn dùng đúng mật khẩu của bộ thử (BULK_CV_PASSWORD)',
    );
  }
  const token = login.data.accessToken;

  if (resume) {
    const saved = await call(api, '/candidates/me/cv/parsed', { token });
    if (saved.data?.cv?.originalName === item.name) return { parsed: saved.data.parsed, reused: true };
  }

  await assertBudget();
  await take('upload', uploadWindow());
  const form = new FormData();
  form.append('cv', new Blob([fs.readFileSync(item.file)], { type: MIME[ext] }), item.name);
  const result = await call(api, '/candidates/me/cv?overwrite=true', { method: 'POST', token, form });
  if (result.error) {
    const { code, message, reason } = result.error;
    if (code === 'AI_UNAVAILABLE' && STOP_REASONS.includes(reason)) throw new StopRun(`AI không dùng được (${reason}): ${message}`);
    return { error: result.error };
  }
  return { parsed: result.data.parsed };
}

async function main() {
  const opts = readOptions(process.argv.slice(2));
  const ext = opts.docx ? 'docx' : 'pdf';
  const outFile = path.join(opts.dir, opts.docx ? 'ket_qua_docx.csv' : 'ket_qua.csv');
  const items = loadItems(opts);

  if (env.isProd) throw new Error('NODE_ENV=production: script này chỉ chạy trên database dev');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(opts.api).hostname)) {
    throw new Error('--api phải trỏ tới backend chạy trên máy này');
  }

  if (opts['dry-run']) {
    console.log(`DRY RUN: ${items.length} CV (.${ext}) từ ${opts.dir}, API ${opts.api}, nghỉ ${opts.delay}s giữa hai CV`);
    for (const it of items) {
      console.log(`  ${it.stt}. ${it.email} <- ${it.name} | mong đợi: ${it.expected.field}, ${it.expected.level}, ${it.expected.years} năm, ${it.expected.education}`);
    }
    console.log(`Sẽ tốn khoảng ${items.length * AI_CALLS_PER_CV} lượt AI (giới hạn ngày ${env.AI_GLOBAL_DAILY_LIMIT}), kết quả ghi ra ${outFile}`);
    const waits = Math.max(Math.ceil(items.length / LOGIN_WINDOW.max) - 1, 0) * 15;
    if (waits) console.log(`Do giới hạn đăng nhập, thời gian chờ tối thiểu khoảng ${waits} phút`);
    return;
  }

  const password = process.env.BULK_CV_PASSWORD || DEFAULT_PASSWORD;
  const connection = await connectDB();
  const { host, name } = describeConnection(connection);
  console.log(`MongoDB: host=${host}, database=${name}`);
  if (!['localhost', '127.0.0.1', '::1'].includes(host) && !opts['allow-remote-db']) {
    throw new Error('MongoDB không nằm trên máy này. Nếu chắc chắn đây là database dev, chạy lại với --allow-remote-db');
  }
  const health = await call(opts.api, '/health');
  if (health.error) throw new Error(`Backend chưa sẵn sàng: ${health.error.message}`);
  if (env.LLM_PROVIDER === 'mock') console.warn('CẢNH BÁO: LLM_PROVIDER=mock, số đo không phản ánh AI thật');

  const budget = await assertBudget();
  console.log(`Ngân sách AI hôm nay: ${budget.calls}/${budget.limit}, đợt này cần tối đa khoảng ${items.length * AI_CALLS_PER_CV} lượt`);

  const take = createPacer(path.join(opts.dir, '_bulk_state.json'));
  const results = [];
  let overloaded = 0;
  try {
    for (const item of items) {
      console.log(`[${item.stt}/${items.length}] ${item.name}`);
      const created = await ensureAccount(item.email, item.row.ho_ten.trim(), password);
      const out = await processItem(item, { api: opts.api, password, ext, resume: opts.resume, take });
      results.push({
        ...compareRow(item.row, item.expected, out.parsed),
        stt: item.stt,
        file: item.name,
        email: item.email,
        trang_thai: out.error ? 'loi' : 'ok',
        loi: out.error ? `${out.error.code}: ${out.error.message}` : '',
      });
      writeResults(outFile, results);
      console.log(`  ${created ? 'tạo tài khoản mới' : 'dùng lại tài khoản'}, ${out.error ? `lỗi ${out.error.code}` : out.reused ? 'lấy kết quả đã lưu' : 'phân tích xong'}`);

      overloaded = out.error?.reason === 'overloaded' ? overloaded + 1 : 0;
      if (overloaded >= MAX_OVERLOADED_IN_A_ROW) throw new StopRun(`Dịch vụ AI quá tải ${overloaded} CV liên tiếp`);
      if (!out.reused && item.stt < items.length) await sleep(opts.delay * 1000);
    }
  } finally {
    if (results.length) console.log(`\n${summarize(results)}\nChi tiết: ${outFile}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((err) => {
      console.error(err instanceof StopRun ? `\nDỪNG: ${err.message}. Chạy lại với --resume để không gọi AI cho CV đã xong.` : redactSecrets(err.message));
      process.exitCode = 1;
    })
    .finally(() => disconnectDB());
}
