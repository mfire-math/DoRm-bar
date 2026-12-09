// 설정 창 — 내 단추 페이지 편집(글자·단축키·열기·웹 주소)
window.ButtonEditor = (() => {
  const MAX_BUTTONS = 30;
  const MAX_PAGES = 6;   // config.js MAX_CUSTOM_PAGES와 같게(넘으면 저장할 때 뒤쪽이 잘림)
  const TYPES = [['text', '글자'], ['key', '단축키'], ['app', '열기'], ['url', '웹 주소']];
  const PLACEHOLDER = { text: '넣을 글자', key: '여기를 누르고 키 조합 누르기(Tab은 다음 칸)', app: '앱·파일·폴더(오른쪽 📂)', url: 'https://…' };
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
    row.innerHTML = '<input class="label" placeholder="단추 이름"><select class="type"></select><input class="value"><span class="extra"></span><span class="mv"><button class="up" title="위로">↑</button><button class="down" title="아래로">↓</button></span><button class="del" title="지우기">✕</button>';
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

  /** 종류에 맞게 값 칸 안내·엔터 체크·📂 단추를 바꿈 */
  function setupType(row, b) {
    const type = row.querySelector('.type').value;
    const input = row.querySelector('.value');
    const extra = row.querySelector('.extra');
    input.placeholder = PLACEHOLDER[type];
    input.readOnly = type === 'key';
    extra.replaceChildren();
    if (type === 'text') {
      extra.innerHTML = '<label><input type="checkbox" class="enter"> 엔터</label>';
      extra.querySelector('.enter').checked = !!b.enter;
    } else if (type === 'app') {
      const pick = document.createElement('button');
      pick.textContent = '📂';
      pick.title = '고르기';
      pick.addEventListener('click', async () => { const p = await window.dorm.pickApp(); if (p) input.value = p; });
      extra.append(pick);
    }
  }

  // 단축키 칸: 누른 조합을 그대로 기록
  document.addEventListener('keydown', (e) => {
    const input = e.target.closest?.('.snip .value');
    if (!input || input.closest('.snip').querySelector('.type').value !== 'key') return;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) return;   // Tab·Shift+Tab은 다음 칸으로
    e.preventDefault();
    const combo = comboFromEvent(e);
    if (combo) input.value = combo;
  }, true);

  /** ↑↓: 같은 목록 안에서 한 칸 위·아래로(저장할 때 이 순서대로 저장됨) */
  function moveButtons(el, up, down) {
    up.addEventListener('click', () => { const p = el.previousElementSibling; if (p) p.before(el); });
    down.addEventListener('click', () => { const n = el.nextElementSibling; if (n) n.after(el); });
  }

  function pageBox(pg, orig) {
    const box = document.createElement('div');
    box.className = 'cpage';
    box.dataset.orig = orig;   // 원래 몇 번째 페이지였는지(켜 둔 페이지 목록을 맞추려고)
    box.innerHTML = '<div class="cpage-head"><input class="pname" placeholder="페이지 이름"><button class="addBtn">+ 단추</button><button class="pup" title="페이지 위로">↑</button><button class="pdown" title="페이지 아래로">↓</button><button class="delPage" title="페이지 지우기">🗑</button></div><div class="rows"></div>';
    box.querySelector('.pname').value = pg.name;
    box.querySelector('.rows').append(...pg.buttons.map(buttonRow));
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

  return { render, addPage, collect };
})();
