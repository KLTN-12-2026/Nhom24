import { createHash } from 'node:crypto';
import { AUTO_FLAG, AUTO_PUBLISH } from '../../config/constants.js';
import { foldText } from '../../utils/text.js';

// Bộ kiểm tra tự động trước khi đăng (CONTRACT 7.11). Hàm thuần: nhận nội dung tin, trả danh sách dấu hiệu.
// Heuristic, không phải bảo đảm: chữ được chuẩn hóa để không lách được bằng lỗi chính tả cơ bản
// (bỏ dấu, viết liền, chen ký tự, lặp chữ, thay số cho chữ, ký tự Unicode giống chữ Latin).

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's' };
// Ký tự Cyrillic / Hy Lạp trông giống chữ Latin
const LOOKALIKE = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ѕ: 's', ο: 'o', α: 'a' };
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g;

const NUMBER_WORDS = {
  khong: '0', linh: '0', zero: '0', oh: '0', mot: '1', one: '1', hai: '2', two: '2', ba: '3', three: '3',
  bon: '4', four: '4', nam: '5', lam: '5', five: '5', sau: '6', six: '6', bay: '7', seven: '7',
  tam: '8', eight: '8', chin: '9', nine: '9',
};
const PROVIDERS = 'gmail|yahoo|ymail|hotmail|outlook|icloud|protonmail';

const clean = (text) =>
  String(text ?? '')
    .replace(INVISIBLE, '')
    .replace(/[а-яіѕοα]/g, (c) => LOOKALIKE[c] ?? c);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Dạng để so từ khóa: bỏ dấu, thay số / ký hiệu bằng chữ, mọi ký tự không phải chữ thành một khoảng trắng, gộp chữ lặp */
export function keywordForm(text) {
  return foldText(clean(text))
    .replace(/[013-5@$]/g, (c) => LEET[c])
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/(.)\1+/g, '$1')
    .trim();
}

const squash = (form) => form.replace(/ /g, '');

/** Khớp từ khóa có ranh giới từ, cho phép có (hoặc không) khoảng trắng giữa các chữ: "dat coc", "datcoc", "d a t c o c" */
function containsWord(form, keywordForm) {
  const chars = squash(keywordForm).split('');
  const re = new RegExp(`(?<![a-z0-9])${chars.map(escapeRe).join(' ?')}(?![a-z0-9])`);
  return re.test(form);
}

/** Có đoạn nào của `text` giống `pattern` sai khác tối đa một ký tự (thêm, bớt hoặc đổi) */
function fuzzyIncludes(text, pattern) {
  const m = pattern.length;
  let prev = Array.from({ length: m + 1 }, (_, i) => i);
  for (const ch of text) {
    const cur = [0];
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(prev[j - 1] + (pattern[j - 1] === ch ? 0 : 1), prev[j] + 1, cur[j - 1] + 1);
    }
    if (cur[m] <= 1) return true;
    prev = cur;
  }
  return false;
}

const KEYWORD_LONG = 8;
const prepared = (list) => list.map((k) => ({ form: keywordForm(k), squashed: squash(keywordForm(k)) }));
const BANNED = prepared(AUTO_PUBLISH.BANNED_KEYWORDS);
const SCAM = prepared(AUTO_PUBLISH.SCAM_KEYWORDS);

function hasKeyword(form, list) {
  const squashed = squash(form);
  return list.some((k) =>
    k.squashed.length >= KEYWORD_LONG
      ? squashed.includes(k.squashed) || fuzzyIncludes(squashed, k.squashed)
      : containsWord(form, k.form),
  );
}

// ---------- Số điện thoại ----------

const PHONE_RE = /^(?:84|0)(?:[35789]\d{8}|2\d{9})$/;

/**
 * Chuỗi chữ số do các "từ số" liên tiếp tạo ra (chữ số, "không chín ba…", "o9o…"), mỗi run là các token cách nhau bởi
 * dấu phân cách. Số điện thoại phải bắt đầu và kết thúc đúng ranh giới token, nên các số tiền như "25.000.000 - 35.000.000"
 * không bị nhặt nhầm.
 */
function hasPhone(text) {
  const t = foldText(clean(text));
  const tokens = [...t.matchAll(/[a-z0-9]+/g)].map((m) => ({ value: m[0], start: m.index, end: m.index + m[0].length }));
  const digitsOf = (tok) => {
    if (/^\d+$/.test(tok)) return tok;
    if (NUMBER_WORDS[tok]) return NUMBER_WORDS[tok];
    if (/^[0-9oli]+$/.test(tok) && /\d/.test(tok)) return tok.replace(/o/g, '0').replace(/[li]/g, '1');
    return null;
  };

  let run = [];
  const flush = () => {
    const found = phoneInRun(run);
    run = [];
    return found;
  };
  for (let i = 0; i < tokens.length; i++) {
    const digits = digitsOf(tokens[i].value);
    const gap = i > 0 ? t.slice(tokens[i - 1].end, tokens[i].start) : '';
    if (digits != null && run.length && /^[\s.\-_()/,+]*$/.test(gap)) run.push(digits);
    else {
      if (run.length && flush()) return true;
      run = digits != null ? [digits] : [];
          }
  }
  return run.length ? flush() : false;
}

function phoneInRun(parts) {
  if (!parts.length) return false;
  const starts = [];
  let joined = '';
  for (const part of parts) {
    starts.push(joined.length);
    joined += part;
  }
  const isBoundary = new Set([...starts, joined.length]);
  for (const from of starts) {
    for (const len of [10, 11, 12]) {
      const to = from + len;
      if (to > joined.length) continue;
      if (!isBoundary.has(to)) continue;
      if (PHONE_RE.test(joined.slice(from, to))) return true;
    }
  }
  return false;
}

// ---------- Email, liên kết, mạng xã hội ----------

const EMAIL_PLAIN = /[a-z0-9._%+-]{2,}\s*@\s*[a-z0-9-]+(?:\s*[.,]\s*[a-z0-9-]+)+/;
const EMAIL_BRACKET = /[a-z0-9._%+-]{2,}\s*[([{]\s*at\s*[)\]}]\s*[a-z0-9-]+/;
const EMAIL_WORD_AT = new RegExp(`[a-z0-9._%+-]{2,}\\s+at\\s+(?:${PROVIDERS})\\b`);
const EMAIL_PROVIDER = new RegExp(`\\b(?:${PROVIDERS})\\s*(?:\\.|[([{]\\s*dot\\s*[)\\]}]|\\s+dot\\s+|\\s+cham\\s+)\\s*(?:com|vn)\\b`);

const hasEmail = (text) => {
  const t = foldText(clean(text));
  return [EMAIL_PLAIN, EMAIL_BRACKET, EMAIL_WORD_AT, EMAIL_PROVIDER].some((re) => re.test(t));
};

const TLD = AUTO_PUBLISH.TLDS.join('|');
const DOT = String.raw`(?:\s*\.\s*|\s*[([{]\s*dot\s*[)\]}]\s*|\s+dot\s+)`;
const DOMAIN_RE = new RegExp(String.raw`(?<![a-z0-9])[a-z0-9][a-z0-9-]+${DOT}(?:${TLD})(?![a-z0-9])`);
const SHORTENER_RE = new RegExp(
  String.raw`(?<![a-z0-9])(?:bit${DOT}ly|t${DOT}me|zalo${DOT}me|wa${DOT}me|m${DOT}me|fb${DOT}me|goo${DOT}gl|ow${DOT}ly|cutt${DOT}ly|is${DOT}gd|tinyurl)(?![a-z0-9])`,
);

function hasLink(text) {
  let t = foldText(clean(text));
  if (/\bhttps?\s*:\s*\/\s*\//.test(t) || /(?<![a-z0-9])www\s*\./.test(t)) return true;
  // Công nghệ có đuôi giống tên miền: không phải liên kết
  t = t.replace(/(?<![a-z0-9])(?:asp|vb)\s*\.\s*net(?![a-z0-9])/g, ' ').replace(/(?<![a-z0-9])\.net(?![a-z0-9])/g, ' ');
  return DOMAIN_RE.test(t) || SHORTENER_RE.test(t);
}

const SOCIAL_APPS = AUTO_PUBLISH.SOCIAL_APPS.map(keywordForm);
const SOCIAL_NETWORKS = AUTO_PUBLISH.SOCIAL_NETWORKS.map(keywordForm);
const CONTACT = new RegExp(`(?<![a-z0-9])(?:${AUTO_PUBLISH.CONTACT_WORDS.map((w) => escapeRe(keywordForm(w))).join('|')})(?![a-z0-9])`);
const CONTACT_WINDOW = 40;

function hasSocial(text) {
  const raw = foldText(clean(text));
  if (/(?<![a-z0-9._%+-])@[a-z0-9_.]{3,}/.test(raw)) return true;
  const form = keywordForm(text);
  if (SOCIAL_APPS.some((app) => containsWord(form, app))) return true;
  for (const network of SOCIAL_NETWORKS) {
    const re = new RegExp(`(?<![a-z0-9])${escapeRe(network)}(?![a-z0-9])`, 'g');
    for (const m of form.matchAll(re)) {
      const around = form.slice(Math.max(0, m.index - CONTACT_WINDOW), m.index + network.length + CONTACT_WINDOW);
      if (CONTACT.test(around)) return true;
    }
    if (new RegExp(`(?<![a-z0-9])${escapeRe(network)}\\s*[:\\-]\\s*[a-z0-9._]{4,}`).test(raw)) return true;
  }
  return false;
}

// ---------- Lương, tiêu đề ----------

const CAP_SKIP_TYPES = ['freelance', 'contract'];

function hasSalaryAnomaly({ salary, level, employmentType }) {
  if (!salary) return false;
  const factor = { VND: 1, USD: AUTO_PUBLISH.USD_TO_VND }[String(salary.currency || 'VND').toUpperCase()];
  if (!factor) return false;
  const min = Number(salary.min) > 0 ? Number(salary.min) * factor : null;
  const max = Number(salary.max) > 0 ? Number(salary.max) * factor : null;
  if (min == null && max == null) return false;
  if (CAP_SKIP_TYPES.includes(employmentType)) return false;

  const cap = AUTO_PUBLISH.SALARY_CAP_BY_LEVEL[level];
  if (cap && Math.max(min ?? 0, max ?? 0) > cap) return true;
  if (min != null && max != null && max > AUTO_PUBLISH.MAX_SALARY_RATIO * min) return true;
  if (employmentType === 'full-time' && Math.min(min ?? Infinity, max ?? Infinity) < AUTO_PUBLISH.MIN_MONTHLY_FULL_TIME_VND) return true;
  return false;
}

function titleFlags(title) {
  const flags = [];
  const trimmed = String(title ?? '').trim();
  if (trimmed.length < AUTO_PUBLISH.TITLE_MIN_CHARS) flags.push('title_short');
  const letters = trimmed.match(/\p{L}/gu) ?? [];
  if (letters.length >= AUTO_PUBLISH.TITLE_CAPS_MIN_LETTERS && !/\p{Ll}/u.test(trimmed)) flags.push('title_caps');
  return flags;
}

// ---------- Trùng nội dung ----------

const wordsOf = (job) =>
  foldText(clean(`${job.title ?? ''} ${job.description ?? ''}`))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

export const contentFingerprint = (job) => createHash('sha256').update(wordsOf(job).join(' ')).digest('hex');

function shingles(words) {
  const size = AUTO_PUBLISH.SHINGLE_WORDS;
  if (words.length <= size) return new Set([words.join(' ')]);
  const set = new Set();
  for (let i = 0; i + size <= words.length; i++) set.add(words.slice(i, i + size).join(' '));
  return set;
}

/** `pool`: các tin khác gần đây `[{ title, description }]` */
export function isDuplicate(job, pool, threshold) {
  const fingerprint = contentFingerprint(job);
  const mine = shingles(wordsOf(job));
  return pool.some((other) => {
    if (contentFingerprint(other) === fingerprint) return true;
    const theirs = shingles(wordsOf(other));
    let common = 0;
    for (const s of mine) if (theirs.has(s)) common += 1;
    const union = mine.size + theirs.size - common;
    return union > 0 && common / union >= threshold;
  });
}

// ---------- Tổng hợp ----------

/** Chữ được quét: tiêu đề, mô tả, yêu cầu, quyền lợi */
export const scannedText = (job) =>
  [job.title, job.description, job.requirements, job.benefits, ...(job.benefitList ?? [])].filter(Boolean).join('\n');

/**
 * Trả mảng dấu hiệu (con của AUTO_FLAG, theo thứ tự cố định). `pool` là các tin gần đây để so trùng; không truyền thì
 * bỏ qua dấu hiệu `duplicate`.
 */
export function checkJobContent(job, { pool = [], similarityThreshold = 0.85 } = {}) {
  const text = scannedText(job);
  const form = keywordForm(text);
  const found = new Set(titleFlags(job.title));
  if (hasPhone(text)) found.add('phone');
  if (hasEmail(text)) found.add('email');
  if (hasLink(text)) found.add('external_link');
  if (hasSocial(text)) found.add('social');
  if (hasKeyword(form, BANNED)) found.add('banned_keyword');
  if (hasKeyword(form, SCAM)) found.add('scam_keyword');
  if (hasSalaryAnomaly(job)) found.add('salary_anomaly');
  if (pool.length && isDuplicate(job, pool, similarityThreshold)) found.add('duplicate');
  return AUTO_FLAG.filter((flag) => found.has(flag));
}
