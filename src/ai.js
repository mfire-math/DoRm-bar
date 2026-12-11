// AI 사용량 — 모두 "내 컴퓨터 안의 파일"만 읽음(인터넷으로 보내지 않음)
//  1) 기본: Claude Code 기록 파일(~/.claude/projects/**/*.jsonl)에서 오늘·5시간 토큰 수
//  1-2) 코덱스: 기록 파일(~/.codex/sessions/**/*.jsonl)의 마지막 사용 한도(5시간·주간 %)
//  2) JSON 파일: 내가 만든 스크립트가 써 둔 파일을 그대로 보여 줌
//  3) 내 제공자: 사용자 폴더/providers/*.js — 설정에서 파일마다 직접 켠 것만 실행(README의 "내 AI 추가하기")
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const { isProviderName } = require('./config');
const claudeLink = require('./claude-link');

const FIVE_HOURS = 5 * 3600 * 1000;
const DAY = 86400000;
const WEEK = 7 * DAY;
const fileCache = new Map();   // 경로 → {size, entries:[[시각, 토큰, 중복키]], rest}

const expand = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

function fmt(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(n);
}

/** 파일의 start 바이트부터 끝까지 */
function readFrom(file, start, size) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf.toString('utf8');
  } finally { fs.closeSync(fd); }
}

/** jsonl 한 파일에서 [시각, 토큰, 중복키] 목록 — 기록은 뒤에 덧붙기만 하니 늘어난 부분만 읽음 */
function readEntries(file, stat) {
  const hit = fileCache.get(file);
  if (hit && hit.size === stat.size) return hit.entries;
  const grown = hit && stat.size > hit.size;
  const entries = grown ? hit.entries : [];
  const text = (grown ? hit.rest : '') + readFrom(file, grown ? hit.size : 0, stat.size);
  const lines = text.split('\n');
  const rest = lines.pop();   // 아직 다 안 써진 마지막 줄은 다음에
  for (const line of lines) {
    if (!line.includes('"usage"')) continue;
    try {
      const j = JSON.parse(line);
      const u = j.message?.usage;
      if (!u || !j.timestamp) continue;
      // 캐시에서 읽은 토큰(cache_read)은 양이 매우 커서 빼고, 실제로 넣고 받은 양만 셈
      const tok = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0);
      entries.push([Date.parse(j.timestamp), tok, `${j.message?.id}:${j.requestId}`]);
    } catch { /* 깨진 줄 */ }
  }
  fileCache.set(file, { size: stat.size, entries, rest });
  return entries;
}

/** 오늘 하루 몫 중 남은 %: 남은 한도를 남은 날 수로 나눈 것이 하루 몫 */
function dayLeftPct(startPct, nowPct, daysLeft) {
  const share = (100 - startPct) / Math.max(1, daysLeft);
  if (share <= 0) return 0;
  return Math.max(0, Math.min(100, ((share - (nowPct - startPct)) / share) * 100));
}

/** 상태줄로 받은 Claude 실제 % → 동그라미 한 줄(없으면 null)
 *  오늘 몫 여유 = 7일 중 오늘까지 쓸 수 있는 몫(N일째 × 100/7)에서 쓴 만큼 뺀 것 ÷ 하루 몫(남은 몫은 다음 날로) */
function claudeLinked() {
  const u = claudeLink.readUsage();
  if (!u) return null;
  const now = Date.now() / 1000;
  const used = (w) => (w.resetsAt && w.resetsAt < now ? 0 : w.used);   // 초기화 시각이 지났으면 0
  const rings = [];
  if (u.five) rings.push({ k: 'h5', name: '5시간', pct: used(u.five) });
  if (u.seven) {
    rings.push({ k: 'week', name: '주간', pct: used(u.seven) });
    if (u.seven.resetsAt > now) {
      const dayN = Math.min(7, Math.max(1, Math.ceil(7 - (u.seven.resetsAt - now) / 86400)));
      const share = 100 / 7;
      rings.push({ k: 'day', name: '오늘 몫 여유', pct: Math.max(0, Math.min(100, ((dayN * share - u.seven.used) / share) * 100)) });
    }
  }
  const ago = Math.round((Date.now() - u.at) / 60000);
  return { label: 'Claude', short: 'Cl', rings, sub: `상태줄 기록 · ${ago < 1 ? '방금' : `${ago}분 전`}` };
}

function claudeCode(dirs, lim = {}) {
  const linked = dirs.length ? claudeLinked() : null;   // Claude를 꺼 둔(폴더 비움) 사람은 안 보임
  if (linked) return [linked];   // 실제 %가 있으면 토큰 세기는 안 함
  const h5 = lim.claude5h || 0, wk = lim.claudeWeek || 0;   // 내가 정한 토큰 한도(0 = 안 씀)
  const since = Math.min(startOfToday(), Date.now() - (wk ? WEEK : FIVE_HOURS));
  const seen = new Set();
  let today = 0, last5h = 0, week = 0, found = false;
  for (const dir of dirs) {
    const root = path.join(expand(dir), 'projects');
    if (!fs.existsSync(root)) continue;
    found = true;
    for (const proj of fs.readdirSync(root)) {
      const pdir = path.join(root, proj);
      let names = [];
      try { names = fs.readdirSync(pdir).filter((n) => n.endsWith('.jsonl')); } catch { continue; }
      for (const n of names) {
        const f = path.join(pdir, n);
        const st = fs.statSync(f);
        if (st.mtimeMs < since) continue;
        for (const [t, tok, key] of readEntries(f, st)) {
          if (seen.has(key)) continue;   // 같은 응답이 여러 줄로 기록되는 경우
          seen.add(key);
          if (t >= startOfToday()) today += tok;
          if (t >= Date.now() - FIVE_HOURS) last5h += tok;
          if (t >= Date.now() - WEEK) week += tok;
        }
      }
    }
  }
  if (!found) return [];
  const text = `5시간 ${fmt(last5h)} · 오늘 ${fmt(today)}`;
  if (!h5 && !wk) return [{ label: 'Claude', text, sub: '토큰(내 컴퓨터 기록)' }];
  // 한도를 정했으면 동그라미: 5시간 · 최근 7일 · 오늘 몫 여유(7일 한도 ÷ 7) — 내가 적은 한도 기준 어림값
  const pct = (n, lim) => Math.min(100, (n / lim) * 100);
  const rings = [];
  if (h5) rings.push({ k: 'h5', name: '5시간', pct: pct(last5h, h5) });
  if (wk) {
    rings.push({ k: 'week', name: '최근 7일', pct: pct(week, wk) });
    rings.push({ k: 'day', name: '오늘 몫 여유', pct: Math.max(0, 100 - pct(today, wk / 7)) });
  }
  return [{ label: 'Claude', short: 'Cl', rings, sub: `${text}${wk ? ` · 7일 ${fmt(week)}` : ''} (내가 정한 한도 기준)` }];
}

const TAIL_BYTES = 256 * 1024;
const CODEX_DAYS = 14;
const CODEX_MAX_FILES = 60;

/** 코덱스 기록 폴더에서 최근 파일들(새것 먼저) — sessions/연/월/일/*.jsonl */
function codexFiles(dir) {
  const root = path.join(expand(dir), 'sessions');
  const files = [];
  for (let i = 0; i < CODEX_DAYS; i++) {
    const d = new Date(Date.now() - i * 86400000);
    const day = path.join(root, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
    let names = [];
    try { names = fs.readdirSync(day).filter((n) => n.endsWith('.jsonl')); } catch { continue; }
    files.push(...names.map((n) => path.join(day, n)).map((f) => [f, fs.statSync(f).mtimeMs]));
  }
  // 어제 만든 세션을 오늘 이어 써도 맞게: 날짜 폴더가 아니라 마지막으로 고친 시각 순서
  return files.sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}

const findLimits = (o) => (o && typeof o === 'object' ? (o.rate_limits || Object.values(o).map(findLimits).find(Boolean)) : null);

/** 파일 끝부분에서 마지막 rate_limits */
function lastLimits(file) {
  const size = fs.statSync(file).size;
  const text = readFrom(file, Math.max(0, size - TAIL_BYTES), size);
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    try {
      const r = findLimits(JSON.parse(lines[i]));
      if (r?.primary) return r;
    } catch { /* 잘린 줄 */ }
  }
  return null;
}

const SAME_RESET_SEC = 3600;   // 같은 주간 기간인지(초기화 시각이 조금씩 흔들려도 같은 기간으로)
const dayStartCache = new Map();   // 폴더 → {t0: 오늘 0시, resetsAt, v: 그때 주간 사용 %}
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** 오늘 0시 직전의 주간 사용 % — 그 기간 기록이 0시 전에 없으면 0(그 전엔 안 씀). 하루에 한 번만 파일을 끝까지 읽음 */
function weekAtDayStart(dir, files, resetsAt) {
  const t0 = startOfToday();
  const hit = dayStartCache.get(dir);
  if (hit && hit.t0 === t0 && Math.abs(hit.resetsAt - resetsAt) <= SAME_RESET_SEC) return hit.v;
  let best = null, bestT = -Infinity, failed = false;
  for (const f of files) {
    let text;
    try {
      if (fs.statSync(f).mtimeMs < t0 - WEEK) continue;
      text = fs.readFileSync(f, 'utf8');
    } catch { failed = true; continue; }   // 못 읽는 파일 하나 때문에 전체를 포기하지 않음(대신 다음에 다시 찾음)
    for (const line of text.split('\n')) {
      if (!line.includes('"rate_limits"')) continue;
      try {
        const j = JSON.parse(line);
        const t = Date.parse(j.timestamp);
        const w = findLimits(j)?.secondary;
        if (!(t < t0) || t <= bestT || !num(w?.resets_at) || !num(w?.used_percent) || Math.abs(w.resets_at - resetsAt) > SAME_RESET_SEC) continue;
        best = w.used_percent; bestT = t;
      } catch { /* 잘린 줄 */ }
    }
  }
  const v = num(best) ? best : 0;
  if (!failed) dayStartCache.set(dir, { t0, resetsAt, v });
  return v;
}

/** 한도 기간 이름: 300분 = 5시간, 10080분 = 주간 */
function windowName(min) {
  if (min === 10080) return '주간';
  if (min >= 1440 && min % 1440 === 0) return `${min / 1440}일`;
  return min ? `${Math.round(min / 60)}시간` : '';
}

/** 초기화 시각이 지났으면 0%로 봄 */
const nowPct = (w) => (!w ? null : (w.resets_at && w.resets_at * 1000 < Date.now() ? 0 : w.used_percent));

function codex(dirs) {
  const rows = [];
  for (const dir of dirs) {
    let r = null;
    const all = codexFiles(dir);
    for (const f of all.slice(0, CODEX_MAX_FILES)) { r = lastLimits(f); if (r) break; }   // 한도 기록이 있는 가장 새 파일
    if (!r) continue;
    const name = dirs.length > 1 ? `Codex(${path.basename(expand(dir))})` : 'Codex';
    // 동그라미 겹쳐서: 바깥 5시간 · 가운데 주간 · 안쪽 오늘 몫 여유
    const rings = [{ k: 'h5', name: windowName(r.primary.window_minutes), pct: nowPct(r.primary) }];
    const w = r.secondary;
    if (w && num(w.used_percent)) {
      const used = nowPct(w);
      rings.push({ k: 'week', name: windowName(w.window_minutes), pct: used });
      if (w.window_minutes === 10080 && num(w.resets_at) && w.resets_at * 1000 > Date.now()) {
        let start = 0;
        // 0시 직전 기록은 오래된 파일에 있을 수 있어 전부(14일)에서 찾음
        try { start = weekAtDayStart(dir, all, w.resets_at); } catch { /* 못 읽으면 0시 기록 없음으로 */ }
        const daysLeft = Math.ceil((w.resets_at * 1000 - startOfToday()) / DAY);
        rings.push({ k: 'day', name: '오늘 몫 여유', pct: dayLeftPct(Math.min(start, used), used, daysLeft) });
      }
    }
    rows.push({ label: name, short: 'Co', rings, sub: '내 컴퓨터 기록의 마지막 값' });
  }
  return rows;
}

/** JSON 파일: [{label, pct?, text?, sub?}] 또는 {items:[…]} */
function jsonFile(file) {
  try {
    const j = JSON.parse(fs.readFileSync(expand(file), 'utf8'));
    return (Array.isArray(j) ? j : j.items || []).slice(0, 8);
  } catch { return [{ label: path.basename(file), text: '읽기 실패' }]; }
}

const providersDir = () => path.join(app.getPath('userData'), 'providers');

const EXAMPLE = `// 예시 제공자 — 이 파일을 복사해 고치면 막대의 AI 페이지에 한 줄이 생깁니다.
// read()는 [{ label, pct(0~100, 선택), text(선택), sub(선택) }]를 돌려주면 됩니다.
// 내 컴퓨터의 파일·명령만 읽고, 비밀번호·토큰은 이 파일에 적지 마세요.
module.exports = {
  name: '예시',
  async read() {
    return [{ label: '예시 AI', pct: 42, sub: '이 파일: example.js.txt' }];
  },
};
`;

function ensureProvidersDir() {
  const dir = providersDir();
  fs.mkdirSync(dir, { recursive: true });
  const ex = path.join(dir, 'example.js.txt');   // .txt라서 실제로는 안 읽힘
  if (!fs.existsSync(ex)) fs.writeFileSync(ex, EXAMPLE);
  return dir;
}

/** 제공자 폴더 안의 .js 파일 이름들 */
function listProviders() {
  const dir = providersDir();
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(isProviderName) : [];
}

const PROVIDER_TIMEOUT_MS = 15000;
async function userProviders(enabledNow) {
  const dir = providersDir();
  const rows = [];
  for (const n of listProviders()) {
    if (!enabledNow().includes(n)) continue;   // 실행 직전에 다시 확인(갱신 도중 꺼도 반영)
    const f = path.join(dir, n);
    try {
      delete require.cache[require.resolve(f)];
      // 응답 없는 제공자가 다음 읽기를 막지 않게 15초 제한
      const items = await Promise.race([require(f).read(), new Promise((_, no) => setTimeout(() => no(new Error('15초 넘게 응답 없음')), PROVIDER_TIMEOUT_MS))]);
      rows.push(...(Array.isArray(items) ? items.slice(0, 8) : []));
    } catch (e) { rows.push({ label: n, text: '오류', sub: String(e.message).slice(0, 60) }); }
  }
  return rows;
}

const RING_KEYS = ['h5', 'week', 'day'];
const cleanRings = (list) => (Array.isArray(list) ? list.slice(0, 3)
  .map((g, i) => {   // 종류는 거르기 전 순서로
    const k = RING_KEYS.includes(g?.k) ? g.k : RING_KEYS[i];
    // left: '남은 %'(적을수록 위험) — 안쪽 원은 기본이 오늘 몫 여유, left:false면 다른 원처럼 '쓴 %'
    return { k, left: typeof g?.left === 'boolean' ? g.left : k === 'day', name: String(g?.name ?? '').slice(0, 20), pct: g?.pct == null ? NaN : +g.pct };
  })
  .filter((g) => Number.isFinite(g.pct))
  .map((g) => ({ ...g, pct: Math.max(0, Math.min(100, g.pct)) })) : []);

const clean = (r) => ({
  label: String(r.label ?? '').slice(0, 30),
  rings: cleanRings(r.rings),
  short: String(r.short ?? '').slice(0, 2),   // 원 가운데 짧은 이름(없으면 이름 첫 글자)
  pct: Number.isFinite(+r.pct) ? Math.max(0, Math.min(100, +r.pct)) : null,
  text: r.text == null ? '' : String(r.text).slice(0, 60),
  sub: r.sub == null ? '' : String(r.sub).slice(0, 60),
});

async function readAll(cfg, enabledNow) {
  const rows = [];
  try { rows.push(...claudeCode(cfg.claudeDirs, cfg)); } catch { /* 폴더 없음 */ }
  try { rows.push(...codex(cfg.codexDirs || [])); } catch { /* 폴더 없음 */ }
  for (const f of cfg.jsonFiles) rows.push(...jsonFile(f));
  rows.push(...(await userProviders(enabledNow)));
  return rows.map(clean);
}

module.exports = { claudeCode, readAll, ensureProvidersDir, listProviders };
