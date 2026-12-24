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
  /** 칸 풍선 도움말 = 값 설명 + 누르면 할 일 */
  const itemTip = (el) => { el.title = [el.dataset.info, el.dataset.cmd].filter(Boolean).join('\n'); };
  const pctClass = (v, warn = 70, bad = 90) => (v >= bad ? 'lv3' : v >= warn ? 'lv2' : '');
  const setText = (id, text, cls = '') => { const el = $(id); el.textContent = text; el.className = cls; };

  function drawClock() {
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const sec = document.createElement('span');   // 초는 조금 작게
    sec.className = 'sec';
    sec.textContent = `:${p2(d.getSeconds())}`;
    $('time').replaceChildren(`${p2(d.getHours())}:${p2(d.getMinutes())}`, sec);
    $('date').textContent = `${d.getMonth() + 1}.${d.getDate()} ${DAYS[d.getDay()]}`;
  }

  function drawStats(d) {
    setText('cpu', d.cpu == null ? '–' : `${d.cpu}%`, pctClass(d.cpu));
    setText('mem', d.mem == null ? '–' : `${d.mem}%`, pctClass(d.mem, 80, 92));
    $('tempBox').hidden = d.temp == null;
    if (d.temp != null) setText('temp', `${d.temp}°`, pctClass(d.temp, 75, 90));
  }

  // ── 고른 칸들 ──
  const fmtRate = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)}M` : b >= 1e3 ? `${Math.round(b / 1e3)}K` : `${Math.round(b)}B`);

  function drawExtras(d) {
    $('diskBox').hidden = !d.disk;
    if (d.disk) { setText('disk', `${d.disk.pct}%`, pctClass(d.disk.pct, 85, 95)); $('diskFree').textContent = `${d.disk.freeGb}GB 남음`; }
    $('netBox').hidden = !d.net;
    if (d.net) { $('netDown').textContent = fmtRate(d.net.down); $('netUp').textContent = fmtRate(d.net.up); }
  }

  function drawWorld() {
    const w = view.cfg?.world;
    if (!w) return;
    $('worldName').textContent = w.name;
    try { $('worldTime').textContent = new Intl.DateTimeFormat('ko-KR', { timeZone: w.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()); } catch { /* 잘못된 시간대 */ }
  }

  /** 배터리(노트북) — 일렉트론 화면에서 바로 읽음 */
  let drawBattery = null;   // 배터리 정보를 받으면 생김
  async function watchBattery() {
    if (!navigator.getBattery) return;
    try {
      const b = await navigator.getBattery();
      drawBattery = () => {
        // 배터리가 없는 컴퓨터(운영체제에 물어본 값)는 숨김
        $('batBox').hidden = view.data.hasBattery !== true;   // 운영체제에 물어 배터리가 있다고 할 때만
        if ($('batBox').hidden) { fit(); return; }
        $('batIcon').textContent = b.charging ? '🔌' : '🔋';
        const pct = Math.round(b.level * 100);
        setText('bat', `${pct}%`, b.charging ? '' : pct <= 10 ? 'lv3' : pct <= 20 ? 'lv2' : '');
        fit();
      };
      ['levelchange', 'chargingchange'].forEach((ev) => b.addEventListener(ev, drawBattery));
      drawBattery();
    } catch { /* 배터리 정보 없음 */ }
  }

  /** 설정에서 켠 칸만, 그 순서대로 */
  function applyItems(cfg) {
    const sec = document.querySelector('.page[data-page="basic"]');
    const els = Object.fromEntries([...sec.querySelectorAll('[data-item]')].map((el) => [el.dataset.item, el]));
    Object.entries(els).forEach(([k, el]) => { el.dataset.off = String(!cfg.items.includes(k)); });
    cfg.items.forEach((k) => els[k] && sec.append(els[k]));
    memo.lines = cfg.memo ? cfg.memo.split('\n') : [];
    memo.at = 0;
    memo.since = Date.now();
    $('memo').textContent = memo.lines[0] || '';
    $('memo').style.minWidth = memoWidth(memo.lines);
    $('memoBox').hidden = !memo.lines.length;
    $('memoBox').dataset.info = memo.lines.length > 1 ? `메모 ${memo.lines.length}줄 · ${MEMO_SWAP_MS / 1000}초마다 바뀜` : '';
    itemTip($('memoBox'));
    drawWorld();
    drawPeriod();
  }

  // ── 메모 여러 줄: 차례로 보여 줌(칸 폭은 가장 긴 줄에 맞춰 막대가 들썩이지 않게) ──
  const MEMO_SWAP_MS = 10000;
  const memo = { lines: [], at: 0, since: 0 };
  function memoWidth(lines) {
    if (lines.length < 2) return '';
    const ctx = document.createElement('canvas').getContext('2d');
    const st = getComputedStyle($('memo'));
    ctx.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    const max = parseFloat(st.fontSize) * 22;   // CSS의 최대 폭(22em)과 같게
    return `${Math.ceil(Math.min(max, Math.max(...lines.map((l) => ctx.measureText(l).width))))}px`;
  }
  function swapMemo() {
    if (memo.lines.length < 2 || Date.now() - memo.since < MEMO_SWAP_MS) return;
    memo.at = (memo.at + 1) % memo.lines.length;
    memo.since = Date.now();
    $('memo').textContent = memo.lines[memo.at];
  }

  // ── 교시: 일과표로 지금 몇 교시·몇 분 남았는지 ──
  let periodShape = '';
  function drawPeriod() {
    const box = $('periodBox');
    const st = view.cfg && view.cfg.items.includes('period') ? window.School.now(view.cfg.school) : null;
    box.hidden = !st;
    if (st) {
      $('periodLabel').textContent = st.label;
      $('periodValue').textContent = st.value;
      box.classList.toggle('on', st.on);
      box.dataset.info = (view.cfg.school.bells || []).map((b) => `${b.label} ${b.start}~${b.end}`).join('\n');
      itemTip(box);
    }
    const shape = st ? `${st.label}|${st.value.length}` : '';
    if (shape !== periodShape) { periodShape = shape; fit(); }   // 글자 폭이 바뀔 때만 막대 크기를 다시 맞춤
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
      $('pmBox').dataset.info = `PM10 ${w.pm.pm10 ?? '–'} · PM2.5 ${w.pm.pm25 ?? '–'} ㎍/㎥`;
      itemTip($('pmBox'));
    }
  }

  function aiRow(r) {
    const row = document.createElement('span');
    row.className = 'item ai-row';
    row.title = r.rings?.length ? `${r.label}${r.sub ? ` · ${r.sub}` : ''}` : (r.sub || '');   // 막대에선 이름이 숨으니 풍선 도움말에
    const label = document.createElement('span');
    label.textContent = r.label;
    row.append(label);
    if (r.rings?.length) {   // 막대에선 이름 대신 원 가운데 짧은 이름(큰 판에선 이름도)
      label.className = 'ai-name';
      row.append(...rings(r.rings, r.short || r.label.slice(0, 1)));
      return row;
    }
    if (r.pct != null) {
      // 동그라미(도넛) 안에 숫자 — 80% 넘으면 노랑, 100%면 빨강
      const m = document.createElement('span');
      m.className = `donut${r.pct >= 100 ? ' full' : r.pct >= 80 ? ' hi' : ''}`;
      m.style.setProperty('--p', Math.min(100, Math.max(0, r.pct)));
      m.textContent = Math.round(r.pct);
      m.title = `${Math.round(r.pct)}%`;
      row.append(m);
    }
    if (r.text) { const b = document.createElement('b'); b.textContent = r.text; row.append(b); }
    return row;
  }

  // 나란히 동그라미(12-24, 뮤즈 화면처럼): 5시간 · 주간 · 오늘 몫 여유를 작은 원으로 하나씩, 가운데에 %
  const RING_ORDER = ['h5', 'week', 'day'];
  const RING_LABEL = { h5: '5시간', week: '주간', day: '오늘몫' };
  function ringLevel(g) {
    const bad = g.left ? g.pct <= 0 : g.pct >= 100;
    const hi = g.left ? g.pct < 20 : g.pct >= 80;
    return bad ? ' bad' : hi ? ' hi' : '';
  }
  function oneRing(g) {
    const NS = 'http://www.w3.org/2000/svg', R = 14.5, C = 2 * Math.PI * R;
    const box = document.createElement('span');
    box.className = 'ring1';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.classList.add('rings');
    for (const track of g.pct > 0 ? [true, false] : [true]) {   // 0%는 둥근 끝이 점으로 남지 않게 바탕만
      const el = document.createElementNS(NS, 'circle');
      el.setAttribute('cx', 18); el.setAttribute('cy', 18); el.setAttribute('r', R);
      el.setAttribute('class', track ? 'trk' : `arc ${g.k}${ringLevel(g)}`);
      if (!track) el.setAttribute('stroke-dasharray', `${(C * Math.min(100, g.pct)) / 100} ${C}`);
      svg.append(el);
    }
    const mid = document.createElementNS(NS, 'text');
    mid.setAttribute('x', 18); mid.setAttribute('y', 18);
    mid.setAttribute('class', `rmid ${g.k}${ringLevel(g)}${Math.round(g.pct) >= 100 ? ' w3' : ''}`);   // 세 자리는 작게
    mid.textContent = Number.isFinite(g.pct) ? Math.round(g.pct) : '–';
    svg.append(mid);
    const tip = `${g.name} ${Math.round(g.pct)}% ${g.left ? '남음' : '사용'}`;
    svg.append(Object.assign(document.createElementNS(NS, 'title'), { textContent: tip }));
    const lb = document.createElement('i');
    lb.className = 'rl';
    lb.textContent = RING_LABEL[g.k] || g.name;
    box.append(svg, lb);
    return box;
  }
  function rings(list, short) {
    const name = document.createElement('span');
    name.className = 'rshort';
    name.textContent = short;
    const sorted = [...list].sort((x, y) => RING_ORDER.indexOf(x.k) - RING_ORDER.indexOf(y.k));
    return [name, ...sorted.map(oneRing)];
  }

  /** 숫자 3개가 무엇인지 한 번만(같은 색으로): 5시간 · 주간 · 오늘 몫 여유 */
  function ringLegend() {
    const el = document.createElement('span');
    el.className = 'item rlegend';
    el.title = '왼쪽 원부터: 5시간 사용 % · 주간(키미는 월간) 사용 % · 오늘 하루 몫 중 남은 %';
    el.innerHTML = '<i class="h5">5시간</i><i class="week">주간</i><i class="day">오늘몫</i>';
    return el;
  }

  function drawAi(rows = []) {
    $('aiEmpty').hidden = rows.length > 0;
    $('aiList').replaceChildren(...(rows.some((r) => r.rings?.length) ? [ringLegend()] : []), ...rows.map(aiRow));
  }

  function drawMusic(m) {
    $('track').textContent = m ? m.title : (window.dorm.platform === 'darwin' ? '음악 앱이 꺼져 있음' : '재생 중인 앱을 조종');
    $('playBtn').textContent = m?.playing ? '⏸' : '⏯';
  }

  const TYPE_MARK = { text: '', key: '⌨ ', app: '▣ ', url: '🔗 ', zoom: '' };
  const TYPE_TIP = { text: '글자 입력', key: '단축키', app: '열기', url: '웹 주소', zoom: 'VS Code 화면' };
  const ZOOM_NAME = { in: '크게', out: '작게' };

  /** 내 단추 페이지들(c0, c1…)을 설정대로 만듦 */
  function drawCustomPages() {
    $('customPages').replaceChildren(...view.cfg.custom.map((pg, p) => {
      const sec = document.createElement('section');
      sec.className = 'page';
      sec.dataset.page = `c${p}`;
      sec.append(...pg.buttons.map((b, i) => {
        const btn = document.createElement('button');
        btn.className = 'key';
        btn.textContent = `${TYPE_MARK[b.type]}${b.label || (b.type === 'zoom' ? `VS ${b.value === 'in' ? '+' : '−'}` : b.value)}`;
        btn.title = `${TYPE_TIP[b.type]}: ${b.type === 'zoom' ? ZOOM_NAME[b.value] : b.value}${b.enter ? ' ⏎' : ''}`;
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
    if (b.type === 'zoom') btn.title = 'VS Code 설정 파일을 못 바꿨어요(주석이 있거나 VS Code가 없음)';
    if (r.reason === 'permission') btn.title = '손쉬운 사용 권한을 켜 주세요(시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용)';
    btn.classList.add('lv3');
    setTimeout(() => btn.classList.remove('lv3'), 2000);
  }

  function drawAll() {
    const d = view.data;
    drawStats(d);
    drawExtras(d);
    if (drawBattery) drawBattery(); else $('batBox').hidden = true;   // 배터리 유무를 알게 되면 다시 그림
    drawWeather(d.weather);
    drawAi(d.ai);
    drawMusic(d.music);
    fit();
  }

  // 그린 크기만큼 창 크기를 맞춤
  function fit() {
    requestAnimationFrame(() => {
      if (document.body.classList.contains('collapsed')) return;
      const r = $('bar').getBoundingClientRect();
      window.dorm.reportSize(Math.ceil(r.width) + 1, Math.ceil(r.height) + 1);
    });
  }

  function applyConfig(cfg) {
    view.cfg = cfg;
    document.body.classList.toggle('pad', cfg.mode === 'pad');
    document.body.classList.toggle('through', cfg.clickThrough);
    $('through').textContent = `${cfg.clickThrough ? '☑' : '☐'} 통과`;
    drawCustomPages();
    applyItems(cfg);
    // 글자를 정해 둔 칸: 마우스를 올리면 무엇이 들어가는지 풍선 도움말
    document.querySelectorAll('section[data-page=basic] .item[data-item]').forEach((el) => {
      const t = cfg.itemText?.[el.dataset.item];
      el.classList.toggle('cmd', !!t);
      el.dataset.cmd = t ? (t.type === 'key' ? `누르면 단축키: ${t.value}` : `누르면 입력: ${t.value}${t.enter ? ' ⏎' : ''}`) : '';
      itemTip(el);
    });
    window.ClassTimer.configure(cfg.timer);
    showPage();
  }

  // ── 이벤트 ──
  $('prev').addEventListener('click', () => turn(-1));
  $('next').addEventListener('click', () => turn(1));
  $('gear').addEventListener('click', () => window.dorm.openSettings());
  $('capture').addEventListener('click', () => window.dorm.capture());
  $('displayOff').addEventListener('click', () => window.dorm.displayOff());
  document.querySelector('section[data-page=ai]').addEventListener('click', () => window.dorm.aiRefresh());   // AI 사용량 누르면 바로 다시 읽기
  // 기본 칸 누르면 정해 둔 글자·단축키 실행(설정 → 칸을 누르면 할 일)
  document.querySelectorAll('section[data-page=basic] .item[data-item]').forEach((el) => {
    el.addEventListener('click', async () => {
      const t = view.cfg?.itemText?.[el.dataset.item];
      if (!t) return;
      const r = await window.dorm.pressItem(el.dataset.item, { type: t.type, value: t.value, enter: t.enter });
      if (r?.ok !== false || r.reason === 'busy' || r.reason === 'stale') return;
      el.classList.add('lv3');
      setTimeout(() => el.classList.remove('lv3'), 2000);
    });
  });
  $('through').addEventListener('click', () => window.dorm.setThrough(!view.cfg.clickThrough));

  // 통과 중에도 마우스 움직임은 들어옴 → 조종 칸 위에 있을 때만 막대가 눌리게 해 달라고 알림
  let overCtrl = false;
  document.addEventListener('mousemove', (e) => {
    // 손잡이 둘레(끌기 영역 밖)에서 미리 통과를 풂. 바깥쪽(왼·위)은 8px, 단추가 있는 안쪽(오른·아래)은 단추에 안 닿게 3px
    const g = $('grip').getBoundingClientRect();
    const nearGrip = e.clientX >= g.left - 8 && e.clientX <= g.right + 3 && e.clientY >= g.top - 8 && e.clientY <= g.bottom + 3;
    const now = nearGrip || !!e.target.closest?.('#ctrl');
    if (now !== overCtrl) { overCtrl = now; window.dorm.hoverCtrl(now); }
  });
  document.addEventListener('contextmenu', (e) => { e.preventDefault(); window.dorm.barMenu(); });   // 오른쪽 클릭: 크기·투명도 등 바로 바꾸기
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
  // ── 자동 숨기기: 마우스가 떠나고 잠시 뒤 접어 달라고, 들어오면 펼쳐 달라고(붙어 있을 때만 실제로 접힘) ──
  const COLLAPSE_AFTER_MS = 1200;
  let leaveTimer = null;
  const ringing = () => document.body.classList.contains('ring');
  let inside = false;
  document.documentElement.addEventListener('mouseleave', () => {
    inside = false;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { if (view.cfg?.dock.autoHide && !ringing()) window.dorm.collapse(true); }, COLLAPSE_AFTER_MS);
  });
  const wake = () => { inside = true; clearTimeout(leaveTimer); if (document.body.classList.contains('collapsed')) window.dorm.collapse(false); };
  document.addEventListener('mousemove', wake);
  document.addEventListener('mouseenter', wake);
  window.addEventListener('dorm-ring', () => window.dorm.collapse(false));   // 타이머가 끝나면 펼쳐서 보여 줌
  window.addEventListener('dorm-ring-end', () => { if (!inside && view.cfg?.dock.autoHide) window.dorm.collapse(true); });   // 알림이 끝나면 다시 접음
  window.dorm.onCollapsed((on) => { document.body.classList.toggle('collapsed', on); if (!on) fit(); });

  drawClock();
  setInterval(() => { drawClock(); drawWorld(); drawPeriod(); swapMemo(); }, 1000);
  watchBattery();
})();
