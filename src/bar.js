// 막대 화면: 페이지 넘기기·값 그리기·버튼
(() => {
  const $ = (id) => document.getElementById(id);
  const DAYS = '일월화수목금토';
  const WHEEL_GAP_MS = 350;
  const view = { cfg: null, data: {} };

  // ── 페이지 ──
  function showPage() {
    const { pages, page } = view.cfg;
    document.querySelectorAll('.page').forEach((s) => s.classList.toggle('on', s.dataset.page === pages[page]));
    document.body.classList.toggle('on-timer', pages[page] === 'timer');
    const many = pages.length > 1;
    ['prev', 'next'].forEach((id) => { $(id).hidden = !many; });
    $('dots').hidden = !many;
    $('dots').innerHTML = pages.map((_, i) => `<i class="${i === page ? 'on' : ''}"></i>`).join('');
    fit();
  }

  function turn(step) {
    const n = view.cfg.pages.length;
    view.cfg.page = (view.cfg.page + step + n) % n;
    window.dorm.setPage(view.cfg.page);
    showPage();
  }

  // ── 그리기 ──
  const pctClass = (v, warn = 70, bad = 90) => (v >= bad ? 'lv3' : v >= warn ? 'lv2' : '');
  const setText = (id, text, cls = '') => { const el = $(id); el.textContent = text; el.className = cls; };

  function drawClock() {
    const d = new Date();
    $('time').textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    $('date').textContent = `${d.getMonth() + 1}/${d.getDate()}(${DAYS[d.getDay()]})`;
  }

  function drawStats(d) {
    setText('cpu', d.cpu == null ? '–' : `${d.cpu}%`, pctClass(d.cpu));
    setText('mem', d.mem == null ? '–' : `${d.mem}%`, pctClass(d.mem, 80, 92));
    $('tempBox').hidden = d.temp == null;
    if (d.temp != null) setText('temp', `${d.temp}°`, pctClass(d.temp, 75, 90));
  }

  function drawWeather(w) {
    $('wBox').hidden = !w || w.temp == null || Number.isNaN(w.temp);
    if (!$('wBox').hidden) {
      $('wIcon').textContent = w.icon;
      $('wTemp').textContent = `${w.temp}°`;
      $('wRange').textContent = `${w.lo}~${w.hi}°${w.rain ? ` ☂${w.rain}%` : ''}`;
    }
    $('pmBox').hidden = !w?.pm || w.pm.grade < 0;
    if (!$('pmBox').hidden) {
      setText('pm', w.pm.label, `lv${w.pm.grade}`);
      $('pmBox').title = `PM10 ${w.pm.pm10 ?? '–'} · PM2.5 ${w.pm.pm25 ?? '–'} ㎍/㎥`;
    }
  }

  function aiRow(r) {
    const row = document.createElement('span');
    row.className = 'item ai-row';
    row.title = r.sub || '';
    const label = document.createElement('span');
    label.textContent = r.label;
    row.append(label);
    if (r.pct != null) {
      const m = document.createElement('span');
      m.className = `meter${r.pct >= 100 ? ' full' : r.pct >= 80 ? ' hi' : ''}`;
      m.innerHTML = '<i></i>';
      m.firstChild.style.width = `${r.pct}%`;
      const b = document.createElement('b');
      b.textContent = `${Math.round(r.pct)}%`;
      row.append(m, b);
    }
    if (r.text) { const b = document.createElement('b'); b.textContent = r.text; row.append(b); }
    return row;
  }

  function drawAi(rows = []) {
    $('aiEmpty').hidden = rows.length > 0;
    $('aiList').replaceChildren(...rows.map(aiRow));
  }

  function drawMusic(m) {
    $('track').textContent = m ? m.title : (window.dorm.platform === 'darwin' ? '음악 앱이 꺼져 있음' : '재생 중인 앱을 조종');
    $('playBtn').textContent = m?.playing ? '⏸' : '⏯';
  }

  const TYPE_MARK = { text: '', key: '⌨ ', app: '▣ ', url: '🔗 ' };
  const TYPE_TIP = { text: '글자 입력', key: '단축키', app: '열기', url: '웹 주소' };

  /** 내 단추 페이지들(c0, c1…)을 설정대로 만듦 */
  function drawCustomPages() {
    $('customPages').replaceChildren(...view.cfg.custom.map((pg, p) => {
      const sec = document.createElement('section');
      sec.className = 'page';
      sec.dataset.page = `c${p}`;
      sec.append(...pg.buttons.map((b, i) => {
        const btn = document.createElement('button');
        btn.className = 'key';
        btn.textContent = `${TYPE_MARK[b.type]}${b.label || b.value}`;
        btn.title = `${TYPE_TIP[b.type]}: ${b.value}${b.enter ? ' ⏎' : ''}`;
        btn.addEventListener('click', () => press(p, i, b, btn));
        return btn;
      }));
      if (!pg.buttons.length) sec.innerHTML = '<span class="item muted">⚙에서 단추 추가</span>';
      return sec;
    }));
  }

  async function press(p, i, b, btn) {
    const r = await window.dorm.pressButton(p, i, { type: b.type, value: b.value });
    if (r?.ok !== false || r.reason === 'busy' || r.reason === 'stale') return;
    if (r.reason === 'permission') btn.title = '손쉬운 사용 권한을 켜 주세요(시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용)';
    btn.classList.add('lv3');
    setTimeout(() => btn.classList.remove('lv3'), 2000);
  }

  function drawAll() {
    const d = view.data;
    drawStats(d);
    drawWeather(d.weather);
    drawAi(d.ai);
    drawMusic(d.music);
    fit();
  }

  // 그린 크기만큼 창 크기를 맞춤
  function fit() {
    requestAnimationFrame(() => {
      const r = $('bar').getBoundingClientRect();
      window.dorm.reportSize(Math.ceil(r.width) + 1, Math.ceil(r.height) + 1);
    });
  }

  function applyConfig(cfg) {
    view.cfg = cfg;
    document.body.classList.toggle('pad', cfg.mode === 'pad');
    document.body.classList.toggle('through', cfg.clickThrough);
    $('through').textContent = `${cfg.clickThrough ? '☑' : '☐'} 뚫기`;
    drawCustomPages();
    window.ClassTimer.configure(cfg.timer);
    showPage();
  }

  // ── 이벤트 ──
  $('prev').addEventListener('click', () => turn(-1));
  $('next').addEventListener('click', () => turn(1));
  $('gear').addEventListener('click', () => window.dorm.openSettings());
  $('capture').addEventListener('click', () => window.dorm.capture());
  $('through').addEventListener('click', () => window.dorm.setThrough(!view.cfg.clickThrough));

  // 뚫기 중에도 마우스 움직임은 들어옴 → 조종 칸 위에 있을 때만 막대가 눌리게 해 달라고 알림
  let overCtrl = false;
  document.addEventListener('mousemove', (e) => {
    const now = !!e.target.closest?.('#ctrl');
    if (now !== overCtrl) { overCtrl = now; window.dorm.hoverCtrl(now); }
  });
  document.addEventListener('mouseleave', () => { if (overCtrl) { overCtrl = false; window.dorm.hoverCtrl(false); } });
  document.querySelectorAll('[data-media]').forEach((b) => b.addEventListener('click', () => window.dorm.media(b.dataset.media)));
  let lastWheel = 0;
  $('bar').addEventListener('wheel', (e) => {
    // 위아래 휠 = 페이지 넘기기, 옆으로 밀기 = 넘친 단추 보기(그대로 둠)
    if (Math.abs(e.deltaX) >= Math.abs(e.deltaY) || Math.abs(e.deltaY) < 4 || Date.now() - lastWheel < WHEEL_GAP_MS) return;
    lastWheel = Date.now();
    turn(e.deltaY > 0 ? 1 : -1);
  }, { passive: true });

  window.ClassTimer.init(fit, () => {
    const i = view.cfg?.pages.indexOf('timer');
    if (i >= 0 && i !== view.cfg.page) { view.cfg.page = i; window.dorm.setPage(i); showPage(); }
  });
  window.dorm.onConfig(applyConfig);
  window.dorm.onMaxWidth((w) => { document.documentElement.style.setProperty('--maxw', `${w}px`); fit(); });
  window.dorm.onData((d) => { view.data = d; if (view.cfg) drawAll(); });
  window.dorm.getConfig().then((cfg) => { applyConfig(cfg); drawAll(); });
  drawClock();
  setInterval(drawClock, 1000);
})();
