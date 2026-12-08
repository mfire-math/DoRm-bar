// 설정 창
(() => {
  const $ = (id) => document.getElementById(id);
  const SLIDER_SAVE_MS = 120;
  let cfg = null;
  let sliderTimer = null;
  let sliderPatch = {};   // 크기·투명도를 빠르게 같이 바꿔도 둘 다 저장되게 모아 둠

  const save = async (patch) => { cfg = await window.dorm.setConfig(patch); return cfg; };
  const lines = (id) => $(id).value.split('\n').map((s) => s.trim()).filter(Boolean);

  function flash(btn) {
    const tip = document.createElement('span');
    tip.className = 'saved';
    tip.textContent = '저장됨';
    btn.after(tip);
    setTimeout(() => tip.remove(), 1500);
  }

  const ITEM_NAMES = { clock: '시계', cpu: 'CPU', mem: '메모리', temp: '온도', weather: '날씨', pm: '미세먼지', battery: '배터리', disk: '디스크', net: '인터넷 속도', world: '세계 시계', memo: '메모 한 줄' };
  const WORLD = [['Asia/Seoul', '서울'], ['Asia/Tokyo', '도쿄'], ['Asia/Shanghai', '베이징'], ['Asia/Singapore', '싱가포르'], ['Asia/Kolkata', '뉴델리'],
    ['Asia/Dubai', '두바이'], ['Europe/London', '런던'], ['Europe/Paris', '파리'], ['Europe/Berlin', '베를린'], ['America/New_York', '뉴욕'],
    ['America/Chicago', '시카고'], ['America/Los_Angeles', 'LA'], ['America/Sao_Paulo', '상파울루'], ['Australia/Sydney', '시드니'], ['Pacific/Auckland', '오클랜드']];

  /** 기본 페이지 칸 켜기·끄기(켠 순서 = 막대 순서) */
  let localItems = null;
  function renderItems() {
    $('items').replaceChildren(...Object.entries(ITEM_NAMES).map(([k, name]) => {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = cfg.items.includes(k);
      box.addEventListener('change', () => {
        // 내가 누른 결과를 이 창에서 이어 가며 통째로 보냄(저장 응답이 늦게 와도 마지막 것이 남음)
        const now = localItems || cfg.items;
        localItems = box.checked ? [...now.filter((x) => x !== k), k] : now.filter((x) => x !== k);
        save({ items: localItems }).catch(() => { localItems = null; render(); });   // 실패하면 저장된 것으로 되돌림
      });
      label.append(box, ` ${name}`);
      return label;
    }));
  }

  const BUILTIN_PAGES = [['basic', '기본(고른 칸들)'], ['timer', '수업 타이머'], ['ai', 'AI 사용량'], ['music', '음악']];

  // ── 그리기 ──
  /** 페이지 켜기·끄기 체크(기본 페이지 + 내 단추 페이지들) */
  function renderPages() {
    const all = [...BUILTIN_PAGES, ...cfg.custom.map((p, i) => [`c${i}`, `내 단추: ${p.name}`])];
    $('pages').replaceChildren(...all.map(([id, name]) => {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = id;
      box.checked = cfg.pages.includes(id);
      box.addEventListener('change', savePages);
      label.append(box, ` ${name}`);
      return label;
    }));
  }

  function savePages() {
    const pages = [...document.querySelectorAll('#pages input')].filter((x) => x.checked).map((x) => x.value);
    save({ pages, page: 0 });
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
    renderPages();
    $('placeNow').textContent = cfg.weather.name || `${cfg.weather.lat}, ${cfg.weather.lon}`;
  }

  function renderOnce() {
    window.ButtonEditor.render($('customPages'), cfg.custom);
    $('claudeDirs').value = cfg.ai.claudeDirs.join('\n');
    $('codexDirs').value = cfg.ai.codexDirs.join('\n');
    $('jsonFiles').value = cfg.ai.jsonFiles.join('\n');
    renderProviders();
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
    await save({ ...window.ButtonEditor.collect($('customPages'), cfg.pages), page: 0 });
    window.ButtonEditor.render($('customPages'), cfg.custom);   // 저장하며 걸러진 것(잘못된 주소 등)을 보여 줌
    flash(e.target);
  });

  $('saveAi').addEventListener('click', async (e) => {
    const providers = [...document.querySelectorAll('#providers input:checked')].map((b) => b.value);
    await save({ ai: { claudeDirs: lines('claudeDirs'), codexDirs: lines('codexDirs'), jsonFiles: lines('jsonFiles'), providers } });
    flash(e.target);
  });
  $('openProviders').addEventListener('click', () => window.dorm.openProviders());
  window.addEventListener('focus', () => cfg && renderProviders());   // 폴더에 파일을 넣고 돌아오면 목록 새로

  window.dorm.onConfig((c) => { cfg = c; render(); });
  window.dorm.getConfig().then((c) => { cfg = c; render(); renderOnce(); });
})();
