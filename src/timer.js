// 수업 타이머(막대 화면 안에서만 돌아감) — 끝나면 막대가 빨갛게 깜빡이고 소리 세 번
window.ClassTimer = (() => {
  const $ = (id) => document.getElementById(id);
  const TICK_MS = 250;
  const RING_MS = 10000;
  const BEEP = { hz: 880, sec: 0.18, gap: 0.3, times: 3 };
  const now = () => performance.now();   // 컴퓨터 시각을 맞춰도 흔들리지 않는 시간
  const t = { end: 0, left: 0, running: false, ringing: false, sound: true, onChange: () => {} };
  let ringTimer = null;
  let lastShape = '';   // 칩 모양이 바뀔 때만 막대 크기를 다시 맞춤

  const fmt = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const remaining = () => (t.running ? t.end - now() : t.left);

  function beep() {
    if (!t.sound) return;
    try {
      const ctx = new AudioContext();
      for (let i = 0; i < BEEP.times; i++) {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        const at = ctx.currentTime + i * BEEP.gap;
        osc.frequency.value = BEEP.hz;
        gain.gain.setValueAtTime(0.25, at);
        gain.gain.exponentialRampToValueAtTime(0.001, at + BEEP.sec);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at); osc.stop(at + BEEP.sec);
      }
      setTimeout(() => ctx.close(), (BEEP.times * BEEP.gap + 1) * 1000);
    } catch { /* 소리 장치 없음 */ }
  }

  function stopRing() {
    clearTimeout(ringTimer);
    t.ringing = false;
    document.body.classList.remove('ring');
    draw();
  }

  function finish() {
    t.running = false; t.left = 0;
    t.ringing = true;
    document.body.classList.add('ring');
    beep();
    ringTimer = setTimeout(stopRing, RING_MS);
  }

  function draw() {
    const ms = remaining();
    $('timerLeft').textContent = fmt(ms);
    $('timerToggle').textContent = t.running ? '⏸' : '▶';
    const chip = $('timerChip');
    chip.hidden = !(t.running || t.ringing || t.left > 0);
    chip.textContent = t.ringing ? '⏱ 끝!' : `⏱ ${fmt(ms)}${t.running ? '' : ' ⏸'}`;
    const shape = `${chip.hidden}:${chip.textContent.length}`;
    if (shape !== lastShape) { lastShape = shape; t.onChange(); }
  }

  function tick() {
    if (t.running && remaining() <= 0) finish();
    draw();
  }

  function start(min) {
    stopRing();
    t.end = now() + min * 60000; t.running = true;
    draw();
  }
  function plusMinute() {
    stopRing();
    if (t.running) t.end += 60000; else t.left += 60000;
    draw();
  }
  function toggle() {
    if (t.running && remaining() <= 0) { finish(); draw(); return; }   // 이미 끝났으면 알림부터
    stopRing();
    if (t.running) { t.left = t.end - now(); t.running = false; } else if (t.left > 0) { t.end = now() + t.left; t.running = true; }
    draw();
  }
  function reset() { stopRing(); t.running = false; t.left = 0; draw(); }

  function setPresets(list) {
    $('presets').replaceChildren(...list.map((m) => {
      const b = document.createElement('button');
      b.className = 'key';
      b.textContent = `${m}분`;
      b.addEventListener('click', () => start(m));
      return b;
    }));
  }

  /** opts: {presets, sound}, onChange: 칩이 생기거나 사라질 때 막대 크기를 다시 맞추려고 */
  function init(onChange, goToTimer) {
    t.onChange = onChange;
    $('timerPlus').addEventListener('click', plusMinute);
    $('timerToggle').addEventListener('click', toggle);
    $('timerReset').addEventListener('click', reset);
    $('timerChip').addEventListener('click', () => { if (t.ringing) stopRing(); goToTimer(); });
    setInterval(tick, TICK_MS);
    draw();
  }

  function configure({ presets, sound }) { setPresets(presets); t.sound = sound; }

  return { init, configure };
})();
