// 새 버전 확인(GitHub 릴리스, 미리 보기 포함)
// 윈도우: 저절로 내려받고, 다 받으면 알림 → 누르면 바로 설치(안 누르면 끌 때 설치)
// 맥: 애플 개발자 서명이 없어 자동 설치가 안 됨 → 새 버전이 있으면 알림, 누르면 내려받기 페이지
const { app, Notification, shell } = require('electron');

const REPO = 'mfire-math/DoRm-bar';
const CHECK_MS = 6 * 3600 * 1000;
const FIRST_DELAY_MS = 30 * 1000;
let told = '';   // 이번에 켠 동안 알린 버전(같은 버전은 한 번만)

function notify(body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: 'DoRm-bar 새 버전', body });
  if (onClick) n.on('click', onClick);
  n.show();
}

/** "0.3.10" > "0.3.9" 처럼 숫자로 비교 */
function newer(a, b) {
  const x = String(a).replace(/^v/, '').split(/[.-]/).map(Number), y = String(b).split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

async function checkMac() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=5`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return;
    const rel = (await res.json()).find((r) => !r.draft);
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
  return () => autoUpdater.checkForUpdates().catch(() => {});
}

function start() {
  if (!app.isPackaged) return [];   // 개발 중엔 안 함
  const check = process.platform === 'win32' ? startWin() : process.platform === 'darwin' ? checkMac : null;
  if (!check) return [];
  const first = setTimeout(check, FIRST_DELAY_MS);
  return [first, setInterval(check, CHECK_MS)];
}

module.exports = { start };
