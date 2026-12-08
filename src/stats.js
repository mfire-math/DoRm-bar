// CPU·메모리·온도
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app } = require('electron');
const helper = require('./win-helper');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
let prevCpu = null;

function cpuPercent() {
  const now = os.cpus().reduce((a, c) => {
    const t = c.times;
    a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq;
    return a;
  }, { idle: 0, total: 0 });
  const prev = prevCpu;
  prevCpu = now;
  if (!prev || now.total === prev.total) return null;
  return Math.round(100 * (1 - (now.idle - prev.idle) / (now.total - prev.total)));
}

const run = (cmd, args) => new Promise((res) => {
  execFile(cmd, args, { timeout: 5000 }, (err, out) => res(err ? '' : String(out)));
});

/** 맥은 os.freemem()이 캐시를 빼 버려서 실제보다 높게 나옴 → vm_stat으로 계산 */
async function memPercent() {
  if (!IS_MAC) return Math.round(100 * (1 - os.freemem() / os.totalmem()));
  const out = await run('/usr/bin/vm_stat', []);
  const page = +(out.match(/page size of (\d+)/)?.[1] || 16384);
  const n = (k) => +(out.match(new RegExp(`${k}:\\s+(\\d+)`))?.[1] || 0);
  const used = (n('Pages active') + n('Pages wired down') + n('Pages occupied by compressor')) * page;
  return out ? Math.round((100 * used) / os.totalmem()) : null;
}

function mactempPath() {
  const p = app.isPackaged ? path.join(process.resourcesPath, 'mactemp') : path.join(__dirname, '..', 'resources', 'mactemp');
  return fs.existsSync(p) ? p : null;
}

/** 온도(°C) — 못 읽으면 null(칸을 숨김) */
async function temperature() {
  if (IS_MAC) {
    const bin = mactempPath();
    if (!bin) return null;
    try { const t = JSON.parse(await run(bin, [])).cpu; return Number.isFinite(t) ? Math.round(t) : null; } catch { return null; }
  }
  if (IS_WIN) return helper.temperature();
  return null;
}

/** 내 폴더가 있는 디스크: {freeGb, pct(쓴 비율)} */
function disk() {
  try {
    const s = fs.statfsSync(os.homedir());
    const total = s.blocks * s.bsize, free = s.bavail * s.bsize;
    return { freeGb: Math.round(free / 1e9), pct: Math.round(100 * (1 - free / total)) };
  } catch { return null; }
}

let prevNet = null;
/** 네트워크 장치별 받은·보낸 바이트 {이름: {rx, tx}} */
async function netBytes() {
  if (IS_MAC) {
    const out = await run('/usr/sbin/netstat', ['-ibn']);
    const per = {};
    for (const line of out.split('\n')) {
      const c = line.trim().split(/\s+/);
      if (c.length < 10 || !c[2]?.startsWith('<Link#') || c[0].startsWith('lo') || per[c[0]]) continue;
      // Name Mtu Network Address Ipkts Ierrs Ibytes Opkts Oerrs Obytes — 주소 칸이 비면 한 칸 당겨짐
      const off = c.length >= 11 ? 0 : -1;
      per[c[0]] = { rx: +c[6 + off] || 0, tx: +c[9 + off] || 0 };
    }
    return out ? per : null;
  }
  if (IS_WIN) {
    const m = (await run('netstat', ['-e'])).match(/Bytes\s+(\d+)\s+(\d+)|바이트\s+(\d+)\s+(\d+)/);
    return m ? { all: { rx: +(m[1] || m[3]), tx: +(m[2] || m[4]) } } : null;
  }
  return null;
}

/** 인터넷 속도(바이트/초): 지난번 읽은 뒤로 늘어난 양 ÷ 걸린 시간 */
async function netSpeed() {
  const per = await netBytes();
  if (!per) return null;
  const now = { t: performance.now(), per };   // 컴퓨터 시각을 바꿔도 흔들리지 않는 시간
  const prev = prevNet;
  prevNet = now;
  if (!prev || now.t === prev.t) return null;
  // 장치마다 늘어난 양만 더함(VPN처럼 장치가 생기고 사라져도 다른 장치 속도가 0이 되지 않게)
  let down = 0, up = 0;
  for (const [name, v] of Object.entries(per)) {
    const p = prev.per[name];
    if (!p) continue;
    down += Math.max(0, v.rx - p.rx); up += Math.max(0, v.tx - p.tx);
  }
  const sec = (now.t - prev.t) / 1000;
  return { down: down / sec, up: up / sec };
}

/** 배터리가 달린 컴퓨터인지(한 번만 확인) — 모르면 null */
let batteryCache;
async function hasBattery() {
  if (batteryCache !== undefined) return batteryCache;
  let out = '';
  if (IS_MAC) out = await run('/usr/bin/pmset', ['-g', 'batt']);
  else if (IS_WIN) out = (await run('powershell.exe', ['-NoProfile', '-Command', '[bool](Get-CimInstance Win32_Battery)'])).trim();
  if (!out) return null;   // 못 물어봤으면 다음에 다시
  batteryCache = IS_MAC ? out.includes('InternalBattery') : out === 'True';
  return batteryCache;
}

module.exports = { cpuPercent, memPercent, temperature, disk, netSpeed, hasBattery };
