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

module.exports = { cpuPercent, memPercent, temperature };
