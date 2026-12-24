// 설정 창
(() => {
  const $ = (id) => document.getElementById(id);
  const SLIDER_SAVE_MS = 120;
  let cfg = null;
  let sliderTimer = null;
  let sliderPatch = {};   // 크기·투명도를 빠르게 같이 바꿔도 둘 다 저장되게 모아 둠

  const save = async (patch) => { cfg = await window.dorm.setConfig(patch); return cfg; };
  const lines = (id) => $(id).value.split('\n').map((s) => s.trim()).filter(Boolean);
  const man = (id) => Math.max(0, Math.round((+$(id).value || 0) * 1e4));   // 만 토큰 → 토큰

  function flash(btn) {
    const tip = document.createElement('span');
    tip.className = 'saved';
    tip.textContent = '저장됨';
    btn.after(tip);
    setTimeout(() => tip.remove(), 1500);
  }

  const ITEM_NAMES = { clock: '시계', period: '교시', cpu: 'CPU', mem: '메모리', temp: '온도', weather: '날씨', pm: '미세먼지', battery: '배터리', disk: '디스크', net: '인터넷 속도', world: '세계 시계', memo: '메모 한 줄' };
  const WORLD = [['Asia/Seoul', '서울'], ['Asia/Tokyo', '도쿄'], ['Asia/Shanghai', '베이징'], ['Asia/Singapore', '싱가포르'], ['Asia/Kolkata', '뉴델리'],
    ['Asia/Dubai', '두바이'], ['Europe/London', '런던'], ['Europe/Paris', '파리'], ['Europe/Berlin', '베를린'], ['America/New_York', '뉴욕'],
    ['America/Chicago', '시카고'], ['America/Los_Angeles', 'LA'], ['America/Sao_Paulo', '상파울루'], ['Australia/Sydney', '시드니'], ['Pacific/Auckland', '오클랜드']];

  /** 켜기·끄기 + 순서 목록: 켠 것은 막대 순서대로 앞에(‹ ›로 옮김), 끈 것은 뒤에 */
  function chipList(el, all, chosen, change, vertical = false) {
    if (el.dataset.dragging) return;   // 끄는 중엔 안 그림(놓은 뒤 다시 그림)
    const name = Object.fromEntries(all);
    chosen = chosen.filter((id) => id in name);   // 목록에 없는 것은 빼고 순서를 셈
    el.chosen = chosen;
    const ids = [...chosen, ...all.map(([id]) => id).filter((id) => !chosen.includes(id))];
    el.replaceChildren(...ids.map((id) => {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = id;
      box.checked = chosen.includes(id);
      box.addEventListener('change', () => change(box.checked ? [...chosen, id] : chosen.filter((x) => x !== id)));
      label.append(box, ` ${name[id]}`);
      if (box.checked) {
        label.dataset.sort = '';
        label.prepend(window.ButtonEditor.dragHandle());
        const i = chosen.indexOf(id);
        const arrow = (d, text, title) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mv';
          btn.textContent = text;
          btn.title = title;
          btn.disabled = chosen[i + d] === undefined;
          btn.addEventListener('click', (e) => { e.preventDefault(); const n = [...chosen]; [n[i], n[i + d]] = [n[i + d], n[i]]; change(n); });
          return btn;
        };
        label.append(...(vertical ? [arrow(-1, '↑', '위로'), arrow(1, '↓', '아래로')] : [arrow(-1, '‹', '앞으로'), arrow(1, '›', '뒤로')]));
      }
      return label;
    }));
    // 끌어 놓으면 켠 것들의 화면 순서대로 저장(순서가 그대로거나 취소면 저장 없이 다시 그리기만)
    window.ButtonEditor.sortable(el, 'label', (cancelled) => {
      const n = [...el.querySelectorAll('input:checked')].map((x) => x.value);
      if (cancelled || JSON.stringify(n) === JSON.stringify(el.chosen)) render(); else el.change(n);
    }, !vertical);
    el.change = change;
  }

  /** 누른 결과를 이 창에서 이어 가며 통째로 보냄(저장 응답이 늦게 와도 마지막 것이 남음). 같아지면 저장된 값을 따름 */
  const local = { items: null, pages: null };
  function saveList(key, list, extra = {}) {
    local[key] = list;
    render();
    save({ [key]: list, ...extra })
      .then(() => { if (local[key] === list) { local[key] = null; render(); } })   // 그 뒤로 더 안 눌렀으면 저장된 값(보정된 값 포함)을 보여 줌
      .catch(() => { if (local[key] === list) { local[key] = null; render(); } });   // 실패하면 저장된 것으로 되돌림(뒤에 누른 것이 저장 중이면 그것을 기다림)
  }

  /** 기본 페이지 칸 켜기·끄기·순서 */
  function renderItems() {
    chipList($('items'), Object.entries(ITEM_NAMES), local.items || cfg.items, (n) => saveList('items', n));
  }

  /** 칸을 누르면 할 일: 글자 또는 단축키(입력 중인 칸은 다시 그리지 않음) */
  function renderItemText() {
    const box = $('itemText');
    if (box.contains(document.activeElement)) return;
    box.replaceChildren(...Object.entries(ITEM_NAMES).map(([k, name]) => {
      const t = cfg.itemText[k] || { type: 'text', value: '', enter: true };
      const row = document.createElement('div');
      row.className = 'row itx';
      row.innerHTML = '<span class="nm"></span><select class="t"><option value="text">글자</option><option value="key">단축키</option></select><input class="v" maxlength="500"><span class="extra"></span>';
      row.querySelector('.nm').textContent = name;
      row.querySelector('.v').value = t.value;
      row.querySelector('.t').value = t.type;
      row.dataset.k = k;
      const setup = (enter) => window.ButtonEditor.setupInput(row, row.querySelector('.t').value, row.querySelector('.v'), row.querySelector('.extra'), enter);
      row.querySelector('.t').addEventListener('change', () => { row.querySelector('.v').value = ''; setup(true); });
      setup(t.enter);
      row.addEventListener('change', saveItemText);
      return row;
    }));
  }
  function saveItemText() {
    const out = {};
    $('itemText').querySelectorAll('.itx').forEach((r) => {
      const value = r.querySelector('.v').value.trim();
      if (value) out[r.dataset.k] = { type: r.querySelector('.t').value, value, enter: !!r.querySelector('.enter')?.checked };
    });
    save({ itemText: out });
  }

  const BUILTIN_PAGES = [['basic', '기본(고른 칸들)'], ['timer', '수업 타이머'], ['ai', 'AI 사용량'], ['music', '음악']];

  // ── 그리기 ──
  /** 페이지 켜기·끄기·순서(기본 페이지 + 내 단추 페이지들) */
  function renderPages() {
    const all = [...BUILTIN_PAGES, ...cfg.custom.map((p, i) => [`c${i}`, `내 단추: ${p.name}`])];
    chipList($('pages'), all, local.pages || cfg.pages, (n) => saveList('pages', n, { page: 0 }), true);
  }

  function render() {
    document.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === cfg.mode; });
    $('scale').value = Math.round(cfg.scale * 100);
    $('scaleOut').textContent = `${$('scale').value}%`;
    $('opacity').value = Math.round(cfg.opacity * 100);
    $('opacityOut').textContent = `${$('opacity').value}%`;
    $('clickThrough').checked = cfg.clickThrough;
    $('hotkey').value = cfg.hotkey;
    $('hideHotkey').value = cfg.hideHotkey;
    $('timerPresets').value = cfg.timer.presets.join(', ');
    $('timerSound').checked = cfg.timer.sound;
    $('launchAtLogin').checked = cfg.launchAtLogin;
    $('magnet').checked = cfg.dock.magnet;
    $('autoHide').checked = cfg.dock.autoHide;
    $('focusMin').value = cfg.timer.focus;
    $('restMin').value = cfg.timer.rest;
    $('worldTz').value = cfg.world.tz;
    if (document.activeElement !== $('memo')) $('memo').value = cfg.memo;
    renderItems();
    renderItemText();
    renderPages();
    $('placeNow').textContent = cfg.weather.name || `${cfg.weather.lat}, ${cfg.weather.lon}`;
  }

  function renderOnce() {
    window.ButtonEditor.render($('customPages'), cfg.custom);
    $('claudeDirs').value = cfg.ai.claudeDirs.join('\n');
    $('codexDirs').value = cfg.ai.codexDirs.join('\n');
    $('jsonFiles').value = cfg.ai.jsonFiles.join('\n');
    $('claude5h').value = cfg.ai.claude5h ? cfg.ai.claude5h / 1e4 : '';
    $('claudeWeek').value = cfg.ai.claudeWeek ? cfg.ai.claudeWeek / 1e4 : '';
    renderProviders();
    cleanCustom();
    dirty.ai = false;
  }

  async function renderProviders() {
    const names = await window.dorm.listProviders();
    $('providers').replaceChildren(...(names.length ? names : [null]).map((n) => {
      const label = document.createElement('label');
      if (!n) { label.textContent = '없음'; return label; }
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = n;
      box.checked = cfg.ai.providers.includes(n);
      label.append(box, ` ${n}`);
      return label;
    }));
  }

  // ── 이벤트 ──
  document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener('change', () => save({ mode: r.value })));

  ['scale', 'opacity'].forEach((id) => $(id).addEventListener('input', () => {
    $(`${id}Out`).textContent = `${$(id).value}%`;
    sliderPatch[id] = $(id).value / 100;
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(flushSliders, SLIDER_SAVE_MS);
  }));
  function flushSliders() {
    clearTimeout(sliderTimer);
    const patch = sliderPatch;
    sliderPatch = {};
    if (Object.keys(patch).length) save(patch);
  }
  window.addEventListener('beforeunload', flushSliders);

  $('clickThrough').addEventListener('change', (e) => save({ clickThrough: e.target.checked }));
  $('launchAtLogin').addEventListener('change', (e) => save({ launchAtLogin: e.target.checked }));
  /** 단축키 칸: 등록에 실패하면 원래 키로 두고 안내 */
  [['hotkey', 'hotkeyMsg'], ['hideHotkey', 'hideHotkeyMsg']].forEach(([id, msg]) => $(id).addEventListener('change', async (e) => {
    const want = e.target.value.trim();
    await save({ [id]: want });
    $(msg).hidden = cfg[id] === want;
    $(id).value = cfg[id];
  }));
  $('timerPresets').addEventListener('change', (e) => {
    const presets = e.target.value.split(/[,\s]+/).map(Number).filter((n) => n > 0);
    save({ timer: { presets } });   // 바뀐 칸만 보냄(나머지는 저장할 때 합침)
  });
  $('timerSound').addEventListener('change', (e) => save({ timer: { sound: e.target.checked } }));
  ['focus', 'rest'].forEach((k) => $(`${k}Min`).addEventListener('change', (e) => save({ timer: { [k]: Number(e.target.value) } })));
  ['magnet', 'autoHide'].forEach((k) => $(k).addEventListener('change', (e) => save({ dock: { [k]: e.target.checked } })));
  $('worldTz').append(...WORLD.map(([tz, name]) => new Option(name, tz)));
  $('worldTz').addEventListener('change', (e) => save({ world: { tz: e.target.value, name: e.target.selectedOptions[0].text } }));
  $('memo').addEventListener('change', (e) => save({ memo: e.target.value }));

  async function findPlace() {
    const q = $('place').value.trim();
    if (!q) return;
    $('places').innerHTML = '<li>찾는 중…</li>';
    const found = await window.dorm.searchPlace(q);
    $('places').replaceChildren(...(found.length ? found : [{ name: '못 찾았어요' }]).map((p) => {
      const li = document.createElement('li');
      li.textContent = p.name;
      if (p.lat != null) li.addEventListener('click', async () => { await save({ weather: p }); $('places').replaceChildren(); });
      return li;
    }));
  }
  $('findPlace').addEventListener('click', findPlace);
  $('place').addEventListener('keydown', (e) => { if (e.key === 'Enter') findPlace(); });

  $('addPage').addEventListener('click', () => window.ButtonEditor.addPage($('customPages')));
  $('saveCustom').addEventListener('click', async (e) => {
    if (e.target.disabled) return;
    e.target.disabled = true;   // 저장이 끝날 때까지 한 번만(연달아 누르면 옛 순서로 덮어쓸 수 있음)
    try { await saveCustom(e.target); } finally { e.target.disabled = false; }
  });
  async function saveCustom(btn) {
    const base = local.pages || cfg.pages;   // 방금 바꾼 페이지 순서가 아직 저장 중이어도 잃지 않게
    local.pages = null;   // 저장 뒤엔 페이지가 늘고 줄 수 있으니 저장된 목록을 따름
    $('pages').inert = true;   // 저장하며 페이지 번호가 바뀌니, 새 목록을 그릴 때까지 페이지 목록은 못 누르게
    try { await save({ ...window.ButtonEditor.collect($('customPages'), base), page: 0 }); } finally { $('pages').inert = false; renderPages(); }
    window.ButtonEditor.render($('customPages'), cfg.custom);   // 저장하며 걸러진 것(잘못된 주소 등)을 보여 줌
    cleanCustom();
    flash(btn);
  }

  // Claude 실제 사용량 연결
  async function showClaudeLink(r) {
    r = r || await window.dorm.claudeLink('status');
    const ago = r.lastAt ? Math.round((Date.now() - r.lastAt) / 60000) : null;
    $('claudeLinkBtn').textContent = r.connected ? '연결 끊기' : '연결';
    $('claudeLinkMsg').textContent = r.error || (r.connected
      ? (ago == null ? '연결됨 · Claude Code를 한 번 쓰면 값이 들어옵니다' : `연결됨 · 마지막 값 ${ago < 1 ? '방금' : `${ago}분 전`}`)
      : '연결 안 됨');
  }
  $('claudeLinkBtn').addEventListener('click', async () => {
    const st = await window.dorm.claudeLink('status');
    showClaudeLink(await window.dorm.claudeLink(st.connected ? 'disconnect' : 'connect'));
  });
  showClaudeLink();

  $('saveAi').addEventListener('click', async (e) => {
    const providers = [...document.querySelectorAll('#providers input:checked')].map((b) => b.value);
    await save({ ai: { claudeDirs: lines('claudeDirs'), codexDirs: lines('codexDirs'), jsonFiles: lines('jsonFiles'), providers, claude5h: man('claude5h'), claudeWeek: man('claudeWeek') } });
    dirty.ai = false;
    flash(e.target);
  });
  $('openProviders').addEventListener('click', () => window.dorm.openProviders());
  window.addEventListener('focus', () => cfg && renderProviders());   // 폴더에 파일을 넣고 돌아오면 목록 새로

  // ── 맥 권한 ──
  async function showPerm() {
    const st = await window.dorm.permStatus();
    const allOn = !!st && st.accessibility && st.screen;
    $('s-perm').hidden = !st || allOn;   // 꺼진 것이 있을 때만 맨 위에(다 켜졌으면 '기타'에 한 줄)
    $('permOk').hidden = !allOn;
    if (!st) return;
    const line = (id, name, on) => { $(id).className = on ? 'on' : 'off'; $(id).textContent = `${on ? '✓' : '✗'} ${name} ${on ? '켜짐' : '꺼짐'}`; };
    line('permAx', '손쉬운 사용(글자·단축키 단추)', st.accessibility);
    line('permScreen', '화면 기록(📷 캡처)', st.screen);
  }
  $('openAx').addEventListener('click', () => window.dorm.openPerm('accessibility'));
  $('openScreen').addEventListener('click', () => window.dorm.openPerm('screen'));
  window.addEventListener('focus', showPerm);   // 시스템 설정에서 켜고 돌아오면 다시 확인
  showPerm();

  // ── 일과표 ──
  let schoolDraft = null;   // 읽기로 만든 것(저장 전)
  function drawSchool(sc) {
    const t = $('schoolTable');
    if (!sc?.bells.length) { t.replaceChildren(); return; }
    const tr = (cells, tag) => { const r = document.createElement('tr'); r.append(...cells.map((c) => Object.assign(document.createElement(tag), { textContent: c }))); return r; };
    t.replaceChildren(tr(['교시', '시각', ...window.School.DAY_NAMES], 'th'),
      ...sc.bells.map((b, i) => tr([b.label, `${b.start}~${b.end}`, ...(sc.subj[i] || [])], 'td')));
  }
  $('schoolRead').addEventListener('click', () => {
    const r = window.School.parse($('schoolPaste').value);
    schoolDraft = r.bells.length ? r : null;
    $('schoolSave').disabled = !schoolDraft;
    $('schoolMsg').textContent = r.bells.length
      ? `${r.bells.length}개 시각을 읽었어요${r.days ? ` · 요일 ${r.days}개의 과목도` : ' (요일 줄이 없어 과목은 비움)'}. 아래 표를 확인하고 '일과표 저장'을 누르세요.`
      : '시각(예: 08:40~09:30)을 찾지 못했어요. 교시마다 시작~끝 시각이 있는 줄을 붙여넣어 주세요.';
    drawSchool(schoolDraft || cfg.school);
  });
  $('schoolSave').addEventListener('click', async (e) => {
    if (!schoolDraft) return;
    await save({ school: { bells: schoolDraft.bells, subj: schoolDraft.subj } });
    schoolDraft = null;
    e.target.disabled = true;
    $('schoolPaste').value = '';
    $('schoolMsg').textContent = `저장했어요(${cfg.school.bells.length}개).${cfg.items.includes('period') ? '' : " 위 '기본 페이지에 보일 칸'에서 교시를 켜세요."}`;
    drawSchool(cfg.school);
  });
  $('schoolClear').addEventListener('click', async () => {
    if (!cfg.school.bells.length && !schoolDraft) return;
    if (!window.confirm('저장한 일과표를 지울까요?')) return;
    schoolDraft = null;
    $('schoolSave').disabled = true;
    await save({ school: { bells: [], subj: [] } });
    $('schoolMsg').textContent = '지웠어요.';
    drawSchool(cfg.school);
  });

  // ── 설정 옮기기 ──
  $('exportCfg').addEventListener('click', async () => {
    const r = await window.dorm.exportConfig();
    $('cfgMsg').textContent = r.ok ? '내보냈어요.' : r.error ? `못 내보냈어요: ${r.error}` : '';
  });
  $('importCfg').addEventListener('click', async () => {
    if (dirty.custom || dirty.ai) { if (!window.confirm('저장하지 않은 내 단추·AI 설정이 있어요. 가져오면 사라집니다. 계속할까요?')) return; }
    const r = await window.dorm.importConfig();
    if (r.ok) {
      cfg = await window.dorm.getConfig(); render(); renderOnce();
      schoolDraft = null; $('schoolSave').disabled = true; $('schoolPaste').value = ''; $('schoolMsg').textContent = '';   // 읽어 둔 옛 일과표가 가져온 것을 덮지 않게
      drawSchool(cfg.school);
    }
    $('cfgMsg').textContent = r.ok ? '가져왔어요. 내 단추 내용을 확인해 주세요.' : r.error ? `못 가져왔어요: ${r.error}` : '';
  });

  // ── 저장 안 한 내 단추·AI: 창을 닫으면 물어봄 ──
  const dirty = { custom: false, ai: false };
  const watchDirty = (el, key) => ['input', 'change'].forEach((ev) => el.addEventListener(ev, () => { dirty[key] = true; }));
  watchDirty($('s-custom'), 'custom');
  watchDirty($('s-ai'), 'ai');
  const customObs = new MutationObserver(() => { dirty.custom = true; });   // 단추 추가·삭제·순서 바꾸기
  customObs.observe($('customPages'), { childList: true, subtree: true });
  /** 저장·처음 그리기로 바뀐 것은 '안 저장'이 아님 */
  const cleanCustom = () => { customObs.takeRecords(); dirty.custom = false; };
  window.addEventListener('beforeunload', (e) => { if (dirty.custom || dirty.ai) { e.preventDefault(); e.returnValue = ''; } });

  window.dorm.onConfig((c) => { cfg = c; render(); });
  window.dorm.getConfig().then((c) => { cfg = c; render(); renderOnce(); drawSchool(cfg.school); });
})();
