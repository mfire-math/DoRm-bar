// 수업 타이머(막대 화면 안에서만 돌아감) — 끝나면 막대가 빨갛게 깜빡이고 소리 세 번
window.ClassTimer = (() => {
  const $ = (id) => document.getElementById(id);
  const TICK_MS = 250;
  const RING_MS = 10000;
  const BEEP = { hz: 880, sec: 0.18, gap: 0.3, times: 3 };
  // 흐른 시간 = 두 시계 중 더 많이 간 쪽: 컴퓨터 시각을 뒤로 맞춰도(흐른 시간 쪽), 맥이 잠들었다 깨도(시각 쪽) 맞게
  const clocks = () => ({ perf: performance.now(), wall: Date.now() });
  const elapsed = (from) => Math.max(performance.now() - from.perf, Date.now() - from.wall);
  const t = { from: null, dur: 0, left: 0, running: false, ringing: false, sound: true, mode: null, done: '', focus: 25, rest: 5, onChange: () => {} };
  let ringTimer = null;
  let lastShape = '';   // 칩 모양이 바뀔 때만 막대 크기를 다시 맞춤

  const fmt = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const remaining = () => (t.running ? t.dur - elapsed(t.from) : t.left);
  function run(ms) { t.from = clocks(); t.dur = ms; t.running = true; }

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
    if (document.body.classList.contains('ring')) window.dispatchEvent(new Event('dorm-ring-end'));
    document.body.classList.remove('ring');
    draw();
  }

  const MARK = { focus: '🍅', rest: '☕' };   // 뽀모도로 단계 표시(보통 타이머는 ⏱)
  const mark = () => MARK[t.mode] || '⏱';

  function finish() {
    t.running = false; t.left = 0;
    t.ringing = true;
    t.done = t.mode === 'focus' ? '☕ 쉬는 시간!' : `${mark()} 끝!`;
    document.body.classList.add('ring');
    window.dispatchEvent(new Event('dorm-ring'));
    beep();
    clearTimeout(ringTimer);
    ringTimer = setTimeout(stopRing, RING_MS);
    // 뽀모도로: 집중이 끝나면 쉬는 시간이 저절로 이어짐(쉬는 시간이 끝나면 멈춤)
    if (t.mode === 'focus') { t.mode = 'rest'; run(t.rest * 60000); } else t.mode = null;
  }

  function draw() {
    const ms = remaining();
    $('timerLeft').textContent = fmt(ms);
    $('timerToggle').textContent = t.running ? '⏸' : '▶';
    const chip = $('timerChip');
    chip.hidden = !(t.running || t.ringing || t.left > 0);
    chip.textContent = t.ringing ? t.done : `${mark()} ${fmt(ms)}${t.running ? '' : ' ⏸'}`;
    $('pomodoro').classList.toggle('on', !!t.mode);
    const shape = `${chip.hidden}:${chip.textContent.length}`;
    if (shape !== lastShape) { lastShape = shape; t.onChange(); }
  }

  function tick() {
    if (t.running && remaining() <= 0) finish();
    draw();
  }

  function start(min, mode = null) {
    stopRing();
    t.mode = mode;
    run(min * 60000);
    draw();
  }
  const MAX_MS = 180 * 60000;   // 휠·단추로 맞출 수 있는 최대(3시간)
  /** step분 더하거나 빼기(0 밑으로는 안 내려감) */
  function addMinutes(step) {
    stopRing();
    if (t.running) {
      const left = remaining();
      const next = Math.min(MAX_MS, Math.max(0, left + step * 60000));
      t.dur += next - left;
    } else t.left = Math.min(MAX_MS, Math.max(0, t.left + step * 60000));
    draw();
  }
  function toggle() {
    const left = remaining();   // 한 번만 읽어 판정과 저장에 같이 씀
    if (t.running && left <= 0) { finish(); draw(); return; }   // 이미 끝났으면 알림부터
    stopRing();
    if (t.running) { t.left = left; t.running = false; } else if (t.left > 0) run(t.left);
    draw();
  }
  function reset() { stopRing(); t.running = false; t.left = 0; t.mode = null; draw(); }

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
    $('timerPlus').addEventListener('click', () => addMinutes(1));
    $('timerMinus').addEventListener('click', () => addMinutes(-1));
    // 남은 시간 위에서 휠: 위로 = +1분, 아래로 = −1분(페이지는 안 넘김)
    let lastWheel = 0;
    $('timerBig').addEventListener('wheel', (e) => {
      e.stopPropagation();
      if (Math.abs(e.deltaY) < 4 || Date.now() - lastWheel < 120) return;
      lastWheel = Date.now();
      addMinutes(e.deltaY < 0 ? 1 : -1);
    }, { passive: true });
    $('timerToggle').addEventListener('click', toggle);
    $('timerReset').addEventListener('click', reset);
    $('pomodoro').addEventListener('click', () => start(t.focus, 'focus'));
    $('timerChip').addEventListener('click', () => { if (t.ringing) stopRing(); goToTimer(); });
    setInterval(tick, TICK_MS);
    draw();
  }

  function configure({ presets, sound, focus, rest }) { setPresets(presets); Object.assign(t, { sound, focus, rest }); $('pomodoro').title = `뽀모도로: ${focus}분 집중 → ${rest}분 쉼`; }

  return { init, configure };
})();
