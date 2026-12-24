// 설정 읽기·저장(사용자 폴더의 config.json). 범위를 벗어난 값은 잘라서 저장한다.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { normalizeCombo } = require('./keys');

const BUILTIN_PAGES = ['basic', 'timer', 'ai', 'music'];
const MAX_CUSTOM_PAGES = 6;
const MAX_BUTTONS = 30;   // 0.1.0 글자 단축키 한도와 같게(옮길 때 잃지 않게)
const MAX_URL = 2000;
const BUTTON_TYPES = ['text', 'key', 'app', 'url', 'zoom'];   // 글자 입력 · 단축키 · 앱/파일/폴더 열기 · 웹 주소 · VS Code 확대(in)·축소(out)
const DEFAULT_HOTKEY = 'CommandOrControl+Alt+B';        // 통과 켜고 끄기
const DEFAULT_HIDE_HOTKEY = 'CommandOrControl+Alt+H';   // 막대 숨기기(화면 공유할 때)
const ALT_HIDE_HOTKEY = 'CommandOrControl+Alt+Shift+H';   // 통과를 ⌘⌥H로 쓰던 사람용
const TIMER_PRESETS = [1, 3, 5, 10];   // 분
// 기본 페이지에 넣을 수 있는 칸(설정에서 골라 켬)
const ITEMS = ['clock', 'period', 'cpu', 'mem', 'temp', 'weather', 'pm', 'battery', 'disk', 'net', 'world', 'memo'];
const DEFAULT_ITEMS = ['clock', 'cpu', 'mem', 'temp', 'weather', 'pm'];
const DEFAULT_WORLD = { tz: 'Europe/London', name: '런던' };
const MEMO_LINES = 5, MEMO_LEN = 60;   // 메모 여러 줄(차례로 보임)
const MAX_BELLS = 12, DAYS = 5;   // 일과표: 교시 수 · 월~금

const DEFAULTS = {
  mode: 'bar',            // bar = 가로 막대, pad = 아이패드처럼 큰 판
  scale: 1,               // 0.6 ~ 2
  opacity: 0.9,           // 0.05 ~ 1
  clickThrough: false,    // 켜면 마우스가 막대를 통과해 뒤 창을 누름
  pages: ['basic', 'timer', 'ai', 'music', 'c0'],   // 켜 둔 페이지(순서대로). c0, c1… = 내 단추 페이지
  page: 0,
  pos: null,              // {x, y}
  launchAtLogin: false,
  hotkey: DEFAULT_HOTKEY,
  hideHotkey: DEFAULT_HIDE_HOTKEY,
  timer: { presets: TIMER_PRESETS, sound: true, focus: 25, rest: 5 },   // focus·rest = 뽀모도로 집중·쉼(분)
  items: DEFAULT_ITEMS,   // 기본 페이지에 켠 칸(순서대로)
  world: DEFAULT_WORLD,   // 세계 시계
  memo: '',               // 메모(줄마다 하나, 여러 줄이면 차례로 보임)
  school: { bells: [], subj: [] },   // 일과표: bells = [{label, start, end}](HH:MM), subj[교시][요일 0=월] = 과목
  welcomed: false,        // 첫 실행 안내를 띄웠는지
  itemText: {},           // 기본 칸을 누르면 할 일 {clock: {type: text|key, value, enter}} (type이 없는 옛 설정은 글자)
  dock: { magnet: true, autoHide: false },   // 가장자리 자석 · 위·아래에 붙였을 때 자동 숨기기
  ver: 2,
  weather: { name: '서울', lat: 37.5665, lon: 126.978 },
  custom: [{
    name: 'AI 단축키',
    buttons: [
      { label: 'claude', type: 'text', value: 'claude', enter: true },
      { label: 'codex', type: 'text', value: 'codex', enter: true },
      { label: 'agy', type: 'text', value: 'agy', enter: true },
      { label: '/resume', type: 'text', value: '/resume', enter: true },
    ],
  }],
  ai: { claudeDirs: ['~/.claude'], codexDirs: ['~/.codex'], jsonFiles: [], providers: [] },   // providers: 켠 '내 제공자' 파일 이름
};

const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const str = (v, max) => String(v ?? '').slice(0, max);
const strList = (v, max) => (Array.isArray(v) ? v.map((s) => str(s, 500)).filter(Boolean).slice(0, max) : []);

/** 세계 시계 시간대 이름이 맞는지(예: Europe/London) */
function validTz(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 60) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

/** 단축키 두 개가 같은 키인지(대소문자·별칭·순서 무시) */
const KEY_ALIAS = {
  cmdorctrl: 'commandorcontrol', command: 'cmd', control: 'ctrl', option: 'alt', return: 'enter', escape: 'esc',
  ...(process.platform === 'darwin' ? { commandorcontrol: 'cmd', cmdorctrl: 'cmd', super: 'cmd', meta: 'cmd' } : { commandorcontrol: 'ctrl', cmdorctrl: 'ctrl' }),
};
const keyId = (k) => k.toLowerCase().split('+').map((x) => KEY_ALIAS[x.trim()] || x.trim()).sort().join('+');
const sameKey = (a, b) => keyId(a) === keyId(b);

/** http(s) 주소이고 호스트가 있으며 너무 길지 않으면 그대로, 아니면 '' */
function validUrl(v) {
  if (v.length > MAX_URL) return '';
  try { const u = new URL(v); return /^https?:$/.test(u.protocol) && u.hostname ? v : ''; } catch { return ''; }
}

/** 제공자 파일 이름: 폴더 구분자 없이 .js로 끝나면 됨(한글·공백 가능) — 목록과 저장이 같은 규칙 */
const isProviderName = (n) => /^[^/\\]+\.js$/.test(n) && !n.startsWith('.');

function sanitizeButton(b) {
  const type = BUTTON_TYPES.includes(b?.type) ? b.type : 'text';
  let value = String(b?.value ?? b?.text ?? '');
  if (type === 'url') value = validUrl(value);
  else value = value.slice(0, 500);
  if (type === 'key') value = normalizeCombo(value) || '';
  if (type === 'zoom') value = value === 'in' || value === 'out' ? value : '';
  return { label: str(b?.label, 20), type, value, enter: type === 'text' && !!b?.enter };
}

function sanitizeCustom(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_CUSTOM_PAGES).map((p, i) => ({
    name: str(p?.name, 20) || `내 단추 ${i + 1}`,
    buttons: (Array.isArray(p?.buttons) ? p.buttons : []).slice(0, MAX_BUTTONS).map(sanitizeButton).filter((b) => b.value),
  }));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 일과표: 시각이 맞고(시작 < 끝) 시간 순서대로인 교시만 */
function sanitizeSchool(sc) {
  const bells = [], subj = [];
  (Array.isArray(sc?.bells) ? sc.bells : []).slice(0, MAX_BELLS).forEach((b, i) => {
    if (!HHMM.test(b?.start) || !HHMM.test(b?.end) || b.start >= b.end) return;
    if (bells.length && b.start < bells[bells.length - 1].end) return;   // 앞 교시와 겹치면 뺌
    bells.push({ label: str(b.label, 10) || `${bells.length + 1}교시`, start: b.start, end: b.end });
    const row = Array.isArray(sc?.subj?.[i]) ? sc.subj[i] : [];
    subj.push(Array.from({ length: DAYS }, (_, d) => str(row[d], 20).trim()));
  });
  return { bells, subj };
}

/** 0.1.0의 '글자 단축키'(snippets·keys)를 내 단추 첫 페이지로 옮김 */
function migrate(c) {
  if (!c.custom && Array.isArray(c.snippets)) {
    c.custom = [{ name: '글자 단축키', buttons: c.snippets.map((s) => ({ ...s, type: 'text', value: s.text })) }];
  }
  if (Array.isArray(c.pages)) c.pages = c.pages.map((p) => (p === 'keys' ? 'c0' : p));
  // 0.2.0: 새 '수업 타이머' 페이지를 기본 다음에 한 번 켜 줌
  if ((c.ver || 1) < 2 && Array.isArray(c.pages) && !c.pages.includes('timer')) {
    const at = c.pages.indexOf('basic') + 1;
    c.pages.splice(at, 0, 'timer');
    if (Number.isFinite(c.page) && c.page >= at) c.page += 1;   // 보던 페이지 그대로
  }
  c.ver = 2;
  delete c.snippets;
  return c;
}

/** 들어온 값을 안전한 모양으로 정리 */
function sanitize(input) {
  const out = { ...DEFAULTS, ...migrate({ ...input }) };
  out.mode = out.mode === 'pad' ? 'pad' : 'bar';
  out.scale = clamp(out.scale, 0.6, 2, 1);
  out.opacity = clamp(out.opacity, 0.05, 1, 0.9);
  out.clickThrough = !!out.clickThrough;
  out.launchAtLogin = !!out.launchAtLogin;
  out.custom = sanitizeCustom(out.custom);
  const valid = [...BUILTIN_PAGES, ...out.custom.map((_, i) => `c${i}`)];
  out.pages = Array.isArray(out.pages) ? [...new Set(out.pages.filter((p) => valid.includes(p)))] : DEFAULTS.pages.slice();
  if (!out.pages.length) out.pages = ['basic'];
  out.page = clamp(out.page, 0, out.pages.length - 1, 0) | 0;
  out.pos = out.pos && Number.isFinite(out.pos.x) && Number.isFinite(out.pos.y) ? { x: out.pos.x | 0, y: out.pos.y | 0 } : null;
  out.hotkey = str(out.hotkey, 60) || DEFAULT_HOTKEY;
  out.hideHotkey = str(out.hideHotkey, 60) || DEFAULT_HIDE_HOTKEY;
  if (sameKey(out.hideHotkey, out.hotkey)) out.hideHotkey = sameKey(out.hotkey, DEFAULT_HIDE_HOTKEY) ? ALT_HIDE_HOTKEY : DEFAULT_HIDE_HOTKEY;   // 통과와 같은 키는 안 됨
  const presets = (Array.isArray(out.timer?.presets) ? out.timer.presets : TIMER_PRESETS)
    .map((m) => Math.round(clamp(m, 1, 180, 0))).filter(Boolean).slice(0, 6);
  out.timer = {
    presets: presets.length ? presets : TIMER_PRESETS,
    sound: out.timer?.sound !== false,
    focus: Math.round(clamp(out.timer?.focus, 1, 120, 25)),
    rest: Math.round(clamp(out.timer?.rest, 1, 60, 5)),
  };
  out.items = Array.isArray(out.items) ? [...new Set(out.items.filter((k) => ITEMS.includes(k)))] : DEFAULT_ITEMS.slice();
  out.world = validTz(out.world?.tz) ? { tz: out.world.tz, name: str(out.world.name, 20) || out.world.tz } : DEFAULT_WORLD;
  out.memo = String(out.memo ?? '').split('\n').map((l) => l.trim().slice(0, MEMO_LEN)).filter(Boolean).slice(0, MEMO_LINES).join('\n');
  out.school = sanitizeSchool(out.school);
  out.welcomed = !!out.welcomed;
  const it = out.itemText && typeof out.itemText === 'object' ? out.itemText : {};
  out.itemText = Object.fromEntries(ITEMS.filter((k) => it[k]?.value).map((k) => {
    const { type, value, enter } = sanitizeButton({ type: it[k].type === 'key' ? 'key' : 'text', value: it[k].value, enter: it[k].enter });
    return [k, { type, value, enter }];
  }).filter(([, t]) => t.value));
  out.dock = { magnet: out.dock?.magnet !== false, autoHide: !!out.dock?.autoHide };
  const w = out.weather || {};
  out.weather = { name: str(w.name, 40), lat: clamp(w.lat, -90, 90, DEFAULTS.weather.lat), lon: clamp(w.lon, -180, 180, DEFAULTS.weather.lon) };
  out.ai = {
    claudeDirs: strList(out.ai?.claudeDirs, 5),
    codexDirs: Array.isArray(out.ai?.codexDirs) ? strList(out.ai.codexDirs, 5) : ['~/.codex'],
    jsonFiles: strList(out.ai?.jsonFiles, 10),
    providers: strList(out.ai?.providers, 20).filter(isProviderName),
    claude5h: Math.round(clamp(out.ai?.claude5h, 0, 1e10, 0)),     // Claude 토큰 한도(내가 정함, 0 = 안 씀)
    claudeWeek: Math.round(clamp(out.ai?.claudeWeek, 0, 1e11, 0)),
  };
  return out;
}

const file = () => path.join(app.getPath('userData'), 'config.json');
let current = null;

function load() {
  let text = null, readErr = null;
  try { text = fs.readFileSync(file(), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') readErr = e; }   // 없으면 처음 켬, 못 읽으면 아래 '깨진 설정'과 같이
  if (text === null && !readErr) { current = sanitize({}); return current; }
  try {
    if (readErr) throw readErr;
    const raw = JSON.parse(text);
    if (raw && typeof raw === 'object' && raw.welcomed === undefined) raw.welcomed = true;   // 전부터 쓰던 사람은 첫 안내를 안 띄움
    current = sanitize(raw);
  } catch {
    // 깨진 설정 파일은 지우지 않고 옆에 남김(기본값으로 켠 뒤 저장하면 내 단추가 다 사라지니까)
    try { fs.copyFileSync(file(), `${file()}.bad-${Date.now()}`, fs.constants.COPYFILE_EXCL); } catch { /* 남기지 못해도 켜기는 함 */ }
    current = sanitize({ welcomed: true });
  }
  return current;
}

/** 임시 파일에 다 쓴 뒤 바꿔치기(도중에 꺼져도 설정 파일이 깨지지 않게), 성공해야 메모리에도 반영 */
function update(patch) {
  const next = sanitize({ ...current, ...patch });
  const f = file(), tmp = `${f}.tmp`;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, f);
  current = next;
  return current;
}

module.exports = { load, update, get: () => current, isProviderName, DEFAULT_HOTKEY, DEFAULT_HIDE_HOTKEY, MAX_BUTTONS, sameKey, ITEMS };
