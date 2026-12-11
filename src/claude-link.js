// Claude 사용량 연결: Claude Code 상태줄(statusLine)이 받는 rate_limits(5시간·7일 실제 %)를 파일로 받아 둔다.
// 연결 = ~/.claude/settings.json에 statusLine을 도름막대 스크립트로 넣음. 이미 상태줄을 쓰는 사람은 건드리지 않음(안내만)
// 받은 파일(사용률·초기화 시각만)은 내 컴퓨터 안(도름막대 설정 폴더)에만 있고 인터넷으로 보내지 않음
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const IS_WIN = process.platform === 'win32';
const STALE_MS = 7 * 86400000;   // 일주일 넘게 안 온 값은 안 씀
const WRITE_TRIES = 3;

const dir = () => path.join(app.getPath('userData'), 'claude-link');
const statusFile = () => path.join(dir(), 'claude-status.json');
const scriptFile = () => path.join(dir(), IS_WIN ? 'statusline.ps1' : 'statusline.sh');
const settingsFile = () => path.join(os.homedir(), '.claude', 'settings.json');
// TODO(확인 필요): CLAUDE_CONFIG_DIR로 다른 폴더를 쓰는 사람은 그 폴더 settings.json을 바꿔야 함 — 지금은 기본 폴더만

// 입력 JSON에서 "rate_limits":{…}만 골라 저장(세션 이름·대화 경로 등은 남기지 않음). 상태줄에는 아무것도 안 찍음
const SH = `#!/bin/sh
# DoRm-bar: Claude Code 상태줄 입력에서 사용량(rate_limits)만 골라 저장
DIR="$(cd "$(dirname "$0")" && pwd)"
RL=$(tr -d '\\n' | grep -oE '"rate_limits"[[:space:]]*:[[:space:]]*\\{([^{}]|\\{[^{}]*\\})*\\}' | head -n 1)
[ -n "$RL" ] && printf '{%s}' "$RL" > "$DIR/claude-status.$$.tmp" && mv -f "$DIR/claude-status.$$.tmp" "$DIR/claude-status.json"
exit 0
`;

// TODO(확인 필요): 윈도우 실기 시험 안 함
const PS1 = `# DoRm-bar: Claude Code 상태줄 입력에서 사용량(rate_limits)만 골라 저장
[Console]::InputEncoding = [Text.Encoding]::UTF8
try {
  $d = [Console]::In.ReadToEnd() | ConvertFrom-Json
  if ($d.rate_limits) {
    $tmp = Join-Path $PSScriptRoot ("claude-status." + $PID + ".tmp")
    [IO.File]::WriteAllText($tmp, (@{ rate_limits = $d.rate_limits } | ConvertTo-Json -Depth 5 -Compress))
    Move-Item -Force $tmp (Join-Path $PSScriptRoot 'claude-status.json')
  }
} catch { }
`;

/** 상태줄에 넣을 명령. 맥은 작은따옴표로(경로 속 $·\` 등이 명령으로 해석되지 않게) */
function ourCommand() {
  if (IS_WIN) return `powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptFile().split(path.sep).join('/')}"`;
  return `sh '${scriptFile().replace(/'/g, "'\\''")}'`;
}
const isOurs = (sl) => !!sl && typeof sl === 'object' && sl.command === ourCommand();

function readSettings() {
  const f = settingsFile();
  if (!fs.existsSync(f)) return { f, conf: {}, text: null, mtime: null };
  const real = fs.realpathSync(f);
  const mtime = fs.statSync(real).mtimeMs;
  const text = fs.readFileSync(real, 'utf8');
  const conf = JSON.parse(text.replace(/^﻿/, ''));   // 주석이 있으면 여기서 실패 → 손대지 않음
  if (!conf || typeof conf !== 'object' || Array.isArray(conf)) throw new Error('settings.json 모양이 예상과 다름');
  return { f, conf, text, mtime };
}

/** 설정 파일을 읽어 change(conf)로 고쳐 저장. 그새 Claude가 파일을 바꿨으면 새로 읽어 다시(다른 설정을 덮지 않게) */
function modifySettings(change) {
  for (let i = 0; i < WRITE_TRIES; i++) {
    const { f, conf, text, mtime } = readSettings();
    if (change(conf, text) === false) return;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const real = fs.existsSync(f) ? fs.realpathSync(f) : f;
    const mode = mtime !== null ? fs.statSync(real).mode & 0o777 : 0o600;
    const out = `${JSON.stringify(conf, null, 2)}\n`;
    const tmp = `${real}.dorm-${process.pid}-${Date.now()}`;
    if (mtime === null) {   // 새로 만들 때: 임시 파일에 다 쓴 뒤 대상이 없을 때만 설치(그새 생겼으면 다시, 반쯤 쓴 파일이 남지 않게)
      try {
        fs.writeFileSync(tmp, out, { flag: 'wx', mode });
        fs.linkSync(tmp, real);
        fs.unlinkSync(tmp);
        return;
      } catch (e) {
        try { fs.unlinkSync(tmp); } catch { /* 없음 */ }
        if (e.code === 'EEXIST') continue;
        throw e;
      }
    }
    try {
      fs.writeFileSync(tmp, out, { flag: 'wx', mode });
      fs.chmodSync(tmp, mode);
      if (fs.statSync(real).mtimeMs !== mtime) { fs.unlinkSync(tmp); continue; }
      fs.renameSync(tmp, real);
      return;
    } catch (e) { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } throw e; }
  }
  throw new Error('Claude 설정 파일이 계속 바뀌고 있어요. 잠시 뒤 다시 눌러 주세요');
}

function status() {
  let connected = false, other = false, error = '';
  try {
    const sl = readSettings().conf.statusLine;
    connected = isOurs(sl);
    other = !!sl && !connected;
  } catch { error = 'Claude 설정 파일을 읽지 못했어요(주석이 있으면 못 읽음)'; }
  if (!error && other) error = '이미 다른 상태줄을 쓰고 있어 연결하지 않았어요(그 상태줄을 지우면 연결할 수 있음)';
  return { connected, error, lastAt: connected ? readUsage()?.at || null : null };
}

function connect() {
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(scriptFile(), IS_WIN ? PS1 : SH, { mode: 0o755 });
  modifySettings((conf, text) => {
    if (conf.statusLine) return false;   // 이미 연결됐거나 다른 상태줄 — 건드리지 않음
    if (text !== null) {   // 처음 한 번 원본 보관
      const bak = `${settingsFile()}.dorm-bak`;
      if (!fs.existsSync(bak)) fs.writeFileSync(bak, text, { mode: 0o600 });
    }
    conf.statusLine = { type: 'command', command: ourCommand() };
    return true;
  });
  return status();
}

function disconnect() {
  modifySettings((conf) => {
    if (!isOurs(conf.statusLine)) return false;   // 우리가 넣은 그대로일 때만 뺌
    delete conf.statusLine;
    return true;
  });
  try { fs.unlinkSync(statusFile()); } catch { /* 없음 */ }   // 끊으면 받아 둔 값도 지움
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
