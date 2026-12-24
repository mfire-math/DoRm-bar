// 일과표: 붙여넣은 글(엑셀 복사·사진 글자 복사)에서 교시·시각·요일별 과목을 읽고, 지금 몇 교시인지 셈
// 설정 창(읽기)과 막대(지금 교시)가 함께 씀
(() => {
  const DAY_NAMES = ['월', '화', '수', '목', '금'];
  // 08:40~09:30 · 8시40분-9시30분 · 08:40<탭>09:30(엑셀 칸이 따로) 모두
  // 12-24: 공백이 겹치지 않게(긴 공백에서 멈춤 방지), '분'은 뒤에 한글이 없을 때만(09:30 분석화학)
  // 공백 = 빈칸·탭·NBSP·전각 공백, 두 시각 사이엔 구분자(~·-) 또는 공백이 꼭 있어야 함
  const W = '[ \\t\\u00a0\\u3000]';
  const T = `(\\d{1,2})${W}*[:시.]${W}*(\\d{2})(?:${W}*분(?![가-힣]))?`;
  const RANGE = new RegExp(`${T}(?:${W}*[~\\-–—〜]${W}*|${W}+)${T}`);
  const PERIOD = /(\d{1,2})\s*교시/;
  const AFTERNOON_BEFORE = 7;   // 1:10처럼 7시 전 시각은 오후(13:10)로 봄

  const hhmm = (h, m) => {
    let hh = Number(h);
    if (hh < AFTERNOON_BEFORE) hh += 12;
    return hh > 23 || Number(m) > 59 ? null : `${String(hh).padStart(2, '0')}:${m}`;
  };
  const dayOf = (cell) => DAY_NAMES.findIndex((d) => cell === d || cell === `${d}요일`);
  const cellsOf = (line) => (line.includes('\t') ? line.split('\t') : line.split(/\s+/)).map((c) => c.trim());

  /** 붙여넣은 글 → {bells: [{label, start, end}], subj: [[월~금 과목]], days: 찾은 요일 수} */
  function parse(text) {
    const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
    let header = null;   // 요일 칸 위치: [{col, day}]
    const bells = [], subj = [];
    for (const line of lines) {
      const cells = cellsOf(line);
      const dayCols = cells.map((c, col) => ({ col, day: dayOf(c) })).filter((x) => x.day >= 0);
      if (dayCols.length >= 3 && !RANGE.test(line)) { header = dayCols; continue; }
      const m = line.match(RANGE);
      if (!m) continue;
      const start = hhmm(m[1], m[2]), end = hhmm(m[3], m[4]);
      if (!start || !end || start >= end) continue;
      const p = line.match(PERIOD);
      const first = cells[0] || '';
      const label = p ? `${Number(p[1])}교시` : /^\d{1,2}$/.test(first) ? `${Number(first)}교시` : (/^[가-힣]{1,4}$/.test(first) ? first : `${bells.length + 1}교시`);
      const row = ['', '', '', '', ''];
      if (header) fillSubjects(row, line, cells, header, m[0]);
      bells.push({ label, start, end });
      subj.push(row);
    }
    // 시각 순서대로
    const order = bells.map((b, i) => i).sort((a, b) => (bells[a].start < bells[b].start ? -1 : 1));
    return { bells: order.map((i) => bells[i]), subj: order.map((i) => subj[i]), days: header ? header.length : 0 };
  }

  /** 요일 칸의 과목 채우기: 탭으로 나뉜 표는 같은 칸 위치, 아니면(사진 글자) 교시·시각을 뺀 나머지를 차례로 */
  function fillSubjects(row, line, cells, header, rangeText) {
    if (line.includes('\t')) {
      header.forEach(({ col, day }) => {
        const c = cells[col] || '';
        if (!RANGE.test(c) && !PERIOD.test(c)) row[day] = c.slice(0, 20);
      });
      return;
    }
    const rest = line.replace(rangeText, ' ').replace(PERIOD, ' ').trim().split(/\s+/).filter(Boolean);
    if (/^\d{1,2}$/.test(rest[0]) && rest.length === header.length + 1) rest.shift();   // 맨 앞 교시 번호
    if (rest.length === header.length) header.forEach(({ day }, i) => { row[day] = rest[i].slice(0, 20); });
  }

  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

  /** 지금 상태 → {label, value} 또는 null(주말·일과표 없음·마지막 교시 뒤) */
  function now(school, date = new Date()) {
    const wd = date.getDay();
    const bells = school?.bells || [];
    if (wd === 0 || wd === 6 || !bells.length) return null;
    const cur = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
    const subject = (i) => school.subj?.[i]?.[wd - 1] || '';
    const name = (i) => [bells[i].label, subject(i)].filter(Boolean).join(' ');
    const left = (t) => `${Math.max(1, Math.ceil(toMin(t) - cur))}분`;
    const i = bells.findIndex((b) => toMin(b.start) <= cur && cur < toMin(b.end));
    if (i >= 0) return { label: name(i), value: `${left(bells[i].end)} 남음`, on: true };
    const n = bells.findIndex((b) => cur < toMin(b.start));
    if (n < 0) return null;
    if (n === 0) return { label: name(0), value: `${bells[0].start} 시작`, on: false };
    return { label: `다음 ${name(n)}`, value: `${left(bells[n].start)} 뒤`, on: false };
  }

  const api = { parse, now, DAY_NAMES };
  if (typeof window !== 'undefined') window.School = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
