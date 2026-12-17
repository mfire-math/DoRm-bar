// 설정 창 — 내 단추 페이지 편집(글자·단축키·열기·웹 주소)
window.ButtonEditor = (() => {
  const MAX_BUTTONS = 30;
  const MAX_PAGES = 6;   // config.js MAX_CUSTOM_PAGES와 같게(넘으면 저장할 때 뒤쪽이 잘림)
  const TYPES = [['text', '글자'], ['key', '단축키'], ['app', '열기'], ['url', '웹 주소'], ['zoom', '화면 확대']];
  const PLACEHOLDER = { text: '넣을 글자', key: '여기를 누르고 키 조합 누르기(Tab은 다음 칸)', app: '앱·파일·폴더(오른쪽 📂)', url: 'https://…', zoom: '' };
  const CODE_NAMES = {
    Enter: 'Enter', Tab: 'Tab', Space: 'Space', Escape: 'Esc', Backspace: 'Backspace', Delete: 'Delete',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End',
    PageUp: 'PageUp', PageDown: 'PageDown', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', Backslash: '\\',
  };

  /** 눌린 키 → "Ctrl+Shift+4" (수정키만 누른 중이면 null) */
  function comboFromEvent(e) {
    let key = CODE_NAMES[e.code];
    // 윈도우는 글자 키를 자판 글자 기준으로 보냄(AZERTY 등), 맥은 키 위치 기준
    if (!key && /^Key[A-Z]$/.test(e.code)) key = window.dorm.platform === 'win32' && /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : e.code.slice(3);
    if (!key && /^Digit\d$/.test(e.code)) key = e.code.slice(5);
    if (!key && /^F([1-9]|1[0-2])$/.test(e.code)) key = e.code;
    if (!key) return null;
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Cmd'].filter(Boolean);
    return [...mods, key].join('+');
  }

  function buttonRow(b = { label: '', type: 'text', value: '', enter: true }) {
    const row = document.createElement('div');
    row.className = 'snip';
    row.dataset.sort = '';
    row.innerHTML = '<span class="dh" title="끌어서 순서 바꾸기">⠿</span><input class="label" placeholder="단추 이름"><select class="type"></select><input class="value"><span class="extra"></span><span class="mv"><button class="up" title="위로">↑</button><button class="down" title="아래로">↓</button></span><button class="del" title="지우기">✕</button>';
    const sel = row.querySelector('.type');
    TYPES.forEach(([v, t]) => sel.add(new Option(t, v, false, v === b.type)));
    row.querySelector('.label').value = b.label;
    row.querySelector('.value').value = b.value;
    row.querySelector('.del').addEventListener('click', () => row.remove());
    moveButtons(row, row.querySelector('.up'), row.querySelector('.down'));
    sel.addEventListener('change', () => { row.querySelector('.value').value = ''; setupType(row, { enter: true }); });
    setupType(row, b);
    return row;
  }

  const isWin = window.dorm.platform === 'win32';
  const MODS = [['Ctrl', 'Ctrl'], ['Alt', isWin ? 'Alt' : 'Option'], ['Shift', 'Shift'], ['Cmd', isWin ? '윈도우' : '⌘']];
  const PICK_KEYS = [...'1234567890', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`), ...Object.values(CODE_NAMES)];

  /** 단축키를 누르지 않고 고르는 줄(다른 프로그램이 먼저 가로채는 조합용). 고르면 input에 적음 */
  function keyPicker(input) {
    const box = document.createElement('div');
    box.className = 'keypick';
    const parts = input.value.split('+');
    const key = document.createElement('select');
    key.add(new Option('키 고르기', ''));
    PICK_KEYS.forEach((k) => key.add(new Option(k, k)));
    key.value = parts.at(-1);
    if (key.selectedIndex < 0) key.value = '';
    const checks = MODS.map(([mod, name]) => {
      const label = document.createElement('label');
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.value = mod;
      c.checked = parts.slice(0, -1).includes(mod);
      label.append(c, ` ${name}`);
      box.append(label);
      return c;
    });
    const clear = document.createElement('button');
    clear.textContent = '지우기';
    box.append(key, clear);
    // 바뀐 신호(change)는 줄까지 올라가서 기본 칸은 바로 저장됨
    box.addEventListener('change', () => { input.value = key.value ? [...checks.filter((c) => c.checked).map((c) => c.value), key.value].join('+') : ''; });
    clear.addEventListener('click', () => {
      key.value = '';
      checks.forEach((c) => { c.checked = false; });
      key.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return box;
  }

  /** 글자·단축키 값 칸(내 단추와 기본 칸이 함께 씀): 글자는 엔터 체크, 단축키는 ▾ 고르기 */
  function setupInput(row, type, input, extra, enter) {
    input.placeholder = PLACEHOLDER[type];
    input.readOnly = type === 'key';
    extra.replaceChildren();
    row.querySelector('.keypick')?.remove();
    if (type === 'text') {
      extra.innerHTML = '<label><input type="checkbox" class="enter"> 엔터</label>';
      extra.querySelector('.enter').checked = !!enter;
    } else if (type === 'key') {
      const open = document.createElement('button');
      open.textContent = '▾';
      open.title = '목록에서 고르기';
      open.addEventListener('click', () => {
        const old = row.querySelector('.keypick');
        if (old) old.remove(); else row.append(keyPicker(input));
      });
      extra.append(open);
    }
  }

  /** 종류에 맞게 값 칸 안내·엔터 체크·📂 단추를 바꿈 */
  function setupType(row, b) {
    const type = row.querySelector('.type').value;
    const input = row.querySelector('.value');
    const extra = row.querySelector('.extra');
    setupInput(row, type, input, extra, b.enter);
    input.hidden = type === 'zoom';
    if (type === 'zoom') {   // 값 칸 대신 크게·작게 고르기
      const pick = document.createElement('select');
      pick.className = 'zoomDir';
      pick.add(new Option('크게(+)', 'in'));
      pick.add(new Option('작게(−)', 'out'));
      if (b.value === 'out') pick.value = 'out';
      input.value = pick.value;
      pick.addEventListener('change', () => { input.value = pick.value; });
      extra.append(pick);
    }
    if (type === 'app') {
      const pick = document.createElement('button');
      pick.textContent = '📂';
      pick.title = '고르기';
      pick.addEventListener('click', async () => { const p = await window.dorm.pickApp(); if (p) input.value = p; });
      extra.append(pick);
    }
  }

  // 단축키 칸: 누른 조합을 그대로 기록
  document.addEventListener('keydown', (e) => {
    const input = e.target.closest?.('.snip .value, .itx .v');
    if (!input || input.closest('.snip, .itx').querySelector('.type, .t').value !== 'key') return;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) return;   // Tab·Shift+Tab은 다음 칸으로
    e.preventDefault();
    const combo = comboFromEvent(e);
    if (!combo) return;
    input.value = combo;
    input.closest('.snip, .itx').querySelector('.keypick')?.replaceWith(keyPicker(input));
    input.dispatchEvent(new Event('change', { bubbles: true }));   // 기본 칸은 바로 저장
  }, true);

  /**
   * 끌어서 순서 바꾸기: list 바로 아래 itemSel 항목을 ⠿(.dh)로 잡고 끌면 옮겨짐. 끝나면 done()
   * (손잡이를 누를 때만 draggable을 켜서 입력 칸 글자 고르기는 그대로)
   */
  // 손잡이를 누르고 끌지 않은 채 놓았을 때(창 밖 포함) 정리 — 문서에 하나만 둠
  let pressed = null;   // {list, done, started}
  function release() {
    if (pressed?.started) return;   // 끄는 중이면 dragend가 정리
    document.querySelectorAll('[data-sort][draggable="true"]').forEach((x) => { x.draggable = false; });
    if (pressed) { delete pressed.list.dataset.dragging; pressed.done?.(true); }
    pressed = null;
  }
  document.addEventListener('mouseup', release);
  window.addEventListener('blur', release);   // 누른 채 다른 창으로 가서 mouseup을 못 받았을 때

  function sortable(list, itemSel, done, horizontal = false) {
    if (list.dataset.sortable) return;
    list.dataset.sortable = '1';
    let dragging = null, origNext = null;
    const mine = (el) => el && el.matches?.(itemSel) && el.parentNode === list && el.dataset.sort !== undefined;   // 꺼진 칸 사이엔 안 놓임
    list.addEventListener('mousedown', (e) => {
      const it = e.target.closest?.('.dh')?.closest('[data-sort]');
      if (!mine(it)) return;
      it.draggable = true;
      list.dataset.dragging = '1';   // 손잡이를 누른 때부터 목록을 다시 그리지 않게(놓으면 다시 그림)
      pressed = { list, done, started: false };
    });
    list.addEventListener('dragstart', (e) => {
      if (!mine(e.target)) return;
      if (pressed) pressed.started = true;
      dragging = e.target;
      origNext = dragging.nextSibling;   // Esc로 취소하면 여기로 되돌림
      list.dataset.dragging = '1';
      dragging.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
    });
    list.addEventListener('dragover', (e) => {
      if (!dragging) return;
      e.preventDefault();
      const over = [...list.children].find((x) => x !== dragging && mine(x) && x.contains(e.target));
      if (!over) return;
      const r = over.getBoundingClientRect();
      const after = horizontal ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
      if (after) over.after(dragging); else over.before(dragging);
    });
    list.addEventListener('drop', (e) => { if (dragging) e.preventDefault(); });   // 목록 안에 놓으면 확정
    list.addEventListener('dragend', (e) => {
      if (!dragging) return;
      const cancelled = e.dataTransfer?.dropEffect === 'none';
      if (cancelled) list.insertBefore(dragging, origNext);
      dragging.classList.remove('dragging');
      dragging.draggable = false;
      dragging = origNext = null;
      pressed = null;
      delete list.dataset.dragging;
      done?.(cancelled);
    });
  }

  /** 끌기 손잡이 ⠿ (눌러도 체크가 바뀌지 않게) */
  function dragHandle() {
    const h = document.createElement('span');
    h.className = 'dh';
    h.textContent = '⠿';
    h.title = '끌어서 순서 바꾸기';
    h.addEventListener('click', (e) => e.preventDefault());
    return h;
  }

  /** ↑↓: 같은 목록 안에서 한 칸 위·아래로(저장할 때 이 순서대로 저장됨) */
  function moveButtons(el, up, down) {
    up.addEventListener('click', () => { const p = el.previousElementSibling; if (p) p.before(el); });
    down.addEventListener('click', () => { const n = el.nextElementSibling; if (n) n.after(el); });
  }

  function pageBox(pg, orig) {
    const box = document.createElement('div');
    box.className = 'cpage';
    box.dataset.sort = '';
    box.dataset.orig = orig;   // 원래 몇 번째 페이지였는지(켜 둔 페이지 목록을 맞추려고)
    box.innerHTML = '<div class="cpage-head"><span class="dh" title="끌어서 페이지 순서 바꾸기">⠿</span><input class="pname" placeholder="페이지 이름"><button class="addBtn">+ 단추</button><button class="pup" title="페이지 위로">↑</button><button class="pdown" title="페이지 아래로">↓</button><button class="delPage" title="페이지 지우기">🗑</button></div><div class="rows"></div>';
    box.querySelector('.pname').value = pg.name;
    box.querySelector('.rows').append(...pg.buttons.map(buttonRow));
    sortable(box.querySelector('.rows'), '.snip');
    box.querySelector('.addBtn').addEventListener('click', () => {
      const rows = box.querySelector('.rows');
      if (rows.children.length >= MAX_BUTTONS) { alert(`한 페이지에 단추는 ${MAX_BUTTONS}개까지예요. 페이지를 하나 더 만들어 주세요.`); return; }
      rows.append(buttonRow());
    });
    box.querySelector('.delPage').addEventListener('click', () => box.remove());
    moveButtons(box, box.querySelector('.pup'), box.querySelector('.pdown'));
    return box;
  }

  function render(container, custom) {
    container.replaceChildren(...custom.map((pg, i) => pageBox(pg, i)));
    sortable(container, '.cpage');
  }

  function addPage(container) {
    const n = container.querySelectorAll('.cpage').length + 1;
    if (n > MAX_PAGES) { alert(`내 단추 페이지는 ${MAX_PAGES}개까지예요.`); return; }
    container.append(pageBox({ name: `내 단추 ${n}`, buttons: [] }, ''));
  }

  /** 편집 칸 → {custom, pages} (지운 페이지는 빼고, 새 페이지는 켜서) */
  function collect(container, oldPages) {
    const boxes = [...container.querySelectorAll('.cpage')];
    const custom = boxes.map((box) => ({
      name: box.querySelector('.pname').value.trim(),
      buttons: [...box.querySelectorAll('.snip')].map((r) => ({
        label: r.querySelector('.label').value.trim(),
        type: r.querySelector('.type').value,
        value: r.querySelector('.value').value.trim(),
        enter: !!r.querySelector('.enter')?.checked,
      })).filter((b) => b.value),
    }));
    const newIndex = new Map(boxes.map((box, i) => [box.dataset.orig, i]));
    const pages = oldPages
      .map((p) => (p.startsWith('c') ? (newIndex.has(p.slice(1)) ? `c${newIndex.get(p.slice(1))}` : null) : p))
      .filter(Boolean);
    boxes.forEach((box, i) => { if (box.dataset.orig === '') pages.push(`c${i}`); });
    return { custom, pages };
  }

  return { render, addPage, collect, sortable, dragHandle, setupInput };
})();
