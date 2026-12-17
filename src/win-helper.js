// 윈도우: 키 누르기를 맡는 PowerShell 하나를 켜 두고 한 줄씩 명령을 보냄(매번 켜면 느림)
// 명령마다 "OK"를 돌려받아 끝난 걸 확인함. 온도는 느릴 수 있어 따로 한 번씩 실행.
const { spawn, execFile } = require('child_process');

const KEY_SCRIPT = `
$sig = '[DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint c, uint t);'
Add-Type -MemberDefinition $sig -Name K -Namespace DormBar
# 자판 위치 번호(스캔 코드)도 함께 보냄 - 번호로 키를 알아보는 프로그램(에어키, 원격 접속 등)에서도 단축키가 먹게
function Scan($vk) { [byte]([DormBar.K]::MapVirtualKey($vk, 0) -band 0xFF) }
function Down($vk, $ext) { [DormBar.K]::keybd_event($vk, (Scan $vk), $ext, [UIntPtr]::Zero) }
function Up($vk, $ext) { [DormBar.K]::keybd_event($vk, (Scan $vk), $ext + 2, [UIntPtr]::Zero) }
function Tap($vk, $ext) { Down $vk $ext; Up $vk $ext }
[Console]::Out.WriteLine('READY')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  switch ($line) {
    'paste' { Down 0x11 0; Tap 0x56 0; Up 0x11 0 }
    'enter' { Tap 0x0D 0 }
    'play'  { Tap 0xB3 1 }
    'next'  { Tap 0xB0 1 }
    'prev'  { Tap 0xB1 1 }
    default {
      # keys 수정키들|키|확장  예) keys 17,16|52|0  = Ctrl+Shift+4
      if ($line -match '^keys ([0-9,]*)\|([0-9]+)\|([01])$') {
        $mods = @($Matches[1] -split ',' | Where-Object { $_ -ne '' } | ForEach-Object { [byte]$_ })
        foreach ($m in $mods) { Down $m ([int]($m -eq 0x5B)) }
        Tap ([byte]$Matches[2]) ([int]$Matches[3])
        [array]::Reverse($mods); foreach ($m in $mods) { Up $m ([int]($m -eq 0x5B)) }
      }
    }
  }
  [Console]::Out.WriteLine('OK')
}
`;
const TEMP_SCRIPT = `$z = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Select-Object -First 1; [math]::Round($z.CurrentTemperature / 10 - 273.15)`;
const KEY_TIMEOUT_MS = 5000;
const TEMP_TIMEOUT_MS = 8000;
const TEMP_RETRY_MS = 10 * 60 * 1000;   // 못 읽으면 10분 뒤에 다시

const encode = (s) => Buffer.from(s, 'utf16le').toString('base64');
const PS_ARGS = ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-EncodedCommand'];

let ps = null;

/** 도우미 하나 켜기. 대기 목록은 프로세스마다 따로 둬서, 옛 도우미가 꺼질 때 새 요청까지 실패시키지 않게 함 */
function proc() {
  if (ps && ps.exitCode === null && !ps.killed) return ps;
  const p = spawn('powershell.exe', [...PS_ARGS, encode(KEY_SCRIPT)], { windowsHide: true });
  p.waiters = [];   // 보낸 명령 순서대로 OK를 기다림
  const failAll = () => p.waiters.splice(0).forEach((w) => w(false));
  let buf = '';
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line === 'OK') p.waiters.shift()?.(true);
    }
  });
  p.on('exit', failAll);
  p.on('error', failAll);
  p.stdin.on('error', failAll);   // PowerShell이 없거나 꺼졌을 때 쓰기 오류로 앱이 죽지 않게
  ps = p;
  return p;
}

/** 키 명령 하나를 보내고 끝날 때까지 기다림 → true/false */
function send(cmd) {
  return new Promise((res) => {
    let done = false;
    const finish = (ok) => { if (!done) { done = true; clearTimeout(t); res(ok); } };
    let p;
    const t = setTimeout(() => {
      // 멎었으면 껐다가 다음에 새로 켬
      try { p?.kill(); } catch { /* 이미 꺼짐 */ }
      finish(false);
    }, KEY_TIMEOUT_MS);
    try {
      p = proc();
      p.waiters.push(finish);
      p.stdin.write(`${cmd}\n`);
    } catch { finish(false); }
  });
}

let tempBusy = null;
let tempFailedAt = 0;
/** 온도(°C) 또는 null — 한 번에 하나만, 실패하면 한동안 묻지 않음(관리자 권한이 없으면 계속 실패) */
function temperature() {
  if (tempBusy) return tempBusy;
  if (Date.now() - tempFailedAt < TEMP_RETRY_MS) return Promise.resolve(null);
  tempBusy = new Promise((res) => {
    execFile('powershell.exe', [...PS_ARGS, encode(TEMP_SCRIPT)], { windowsHide: true, timeout: TEMP_TIMEOUT_MS }, (err, out) => {
      const v = Number(String(out).trim());
      const ok = !err && Number.isFinite(v) && v > 0 && v < 150;
      if (!ok) tempFailedAt = Date.now();
      res(ok ? v : null);
    });
  }).finally(() => { tempBusy = null; });
  return tempBusy;
}

function stop() { try { ps?.kill(); } catch { /* 이미 꺼짐 */ } }

module.exports = { send, temperature, stop };
