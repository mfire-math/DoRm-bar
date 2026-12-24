// 새 버전 확인(GitHub 릴리스, 미리 보기 포함)
// 윈도우: 저절로 내려받고, 다 받으면 알림 → 누르면 바로 설치(안 누르면 끌 때 설치)
// 맥: 애플 개발자 서명이 없어 자동 설치가 안 됨 → 새 버전이 있으면 알림, 누르면 dmg를 '다운로드' 폴더에 받아 열어 줌
//     (못 받으면 내려받기 페이지). 앱을 '응용 프로그램'으로 끌어 바꾸는 것은 사람이 함
const { app, Notification, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const crypto = require('crypto');

const REPO = 'mfire-math/DoRm-bar';
const CHECK_MS = 6 * 3600 * 1000;
const FIRST_DELAY_MS = 30 * 1000;
let told = '';   // 이번에 켠 동안 알린 버전(같은 버전은 한 번만)
let shown = null;   // 알림을 붙잡아 둠(놓치면 메모리 정리 때 사라져 눌러도 반응 없음)

function notify(body, onClick, title = 'DoRm-bar 새 버전') {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  if (onClick) n.on('click', onClick);
  shown = n;
  n.show();
}

/** "v0.3.10" → [0, 3, 10] (뒤 -beta 등은 무시) */
const ver = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map((n) => Number(n) || 0);
/** a가 b보다 새 버전인지 — "0.3.10" > "0.3.9" 처럼 숫자로 */
function newer(a, b) {
  const x = ver(a), y = ver(b);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return !/-/.test(String(a)) && /-/.test(String(b));   // 숫자가 같으면 정식판(0.3.4)이 미리판(0.3.4-beta.1)보다 새것
}

const STALL_MS = 60 * 1000;   // 이만큼 한 조각도 안 오면 끊긴 것으로 보고 그만 받음
let getting = false;   // 받는 중에 또 누르면 무시
const openPage = (rel) => shell.openExternal(rel.html_url || `https://github.com/${REPO}/releases`).catch(() => {});
/** 파일의 sha256 → "sha256:…"(GitHub 자산 digest 형식) */
async function sha256(file) {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return `sha256:${h.digest('hex')}`;
}

/** 이 맥(arm64·x64)에 맞는 dmg를 '다운로드'에 받아 연다. 실패하면 릴리스 페이지 */
async function getMacDmg(rel) {
  if (getting) return;
  const want = `-mac-${process.arch}.dmg`;
  const a = (rel.assets || []).find((x) => typeof x.name === 'string' && x.name.endsWith(want) && /^[\w.-]+$/.test(x.name));
  const url = a && String(a.browser_download_url || '');
  const digest = a && /^sha256:[0-9a-f]{64}$/.test(a.digest || '') ? a.digest : '';   // 해시가 없으면 검증을 못 하니 페이지로
  if (!a || !digest || !(Number.isInteger(a.size) && a.size > 0) || !url.startsWith(`https://github.com/${REPO}/releases/download/`)) return openPage(rel);
  getting = true;
  let part = '';   // 내가 만든 임시 파일만 지움
  const ctl = new AbortController();
  let stall = null;
  const kick = () => { clearTimeout(stall); stall = setTimeout(() => ctl.abort(), STALL_MS); };
  try {
    const dir = app.getPath('downloads');
    let dest = path.join(dir, a.name);
    // 이미 받은 같은 파일(해시 같음)이면 그대로 엶
    if (fs.existsSync(dest) && (await sha256(dest)) === digest) { const e = await shell.openPath(dest); if (!e) return; throw new Error(e); }
    notify(`${a.name}을(를) 받는 중이에요. 다 받으면 저절로 열립니다.`);
    kick();
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok || !res.body) throw new Error(String(res.status));
    const tmp = `${dest}.${process.pid}-${Date.now()}.part`;
    // 조각이 올 때마다 멈춤 시계를 다시 맞추고, 받은 양이 자산 크기를 넘으면 그만
    let got = 0;
    const watch = async function* (src) {
      for await (const c of src) {
        got += c.length;
        if (got > a.size) throw new Error('크기 넘음');
        kick();
        yield c;
      }
    };
    const fd = fs.openSync(tmp, 'wx');   // 없을 때만 새로 만듦 → 만든 뒤라야 지울 대상
    part = tmp;
    await pipeline(Readable.fromWeb(res.body), watch, fs.createWriteStream(null, { fd }), { signal: ctl.signal });
    if (fs.statSync(part).size !== a.size) throw new Error('크기 다름');
    if ((await sha256(part)) !== digest) throw new Error('해시 다름');
    // 같은 이름이 있으면 덮어쓰지 않고 새 이름(link는 있으면 실패)
    try { fs.linkSync(part, dest); } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      dest = path.join(dir, a.name.replace(/\.dmg$/, `-${Date.now()}.dmg`));
      fs.linkSync(part, dest);
    }
    fs.unlinkSync(part);
    part = '';
    const err = await shell.openPath(dest);
    if (err) throw new Error(err);
  } catch {
    ctl.abort();   // 받다 만 응답도 끊음
    if (part) { try { fs.unlinkSync(part); } catch { /* 없음 */ } }
    openPage(rel);
  } finally { clearTimeout(stall); getting = false; }
}

const latestNote = () => notify(`지금 쓰는 ${app.getVersion()}이(가) 최신판이에요.`, null, 'DoRm-bar');
const failNote = () => notify('새 버전을 확인하지 못했어요. 인터넷 연결을 확인해 주세요.', null, 'DoRm-bar');

/** manual = 트레이에서 '새 버전 확인'을 누름 → 같은 버전도 다시 알리고, 없거나 실패해도 알림 */
async function checkMac(manual = false) {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) { if (manual) failNote(); return; }
    // 목록 순서와 상관없이 가장 높은 버전
    const rel = (await res.json()).filter((r) => !r.draft).reduce((best, r) => (!best || newer(r.tag_name, best.tag_name) ? r : best), null);
    if (!rel || !newer(rel.tag_name, app.getVersion())) { if (manual) latestNote(); return; }
    if (told === rel.tag_name && !manual) return;
    told = rel.tag_name;
    notify(`${rel.tag_name.replace(/^v/, '')}이(가) 나왔어요. 누르면 설치 파일(dmg)을 받아 엽니다.`, () => getMacDmg(rel));
  } catch { if (manual) failNote(); }   // 인터넷 없음 등 — 다음에
}

function startWin() {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.allowPrerelease = true;   // 지금은 미리 보기 릴리스만 있음
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    if (told === info.version) return;
    told = info.version;
    notify(`${info.version}을(를) 받았어요. 누르면 바로 설치하고 다시 켭니다(안 누르면 끌 때 설치).`, () => autoUpdater.quitAndInstall(true, true));
  });
  autoUpdater.on('error', () => { /* 인터넷 없음 등 — 다음에 */ });
  // 받다가 끊긴 것도 조용히(다음 확인 때 다시)
  return (manual = false) => {
    if (manual) told = '';   // 이미 받아 둔 판도 다시 알림
    return autoUpdater.checkForUpdates().then((r) => {
      if (manual && !r?.isUpdateAvailable) latestNote();
      else if (manual) notify(`${r.updateInfo.version}을(를) 받는 중이에요. 다 받으면 알려 드릴게요.`);
      return r?.downloadPromise?.catch(() => {});
    }).catch(() => { if (manual) failNote(); });
  };
}

let check = null;
function start() {
  if (!app.isPackaged) return [];   // 개발 중엔 안 함
  check = process.platform === 'win32' ? startWin() : process.platform === 'darwin' ? checkMac : null;
  if (!check) return [];
  const first = setTimeout(() => check(), FIRST_DELAY_MS);
  return [first, setInterval(() => check(), CHECK_MS)];
}

/** 트레이의 '새 버전 확인' */
function checkNow() {
  if (!check) { notify('설치한 앱에서만 새 버전을 확인합니다(개발 중 실행).', null, 'DoRm-bar'); return; }
  check(true);
}

module.exports = { start, checkNow };
