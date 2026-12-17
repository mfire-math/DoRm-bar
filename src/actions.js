// 내 단추 실행(글자 입력·단축키·앱 열기·웹 주소), 음악 조종, 화면 캡처
const { clipboard, ClipboardItem, systemPreferences, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const helper = require('./win-helper');
const keys = require('./keys');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const RESTORE_CLIPBOARD_MS = 600;
const ENTER_DELAY_MS = 80;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const osa = (script) => new Promise((res) => {
  execFile('/usr/bin/osascript', ['-e', script], { timeout: 5000 }, (err, out) => res(err ? null : String(out).trim()));
});

// ───────── 클립보드 (일렉트론 44부터 비동기 API) ─────────
/** 지금 클립보드 내용을 종류별로 통째로 보관 */
async function snapshotClipboard() {
  try {
    const items = await clipboard.read();
    return await Promise.all(items.map(async (it) => {
      const rec = {};
      for (const t of it.types) { try { rec[t] = await it.getType(t); } catch { /* 못 읽는 종류 */ } }
      return rec;
    }));
  } catch { return null; }
}

async function restoreClipboard(saved) {
  if (!saved) return;
  try {
    if (!saved.length) clipboard.clear();
    else await clipboard.write(saved.map((rec) => new ClipboardItem(rec)));
  } catch { /* 되돌리지 못해도 입력은 끝났으니 넘어감 */ }
}

/** 클립보드에 text를 넣고 paste()로 붙여넣은 뒤, 그사이 사용자가 새로 복사하지 않았으면 원래대로 돌려놓음 */
async function withClipboard(text, paste) {
  const saved = await snapshotClipboard();
  if (!saved) return false;   // 원래 내용을 못 챙기면 덮어쓰지 않고 그만둠
  await clipboard.writeText(text);
  try {
    return await paste();
  } finally {
    await wait(RESTORE_CLIPBOARD_MS);
    if ((await clipboard.readText().catch(() => null)) === text) await restoreClipboard(saved);
  }
}

// ───────── 단추 종류별 실행 ─────────
const macTrusted = () => systemPreferences.isTrustedAccessibilityClient(true);   // 없으면 안내 창이 뜸

// 맥: 일렉트론 창은 패널이어도 누르는 순간 도름막대가 맨 앞 앱이 됨(클릭 시 활성화를 못 막음, 12-11 확인)
// → 글자·단축키를 보내기 전에, 도름막대가 앞이면 화면 맨 위 일반 창의 앱을 다시 앞으로(그 창이 원래 쓰던 곳)
const REFOCUS_JXA = `ObjC.import('CoreGraphics'); ObjC.import('AppKit');
function run(argv) {
  const me = Number(argv[0]);
  const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  if (!front || front.isNil()) return 'fail';
  if (front.processIdentifier !== me) return 'skip';
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, 0))) || [];
  const w = list.find((x) => x.kCGWindowLayer === 0 && x.kCGWindowOwnerPID !== me && x.kCGWindowAlpha > 0);
  if (!w) return 'none';
  $.NSRunningApplication.runningApplicationWithProcessIdentifier(w.kCGWindowOwnerPID).activateWithOptions(0);
  for (let i = 0; i < 20; i++) {   // 정말 앞으로 왔는지 확인(최대 0.5초)
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.025));
    const f = $.NSWorkspace.sharedWorkspace.frontmostApplication;
    if (f && f.processIdentifier === w.kCGWindowOwnerPID) return 'back';
  }
  return 'fail';
}`;
const REFOCUS_WAIT_MS = 150;
/** 보낼 곳이 맨 앞이면 true — 못 돌려놨으면 false(도름막대 자신에 들어가지 않게 안 보냄) */
async function refocusMac() {
  const r = await new Promise((res) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', REFOCUS_JXA, String(process.pid)],
    { timeout: 3000 }, (err, out) => res(err ? 'fail' : String(out).trim())));
  if (r === 'back') await wait(REFOCUS_WAIT_MS);
  return r === 'back' || r === 'skip';
}

// 붙여넣기 키: 보통은 V 키를 번호로(keystroke "v"는 한글 입력 상태에서 V 키를 못 찾아 붙여넣기가 빠짐).
// 드보락·콜맥처럼 V 자리가 다른 자판이면 번호 9가 다른 글자(드보락은 ⌘K)라 글자로 보냄.
// TODO(확인 필요): 드보락·콜맥 실기 시험 안 함
const NON_QWERTY = /dvorak|colemak|workman/i;
async function pasteKey() {
  const id = await new Promise((res) => execFile('/usr/bin/defaults', ['read', 'com.apple.HIToolbox', 'AppleCurrentKeyboardLayoutInputSourceID'],
    { timeout: 2000 }, (err, out) => res(err ? '' : String(out).trim())));
  return NON_QWERTY.test(id) && !/qwerty/i.test(id) ? 'keystroke "v" using command down' : 'key code 9 using command down';
}

async function typeText(text, enter) {
  if (IS_MAC) {
    if (!macTrusted()) return { ok: false, reason: 'permission' };
    if (!(await refocusMac())) return { ok: false, reason: 'focus' };
    const lines = [await pasteKey(), ...(enter ? ['delay 0.08', 'key code 36'] : [])];
    const out = await withClipboard(text, () => osa(`tell application "System Events"\n${lines.join('\n')}\nend tell`));
    return { ok: out !== null && out !== false };
  }
  if (IS_WIN) {
    const ok = await withClipboard(text, async () => {
      if (!(await helper.send('paste'))) return false;
      if (!enter) return true;
      await wait(ENTER_DELAY_MS);
      return helper.send('enter');
    });
    return { ok };
  }
  return { ok: false, reason: 'unsupported' };
}

async function pressCombo(combo) {
  if (IS_MAC) {
    if (!macTrusted()) return { ok: false, reason: 'permission' };
    if (!(await refocusMac())) return { ok: false, reason: 'focus' };
    return { ok: (await osa(keys.macScript(combo))) !== null };
  }
  const cmd = IS_WIN && keys.winCommand(combo);
  return { ok: cmd ? await helper.send(cmd) : false };
}

/** 앱·파일·폴더 열기. 맥에서 경로가 아닌 이름(예: Safari)은 앱 이름으로 엶 */
async function openTarget(value) {
  if (IS_MAC && !value.includes('/')) {
    return new Promise((res) => execFile('/usr/bin/open', ['-a', value], (err) => res({ ok: !err })));
  }
  return { ok: (await shell.openPath(value)) === '' };
}

// ───────── VS Code 확대·축소 ─────────
// 설정 파일의 window.zoomLevel만 글자로 바꾼다(±0.5, -3~5) → VS Code가 바로 반영. 앞에 어떤 창이 있든 됨.
// 나머지 글자(주석·다른 설정·숫자 표기)는 그대로 둔다. 읽은 뒤 파일이 바뀌었으면 쓰지 않음.
// TODO(확인 필요): VS Code 프로필을 따로 쓰면 기본 프로필 설정 파일을 바꿈
const ZOOM_MIN = -3, ZOOM_MAX = 5;
// 줄 맨 앞에 있는 것만(// 주석 줄은 건너뜀), 1e-1 같은 지수 표기는 건드리지 않음
const ZOOM_RE = /^(\s*"window\.zoomLevel"\s*:\s*)(-?\d+(?:\.\d+)?)(?![\d.eE])/m;

function vscodeSettingsPath() {
  const home = require('os').homedir();
  if (IS_MAC) return path.join(home, 'Library/Application Support/Code/User/settings.json');
  if (IS_WIN) return path.join(process.env.APPDATA || path.join(home, 'AppData/Roaming'), 'Code/User/settings.json');
  return path.join(home, '.config/Code/User/settings.json');
}

/** 지금 값에서 한 단계(범위를 이미 넘었으면 그 방향으로는 그대로) */
function zoomStep(cur, isIn) {
  const next = Math.round((cur + (isIn ? 0.5 : -0.5)) * 10) / 10;
  return isIn ? Math.max(cur, Math.min(ZOOM_MAX, next)) : Math.min(cur, Math.max(ZOOM_MIN, next));
}

function zoomVSCode(isIn) {
  let tmp = null;
  try {
    let file = vscodeSettingsPath();
    let text = '{}\n', mode = 0o600, mtime = null;
    let link = null;
    try { link = fs.lstatSync(file); } catch { /* 없음 */ }
    if (link?.isSymbolicLink() && !fs.existsSync(file)) return { ok: false };   // 대상이 사라진 링크는 그대로 둠
    if (link) {
      file = fs.realpathSync(file);   // 링크면 원본을 바꿈(링크를 일반 파일로 덮지 않게)
      const st = fs.statSync(file);
      text = fs.readFileSync(file, 'utf8'); mode = st.mode & 0o777; mtime = st.mtimeMs;
    } else if (!fs.existsSync(path.dirname(file))) return { ok: false };   // VS Code 없음
    const body = text.replace(/^\uFEFF/, '');
    if (!body.trimStart().startsWith('{')) return { ok: false };
    const m = body.match(ZOOM_RE);
    if (!m && body.includes('"window.zoomLevel"')) return { ok: false };   // 주석·지수 표기 등 못 알아보는 모양이면 손대지 않음
    const cur = m ? Number(m[2]) : 0;
    const next = zoomStep(cur, isIn);
    if (next === cur) return { ok: true };
    let out;
    if (m) out = text.replace(ZOOM_RE, `$1${next}`);
    else {   // 맨 앞 { 바로 뒤에 넣음(비어 있으면 쉼표 없이)
      const at = text.indexOf('{') + 1;
      const empty = /^\s*}/.test(text.slice(at));
      out = `${text.slice(0, at)}\n    "window.zoomLevel": ${next}${empty ? '\n' : ','}${text.slice(at)}`;
    }
    if (mtime === null) {   // 새로 만들 때: 그새 VS Code가 만들었으면 실패(덮지 않음)
      fs.writeFileSync(file, out, { flag: 'wx', mode });
      return { ok: true };
    }
    tmp = `${file}.dorm-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, out, { flag: 'wx', mode });
    fs.chmodSync(tmp, mode);   // umask와 상관없이 원래 권한 그대로
    if (fs.statSync(file).mtimeMs !== mtime) throw new Error('changed');   // 그새 VS Code가 저장함
    fs.renameSync(tmp, file);
    tmp = null;
    return { ok: true };
  } catch {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* 정리 실패는 무시 */ } }
    return { ok: false };
  }
}

let busy = false;   // 하나 끝나기 전에 누른 것은 무시(기다렸다 넣으면 그새 바뀐 창에 들어갈 수 있음)

/** 단추 하나 실행 → {ok, reason} */
async function runButton(b) {
  if (busy) return { ok: false, reason: 'busy' };
  busy = true;
  try {
    if (b.type === 'text') return await typeText(b.value, b.enter);
    if (b.type === 'key') return await pressCombo(b.value);
    if (b.type === 'app') return await openTarget(b.value);
    if (b.type === 'zoom') return zoomVSCode(b.value === 'in');
    if (b.type === 'url') return await shell.openExternal(b.value).then(() => ({ ok: true }), () => ({ ok: false }));
    return { ok: false };
  } finally { busy = false; }
}

// ───────── 음악 ─────────
// 윈도우: 미디어 키(어떤 앱·사이트든). 맥: 시스템이 "지금 재생 중"으로 아는 것(음악 앱·크롬·사파리 사이트)을 조종.
// 맥의 MediaRemote는 애플 비공개 기능이라 macOS에 따라 안 될 수 있음 → 그때는 켜져 있는 Spotify·음악 앱을 AppleScript로.
// 이전·다음은 사이트가 지원할 때만 됨(유튜브 낱개 영상은 '이전'이 없음).
// TODO(확인 필요): macOS 26에서만 시험함(13~15는 안 해 봄)
const MAC_PLAYERS = ['Spotify', 'Music'];
const MAC_CMD = { play: 'playpause', next: 'next track', prev: 'previous track' };
const REMOTE_CODE = { play: 2, next: 4, prev: 5 };
const REMOTE_JXA = `ObjC.import('Foundation');
$.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/MediaRemote.framework/').load;
ObjC.bindFunction('MRMediaRemoteSendCommand', ['bool', ['int', 'id']]);
function run(argv) {
  const R = $.NSClassFromString('MRNowPlayingRequest');
  let app = '';
  try { app = ObjC.unwrap(R.localNowPlayingPlayerPath.client.bundleIdentifier) || ''; } catch (e) {}
  if (!app) return '{}';
  if (argv[0] !== 'info') {
    const sent = $.MRMediaRemoteSendCommand(Number(argv[0]), $());
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.2));
    return JSON.stringify({ sent: !!sent });
  }
  const info = R.localNowPlayingItem.nowPlayingInfo;
  const get = (k) => { try { return String(ObjC.unwrap(info.valueForKey('kMRMediaRemoteNowPlayingInfo' + k)) || ''); } catch (e) { return ''; } };
  return JSON.stringify({ app: app, title: get('Title'), artist: get('Artist'), playing: !!R.localIsPlaying });
}`;

/** 맥의 "지금 재생 중"에 묻거나(info) 명령 번호를 보냄. 재생 중인 것이 없거나 안 되면 {} */
function macRemote(arg) {
  return new Promise((res) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', REMOTE_JXA, String(arg)], { timeout: 5000 }, (err, out) => {
      try { res(err ? {} : JSON.parse(out)); } catch { res({}); }
    });
  });
}

async function macPlayer() {
  for (const p of MAC_PLAYERS) {
    if ((await osa(`application "${p}" is running`)) === 'true') return p;
  }
  return null;
}

async function media(cmd) {
  if (!Object.hasOwn(MAC_CMD, cmd)) return;
  if (IS_WIN) { await helper.send(cmd); return; }
  if (!IS_MAC) return;
  if ((await macRemote(REMOTE_CODE[cmd])).sent) return;
  const p = (await macPlayer()) || (cmd === 'play' ? 'Music' : null);
  if (p) await osa(`tell application "${p}" to ${MAC_CMD[cmd]}`);
}

/** 지금 곡(맥만) — {title, playing} 또는 null */
async function nowPlaying() {
  if (!IS_MAC) return null;
  const now = await macRemote('info');
  if (now.title) return { title: now.artist ? `${now.title} — ${now.artist}` : now.title, playing: now.playing };
  if (now.app) return null;   // 제목 없는 것을 재생 중 — 단추가 조종하지 않는 다른 앱의 곡을 보여 주지 않음
  const p = await macPlayer();
  if (!p) return null;
  const out = await osa(`tell application "${p}"\nif player state is stopped then return ""\nreturn (player state as text) & "|" & (name of current track) & " — " & (artist of current track)\nend tell`);
  if (!out) return null;
  const [state, ...rest] = out.split('|');
  return { title: rest.join('|'), playing: state === 'playing' };
}

/** 화면 캡처 → 클립보드. 맥: 영역 고르기(스페이스=창), 윈도우: 캡처 도구(고른 그림이 클립보드로) */
function capture() {
  if (IS_MAC) execFile('/usr/sbin/screencapture', ['-i', '-c'], () => {});
  else if (IS_WIN) execFile('explorer.exe', ['ms-screenclip:'], () => {});
}

/** 화면만 끄기(컴퓨터는 깨어 있음 — 원격 접속·내려받기 계속). 마우스·키를 건드리면 다시 켜짐 */
function displayOff() {
  if (IS_MAC) execFile('/usr/bin/pmset', ['displaysleepnow'], () => {});
  else if (IS_WIN) {
    // 모든 창에 '모니터 끄기'(SC_MONITORPOWER=2)를 보냄
    const ps = "Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern int PostMessage(int h, int m, int w, int l);'; [W.U]::PostMessage(0xffff, 0x0112, 0xF170, 2)";
    execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], () => {});
  }
}

module.exports = { runButton, media, nowPlaying, capture, displayOff };
