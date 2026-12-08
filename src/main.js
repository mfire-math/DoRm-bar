// 도름막대(DoRm-bar) — 화면 위에 떠 있는 작은 상태 막대
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut, nativeImage, shell, dialog } = require('electron');
const config = require('./config');
const stats = require('./stats');
const actions = require('./actions');
const weather = require('./weather');
const ai = require('./ai');
const helper = require('./win-helper');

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
    ...(IS_MAC ? { type: 'panel' } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },   // 숨겨도 타이머가 제때 울리게
  });
  win.setAlwaysOnTop(true, 'floating');
  if (IS_MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'bar.html'));
  blockNavigation(win);
  win.webContents.on('did-finish-load', () => { applyLook(); push(); });
  win.once('ready-to-show', () => { placeBar(win, cfg.pos); win.showInactive(); });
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

/** 창이 걸친 화면의 작업 영역 안으로 끌어들임(손잡이·단추가 화면 밖에 남지 않게) */
function keepOnScreen(win) {
  const b = win.getBounds();
  const a = screen.getDisplayMatching(b).workArea;
  const x = Math.min(Math.max(b.x, a.x), a.x + Math.max(0, a.width - b.width));
  const y = Math.min(Math.max(b.y, a.y), a.y + Math.max(0, a.height - b.height));
  if (x !== b.x || y !== b.y) win.setPosition(x, y);
}

// ───────── 가장자리 붙이기 ─────────
const SNAP_PX = 24;   // 가장자리에서 이만큼 안으로 끌어 놓으면 착 붙음
const STRIP_PX = 6;   // 자동 숨기기 때 남는 줄 두께

/** 작업 영역(메뉴 막대·작업 표시줄 뺀 곳) 가장자리 가까이 놓이면 딱 붙임 */
function snapToEdge(win) {
  const b = win.getBounds();
  const a = screen.getDisplayMatching(b).workArea;
  const near = (v, edge) => Math.abs(v - edge) <= SNAP_PX;
  let { x, y } = b;
  if (near(b.y, a.y)) y = a.y;
  else if (near(b.y + b.height, a.y + a.height)) y = a.y + a.height - b.height;
  if (near(b.x, a.x)) x = a.x;
  else if (near(b.x + b.width, a.x + a.width)) x = a.x + a.width - b.width;
  if (x !== b.x || y !== b.y) win.setPosition(x, y);
}

/** 위·아래 가장자리에 붙어 있으면 'top'·'bottom' */
function dockedEdge(b) {
  const a = screen.getDisplayMatching(b).workArea;
  if (Math.abs(b.y - a.y) <= 1) return 'top';
  if (Math.abs(b.y + b.height - (a.y + a.height)) <= 1) return 'bottom';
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
    const a = screen.getDisplayMatching(b).workArea;
    state.collapsed = { edge, full: b };
    win.webContents.send('collapsed', true);
    win.setBounds({ x: b.x, y: edge === 'top' ? a.y : a.y + a.height - STRIP_PX, width: b.width, height: STRIP_PX });
  } else {
    const { edge, full } = state.collapsed;
    const a = screen.getDisplayMatching(full).workArea;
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
    { label: '위치 처음으로', click: () => { setCollapsed(false); config.update({ pos: null }); placeBar(state.bar, null); } },
    { type: 'separator' },
    { label: '설정…', click: openSettings },
    { label: '끝내기', click: () => app.quit() },
  ]));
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

async function tickStats() {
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

async function tickAi() {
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

function registerIpc() {
  ipcMain.handle('cfg:get', guard((e) => fromBar(e) || fromSettings(e), () => config.get()));
  ipcMain.handle('cfg:set', guard(fromSettings, (_e, patch) => {
    const before = config.get();
    const p = { ...(patch || {}) };
    if (p.timer) p.timer = { ...before.timer, ...p.timer };   // 타이머·자리는 바뀐 칸만 옴
    if (p.dock) p.dock = { ...before.dock, ...p.dock };
    const changed = Object.keys(HOTKEY_ACTIONS).filter((n) => p[n] !== undefined && p[n] !== before[n]);
    changed.forEach((n) => { if (!registerHotkey(n, p[n])) delete p[n]; });   // 등록돼야만 저장
    let cfg;
    try { cfg = config.update(p); } catch (err) {
      changed.forEach((n) => { if (p[n]) registerHotkey(n, before[n]); });   // 저장 실패 → 실제 단축키도 원래대로
      throw err;
    }
    if (cfg.launchAtLogin !== before.launchAtLogin) app.setLoginItemSettings({ openAtLogin: cfg.launchAtLogin });
    if (cfg.weather.lat !== before.weather.lat || cfg.weather.lon !== before.weather.lon) tickWeather();
    if (JSON.stringify(cfg.ai) !== JSON.stringify(before.ai)) tickAi();
    if (!cfg.dock.autoHide) setCollapsed(false);
    applyLook();
    sendSettings();
    return cfg;
  }));
  ipcMain.handle('press', guard(fromBar, (_e, p, i, seen) => {
    const b = config.get().custom[p]?.buttons[i];
    // 막대에 보이던 단추와 지금 설정의 단추가 같을 때만(설정을 막 바꾼 직후의 옛 클릭은 무시)
    if (!b || !seen || seen.type !== b.type || seen.value !== b.value) return { ok: false, reason: 'stale' };
    return actions.runButton(b);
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
  ipcMain.handle('providers:list', guard(fromSettings, () => ai.listProviders()));
  ipcMain.on('size', guard(fromBar, (_e, w, h) => resizeBar(w, h)));
  ipcMain.on('page', guard(fromBar, (_e, i) => { config.update({ page: i }); tickMusic(); }));
  ipcMain.on('settings', guard(fromBar, openSettings));
  ipcMain.on('providers', guard(fromSettings, () => shell.openPath(ai.ensureProvidersDir())));
  ipcMain.on('capture', guard(fromBar, actions.capture));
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
  if (edge === 'bottom') { const b = win.getBounds(); win.setPosition(b.x, a.y + a.height - b.height); }   // 아래에 붙었으면 아래쪽 기준으로
  keepOnScreen(win);
}

app.on('second-instance', openSettings);
app.on('window-all-closed', () => {});   // 듣고만 있으면 창이 다 닫혀도 꺼지지 않음
app.on('will-quit', () => { globalShortcut.unregisterAll(); helper.stop(); state.timers.forEach(clearInterval); });

app.whenReady().then(() => {
  config.load();
  registerIpc();
  createBar();
  createTray();
  // 저장한 키를 지금 못 쓰면(다른 앱이 잠시 사용 중) 이번엔 기본 키로 대신 — 설정 파일은 그대로 둠
  if (!registerHotkey('hotkey', config.get().hotkey)) registerHotkey('hotkey', config.DEFAULT_HOTKEY);
  if (!registerHotkey('hideHotkey', config.get().hideHotkey)) registerHotkey('hideHotkey', config.DEFAULT_HIDE_HOTKEY);
  every(STATS_MS, tickStats);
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
  if (process.env.DORM_SNAP_HIDE) { toggleBar(); info.hidden = !state.bar.isVisible(); toggleBar(); info.shownAgain = state.bar.isVisible(); }
  require('fs').writeFileSync(`${process.env.DORM_SNAP}.json`, JSON.stringify(info));   // 창 크기·단축키 등록 여부(설정 내용은 안 남김)
  if (!process.env.DORM_SNAP_SETTINGS) return;
  openSettings();
  await new Promise((r) => setTimeout(r, 2500));
  if (process.env.DORM_SNAP_SCROLL) await state.settings.webContents.executeJavaScript(`window.scrollTo(0, ${Number(process.env.DORM_SNAP_SCROLL)})`);
  await new Promise((r) => setTimeout(r, 300));
  require('fs').writeFileSync(process.env.DORM_SNAP_SETTINGS, (await state.settings.webContents.capturePage()).toPNG());
}
