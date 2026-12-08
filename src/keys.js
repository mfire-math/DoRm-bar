// 단축키 조합 "Cmd+Shift+4" ↔ 맥 키 코드 / 윈도우 가상 키
const MODS = ['Ctrl', 'Alt', 'Shift', 'Cmd'];   // 순서 고정. 윈도우에서 Cmd = 윈도우 키
const MOD_ALIASES = { ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', opt: 'Alt', shift: 'Shift', cmd: 'Cmd', command: 'Cmd', meta: 'Cmd', win: 'Cmd', super: 'Cmd' };

// 맥(미국 자판 위치) 키 코드
const MAC_CODES = {
  A: 0, S: 1, D: 2, F: 3, H: 4, G: 5, Z: 6, X: 7, C: 8, V: 9, B: 11, Q: 12, W: 13, E: 14, R: 15, Y: 16, T: 17,
  1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, '=': 24, 9: 25, 7: 26, '-': 27, 8: 28, 0: 29, ']': 30, O: 31, U: 32,
  '[': 33, I: 34, P: 35, Enter: 36, L: 37, J: 38, "'": 39, K: 40, ';': 41, '\\': 42, ',': 43, '/': 44, N: 45, M: 46,
  '.': 47, Tab: 48, Space: 49, '`': 50, Backspace: 51, Esc: 53,
  F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111,
  Home: 115, PageUp: 116, Delete: 117, End: 119, PageDown: 121, Left: 123, Right: 124, Down: 125, Up: 126,
};
const MAC_MODS = { Ctrl: 'control down', Alt: 'option down', Shift: 'shift down', Cmd: 'command down' };

// 윈도우 가상 키 [코드, 확장 키 여부]
const WIN_SPECIAL = {
  Enter: [0x0d, 0], Tab: [0x09, 0], Space: [0x20, 0], Esc: [0x1b, 0], Backspace: [0x08, 0], Delete: [0x2e, 1],
  Left: [0x25, 1], Up: [0x26, 1], Right: [0x27, 1], Down: [0x28, 1], Home: [0x24, 1], End: [0x23, 1],
  PageUp: [0x21, 1], PageDown: [0x22, 1],
  ';': [0xba, 0], '=': [0xbb, 0], ',': [0xbc, 0], '-': [0xbd, 0], '.': [0xbe, 0], '/': [0xbf, 0], '`': [0xc0, 0],
  '[': [0xdb, 0], '\\': [0xdc, 0], ']': [0xdd, 0], "'": [0xde, 0],
};
const WIN_MODS = { Ctrl: 0x11, Alt: 0x12, Shift: 0x10, Cmd: 0x5b };

function winKey(k) {
  if (WIN_SPECIAL[k]) return WIN_SPECIAL[k];
  if (/^[A-Z0-9]$/.test(k)) return [k.charCodeAt(0), 0];
  const f = k.match(/^F(\d{1,2})$/);
  if (f && +f[1] >= 1 && +f[1] <= 12) return [0x6f + +f[1], 0];
  return null;
}

/** "cmd + shift + 4" → "Shift+Cmd+4" 처럼 정리. 모르는 키면 null */
function normalizeCombo(text) {
  const parts = String(text || '').split('+').map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.length > 5) return null;
  const mods = new Set();
  let key = null;
  for (const p of parts) {
    const m = MOD_ALIASES[p.toLowerCase()];
    if (m) { mods.add(m); continue; }
    if (key) return null;   // 일반 키는 하나만
    key = p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1);
    if (key === 'Return') key = 'Enter';
    if (key === 'Escape') key = 'Esc';
  }
  if (!key || MAC_CODES[key] === undefined) return null;
  return [...MODS.filter((m) => mods.has(m)), key].join('+');
}

const split = (combo) => { const p = combo.split('+'); return { mods: p.slice(0, -1), key: p[p.length - 1] }; };

/** 맥 AppleScript 한 줄 */
function macScript(combo) {
  const { mods, key } = split(combo);
  const using = mods.length ? ` using {${mods.map((m) => MAC_MODS[m]).join(', ')}}` : '';
  return `tell application "System Events" to key code ${MAC_CODES[key]}${using}`;
}

/** 윈도우 도우미 명령: "keys 수정키들|키|확장" */
function winCommand(combo) {
  const { mods, key } = split(combo);
  const k = winKey(key);
  return k ? `keys ${mods.map((m) => WIN_MODS[m]).join(',')}|${k[0]}|${k[1]}` : null;
}

module.exports = { normalizeCombo, macScript, winCommand };
