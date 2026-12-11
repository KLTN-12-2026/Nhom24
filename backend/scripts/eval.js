/**
 * Đánh giá AI (CONTRACT mục 12, T8): node scripts/eval.js [--mock] [--parser] [--refresh]
 *
 * Matching (luôn chạy, KHÔNG gọi LLM sinh văn bản): xếp hạng 40 tin cho 15 hồ sơ, đo Precision@3,
 * Recall@5, NDCG@5, Spearman so với data/eval/gold.csv, so 3 cấu hình (chỉ skill, chỉ embedding, công thức đầy đủ),
 * rồi dò lưới SEMANTIC_FLOOR/SEMANTIC_RANGE và ngưỡng nhãn. Embedding chỉ gọi API cho văn bản chưa có trong
 * data/eval/cache/embeddings.<provider>.json (khóa = hash provider+model+dim+văn bản), chạy lại không tốn lượt.
 *
 * Parser (--parser, mặc định tắt): 5 CV trong data/eval/cvs, mỗi CV tối đa 1 lượt gọi LLM (không retry, không model
 * dự phòng, dừng ngay khi API lỗi), kết quả cache ở cache/parser.<provider>.json.
 *
 * --mock dùng provider mock (không mạng; số liệu chỉ để kiểm tra đường ống). --refresh bỏ qua cache.
 * Xuất data/eval/report.md, report_matching.csv (và report_parser.csv khi chạy --parser).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = new Set(process.argv.slice(2));
const MOCK = args.has('--mock');
const REFRESH = args.has('--refresh');
const PARSER = args.has('--parser');
if (MOCK) process.env.LLM_PROVIDER = 'mock'; // phải đặt trước khi nạp env.js

const { env } = await import('../src/config/env.js');
const { MATCH } = await import('../src/config/constants.js');
const ai = await import('../src/ai/index.js');
const { computeMatch, labelFor } = await import('../src/ai/matcher/scoreMatch.js');
const { computeSkillMatch } = await import('../src/ai/matcher/skillMatch.js');
const { cosine } = await import('../src/ai/matcher/semantic.js');
const { expandSkillName, normalizeCvParsed } = await import('../src/ai/cvParser/normalize.js');
const { buildCvPrompt, CV_JSON_SCHEMA } = await import('../src/ai/cvParser/prompt.js');
const { generateJson } = await import('../src/ai/providers/llmProvider.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.resolve(here, '../../data');
const EVAL = path.join(DATA, 'eval');
const CACHE = path.join(EVAL, 'cache');
const provider = env.LLM_PROVIDER;

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : 'n/a');
const loadCache = (name) => {
  const p = path.join(CACHE, `${name}.${provider}.json`);
  try {
    return { p, data: REFRESH ? {} : readJson(p) };
  } catch {
    return { p, data: {} };
  }
};
const saveCache = ({ p, data }) => {
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data));
};

/* ---------- Dữ liệu ---------- */
const profiles = readJson(path.join(EVAL, 'profiles.json')).map((p) => ({
  ...p,
  skills: ai.normalizeSkills(p.skills),
}));
// Tin seed đánh số J01..J10 theo thứ tự trong seed_jobs.json; tin bổ sung có evalId (J11..J40)
const seedJobs = readJson(path.join(DATA, 'jobs/seed_jobs.json')).map((j, i) => ({ ...j, evalId: `J${String(i + 1).padStart(2, '0')}` }));
const jobs = [...seedJobs, ...readJson(path.join(EVAL, 'jobs_extra.json'))].map((j) => ({
  ...j,
  requiredSkills: ai.normalizeSkills(j.requiredSkills),
  niceToHaveSkills: ai.normalizeSkills(j.niceToHaveSkills),
}));
const gold = new Map(); // "P01|J02" -> 0..3
for (const line of fs.readFileSync(path.join(EVAL, 'gold.csv'), 'utf8').trim().split(/\r?\n/).slice(1)) {
  const [p, j, r] = line.split(',');
  gold.set(`${p}|${j}`, Number(r));
}
const rel = (pi, ji) => gold.get(`${profiles[pi].id}|${jobs[ji].evalId}`) ?? 0;

/* ---------- Embedding (cache file) ---------- */
const embedKey = (text) => sha(`${provider}:${env.EMBEDDING_MODEL}:${env.EMBEDDING_DIM}:${text}`);

async function embedAllCached(texts) {
  const cache = loadCache('embeddings');
  const missing = [...new Set(texts.filter((t) => !cache.data[embedKey(t)]))];
  let calls = 0;
  let error = null;
  if (missing.length) {
    try {
      const vectors = await ai.embedTexts(missing); // một lượt gọi theo lô (tối đa 50 văn bản/request)
      calls = Math.ceil(missing.length / 50);
      missing.forEach((t, i) => {
        cache.data[embedKey(t)] = vectors[i].map((x) => Math.round(x * 1e6) / 1e6);
      });
      saveCache(cache);
    } catch (err) {
      error = `${err.code ?? 'ERROR'}: ${err.message}`;
    }
  }
  return {
    vectors: texts.map((t) => cache.data[embedKey(t)] ?? null),
    stats: { total: texts.length, cached: texts.length - missing.length, embedded: error ? 0 : missing.length, requests: calls, error },
  };
}

/* ---------- Chỉ số xếp hạng ---------- */
function ranks(xs) {
  const idx = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
function pearson(a, b) {
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}
const spearman = (a, b) => pearson(ranks(a), ranks(b));

const RELEVANT = 2; // nhãn >= 2 coi là "phù hợp" khi tính Precision/Recall
const gain = (r) => 2 ** r - 1;
const dcg = (rs) => rs.reduce((s, r, i) => s + gain(r) / Math.log2(i + 2), 0);

/** order: chỉ số tin theo thứ tự xếp hạng; trả về chỉ số của một hồ sơ */
function metricsFor(pi, scores, tie = null) {
  const order = scores
    .map((s, ji) => ji)
    .sort((a, b) => scores[b] - scores[a] || (tie ? tie[b] - tie[a] : 0) || a - b);
  const rels = order.map((ji) => rel(pi, ji));
  const totalRelevant = jobs.filter((_, ji) => rel(pi, ji) >= RELEVANT).length;
  const ideal = jobs.map((_, ji) => rel(pi, ji)).sort((a, b) => b - a);
  const idcg = dcg(ideal.slice(0, 5));
  return {
    p3: rels.slice(0, 3).filter((r) => r >= RELEVANT).length / 3,
    r5: totalRelevant ? rels.slice(0, 5).filter((r) => r >= RELEVANT).length / totalRelevant : 0,
    ndcg5: idcg ? dcg(rels.slice(0, 5)) / idcg : 0,
    spearman: spearman(scores, jobs.map((_, ji) => rel(pi, ji))),
  };
}
const avgMetrics = (rows) => Object.fromEntries(['p3', 'r5', 'ndcg5', 'spearman'].map((k) => [k, mean(rows.map((r) => r[k]))]));

/* ---------- Chạy matching ---------- */
const profileTexts = profiles.map(ai.buildProfileText);
const jobTexts = jobs.map(ai.buildJobText);
const emb = await embedAllCached([...profileTexts, ...jobTexts]);
const haveEmb = !emb.stats.error && emb.vectors.every(Boolean);
const profEmb = emb.vectors.slice(0, profiles.length);
const jobEmb = emb.vectors.slice(profiles.length);

const cos = profiles.map((_, pi) => jobs.map((_, ji) => (haveEmb ? cosine(profEmb[pi], jobEmb[ji]) : null)));
const skillScore = profiles.map((p) => jobs.map((j) => computeSkillMatch({ profile: p, job: j }).score));

/** Tính lại toàn bộ điểm công thức đầy đủ với hằng số hiện đang đặt trong MATCH */
function fullScores(pi) {
  return jobs.map((j, ji) =>
    computeMatch({ profile: profiles[pi], job: j, profileEmbedding: profEmb[pi], jobEmbedding: jobEmb[ji] }),
  );
}
const allFull = (floor, range) => {
  const keep = [MATCH.SEMANTIC_FLOOR, MATCH.SEMANTIC_RANGE];
  MATCH.SEMANTIC_FLOOR = floor;
  MATCH.SEMANTIC_RANGE = range;
  try {
    return profiles.map((_, pi) => fullScores(pi));
  } finally {
    [MATCH.SEMANTIC_FLOOR, MATCH.SEMANTIC_RANGE] = keep;
  }
};
const evalFull = (floor, range, idx = profiles.map((_, i) => i)) => {
  const res = allFull(floor, range);
  return avgMetrics(
    idx.map((pi) =>
      metricsFor(
        pi,
        res[pi].map((r) => r.totalScore),
        res[pi].map((r) => r.breakdown.skillMatch * 1000 + r.breakdown.semantic),
      ),
    ),
  );
};

const LEGACY = { floor: 0.7, range: 0.2, labels: [50, 65, 80] }; // CONTRACT v1.8 (giá trị tạm)
const CUR = { floor: MATCH.SEMANTIC_FLOOR, range: MATCH.SEMANTIC_RANGE };

const perProfile = []; // { profile, method, ...metrics }
const methods = [
  ['Chỉ skill', (pi) => metricsFor(pi, skillScore[pi])],
  haveEmb && ['Chỉ embedding (cosine thô)', (pi) => metricsFor(pi, cos[pi])],
  ['Công thức đầy đủ (hằng số hiện hành)', (pi) => evalFullOne(pi, CUR.floor, CUR.range)],
].filter(Boolean);
function evalFullOne(pi, floor, range) {
  const res = allFull(floor, range)[pi];
  return metricsFor(pi, res.map((r) => r.totalScore), res.map((r) => r.breakdown.skillMatch * 1000 + r.breakdown.semantic));
}
const summary = [];
for (const [name, fn] of methods) {
  const rows = profiles.map((p, pi) => ({ profile: p.id, method: name, ...fn(pi) }));
  perProfile.push(...rows);
  summary.push({ method: name, ...avgMetrics(rows) });
}

/* ---------- Hiệu chỉnh FLOOR/RANGE ---------- */
const obj = (m) => m.ndcg5 + 0.5 * m.spearman;
let tuning = null;
if (haveEmb) {
  const cosAll = cos.flat();
  const grid = [];
  const gridRows = [];
  for (let floor = 0.3; floor <= 0.9001; floor += 0.02) {
    for (let range = 0.05; range <= 0.6001; range += 0.05) grid.push([Math.round(floor * 100) / 100, Math.round(range * 100) / 100]);
  }
  const evaluate = (idx) => {
    let best = null;
    for (const [floor, range] of grid) {
      const m = evalFull(floor, range, idx);
      const o = obj(m);
      if (idx.length === profiles.length) gridRows.push({ floor, range, m, o, sat: cosAll.filter((c) => (c - floor) / range >= 1).length / cosAll.length });
      if (!best || o > best.o + 1e-9 || (Math.abs(o - best.o) <= 1e-9 && range > best.range)) best = { floor, range, o, m };
    }
    return best;
  };
  const all = profiles.map((_, i) => i);
  const best = evaluate(all);
  // Kiểm tra chéo 2 phần (hồ sơ lẻ/chẵn) để thấy mức quá khớp
  const odd = all.filter((i) => i % 2 === 0);
  const even = all.filter((i) => i % 2 === 1);
  const cv = [[odd, even], [even, odd]].map(([tr, te]) => {
    const b = evaluate(tr);
    return { floor: b.floor, range: b.range, testTuned: evalFull(b.floor, b.range, te), testCurrent: evalFull(CUR.floor, CUR.range, te), testLegacy: evalFull(LEGACY.floor, LEGACY.range, te) };
  });
  tuning = {
    best,
    legacy: evalFull(LEGACY.floor, LEGACY.range),
    current: evalFull(CUR.floor, CUR.range),
    cv,
    top: [...gridRows].sort((a, b) => b.o - a.o).slice(0, 5),
    cosStats: { min: Math.min(...cosAll), max: Math.max(...cosAll), mean: mean(cosAll) },
    cosByGold: [0, 1, 2, 3].map((g) => {
      const xs = [];
      profiles.forEach((_, pi) => jobs.forEach((_, ji) => rel(pi, ji) === g && xs.push(cos[pi][ji])));
      return { g, n: xs.length, mean: mean(xs) };
    }),
  };
  perProfile.push(
    ...profiles.map((p, pi) => ({ profile: p.id, method: `Công thức đầy đủ (đề xuất floor=${best.floor}, range=${best.range})`, ...evalFullOne(pi, best.floor, best.range) })),
  );
  summary.push({ method: `Công thức đầy đủ (đề xuất floor=${best.floor}, range=${best.range})`, ...best.m });
}

/* ---------- Hiệu chỉnh ngưỡng nhãn ---------- */
const LABEL_NAMES = ['low', 'fair', 'good', 'excellent'];
function labelStats(floor, range, th) {
  const res = allFull(floor, range);
  const conf = Array.from({ length: 4 }, () => new Array(4).fill(0)); // [gold][pred]
  profiles.forEach((_, pi) =>
    jobs.forEach((_, ji) => {
      const s = res[pi][ji].totalScore;
      const pred = s >= th[2] ? 3 : s >= th[1] ? 2 : s >= th[0] ? 1 : 0;
      conf[rel(pi, ji)][pred]++;
    }),
  );
  const recalls = conf.map((row, g) => (row.reduce((a, b) => a + b, 0) ? row[g] / row.reduce((a, b) => a + b, 0) : 0));
  const total = conf.flat().reduce((a, b) => a + b, 0);
  const within1 = conf.reduce((s, row, g) => s + row.reduce((t, n, p) => t + (Math.abs(g - p) <= 1 ? n : 0), 0), 0) / total;
  return { conf, recalls, balancedAcc: mean(recalls), within1 };
}
let labelTuning = null;
if (haveEmb) {
  const fl = { floor: CUR.floor, range: CUR.range }; // đo trên hằng số đang dùng, không phải điểm lưới có thể suy biến
  let best = null;
  for (let a = 10; a <= 80; a += 5)
    for (let b = a + 5; b <= 90; b += 5)
      for (let c = b + 5; c <= 95; c += 5) {
        const st = labelStats(fl.floor, fl.range, [a, b, c]);
        if (!best || st.balancedAcc > best.st.balancedAcc + 1e-9) best = { th: [a, b, c], st };
      }
  labelTuning = {
    legacyOnLegacy: labelStats(LEGACY.floor, LEGACY.range, LEGACY.labels),
    legacyOnTuned: labelStats(fl.floor, fl.range, LEGACY.labels),
    current: labelStats(fl.floor, fl.range, [MATCH.LABELS[2].min, MATCH.LABELS[1].min, MATCH.LABELS[0].min]),
    best,
  };
}

/* ---------- Parser ---------- */
const MIN_PARSE_SKIP = 'Bỏ qua (chưa bật --parser)';
let parserOut = null;
async function runParser() {
  const cache = loadCache('parser');
  const dir = path.join(EVAL, 'cvs');
  const ids = fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).sort().map((f) => f.replace('.txt', ''));
  // Tiết kiệm lượt: không retry, không model dự phòng
  env.LLM_MAX_RETRIES = 0;
  env.LLM_FALLBACK_MODEL = '';
  const rows = [];
  let live = 0;
  let abort = null;
  for (const id of ids) {
    const text = fs.readFileSync(path.join(dir, `${id}.txt`), 'utf8');
    const truth = readJson(path.join(dir, `${id}.truth.json`));
    const key = sha(`${provider}:${env.LLM_MODEL}:${text}`);
    let entry = cache.data[key];
    if (!entry && !abort) {
      try {
        const t0 = Date.now();
        const { system, prompt } = buildCvPrompt(text);
        const raw = await generateJson({ system, prompt, jsonSchema: CV_JSON_SCHEMA, temperature: 0.1 });
        entry = { parsed: normalizeCvParsed(raw), ms: Date.now() - t0 };
        cache.data[key] = entry;
        saveCache(cache);
        live++;
      } catch (err) {
        abort = `${err.code ?? 'ERROR'}: ${err.message}`;
      }
    }
    if (!entry) {
      rows.push({ id, failed: true });
      continue;
    }
    const got = new Set(
      (entry.parsed.skills ?? []).filter((s) => s.type !== 'soft' && s.type !== 'language').flatMap((s) => expandSkillName(s.name)),
    );
    const want = new Set(truth.skills.flatMap(expandSkillName));
    const tp = [...got].filter((s) => want.has(s)).length;
    rows.push({
      id,
      tp,
      got: got.size,
      want: want.size,
      precision: got.size ? tp / got.size : 0,
      recall: want.size ? tp / want.size : 0,
      education: entry.parsed.highestEducation === truth.highestEducation,
      field: entry.parsed.primaryField === truth.primaryField,
      seniority: entry.parsed.seniority === truth.seniority,
      yearsErr: Math.abs((entry.parsed.totalYearsExperience ?? 0) - truth.totalYearsExperience),
      ms: entry.ms,
      missing: [...want].filter((s) => !got.has(s)),
      extra: [...got].filter((s) => !want.has(s)),
    });
  }
  const ok = rows.filter((r) => !r.failed);
  const tpS = ok.reduce((s, r) => s + r.tp, 0);
  const gotS = ok.reduce((s, r) => s + r.got, 0);
  const wantS = ok.reduce((s, r) => s + r.want, 0);
  const p = gotS ? tpS / gotS : 0;
  const r = wantS ? tpS / wantS : 0;
  return {
    rows,
    abort,
    live,
    n: ok.length,
    precision: p,
    recall: r,
    f1: p + r ? (2 * p * r) / (p + r) : 0,
    education: mean(ok.map((x) => +x.education)),
    field: mean(ok.map((x) => +x.field)),
    seniority: mean(ok.map((x) => +x.seniority)),
    mae: mean(ok.map((x) => x.yearsErr)),
    avgMs: mean(ok.map((x) => x.ms)),
  };
}
if (PARSER) parserOut = await runParser();

/* ---------- Báo cáo ---------- */
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const mdTable = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const mrow = (name, m) => [name, f3(m.p3), f3(m.r5), f3(m.ndcg5), f3(m.spearman)];
const MH = ['Cấu hình', 'P@3', 'R@5', 'NDCG@5', 'Spearman'];

const out = [];
out.push('# Báo cáo đánh giá AI (T8)', '');
out.push(`- Provider: \`${provider}\`${MOCK ? ' (**--mock**: embedding giả, số liệu chỉ để kiểm tra đường ống, không dùng trong báo cáo)' : ''}; embedding \`${env.EMBEDDING_MODEL}\` ${env.EMBEDDING_DIM} chiều.`);
out.push(`- Dữ liệu: ${profiles.length} hồ sơ × ${jobs.length} tin (10 tin seed + 30 tin bổ sung), ${gold.size} nhãn khác 0 (nhãn 0-3; cặp không có trong \`gold.csv\` = 0).`);
out.push(`- "Phù hợp" khi tính P@3/R@5 là nhãn ≥ ${RELEVANT}; NDCG@5 dùng độ lợi 2^nhãn − 1; Spearman tính trên 40 tin của từng hồ sơ rồi lấy trung bình.`);
out.push(`- Embedding: ${emb.stats.total} văn bản, ${emb.stats.cached} lấy từ cache, ${emb.stats.embedded} tính mới (${emb.stats.requests} request)${emb.stats.error ? `; **LỖI: ${emb.stats.error}** nên bỏ qua các cấu hình dùng embedding` : ''}.`, '');
out.push('## 1. So sánh cấu hình (ablation)', '', mdTable(MH, summary.map((s) => mrow(s.method, s))), '');

if (tuning) {
  const { best, legacy, current, cv, cosStats, cosByGold } = tuning;
  out.push('## 2. Hiệu chỉnh SEMANTIC_FLOOR / SEMANTIC_RANGE', '');
  out.push(`Cosine thô: min ${f3(cosStats.min)}, trung bình ${f3(cosStats.mean)}, max ${f3(cosStats.max)}.`, '');
  out.push(mdTable(['Nhãn gold', 'Số cặp', 'Cosine trung bình'], cosByGold.map((c) => [c.g, c.n, f3(c.mean)])), '');
  out.push(
    mdTable(MH.concat('floor / range'), [
      [...mrow('v1.8 (tạm)', legacy), `${LEGACY.floor} / ${LEGACY.range}`],
      [...mrow('Hiện hành trong constants.js', current), `${CUR.floor} / ${CUR.range}`],
      [...mrow('Tối ưu (dò lưới)', best.m), `${best.floor} / ${best.range}`],
    ]),
    '',
  );
  out.push('5 điểm tốt nhất của lưới (cột "bão hòa" = tỷ lệ cặp có semantic = 1; gần 100% nghĩa là thành phần semantic mất tác dụng phân biệt):', '');
  out.push(mdTable(['floor', 'range', 'P@3', 'NDCG@5', 'Spearman', 'bão hòa'], tuning.top.map((t) => [t.floor, t.range, f3(t.m.p3), f3(t.m.ndcg5), f3(t.m.spearman), pct(t.sat)])), '');
  out.push('Mục tiêu dò lưới: NDCG@5 + 0.5·Spearman (trung bình theo hồ sơ), floor 0.30–0.90 (bước 0.02), range 0.05–0.60 (bước 0.05); hòa thì chọn range lớn hơn.', '');
  out.push('Kiểm tra chéo (tối ưu trên một nửa hồ sơ, đo trên nửa còn lại):', '');
  out.push(
    mdTable(['Tối ưu trên', 'floor / range', 'NDCG@5 (tối ưu)', 'NDCG@5 (hiện hành)', 'NDCG@5 (v1.8)'], [
      ['Hồ sơ lẻ (P01, P03...) → đo hồ sơ chẵn', `${cv[0].floor} / ${cv[0].range}`, f3(cv[0].testTuned.ndcg5), f3(cv[0].testCurrent.ndcg5), f3(cv[0].testLegacy.ndcg5)],
      ['Hồ sơ chẵn → đo hồ sơ lẻ', `${cv[1].floor} / ${cv[1].range}`, f3(cv[1].testTuned.ndcg5), f3(cv[1].testCurrent.ndcg5), f3(cv[1].testLegacy.ndcg5)],
    ]),
    '',
  );
}

if (tuning) {
  const { best, cv, current, top } = tuning;
  const generalizes = cv.every((c) => c.testTuned.ndcg5 > c.testCurrent.ndcg5 + 0.005);
  const degenerate = top[0].sat > 0.5;
  out.push('**Kết luận hằng số semantic:** ' + (generalizes && !degenerate
    ? `điểm tối ưu (floor=${best.floor}, range=${best.range}) tốt hơn hiện hành ở cả hai nửa kiểm tra chéo và không bão hòa; nên cập nhật.`
    : `không đủ bằng chứng để đổi hằng số: điểm tốt nhất của lưới ${degenerate ? 'làm semantic bão hòa (vô hiệu hóa thành phần này)' : 'không vượt hằng số hiện hành'} và/hoặc không tốt hơn trên phần kiểm tra chéo (NDCG@5 hiện hành ${f3(current.ndcg5)}). Giữ floor=${CUR.floor}, range=${CUR.range}.`), '');
}

if (labelTuning) {
  const { legacyOnLegacy, legacyOnTuned, best } = labelTuning;
  const row = (name, th, st) => [name, th.join(' / '), ...st.recalls.map(pct), pct(st.balancedAcc), pct(st.within1)];
  out.push('## 3. Hiệu chỉnh ngưỡng nhãn', '', 'Ánh xạ nhãn gold → nhãn hệ thống: 3 → excellent, 2 → good, 1 → fair, 0 → low. Đo recall từng lớp, độ chính xác cân bằng và tỷ lệ lệch tối đa 1 bậc.', '');
  out.push(
    mdTable(['Cấu hình', 'Ngưỡng fair / good / excellent', 'Recall low', 'Recall fair', 'Recall good', 'Recall excellent', 'Balanced acc', 'Lệch ≤ 1 bậc'], [
      row('v1.8 (floor/range cũ)', LEGACY.labels, legacyOnLegacy),
      row('Ngưỡng hiện hành + floor/range hiện hành', [MATCH.LABELS[2].min, MATCH.LABELS[1].min, MATCH.LABELS[0].min], labelTuning.current),
      row('Ngưỡng tối ưu (dò lưới) + floor/range hiện hành', best.th, best.st),
    ]),
    '',
  );
  out.push('Ma trận nhầm lẫn của ngưỡng tối ưu (hàng = gold, cột = dự đoán low/fair/good/excellent):', '', '```');
  best.st.conf.forEach((r, g) => out.push(`${LABEL_NAMES[g].padEnd(10)} ${r.map((n) => String(n).padStart(4)).join(' ')}`));
  out.push('```', '');
}

if (parserOut) {
  out.push('## 4. Parser CV', '');
  if (MOCK) out.push('> `--mock`: provider mock luôn trả cùng một CV cố định nên số liệu dưới đây vô nghĩa.', '');
  if (parserOut.abort) out.push(`> Dừng sớm: ${parserOut.abort}. CV chưa chạy được ghi là "lỗi"; chạy lại sau, các CV đã cache không tốn lượt.`, '');
  out.push(`Số lượt gọi LLM thật lần này: ${parserOut.live}. CV đo được: ${parserOut.n}/${parserOut.rows.length}.`, '');
  if (parserOut.n) {
    out.push(
      mdTable(['Chỉ số', 'Giá trị'], [
        ['Skill precision (micro)', pct(parserOut.precision)],
        ['Skill recall (micro)', pct(parserOut.recall)],
        ['Skill F1', pct(parserOut.f1)],
        ['highestEducation đúng', pct(parserOut.education)],
        ['primaryField đúng', pct(parserOut.field)],
        ['seniority đúng', pct(parserOut.seniority)],
        ['MAE totalYearsExperience (năm)', f3(parserOut.mae)],
        ['Thời gian parse TB (ms, lúc gọi thật)', Math.round(parserOut.avgMs)],
      ]),
      '',
    );
    out.push(
      mdTable(['CV', 'P', 'R', 'edu', 'field', 'seniority', 'sai số năm', 'thiếu', 'thừa'], parserOut.rows.map((r) => (r.failed ? [r.id, 'lỗi', '', '', '', '', '', '', ''] : [r.id, pct(r.precision), pct(r.recall), r.education ? '✓' : '✗', r.field ? '✓' : '✗', r.seniority ? '✓' : '✗', r.yearsErr, r.missing.join(', ') || '-', r.extra.join(', ') || '-']))),
      '',
    );
  }
} else {
  out.push('## 4. Parser CV', '', `${MIN_PARSE_SKIP}. Chạy \`npm run eval -- --parser\` (5 lượt gọi LLM, có cache).`, '');
}

fs.writeFileSync(path.join(EVAL, 'report.md'), out.join('\n') + '\n');
fs.writeFileSync(
  path.join(EVAL, 'report_matching.csv'),
  ['profile,method,p3,r5,ndcg5,spearman', ...perProfile.map((r) => [r.profile, `"${r.method}"`, f3(r.p3), f3(r.r5), f3(r.ndcg5), f3(r.spearman)].join(','))].join('\n') + '\n',
);
if (parserOut) {
  fs.writeFileSync(
    path.join(EVAL, 'report_parser.csv'),
    ['cv,precision,recall,education,field,seniority,years_abs_error,ms', ...parserOut.rows.filter((r) => !r.failed).map((r) => [r.id, f3(r.precision), f3(r.recall), +r.education, +r.field, +r.seniority, r.yearsErr, r.ms].join(','))].join('\n') + '\n',
  );
}

console.log(out.join('\n'));
console.log(`\nĐã ghi ${path.relative(process.cwd(), path.join(EVAL, 'report.md'))}`);
