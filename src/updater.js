// 새 버전 확인(GitHub 릴리스, 미리 보기 포함)
// 윈도우: 저절로 내려받고, 다 받으면 알림 → 누르면 바로 설치(안 누르면 끌 때 설치)
// 맥: 애플 개발자 서명이 없어 자동 설치가 안 됨 → 새 버전이 있으면 알림, 누르면 내려받기 페이지
const { app, Notification, shell } = require('electron');

const REPO = 'mfire-math/DoRm-bar';
const CHECK_MS = 6 * 3600 * 1000;
const FIRST_DELAY_MS = 30 * 1000;
let told = '';   // 이번에 켠 동안 알린 버전(같은 버전은 한 번만)
let shown = null;   // 알림을 붙잡아 둠(놓치면 메모리 정리 때 사라져 눌러도 반응 없음)

function notify(body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: 'DoRm-bar 새 버전', body });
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

async function checkMac() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return;
    // 목록 순서와 상관없이 가장 높은 버전
    const rel = (await res.json()).filter((r) => !r.draft).reduce((best, r) => (!best || newer(r.tag_name, best.tag_name) ? r : best), null);
    if (!rel || !newer(rel.tag_name, app.getVersion()) || told === rel.tag_name) return;
    told = rel.tag_name;
    notify(`${rel.tag_name.replace(/^v/, '')}이(가) 나왔어요. 누르면 내려받기 페이지가 열립니다.`, () => shell.openExternal(rel.html_url));
  } catch { /* 인터넷 없음 등 — 다음에 */ }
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
  return () => autoUpdater.checkForUpdates().then((r) => r?.downloadPromise?.catch(() => {})).catch(() => {});
}

function start() {
  if (!app.isPackaged) return [];   // 개발 중엔 안 함
  const check = process.platform === 'win32' ? startWin() : process.platform === 'darwin' ? checkMac : null;
  if (!check) return [];
  const first = setTimeout(check, FIRST_DELAY_MS);
  return [first, setInterval(check, CHECK_MS)];
}

module.exports = { start };
