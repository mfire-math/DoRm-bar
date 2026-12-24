// 도름막대(DoRm-bar) — 화면 위에 떠 있는 작은 상태 막대
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut, nativeImage, shell, dialog, Notification, systemPreferences } = require('electron');
const config = require('./config');
const stats = require('./stats');
const actions = require('./actions');
const weather = require('./weather');
const ai = require('./ai');
const helper = require('./win-helper');
const updater = require('./updater');
const claudeLink = require('./claude-link');

const IS_MAC = process.platform === 'darwin';
const STATS_MS = 2000;
const WEATHER_MS = 30 * 60 * 1000;
const AI_MS = 60 * 1000;
const MUSIC_MS = 5000;
const ICON = (n) => path.join(__dirname, '..', 'build', n);

const state = { bar: null, settings: null, tray: null, data: {}, timers: [], overCtrl: false };

if (!app.requestSingleInstanceLock()) app.quit();
if (IS_MAC) app.dock?.hide();

// ───────── 막대 창 ─────────
function createBar() {
  const cfg = config.get();
  const win = new BrowserWindow({
    width: 600, height: 40, show: false,
    frame: false, transparent: true, resizable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true,
    focusable: false,                     // 눌러도 앞 창의 포커스를 안 뺏음(글자 입력이 앞 창으로 가게)
    // 맥: 다른 앱을 쓰다 눌러도 첫 클릭이 바로 눌리게 / 메뉴 막대 위에도 놓을 수 있게(테두리 없는 창은 이 옵션이면 맥이 자리를 안 고침)
    ...(IS_MAC ? { type: 'panel', acceptFirstMouse: true, enableLargerThanScreen: true } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },   // 숨겨도 타이머가 제때 울리게
  });
  win.setAlwaysOnTop(true, IS_MAC ? 'status' : 'floating');   // 맥: 메뉴 막대 위에 겹쳐 둬도 가려지지 않게
  if (IS_MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'bar.html'));
  blockNavigation(win);
  win.webContents.on('did-finish-load', () => { applyLook(); push(); });
  win.once('ready-to-show', () => { placeBar(win, cfg.pos); win.showInactive(); });
  win.on('system-context-menu', (e) => e.preventDefault());   // 윈도우: 손잡이 오른쪽 클릭에 시스템 메뉴 대신 화면 쪽 contextmenu로(거기서 막대 메뉴를 엶)
  win.on('moved', () => {
    if (state.collapsed) return;   // 접고 펴느라 움직인 것은 저장 안 함
    keepOnScreen(win);
    if (config.get().dock.magnet) snapToEdge(win);
    const [x, y] = win.getPosition();
    config.update({ pos: { x, y } });
  });
  state.bar = win;
}

/** 저장된 위치가 없으면 주 화면 위쪽 가운데로, 있으면 그 화면 안으로 */
function placeBar(win, pos) {
  if (pos) { win.setPosition(pos.x, pos.y); keepOnScreen(win); return; }
  const [w] = win.getSize();
  const a = screen.getPrimaryDisplay().workArea;
  win.setPosition(Math.round(a.x + (a.width - w) / 2), a.y);   // 위쪽 가장자리에 붙여서 시작
}

/** 막대를 둘 수 있는 곳: 맥은 화면 전체(메뉴 막대 위에 겹쳐 둬도 됨), 윈도우는 작업 표시줄 뺀 곳 */
function roomFor(b) {
  const d = screen.getDisplayMatching(b);
  return IS_MAC ? d.bounds : d.workArea;
}

/** 창이 걸친 화면 안으로 끌어들임(손잡이·단추가 화면 밖에 남지 않게) */
function keepOnScreen(win) {
  const b = win.getBounds();
  const a = roomFor(b);
  const x = Math.min(Math.max(b.x, a.x), a.x + Math.max(0, a.width - b.width));
  const y = Math.min(Math.max(b.y, a.y), a.y + Math.max(0, a.height - b.height));
  if (x !== b.x || y !== b.y) win.setPosition(x, y);
}

// ───────── 가장자리 붙이기 ─────────
const SNAP_PX = 24;   // 가장자리에서 이만큼 안으로 끌어 놓으면 착 붙음
const STRIP_PX = 6;   // 자동 숨기기 때 남는 줄 두께

/** 붙을 수 있는 선: 작업 영역 가장자리(메뉴 막대 아래·작업 표시줄 위)와, 맥은 화면 맨 끝(메뉴 막대 위·독 위)도 */
function edgeLines(b) {
  const d = screen.getDisplayMatching(b), rs = IS_MAC ? [d.workArea, d.bounds] : [d.workArea];
  return {
    top: rs.map((r) => r.y), bottom: rs.map((r) => r.y + r.height),
    left: rs.map((r) => r.x), right: rs.map((r) => r.x + r.width),
  };
}
/** 가까운(SNAP_PX 안) 선 중 제일 가까운 것, 없으면 null */
const nearest = (v, lines, px) => lines.reduce((best, l) => (Math.abs(v - l) <= px && (best === null || Math.abs(v - l) < Math.abs(v - best)) ? l : best), null);

/** 가장자리 가까이 놓이면 딱 붙임 */
function snapToEdge(win) {
  const b = win.getBounds();
  const e = edgeLines(b);
  let { x, y } = b, l;
  if ((l = nearest(b.y, e.top, SNAP_PX)) !== null) y = l;
  else if ((l = nearest(b.y + b.height, e.bottom, SNAP_PX)) !== null) y = l - b.height;
  if ((l = nearest(b.x, e.left, SNAP_PX)) !== null) x = l;
  else if ((l = nearest(b.x + b.width, e.right, SNAP_PX)) !== null) x = l - b.width;
  if (x !== b.x || y !== b.y) win.setPosition(x, y);
}

/** 위·아래 가장자리에 붙어 있으면 'top'·'bottom' */
function dockedEdge(b) {
  const e = edgeLines(b);
  if (nearest(b.y, e.top, 1) !== null) return 'top';
  if (nearest(b.y + b.height, e.bottom, 1) !== null) return 'bottom';
  return null;
}

/** 자동 숨기기: 접으면 붙은 가장자리에 얇은 줄만, 펴면 원래 크기로 */
function setCollapsed(on) {
  const win = state.bar;
  if (!win || on === !!state.collapsed) return;
  if (on) {
    const b = win.getBounds();
    const edge = config.get().dock.autoHide && dockedEdge(b);
    if (!edge) return;
    // 메뉴 막대·독 위(화면 맨 끝)에 붙인 막대는 안 접음: 메뉴를 누르려고 마우스를 대면 펴져서 메뉴를 가리니까
    const a = screen.getDisplayMatching(b).workArea;
    if (edge === 'top' ? b.y < a.y : b.y + b.height > a.y + a.height) return;
    state.collapsed = { edge, full: b };
    win.webContents.send('collapsed', true);
    win.setBounds({ x: b.x, y: edge === 'top' ? a.y : a.y + a.height - STRIP_PX, width: b.width, height: STRIP_PX });
  } else {
    const { edge, full } = state.collapsed;
    const a = screen.getDisplayMatching(full).workArea;   // 접힌 동안 작업 표시줄이 바뀌었어도 지금 가장자리에 맞춤
    win.setBounds({ ...full, y: edge === 'top' ? a.y : a.y + a.height - full.height });
    state.collapsed = null;
    win.webContents.send('collapsed', false);
  }
}

/** 투명도·크기·뒤쪽 클릭을 창에 반영 */
function applyLook() {
  const cfg = config.get(), win = state.bar;
  if (!win) return;
  win.setOpacity(cfg.opacity);
  win.webContents.setZoomFactor(cfg.scale);
  // 막대가 화면보다 넓어지지 않게: 화면 폭(CSS px)을 알려 주면 페이지 부분이 줄어들고 가로로 밀어 볼 수 있음
  const a = screen.getDisplayMatching(win.getBounds()).workArea;
  win.webContents.send('maxw', Math.floor(a.width / cfg.scale) - 4);
  applyMouse();
  win.webContents.send('cfg', cfg);
  updateTray();
}

/** 통과 중이어도 조종 칸(통과·설정·옮기기) 위에서는 막대가 눌리게 */
function applyMouse() {
  const through = config.get().clickThrough && !state.overCtrl;
  state.bar?.setIgnoreMouseEvents(through, { forward: true });
}

/** 창이 다른 주소로 넘어가거나 새 창을 열지 못하게 */
function blockNavigation(win) {
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// ───────── 설정 창 ─────────
function openSettings() {
  if (state.settings && !state.settings.isDestroyed()) { state.settings.show(); state.settings.focus(); return; }
  const win = new BrowserWindow({
    width: 480, height: 720, title: 'DoRm-bar 설정', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'settings.html'));
  blockNavigation(win);
  // 내 단추·AI를 바꾸고 저장 안 한 채 닫으면 물어봄(화면이 beforeunload로 닫기를 막았을 때만 옴)
  win.webContents.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['저장 안 하고 닫기', '돌아가기'], defaultId: 1, cancelId: 1,
      message: '저장하지 않은 내용이 있어요', detail: "'내 단추 저장'이나 'AI 저장'을 누르지 않은 바뀐 내용은 닫으면 사라집니다.",
    });
    if (r === 0) e.preventDefault();   // 닫기
  });
  if (IS_MAC) app.focus({ steal: true });
  state.settings = win;
}

// ───────── 트레이(메뉴 막대) ─────────
function createTray() {
  const img = nativeImage.createFromPath(ICON(IS_MAC ? 'trayTemplate.png' : 'tray.png'));
  if (IS_MAC) img.setTemplateImage(true);
  state.tray = new Tray(img);
  state.tray.setToolTip('DoRm-bar');
  updateTray();
}

function updateTray() {
  if (!state.tray) return;
  const cfg = config.get();
  state.tray.setContextMenu(Menu.buildFromTemplate([
    { label: `통과(뒤 창 클릭)  ${keyLabel(cfg.hotkey)}`, type: 'checkbox', checked: cfg.clickThrough, click: toggleClickThrough },
    { label: `막대 보이기  ${keyLabel(cfg.hideHotkey)}`, type: 'checkbox', checked: !!state.bar?.isVisible(), click: toggleBar },
    { label: '위치 처음으로', click: resetPos },
    { type: 'separator' },
    { label: '설정…', click: openSettings },
    { label: `새 버전 확인 (지금 ${app.getVersion()})`, click: () => updater.checkNow() },
    { label: '끝내기', click: () => app.quit() },
  ]));
}

function resetPos() { setCollapsed(false); config.update({ pos: null }); placeBar(state.bar, null); }

/** 막대 오른쪽 클릭 메뉴: 설정 창을 안 열고 크기·투명도·모양 등을 바로 바꿈 */
function showBarMenu() {
  const cfg = config.get();
  const set = (patch) => {
    try { config.update(patch); } catch { return; }   // 저장 못 하면 그대로
    if (!config.get().dock.autoHide) setCollapsed(false);
    applyLook();
    sendSettings();
  };
  const pick = (label, checked, patch) => ({ label, type: 'radio', checked, click: () => set(patch) });
  const pct = (v) => Math.round(v * 100);
  Menu.buildFromTemplate([
    { label: `크기 ${pct(cfg.scale)}%`, submenu: [60, 80, 100, 120, 140, 160, 200].map((p) => pick(`${p}%`, pct(cfg.scale) === p, { scale: p / 100 })) },
    { label: `투명도 ${pct(cfg.opacity)}%`, submenu: [100, 90, 80, 70, 60, 50, 40, 30].map((p) => pick(`${p}%${p === 100 ? ' (안 비침)' : ''}`, pct(cfg.opacity) === p, { opacity: p / 100 })) },
    { label: '모양', submenu: [pick('가로 막대', cfg.mode === 'bar', { mode: 'bar' }), pick('큰 판', cfg.mode === 'pad', { mode: 'pad' })] },
    { type: 'separator' },
    { label: `통과(뒤 창 클릭)  ${keyLabel(cfg.hotkey)}`, type: 'checkbox', checked: cfg.clickThrough, click: toggleClickThrough },
    { label: '자석 붙이기', type: 'checkbox', checked: cfg.dock.magnet, click: () => set({ dock: { ...cfg.dock, magnet: !cfg.dock.magnet } }) },
    { label: '자동 숨기기(위·아래에 붙였을 때)', type: 'checkbox', checked: cfg.dock.autoHide, click: () => set({ dock: { ...cfg.dock, autoHide: !cfg.dock.autoHide } }) },
    { label: `막대 숨기기  ${keyLabel(cfg.hideHotkey)}`, click: toggleBar },
    { label: '위치 처음으로', click: resetPos },
    { type: 'separator' },
    { label: '설정…', click: openSettings },
    { label: '끝내기', click: () => app.quit() },
  ]).popup({ window: state.bar });
}

function toggleClickThrough() { setClickThrough(!config.get().clickThrough); }
function setClickThrough(on) {
  config.update({ clickThrough: !!on });
  applyLook();
  sendSettings();
}

/** 막대 숨기기·다시 보이기(화면 공유·녹화할 때) */
function toggleBar() {
  if (state.bar.isVisible()) state.bar.hide(); else state.bar.showInactive();
  updateTray();
}

const keyLabel = (k) => k.replace('CommandOrControl', IS_MAC ? '⌘' : 'Ctrl');

// 전역 단축키 두 개: hotkey = 통과 켜고 끄기, hideHotkey = 막대 숨기기
const HOTKEY_ACTIONS = { hotkey: () => toggleClickThrough(), hideHotkey: () => toggleBar() };
const activeKeys = {};   // 이름 → 지금 등록된 키

/** 새 단축키 등록에 성공해야만 옛 키를 풂 → 실패하면 false(옛 키 그대로) */
function registerHotkey(name, key) {
  if (key === activeKeys[name]) return true;
  if (Object.entries(activeKeys).some(([n, k]) => n !== name && config.sameKey(k, key))) return false;   // 다른 기능과 같은 키
  let ok = false;
  try { ok = globalShortcut.register(key, HOTKEY_ACTIONS[name]); } catch { ok = false; }
  if (!ok) return false;
  if (activeKeys[name]) globalShortcut.unregister(activeKeys[name]);
  activeKeys[name] = key;
  return true;
}

// ───────── 데이터 모으기 ─────────
function push() { state.bar?.webContents.send('data', state.data); }
function sendSettings() { state.settings?.isDestroyed() === false && state.settings.webContents.send('cfg', config.get()); }

let statsBusy = false;   // 온도 읽기 등이 늦어지면 다음 차례는 건너뜀(프로그램이 겹쳐 돌지 않게)
async function tickStats() {
  if (statsBusy) return;
  statsBusy = true;
  try { await readStats(); } catch { /* 다음 차례에 다시 */ } finally { statsBusy = false; }
}
async function readStats() {
  const items = config.get().items;
  const [mem, temp, net] = await Promise.all([stats.memPercent(), stats.temperature(), items.includes('net') ? stats.netSpeed() : null]);
  Object.assign(state.data, { cpu: stats.cpuPercent(), mem, temp, net, disk: items.includes('disk') ? stats.disk() : null });
  if (items.includes('battery')) state.data.hasBattery = await stats.hasBattery();
  push();
}

async function tickWeather() {
  try { state.data.weather = await weather.fetchWeather(config.get().weather); } catch { /* 다음에 */ }
  push();
}

let aiBusy = null;   // 읽는 중이면 다시 누른 것은 그 결과를 기다림(늦게 온 옛 결과가 새 값을 덮지 않게)
function tickAi() { return (aiBusy ||= readAiNow().finally(() => { aiBusy = null; })); }
async function readAiNow() {
  if (!config.get().pages.includes('ai')) return;
  try { state.data.ai = await ai.readAll(config.get().ai, () => config.get().ai.providers); } catch { /* 다음에 */ }
  push();
}

async function tickMusic() {
  const cfg = config.get();
  if (cfg.pages[cfg.page] !== 'music') return;
  state.data.music = await actions.nowPlaying();
  push();
}

function every(ms, fn) { fn(); state.timers.push(setInterval(fn, ms)); }

// ───────── 화면에서 오는 요청 ─────────
// 요청마다 "어느 창의 본문이 보냈는지" 확인: 설정 바꾸기는 설정 창만, 입력·음악은 막대만
// loadFile과 같은 방식으로 만든 파일 주소와 비교(폴더 이름에 #·공백이 있어도 맞게)
const PAGE_URL = (name) => pathToFileURL(path.join(__dirname, name)).href;
const withoutHash = (u) => { try { const x = new URL(u); x.hash = ''; return x.href; } catch { return ''; } };
const fromWin = (e, win, page) => !!win && !win.isDestroyed() && e.sender === win.webContents
  && e.senderFrame === win.webContents.mainFrame && withoutHash(e.senderFrame.url) === PAGE_URL(page);
const fromBar = (e) => fromWin(e, state.bar, 'bar.html');
const fromSettings = (e) => fromWin(e, state.settings, 'settings.html');
const guard = (check, fn) => (e, ...a) => (check(e) ? fn(e, ...a) : undefined);

/** 설정 바꾸기(설정 창·가져오기 공통): 단축키는 등록돼야만 저장, 바뀐 것에 따라 다시 읽기 */
function applyPatch(patch) {
  const before = config.get();
  const p = { ...(patch || {}) };
  if (p.timer) p.timer = { ...before.timer, ...p.timer };   // 타이머·자리는 바뀐 칸만 옴
  if (p.dock) p.dock = { ...before.dock, ...p.dock };
  const changed = Object.keys(HOTKEY_ACTIONS).filter((n) => p[n] !== undefined && p[n] !== before[n]);
  // 바뀌는 단축키는 옛 키를 먼저 풀어 둠(두 단축키를 맞바꿔도 되게), 새 키가 안 되면 옛 키로 되돌림
  const prevKeys = {};
  changed.forEach((n) => { prevKeys[n] = activeKeys[n]; if (activeKeys[n]) globalShortcut.unregister(activeKeys[n]); delete activeKeys[n]; });
  const restore = () => {   // 바뀐 단축키 모두 옛 키로
    changed.forEach((n) => { if (activeKeys[n]) globalShortcut.unregister(activeKeys[n]); delete activeKeys[n]; });
    changed.forEach((n) => { if (prevKeys[n]) registerHotkey(n, prevKeys[n]); });
  };
  if (!changed.every((n) => registerHotkey(n, p[n]))) { restore(); changed.forEach((n) => delete p[n]); }   // 하나라도 안 되면 함께 되돌림(하나만 사라지지 않게)
  let cfg;
  try { cfg = config.update(p); } catch (err) {
    restore();   // 저장 실패 → 실제 단축키도 원래대로
    throw err;
  }
  if (cfg.launchAtLogin !== before.launchAtLogin) app.setLoginItemSettings({ openAtLogin: cfg.launchAtLogin });
  if (cfg.weather.lat !== before.weather.lat || cfg.weather.lon !== before.weather.lon) tickWeather();
  if (JSON.stringify(cfg.ai) !== JSON.stringify(before.ai)) Promise.resolve(aiBusy).then(tickAi);   // 읽던 것(옛 설정) 끝나고 새 설정으로
  if (!cfg.dock.autoHide) setCollapsed(false);
  applyLook();
  sendSettings();
  return cfg;
}

// ───────── 맥 권한 · 설정 옮기기 ─────────
const PERM_PANES = {   // 화면이 보내는 것은 이름뿐, 여는 주소는 여기 정해 둔 것만
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
};
/** 맥만: 손쉬운 사용(글자·단축키 단추) · 화면 기록(캡처) 권한이 켜졌는지 */
function permStatus() {
  if (!IS_MAC) return null;
  return {
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),   // false = 묻는 창을 띄우지 않고 확인만
    screen: systemPreferences.getMediaAccessStatus('screen') === 'granted',
  };
}

// 다른 컴퓨터로 옮길 때 빼는 것: 자리·보던 페이지(화면마다 다름), 첫 안내, 켠 제공자(.js를 실행하니 그 컴퓨터에서 직접 켬)
const NOT_EXPORTED = ['pos', 'page', 'welcomed'];
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;   // 내보낸 파일이 이보다 커질 일은 거의 없음(단추 수백 개도 1~2MB)

async function exportConfig() {
  const r = await dialog.showSaveDialog(state.settings, { title: '설정 내보내기', defaultPath: path.join(app.getPath('documents'), '도름막대-설정.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  const out = { ...config.get() };
  NOT_EXPORTED.forEach((k) => delete out[k]);
  out.ai = { ...out.ai, providers: [] };
  try { fs.writeFileSync(r.filePath, JSON.stringify({ dormBar: app.getVersion(), ...out }, null, 2)); return { ok: true }; } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 120) }; }
}

async function importConfig() {
  const r = await dialog.showOpenDialog(state.settings, { title: '설정 가져오기', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  try {
    if (fs.statSync(r.filePaths[0]).size > MAX_IMPORT_BYTES) throw new Error('파일이 너무 큽니다');
    const raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.dormBar !== 'string') throw new Error('도름막대에서 내보낸 설정 파일이 아닙니다');
    const patch = {};
    const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
    const now = config.get();
    Object.keys(now).forEach((k) => { if (k in raw && !NOT_EXPORTED.includes(k) && kind(raw[k]) === kind(now[k])) patch[k] = raw[k]; });   // 모양이 다른 칸은 건너뜀
    if (patch.ai) patch.ai = { ...patch.ai, providers: config.get().ai.providers };   // 켠 제공자는 이 컴퓨터 것 그대로
    if (!Object.keys(patch).length) throw new Error('도름막대 설정 파일이 아닙니다');
    applyPatch({ ...patch, page: 0 });
    state.bar?.webContents.send('cfg', config.get());
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 120) }; }
}

/** 처음 켰을 때 한 번만: 어디를 누르면 되는지 */
function welcome() {
  if (config.get().welcomed) return;
  try { config.update({ welcomed: true }); } catch { return; }
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: '도름막대가 켜졌어요',
    body: `막대 오른쪽 끝 ⚙ = 설정 · 오른쪽 클릭 = 크기·투명도 · ⠿ 끌기 = 옮기기. ${IS_MAC ? '위쪽 메뉴 막대' : '오른쪽 아래 트레이'}의 아이콘으로도 엽니다.`,
  });
  n.on('click', openSettings);
  state.welcome = n;   // 붙잡아 둠(놓치면 눌러도 반응 없음)
  n.show();
}

function registerIpc() {
  ipcMain.handle('cfg:get', guard((e) => fromBar(e) || fromSettings(e), () => config.get()));
  ipcMain.handle('cfg:set', guard(fromSettings, (_e, patch) => applyPatch(patch)));
  ipcMain.handle('press', guard(fromBar, (_e, p, i, seen) => {
    const b = config.get().custom[p]?.buttons[i];
    // 막대에 보이던 단추와 지금 설정의 단추가 같을 때만(설정을 막 바꾼 직후의 옛 클릭은 무시)
    if (!b || !seen || seen.type !== b.type || seen.value !== b.value) return { ok: false, reason: 'stale' };
    return actions.runButton(b);
  }));
  ipcMain.handle('press-item', guard(fromBar, (_e, item, seen) => {
    const t = config.get().itemText[item];
    if (!t || !seen || t.type !== seen.type || t.value !== seen.value || t.enter !== seen.enter) return { ok: false, reason: 'stale' };
    return actions.runButton(t);
  }));
  ipcMain.handle('pick-app', guard(fromSettings, async () => {
    const r = await dialog.showOpenDialog(state.settings, {
      title: '열 앱·파일·폴더 고르기',
      defaultPath: IS_MAC ? '/Applications' : undefined,
      properties: ['openFile', ...(IS_MAC ? ['openDirectory'] : [])],
    });
    return r.canceled ? null : r.filePaths[0];
  }));
  ipcMain.handle('media', guard(fromBar, async (_e, cmd) => { await actions.media(cmd); setTimeout(tickMusic, 500); }));
  ipcMain.handle('geo', guard(fromSettings, (_e, q) => weather.searchPlace(q).catch(() => [])));
  // Claude 사용량 연결(상태줄) — 실패하면 {error}
  const linkCall = (fn) => guard(fromSettings, () => { try { const r = fn(); tickAi(); return r; } catch (e) { return { error: String(e.message || e).slice(0, 120) }; } });
  ipcMain.handle('claude-link:status', linkCall(claudeLink.status));
  ipcMain.handle('claude-link:connect', linkCall(claudeLink.connect));
  ipcMain.handle('claude-link:disconnect', linkCall(claudeLink.disconnect));
  ipcMain.handle('providers:list', guard(fromSettings, () => ai.listProviders()));
  ipcMain.handle('perm:status', guard(fromSettings, () => permStatus()));
  ipcMain.on('perm:open', guard(fromSettings, (_e, kind) => { if (Object.hasOwn(PERM_PANES, kind)) shell.openExternal(PERM_PANES[kind]); }));
  ipcMain.handle('cfg:export', guard(fromSettings, () => exportConfig()));
  ipcMain.handle('cfg:import', guard(fromSettings, () => importConfig()));
  ipcMain.on('size', guard(fromBar, (_e, w, h) => resizeBar(w, h)));
  ipcMain.on('page', guard(fromBar, (_e, i) => { config.update({ page: i }); tickMusic(); }));
  ipcMain.on('settings', guard(fromBar, openSettings));
  ipcMain.on('providers', guard(fromSettings, () => shell.openPath(ai.ensureProvidersDir())));
  ipcMain.on('capture', guard(fromBar, actions.capture));
  ipcMain.on('display-off', guard(fromBar, actions.displayOff));
  ipcMain.on('ai-refresh', guard(fromBar, () => tickAi()));
  ipcMain.on('bar-menu', guard(fromBar, showBarMenu));
  ipcMain.on('through', guard(fromBar, (_e, on) => setClickThrough(on)));
  ipcMain.on('collapse', guard(fromBar, (_e, on) => setCollapsed(!!on)));
  ipcMain.on('hover-ctrl', guard(fromBar, (_e, on) => { state.overCtrl = !!on; applyMouse(); }));
}

/** 막대가 그린 크기(CSS px) × 확대 → 창 크기. 화면보다 크면 화면 폭에 맞춤 */
function resizeBar(w, h) {
  const win = state.bar;
  if (!win || !(w > 0 && h > 0)) return;
  if (state.collapsed) return;   // 접힌 동안은 펼 때 다시 맞춤
  const z = config.get().scale;
  const before = win.getBounds();
  const a = screen.getDisplayMatching(before).workArea;
  const edge = dockedEdge(before);
  win.setContentSize(Math.min(Math.ceil(w * z), a.width), Math.min(Math.ceil(h * z), a.height));
  if (edge === 'bottom') { const b = win.getBounds(); win.setPosition(b.x, before.y + before.height - b.height); }   // 아래에 붙었으면 아래쪽 기준으로
  keepOnScreen(win);
}

app.on('second-instance', openSettings);
app.on('window-all-closed', () => {});   // 듣고만 있으면 창이 다 닫혀도 꺼지지 않음
app.on('will-quit', () => { globalShortcut.unregisterAll(); helper.stop(); state.timers.forEach(clearInterval); });

if (process.platform === 'win32') app.setAppUserModelId('io.github.dormbar');   // 설치본 바로가기와 같아야 알림이 뜸

app.whenReady().then(() => {
  config.load();
  registerIpc();
  createBar();
  createTray();
  welcome();
  // 저장한 키를 지금 못 쓰면(다른 앱이 잠시 사용 중) 이번엔 기본 키로 대신 — 설정 파일은 그대로 둠
  if (!registerHotkey('hotkey', config.get().hotkey)) registerHotkey('hotkey', config.DEFAULT_HOTKEY);
  if (!registerHotkey('hideHotkey', config.get().hideHotkey)) registerHotkey('hideHotkey', config.DEFAULT_HIDE_HOTKEY);
  every(STATS_MS, tickStats);
  state.timers.push(...updater.start());   // 새 버전 확인(윈도우는 자동 설치)
  every(WEATHER_MS, tickWeather);
  every(AI_MS, tickAi);
  every(MUSIC_MS, tickMusic);
  if (process.env.DORM_SNAP) setTimeout(snapForTest, 6000);
});

/** 시험용: DORM_SNAP=막대.png (DORM_SNAP_SETTINGS=설정.png) 로 켜면 6초 뒤 그림과 창 크기를 남김 — 화면에 내 설정이 보이니 공유 주의 */
async function snapForTest() {
  // DORM_SNAP_JS: 찍기 전에 막대 화면에서 실행할 시험용 코드(예: 단추 누르기)
  if (process.env.DORM_SNAP_JS) { await state.bar.webContents.executeJavaScript(process.env.DORM_SNAP_JS); await new Promise((r) => setTimeout(r, 2500)); }
  const img = await state.bar.webContents.capturePage();
  require('fs').writeFileSync(process.env.DORM_SNAP, img.toPNG());
  const info = { bounds: state.bar.getBounds(), keys: Object.fromEntries(Object.entries(activeKeys).map(([n, k]) => [n, globalShortcut.isRegistered(k)])) };
  // DORM_SNAP_MOVE="x,y;x,y…": 그 자리로 옮긴 뒤(끌어 놓은 것처럼) 실제 자리를 남김 — 자석·메뉴 막대 위 시험
  if (process.env.DORM_SNAP_MOVE) {
    info.moves = [];
    for (const xy of process.env.DORM_SNAP_MOVE.split(';')) {
      const [x, y] = xy.split(',').map(Number);
      state.bar.setPosition(x, y); state.bar.emit('moved');
      await new Promise((r) => setTimeout(r, 300));
      info.moves.push({ to: [x, y], got: state.bar.getBounds(), edge: dockedEdge(state.bar.getBounds()) });
    }
  }
  if (process.env.DORM_SNAP_MENU) { showBarMenu(); await new Promise((r) => setTimeout(r, 4000)); }
  if (process.env.DORM_SNAP_HIDE) { toggleBar(); info.hidden = !state.bar.isVisible(); toggleBar(); info.shownAgain = state.bar.isVisible(); }
  require('fs').writeFileSync(`${process.env.DORM_SNAP}.json`, JSON.stringify(info));   // 창 크기·단축키 등록 여부(설정 내용은 안 남김)
  if (!process.env.DORM_SNAP_SETTINGS) return;
  openSettings();
  await new Promise((r) => setTimeout(r, 2500));
  // DORM_SNAP_SETTINGS_JS: 설정 창에서 실행할 시험 코드(실제로 저장되니 설정 파일을 미리 복사해 둘 것) — 결과는 json의 settingsJs
  if (process.env.DORM_SNAP_SETTINGS_JS) {
    let r = null;
    try { r = await state.settings.webContents.executeJavaScript(process.env.DORM_SNAP_SETTINGS_JS); } catch (err) { r = { error: String(err) }; }
    await new Promise((res) => setTimeout(res, 1500));
    const p = `${process.env.DORM_SNAP}.json`, j = JSON.parse(require('fs').readFileSync(p, 'utf8'));
    j.settingsJs = r ?? null; j.after = { items: config.get().items, pages: config.get().pages, custom: config.get().custom.map((c) => c.buttons.map((b) => b.label)) };
    require('fs').writeFileSync(p, JSON.stringify(j));
  }
  if (process.env.DORM_SNAP_SCROLL) await state.settings.webContents.executeJavaScript(`window.scrollTo(0, ${Number(process.env.DORM_SNAP_SCROLL)})`);
  await new Promise((r) => setTimeout(r, 300));
  require('fs').writeFileSync(process.env.DORM_SNAP_SETTINGS, (await state.settings.webContents.capturePage()).toPNG());
}
