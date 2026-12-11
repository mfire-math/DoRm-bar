// 화면(막대·설정)에서 쓸 수 있는 기능만 골라 열어 줌
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dorm', {
  getConfig: () => ipcRenderer.invoke('cfg:get'),
  setConfig: (patch) => ipcRenderer.invoke('cfg:set', patch),
  onConfig: (fn) => ipcRenderer.on('cfg', (_e, c) => fn(c)),
  onData: (fn) => ipcRenderer.on('data', (_e, d) => fn(d)),
  onMaxWidth: (fn) => ipcRenderer.on('maxw', (_e, w) => fn(w)),
  pressButton: (p, i, seen) => ipcRenderer.invoke('press', p, i, seen),
  pickApp: () => ipcRenderer.invoke('pick-app'),
  media: (cmd) => ipcRenderer.invoke('media', cmd),
  searchPlace: (q) => ipcRenderer.invoke('geo', q),
  reportSize: (w, h) => ipcRenderer.send('size', w, h),
  setPage: (i) => ipcRenderer.send('page', i),
  openSettings: () => ipcRenderer.send('settings'),
  openProviders: () => ipcRenderer.send('providers'),
  listProviders: () => ipcRenderer.invoke('providers:list'),
  capture: () => ipcRenderer.send('capture'),
  pressItem: (item, seen) => ipcRenderer.invoke('press-item', item, seen),
  displayOff: () => ipcRenderer.send('display-off'),
  aiRefresh: () => ipcRenderer.send('ai-refresh'),
  barMenu: () => ipcRenderer.send('bar-menu'),
  setThrough: (on) => ipcRenderer.send('through', on),
  hoverCtrl: (on) => ipcRenderer.send('hover-ctrl', on),
  collapse: (on) => ipcRenderer.send('collapse', on),
  onCollapsed: (fn) => ipcRenderer.on('collapsed', (_e, on) => fn(on)),
  platform: process.platform,
});
