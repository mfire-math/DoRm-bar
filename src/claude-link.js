// Claude 사용량 연결: Claude Code 상태줄(statusLine)이 받는 rate_limits(5시간·7일 실제 %)를 파일로 받아 둔다.
// 연결 = ~/.claude/settings.json의 statusLine을 도름막대 스크립트로 바꿈(원래 상태줄은 그대로 이어서 실행, 끊으면 원래대로)
// 받은 파일은 내 컴퓨터 안(도름막대 설정 폴더)에만 있고 인터넷으로 보내지 않음
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const IS_WIN = process.platform === 'win32';
const STALE_MS = 7 * 86400000;   // 일주일 넘게 안 온 값은 안 씀

const dir = () => path.join(app.getPath('userData'), 'claude-link');
const statusFile = () => path.join(dir(), 'claude-status.json');
const prevFile = () => path.join(dir(), 'prev-statusline.json');
const prevCmdFile = () => path.join(dir(), 'prev-command.txt');
const scriptFile = () => path.join(dir(), IS_WIN ? 'statusline.ps1' : 'statusline.sh');
const settingsFile = () => path.join(os.homedir(), '.claude', 'settings.json');
// TODO(확인 필요): CLAUDE_CONFIG_DIR로 다른 폴더를 쓰는 사람은 그 폴더 settings.json을 바꿔야 함 — 지금은 기본 폴더만

const SH = `#!/bin/sh
# DoRm-bar: Claude Code 상태줄 입력을 사용량 파일로 저장하고, 원래 상태줄이 있었으면 그대로 실행
DIR="$(cd "$(dirname "$0")" && pwd)"
IN=$(cat)
printf '%s' "$IN" > "$DIR/claude-status.$$.tmp" && mv -f "$DIR/claude-status.$$.tmp" "$DIR/claude-status.json"
if [ -s "$DIR/prev-command.txt" ]; then printf '%s' "$IN" | sh -c "$(cat "$DIR/prev-command.txt")"; fi
`;

// TODO(확인 필요): 윈도우 실기 시험 안 함
const PS1 = `# DoRm-bar: Claude Code 상태줄 입력을 사용량 파일로 저장하고, 원래 상태줄이 있었으면 그대로 실행
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
$dir = $PSScriptRoot
$in = [Console]::In.ReadToEnd()
$tmp = Join-Path $dir ("claude-status." + $PID + ".tmp")
[IO.File]::WriteAllText($tmp, $in)
Move-Item -Force $tmp (Join-Path $dir 'claude-status.json')
$prev = Join-Path $dir 'prev-command.txt'
if ((Test-Path $prev) -and (Get-Item $prev).Length -gt 0) { $in | cmd /c ([IO.File]::ReadAllText($prev)) }
`;

/** 상태줄에 넣을 명령(경로는 / 로 — 윈도우 bash·cmd 어느 쪽에서 실행돼도 되게) */
function ourCommand() {
  const p = scriptFile().split(path.sep).join('/');
  return IS_WIN ? `powershell -NoProfile -ExecutionPolicy Bypass -File "${p}"` : `sh "${p}"`;
}
const isOurs = (sl) => typeof sl?.command === 'string' && sl.command.includes('claude-link/statusline.');

function readSettings() {
  const f = settingsFile();
  if (!fs.existsSync(f)) return { f, conf: {}, text: null };
  const text = fs.readFileSync(f, 'utf8');
  const conf = JSON.parse(text.replace(/^﻿/, ''));   // 주석이 있으면 여기서 실패 → 손대지 않음
  if (!conf || typeof conf !== 'object' || Array.isArray(conf)) throw new Error('settings.json 모양이 예상과 다름');
  return { f, conf, text };
}

/** 원래 권한 그대로, 임시 파일 → 바꿔치기 */
function writeSettings(f, conf) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const real = fs.existsSync(f) ? fs.realpathSync(f) : f;
  const mode = fs.existsSync(real) ? fs.statSync(real).mode & 0o777 : 0o600;
  const tmp = `${real}.dorm-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(conf, null, 2)}\n`, { flag: 'wx', mode });
    fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, real);
  } catch (e) { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } throw e; }
}

function status() {
  let connected = false, error = '';
  try { connected = isOurs(readSettings().conf.statusLine); } catch (e) { error = 'Claude 설정 파일을 읽지 못했어요(주석이 있으면 못 읽음)'; }
  const u = readUsage();
  return { connected, error, lastAt: u?.at || null };
}

function connect() {
  const { f, conf, text } = readSettings();
  if (isOurs(conf.statusLine)) return status();
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(scriptFile(), IS_WIN ? PS1 : SH, { mode: 0o755 });
  const prev = conf.statusLine;
  fs.writeFileSync(prevFile(), JSON.stringify(prev ?? null));
  fs.writeFileSync(prevCmdFile(), prev?.type === 'command' && typeof prev.command === 'string' ? prev.command : '');
  if (text !== null) {   // 처음 한 번 원본 보관
    const bak = `${f}.dorm-bak`;
    if (!fs.existsSync(bak)) fs.writeFileSync(bak, text, { mode: 0o600 });
  }
  conf.statusLine = { ...(prev && typeof prev === 'object' ? prev : {}), type: 'command', command: ourCommand() };
  writeSettings(f, conf);
  return status();
}

function disconnect() {
  const { f, conf } = readSettings();
  if (isOurs(conf.statusLine)) {
    let prev = null;
    try { prev = JSON.parse(fs.readFileSync(prevFile(), 'utf8')); } catch { /* 없음 */ }
    if (prev && typeof prev === 'object') conf.statusLine = prev; else delete conf.statusLine;
    writeSettings(f, conf);
  }
  return status();
}

/** 받아 둔 값 → {five, seven, at} — 없거나 오래됐으면 null */
function readUsage() {
  try {
    const f = statusFile();
    const at = fs.statSync(f).mtimeMs;
    if (Date.now() - at > STALE_MS) return null;
    const rl = JSON.parse(fs.readFileSync(f, 'utf8'))?.rate_limits;
    if (!rl) return null;
    const pick = (w) => (w && Number.isFinite(+w.used_percentage) ? { used: +w.used_percentage, resetsAt: Number(w.resets_at) || 0 } : null);
    const five = pick(rl.five_hour), seven = pick(rl.seven_day);
    return five || seven ? { five, seven, at } : null;
  } catch { return null; }
}

module.exports = { status, connect, disconnect, readUsage };
