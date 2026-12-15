/* ==========================================================================
   Основы физики и оптики — интерактивная оптическая скамья.
   Раздел разделён на два блока:
     1. Свойства лазерного излучения (когерентность, монохроматичность, направленность);
     2. Оптические явления (отражение, преломление, дисперсия, фокусировка,
        дифракция, интерференция, рассеяние, поляризация).
   Все схемы — строгая геометрическая оптика: законы отражения и преломления
   (Снеллиус), тонкая линза (1/s + 1/s' = 1/f), Малус/ось поляризатора,
   дисперсия по формуле Коши n(λ) = A + B/λ². Каждый ползунок перерисовывает
   canvas немедленно.
   ========================================================================== */
(function () {
  'use strict';
  const NDTP = window.NDTP = window.NDTP || {}, C = NDTP.core;
  if (!C) return;
  const { $, esc } = C;
  const canvas = $('#physCanvas'), controls = $('#physControls');
  if (!canvas || !controls) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height, CY = 260;   // главная оптическая ось

  const state = {
    mode: 'mono', wavelength: 532, angle: 35, pair: 'ag', source: 'white',
    focusMode: 'A', focus: 45, obj: 60, slit: 42, phase: 0, polar: 35,
  };

  /* ------------------------------------------------------------------ блоки */
  const SECTIONS = [
    { title: '1. Свойства лазерного излучения', modes: [
      ['coherent', 'Когерентность'], ['mono', 'Монохроматичность'], ['diverge', 'Направленность'],
    ] },
    { title: '2. Оптические явления (взаимодействие света со средой)', modes: [
      ['reflect', 'Отражение'], ['refract', 'Преломление и отражение'], ['disperse', 'Дисперсия'],
      ['focus', 'Фокусировка'], ['diffract', 'Дифракция'], ['interfere', 'Интерференция'],
      ['diffuse', 'Рассеяние'], ['polarize', 'Поляризация'],
    ] },
  ];
  const modeLabel = (id) => { for (const s of SECTIONS) for (const [k, v] of s.modes) if (k === id) return v; return id; };
  const MEDIA = {
    ag: ['Воздух → Стекло', 1.00, 1.50],
    aw: ['Воздух → Вода', 1.00, 1.33],
    ga: ['Стекло → Воздух', 1.50, 1.00],
    wa: ['Вода → Воздух', 1.33, 1.00],
  };
  const SOURCES = { white: 'Белый свет (смесь длин волн)', '532': 'Лазер 532 нм (зелёный)', '650': 'Лазер 650 нм (красный)' };
  const cauchy = (nm) => 1.504 + 4200 / (nm * nm);       // показатель преломления стекла по Коши

  /* ------------------------------------------------------------- элементы UI */
  let num = 0;
  const phenomenonBtn = (id, label) => `<button type="button" class="phenomenon ${id === state.mode ? 'active' : ''}" data-phenomenon="${id}"><span>${String(++num).padStart(2, '0')}</span>${label}</button>`;
  controls.innerHTML = `
    <h2>Виртуальный эксперимент</h2>
    <p class="physics-instruction">Выберите явление в одном из двух блоков, затем меняйте параметры и наблюдайте, как мгновенно меняется ход луча.</p>
    ${SECTIONS.map((sec) => `<div class="phys-section"><h3 class="phys-sec-title">${esc(sec.title)}</h3><div class="phenomena-grid">${sec.modes.map(([id, label]) => phenomenonBtn(id, label)).join('')}</div></div>`).join('')}
    <div class="physics-parameters">
      <div class="pctl" data-for="angle"><label for="ph-angle">Угол падения α <output id="ph-angle-out"></output></label><input id="ph-angle" type="range" min="0" max="85" value="35"></div>
      <div class="pctl" data-for="pair"><label for="ph-pair">Пара сред (закон Снеллиуса)</label>
        <select id="ph-pair">${Object.entries(MEDIA).map(([k, v]) => `<option value="${k}" ${k === 'ag' ? 'selected' : ''}>${v[0]} · ${fmt2(v[1])} → ${fmt2(v[2])}</option>`).join('')}</select></div>
      <div class="pctl" data-for="source"><label for="ph-source">Источник света</label>
        <select id="ph-source">${Object.entries(SOURCES).map(([k, v]) => `<option value="${k}" ${k === 'white' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="pctl" data-for="focusMode"><label>Режим фокусировки</label>
        <span class="seg">
          <button type="button" class="${state.focusMode === 'A' ? 'active' : ''}" data-focus-mode="A">А · Параллельный пучок</button>
          <button type="button" class="${state.focusMode === 'B' ? 'active' : ''}" data-focus-mode="B">Б · Построение AB</button>
        </span></div>
      <div class="pctl" data-for="focus"><label for="ph-focus">Фокусное расстояние F <output id="ph-focus-out"></output></label><input id="ph-focus" type="range" min="25" max="85" value="45"></div>
      <div class="pctl" data-for="obj"><label for="ph-obj">Положение предмета AB (s) <output id="ph-obj-out"></output></label><input id="ph-obj" type="range" min="10" max="90" step="0.5" value="60"></div>
      <div class="pctl" data-for="wavelength"><label for="ph-wavelength">Длина волны <output id="ph-wavelength-out"></output></label><input id="ph-wavelength" type="range" min="0" max="100000" step="1" value="34200"></div>
      <div class="pctl" data-for="slit"><label for="ph-slit">Ширина щели <output id="ph-slit-out"></output></label><input id="ph-slit" type="range" min="12" max="90" value="42"></div>
      <div class="pctl" data-for="phase"><label for="ph-phase">Сдвиг фаз <output id="ph-phase-out"></output></label><input id="ph-phase" type="range" min="0" max="100" value="0"></div>
      <div class="pctl" data-for="polar"><label for="ph-polar">Ось поляризатора <output id="ph-polar-out"></output></label><input id="ph-polar" type="range" min="0" max="180" value="35"></div>
    </div>
    <div class="physics-hint" id="phHint"></div>`;

  const out = $('#physResults'), explain = $('#physExplain'), legend = $('#physLegend');
  legend.innerHTML = '<span><i style="background:#c94f3d"></i>Луч света</span><span><i style="background:#66775e"></i>Нормаль / ось</span><span><i style="background:#879a66"></i>Оптическая среда</span><span>Цвета спектра — условные; ИК показывается отдельным условным цветом</span>';

  const NEED = {
    angle: ['reflect', 'refract'], pair: ['refract'], source: ['disperse'],
    focusMode: ['focus'], focus: ['focus'], obj: ['focus'],
    wavelength: ['mono', 'diffract', 'interfere', 'coherent'], slit: ['diffract'],
    phase: ['interfere', 'coherent'], polar: ['polarize'],
  };
  function setInputVisibility() {
    for (const el of controls.querySelectorAll('[data-for]')) {
      const key = el.dataset.for;
      let vis = (NEED[key] || []).includes(state.mode);
      if (state.mode === 'focus' && key === 'focus') vis = state.focusMode === 'A';   // режим А — кривизна линзы
      if (state.mode === 'focus' && key === 'obj') vis = state.focusMode === 'B';     // режим Б — предмет AB
      el.hidden = !vis;
    }
  }

  function fmt1(x) { return (Math.round(x * 10) / 10).toFixed(1).replace('.', ','); }
  function fmt2(x) { return x.toFixed(2).replace('.', ','); }
  /* Ползунок длины волны хранит «позицию» (0…100000), а не сами нанометры:
     видимый диапазон получает 90 % хода ползунка — линия спектра в видимом
     движется медленно, в ИК (10 % хода) — быстро; раньше было наоборот. */
  const wlPosToNm = (p) => {
    p = Math.max(0, Math.min(100000, p));
    return p <= 90000 ? 380 + (p / 90000) * 400 : 780 + ((p - 90000) / 10000) * 9820;
  };
  const wlNmToPos = (nm) => (nm <= 780 ? ((nm - 380) / 400) * 90000 : 90000 + ((nm - 780) / 9820) * 10000);

  function getInput() {
    state.angle = +$('#ph-angle').value;
    state.wavelength = Math.round(wlPosToNm(+$('#ph-wavelength').value));
    state.focus = +$('#ph-focus').value;
    state.obj = +$('#ph-obj').value;
    state.slit = +$('#ph-slit').value;
    state.phase = +$('#ph-phase').value;
    state.polar = +$('#ph-polar').value;
    state.pair = $('#ph-pair').value;
    state.source = $('#ph-source').value;
    const fm = controls.querySelector('[data-focus-mode].active');
    state.focusMode = fm ? fm.dataset.focusMode : 'A';
    $('#ph-angle-out').textContent = state.angle + '°';
    $('#ph-wavelength-out').textContent = state.wavelength > 780 ? state.wavelength + ' нм · невидимый' : state.wavelength + ' нм';
    $('#ph-focus-out').textContent = state.focus + ' см';
    $('#ph-obj-out').textContent = state.obj + ' см';
    $('#ph-slit-out').textContent = state.slit + ' мкм';
    $('#ph-phase-out').textContent = state.phase + '%';
    $('#ph-polar-out').textContent = state.polar + '°';
  }

  /* ------------------------------------------------------- чертёжные примитивы */
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function line(x1, y1, x2, y2, color, width = 4, dash = []) {
    ctx.beginPath(); ctx.setLineDash(dash);
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.setLineDash([]);
  }
  function dot(x, y, color, r = 6) { ctx.beginPath(); ctx.fillStyle = color; ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  let labelSpots = [];
  function label(text, x, y, color = '#39443a', size = 15, weight = 600, align = 'left') {
    ctx.fillStyle = color; ctx.font = `${weight} ${size}px system-ui`;
    ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    const tw = ctx.measureText(text).width;
    const lx = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x;
    labelSpots.push({ x: lx, y: y - size * 0.8, w: tw, h: size });
    ctx.fillText(text, x, y);
    ctx.textAlign = 'left';
  }
  /* подпись с фоном — текст никогда не ложится на линии «голым»;
     если плашка пересекается с уже поставленной — сдвигается в свободное место */
  function chip(text, x, y, opt = {}) {
    const size = opt.size || 13, weight = opt.weight || 700;
    const color = opt.color || '#24352a', bg = opt.bg || 'rgba(248,247,241,.9)';
    const border = opt.border || 'rgba(65,80,65,.28)', align = opt.align || 'left';
    ctx.font = `${weight} ${size}px system-ui`;
    const tw = ctx.measureText(text).width, padX = 7, padY = 4;
    const bw = tw + padX * 2, bh = size + padY * 2;
    let bx = align === 'center' ? x - bw / 2 : align === 'right' ? x - bw : x;
    let by = y - bh / 2;
    // --- анти-слипание: ищем ближайшее свободное место ---
    const pad = 9;
    const free = (X, Y) => {
      if (X < 4 || Y < 4 || X + bw > W - 4 || Y + bh > H - 4) return false;
      return !chipSpots.some((r) => X < r.x + r.w + pad && X + bw + pad > r.x &&
                                      Y < r.y + r.h + pad && Y + bh + pad > r.y);
    };
    if (!free(bx, by)) {
      const offs = [];
      for (const dy of [bh + 9, -(bh + 9), 2 * (bh + 9), -2 * (bh + 9), 3 * (bh + 9), -3 * (bh + 9)]) {
        offs.push([0, dy], [16, dy], [-16, dy], [34, dy], [-34, dy]);
      }
      for (const dx of [0, 16, -16, 34, -34, 52, -52]) offs.push([dx, 0]);
      let found = false;
      for (const [dx, dy] of offs) {
        if (free(bx + dx, by + dy)) { bx += dx; by += dy; found = true; break; }
      }
      if (!found) {   // последний шанс — прижать к краю холста
        bx = Math.max(4, Math.min(bx, W - 4 - bw));
        by = Math.max(4, Math.min(by, H - 4 - bh));
      }
    }
    chipSpots.push({ x: bx, y: by, w: bw, h: bh });
    // --- отрисовка ---
    rr(bx, by, bw, bh, 6); ctx.fillStyle = bg; ctx.fill();
    ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = color; ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + padX, by + bh / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }
  function arrow(x1, y1, x2, y2, color, width = 4, head = 12) {
    line(x1, y1, x2, y2, color, width);
    const a = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath(); ctx.fillStyle = color;
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(a - 0.42), y2 - head * Math.sin(a - 0.42));
    ctx.lineTo(x2 - head * Math.cos(a + 0.42), y2 - head * Math.sin(a + 0.42));
    ctx.closePath(); ctx.fill();
  }
  /* двунаправленная стрелка (вектор E) */
  function darrow(x1, y1, x2, y2, color, width = 3, head = 9) {
    arrow(x1, y1, x2, y2, color, width, head);
    const a = Math.atan2(y1 - y2, x1 - x2);
    ctx.beginPath(); ctx.fillStyle = color;
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - head * Math.cos(a - 0.42), y1 - head * Math.sin(a - 0.42));
    ctx.lineTo(x1 - head * Math.cos(a + 0.42), y1 - head * Math.sin(a + 0.42));
    ctx.closePath(); ctx.fill();
  }
  /* дуга угла между двумя направлениями (углы — в радианах, canvas-система) */
  function angArc(cx, cy, r, a1, a2, color, width = 2) {
    let d = a2 - a1;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.arc(cx, cy, r, a1, a1 + d, d < 0);
    ctx.stroke();
    return a1 + d / 2;   // направление на середину дуги — для подписи
  }
  /* пересечение луча p+t·d с отрезком a→b (или null) */
  function raySeg(px, py, dx, dy, ax, ay, bx, by) {
    const ex = bx - ax, ey = by - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((ax - px) * ey - (ay - py) * ex) / den;
    const s = ((ax - px) * dy - (ay - py) * dx) / den;
    if (t > 1e-6 && s >= -1e-6 && s <= 1 + 1e-6) return { x: px + t * dx, y: py + dy, t, s };
    return null;
  }
  /* преломление единичного вектора I на нормаль N (наружу), eta = n1/n2; null — ТПВ */
  function refractVec(ix, iy, nx, ny, eta) {
    const cosi = -(ix * nx + iy * ny);
    const k = 1 - eta * eta * (1 - cosi * cosi);
    if (k < 0) return null;
    const f = eta * cosi - Math.sqrt(k);
    return { x: eta * ix + f * nx, y: eta * iy + f * ny };
  }
  function beamColor(nm) {
    if (nm < 380) return '#8a55c9';
    if (nm < 450) return '#5b5be0';
    if (nm < 495) return '#3d6fd9';
    if (nm < 570) return '#3aa655';
    if (nm < 590) return '#b8b23a';
    if (nm < 620) return '#e08b3a';
    if (nm <= 780) return '#e0453a';
    return '#8a4b3a';   // ИК — условный цвет
  }
  let chipSpots = [];               // занятые плашки — чтобы не слипались
  function drawBase() {
    chipSpots = []; labelSpots = [];
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f8f7f1'; ctx.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 50) line(x, 0, x, H, 'rgba(65,80,65,.07)', 1);
    for (let y = 0; y < H; y += 50) line(0, y, W, y, 'rgba(65,80,65,.07)', 1);
    ctx.fillStyle = '#475648'; ctx.fillRect(55, 440, 990, 8);
    for (let x = 90; x < 1050; x += 48) { ctx.fillStyle = '#96a28f'; ctx.fillRect(x, 448, 3, 12); }
    label('ОПТИЧЕСКАЯ СКАМЬЯ', 60, 485, '#697567', 12, 700);
  }

  /* ============================================================ 1. Когерентность */
  function drawCoherent() {
    const col = beamColor(state.wavelength);
    const phase = state.phase / 100 * Math.PI * 2;
    // верхняя кривая — некогерентный источник (случайные фазы), нижняя — лазер
    const yTop = 165, yBot = 345;
    chip('НЕКОГЕРЕНТНЫЙ ИСТОЧНИК (лампа): фазы «плавают»', 90, 60, { align: 'left' });
    ctx.strokeStyle = 'rgba(164,83,65,.75)'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let x = 90; x <= 1010; x += 4) {
      const ph = x / 46 + Math.sin(x / 90) * 2.2 + Math.cos(x / 37) * 1.4;
      const y = yTop + Math.sin(ph) * 42 * (0.75 + 0.25 * Math.sin(x / 130));
      x === 90 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    chip('КОГЕРЕНТНЫЙ ПУЧОК (ЛАЗЕР): постоянная разность фаз', 90, 415, { align: 'left' });
    ctx.strokeStyle = col; ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 90; x <= 1010; x += 4) {
      const y = yBot + Math.sin(x / 46 + phase) * 46;
      x === 90 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    // маркер фазы
    const xm = 550;
    line(xm, 90, xm, 410, 'rgba(65,80,65,.4)', 2, [6, 6]);
    const yT = yTop + Math.sin(xm / 46 + Math.sin(xm / 90) * 2.2 + Math.cos(xm / 37) * 1.4) * 42 * (0.75 + 0.25 * Math.sin(xm / 130));
    const yB = yBot + Math.sin(xm / 46 + phase) * 46;
    dot(xm, yT, '#a95f4e', 5); dot(xm, yB, col, 5);
    chip('Δφ = ' + fmt1(state.phase * 3.6) + '°', xm + 10, (yT + yB) / 2, {});
    return {
      hint: 'Когерентные волны сохраняют постоянную разность фаз во времени и пространстве — именно это позволяет лазерному лучу оставаться «сплошным» и сфокусированным. У лампы фазы случайны, поэтому сложение даёт лишь некогерентное свечение.',
      rows: [['Сдвиг фаз (лазер)', fmt1(state.phase * 3.6) + '°'], ['Тип источника', 'лазер — когерентный; лампа — некогерентный']],
    };
  }

  /* ======================================================== 2. Монохроматичность */
  function drawMono() {
    const nm = state.wavelength;
    const col = beamColor(nm);
    const y0 = 330;
    // шкала: УФ 180–380 → 70..150, видимое 380–780 → 150..850, ИК 780–10600 → 850..1020 (лог.)
    const map = (l) => {
      if (l <= 380) return 70 + (l - 180) / 200 * 80;
      if (l <= 780) return 150 + (l - 380) / 400 * 700;
      return 850 + (Math.log10(l) - Math.log10(780)) / (Math.log10(10600) - Math.log10(780)) * 170;
    };
    // непрерывный спектр лампы
    const grad = ctx.createLinearGradient(150, 0, 850, 0);
    grad.addColorStop(0, '#7c3aed'); grad.addColorStop(0.18, '#3d6fd9'); grad.addColorStop(0.38, '#3aa655');
    grad.addColorStop(0.58, '#d9c23a'); grad.addColorStop(0.78, '#e08b3a'); grad.addColorStop(1, '#e0453a');
    ctx.fillStyle = grad; ctx.fillRect(150, y0 - 10, 700, 20);
    ctx.fillStyle = 'rgba(120,130,140,.25)'; ctx.fillRect(70, y0 - 10, 80, 20); ctx.fillRect(850, y0 - 10, 170, 20);
    line(70, y0, 1020, y0, '#66775e', 2);
    for (const t of [400, 500, 600, 700]) { const x = map(t); line(x, y0 + 10, x, y0 + 18, '#66775e', 2); label(t + '', x, y0 + 34, '#697567', 12, 600, 'center'); }
    label('нм', 1030, y0 + 34, '#697567', 12, 600);
    chip('УФ', 110, y0 + 64, { align: 'center', size: 11 }); chip('ВИДИМОЕ', 500, y0 + 64, { align: 'center', size: 11 }); chip('ИК', 935, y0 + 64, { align: 'center', size: 11 });
    // кривая яркости лампы — широкий непрерывный «холм»
    ctx.beginPath(); ctx.moveTo(150, y0 - 10);
    for (let x = 150; x <= 850; x += 5) {
      const u = (x - 430) / 300;
      ctx.lineTo(x, y0 - 10 - 120 * Math.exp(-u * u));
    }
    ctx.lineTo(850, y0 - 10); ctx.closePath();
    ctx.fillStyle = 'rgba(224,139,58,.22)'; ctx.fill();
    ctx.strokeStyle = 'rgba(180,110,50,.8)'; ctx.lineWidth = 2.5; ctx.stroke();
    chip('ЛАМПА: непрерывный спектр (ширина линий ≈ сотни нм)', 96, 56, {});
    chip('яркость лампы', 96, 94, { size: 12, weight: 600, color: '#697567' });
    // лазерная линия
    const lx = map(nm);
    const visible = nm >= 380 && nm <= 780;
    ctx.save();
    ctx.shadowColor = col; ctx.shadowBlur = 12;
    line(lx, y0 - 8, lx, y0 - 190, col, 5);
    ctx.restore();
    dot(lx, y0 - 190, col, 6);
    const right = lx > 620;
    chip('ЛАЗЕР: одна λ = ' + nm + ' нм · ширина линии ≈ единицы нм', right ? lx - 12 : lx + 14, y0 - 206, { color: '#24352a', align: right ? 'right' : 'left' });
    if (!visible) chip('невидимое излучение', right ? lx - 12 : lx + 14, y0 - 56, { color: '#8a4b3a', align: right ? 'right' : 'left' });
    return {
      hint: 'Монохроматичность — свет лазера состоит практически из одной длины волны (узкая спектральная линия), тогда как лампа излучает непрерывный спектр сразу многих волн. Узкая линия даёт возможность точно подбирать длину волны под материал и СИЗ.',
      rows: [['Длина волны лазера', nm + ' нм' + (visible ? ' · видимое' : ' · невидимое излучение')],
             ['Ширина линии', 'единицы нм (лазер) против сотен нм (лампа)']],
    };
  }

  /* ============================================================ 3. Направленность */
  function drawDiverge() {
    // фонарь — широкий конус; лазер — почти параллельный пучок
    const y1 = 150, y2 = 350, x0 = 150, xEnd = 1010;
    // фонарь
    ctx.fillStyle = 'rgba(224,139,58,.16)';
    ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(xEnd, y1 - 150); ctx.lineTo(xEnd, y1 + 150); ctx.closePath(); ctx.fill();
    line(x0, y1, xEnd, y1 - 150, '#c98b3a', 3);
    line(x0, y1, xEnd, y1 + 150, '#c98b3a', 3);
    rr(x0 - 60, y1 - 22, 56, 44, 8); ctx.fillStyle = '#586b59'; ctx.fill();
    chip('ФОНАРЬ: расхождение десятки градусов', x0 - 60, y1 - 48, {});
    line(xEnd, y1 - 150, xEnd, y1 + 150, '#c98b3a', 5);
    chip('пятно растёт с расстоянием', xEnd - 10, y1 + 172, { align: 'right' });
    // лазер
    ctx.save(); ctx.shadowColor = beamColor(state.wavelength); ctx.shadowBlur = 8;
    line(x0, y2, xEnd, y2 - 4, beamColor(state.wavelength), 3.5);
    line(x0, y2, xEnd, y2 + 4, beamColor(state.wavelength), 3.5);
    ctx.restore();
    rr(x0 - 60, y2 - 18, 56, 36, 8); ctx.fillStyle = '#41634d'; ctx.fill();
    ctx.fillStyle = beamColor(state.wavelength); ctx.fillRect(x0 - 6, y2 - 3, 10, 6);
    chip('ЛАЗЕР: расхождение ~1 мрад (≈0,06°)', x0 - 60, y2 - 44, {});
    line(xEnd, y2 - 6, xEnd, y2 + 6, beamColor(state.wavelength), 5);
    chip('пятно почти не растёт', xEnd - 10, y2 + 30, { align: 'right' });
    // общая линейка расстояния
    line(x0, 424, xEnd, 424, '#66775e', 2);
    chip('одинаковое расстояние', (x0 + xEnd) / 2, 424, { align: 'center', bg: 'rgba(248,247,241,.9)' });
    return {
      hint: 'Направленность — ключевое свойство лазера: луч расходится на доли градуса, поэтому пятно на большом расстоянии остаётся маленьким, а плотность мощности высокой. У фонаря угол расхождения составляет десятки градусов.',
      rows: [['Расхождение лазера', '≈1 мрад (0,06°)'], ['Расхождение фонаря', '≈20–40°']],
    };
  }

  /* ================================================================ 4. Отражение */
  function drawReflect() {
    const a = state.angle * Math.PI / 180;
    const col = beamColor(state.wavelength);
    const hx = 580, hy = CY;
    // нормаль: направление к источнику — под углом α к падающему лучу (1,0)
    const nx = -Math.cos(a), ny = -Math.sin(a);
    // поверхность зеркала ⊥ нормали
    const tx = -ny, ty = nx;
    line(hx - tx * 130, hy - ty * 130, hx + tx * 130, hy + ty * 130, '#566b57', 10);
    // нормаль (пунктир в обе стороны)
    line(hx + nx * 150, hy + ny * 150, hx - nx * 150, hy - ny * 150, '#66775e', 2, [7, 6]);
    chip('нормаль', hx + nx * 150 + (nx > 0 ? 8 : -8), hy + ny * 150, { align: nx > 0 ? 'left' : 'right', size: 12 });
    // падающий луч (горизонтально слева)
    arrow(95, hy, hx, hy, col, 5);
    chip('падающий луч', 100, hy - 24, {});
    // отражённый: r = I − 2(I·n)n
    const idotn = 1 * nx + 0 * ny;
    const rx = 1 - 2 * idotn * nx, ry = 0 - 2 * idotn * ny;
    let tR = 330;
    if (ry < 0) tR = Math.min(tR, (20 - hy) / ry);
    if (rx < 0) tR = Math.min(tR, (20 - hx) / rx); else tR = Math.min(tR, (W - 20 - hx) / rx);
    if (ry > 0) tR = Math.min(tR, (425 - hy) / ry);
    if (!(tR > 60)) tR = 60;
    arrow(hx, hy, hx + rx * tR, hy + ry * tR, col, 5);
    const mR = 0.72;
    chip('отражённый луч', hx + rx * tR * mR - ry * 22, hy + ry * tR * mR + rx * 22, { align: 'center' });
    dot(hx, hy, '#b78355', 7);
    // дуги углов α и γ
    const aNorm = Math.atan2(ny, nx);                       // направление нормали «к источнику»
    const aInc = Math.atan2(0, -1);                         // от точки к источнику: (−1,0)
    const aRef = Math.atan2(ry, rx);
    if (state.angle >= 8) {
      const m1 = angArc(hx, hy, 58, aNorm, aInc, '#a3483d', 2);
      chip('α = ' + fmt1(state.angle) + '°', hx + Math.cos(m1) * 84 - Math.sin(m1) * 15, hy + Math.sin(m1) * 84 + Math.cos(m1) * 15, { color: '#a3483d', align: 'center' });
      if (state.angle >= 15) {
        const m2 = angArc(hx, hy, 58, aNorm, aRef, '#3a6fd9', 2);
        chip('γ = ' + fmt1(state.angle) + '°', hx + Math.cos(m2) * 84 - Math.sin(m2) * 15, hy + Math.sin(m2) * 84 + Math.cos(m2) * 15, { color: '#3a6fd9', align: 'center' });
      }
    } else {
      chip('α = γ = ' + fmt1(state.angle) + '° (нормальное падение)', hx + 20, hy - 56, { color: '#a3483d' });
    }
    chip('зеркало', hx + tx * 145, hy + ty * 145 + (Math.abs(ty) < 0.3 ? (ty >= 0 ? 24 : -16) : 6), { align: 'center', size: 12 });
    return {
      hint: 'Закон отражения: угол падения α равен углу отражения γ, а падающий луч, нормаль и отражённый луч лежат в одной плоскости. Нормаль перпендикулярна поверхности зеркала — углы отсчитываются именно от неё.',
      rows: [['Угол падения α', fmt1(state.angle) + '°'], ['Угол отражения γ', fmt1(state.angle) + '°'], ['Условие', 'α = γ (закон отражения)']],
    };
  }

  /* =================================================== 5. Преломление (Снеллиус) */
  function drawRefract() {
    const [, n1, n2] = MEDIA[state.pair];
    const a = state.angle * Math.PI / 180;
    const col = beamColor(state.wavelength);
    const iy = 290, ix = 550;
    // среда 2 (ниже границы)
    ctx.fillStyle = n2 > n1 ? 'rgba(112,145,111,.14)' : 'rgba(112,145,111,.10)';
    ctx.fillRect(0, iy, W, 130);
    line(0, iy, W, iy, '#71846d', 3);
    chip('СРЕДА 1 · ' + MEDIA[state.pair][0].split(' → ')[0] + '  n₁ = ' + fmt2(n1), 24, 46, {});
    chip('СРЕДА 2 · ' + MEDIA[state.pair][0].split(' → ')[1] + '  n₂ = ' + fmt2(n2), 24, iy + 116, {});
    // нормаль
    line(ix, 40, ix, 410, '#66775e', 2, [7, 6]);
    chip('нормаль', ix + 10, 52, { size: 12 });
    // падающий луч: из точки падения на угол α от нормали (нормаль вверх)
    const L = 235;
    const sx = ix - L * Math.sin(a), sy = iy - L * Math.cos(a);
    arrow(sx, sy, ix, iy, col, 5);
    // отражённый (в среде 1): γ = α
    arrow(ix, iy, ix + L * Math.sin(a), iy - L * Math.cos(a), col, 4);
    // преломлённый: sinβ = (n1/n2)·sinα
    const sinB = (n1 / n2) * Math.sin(a);
    const tir = sinB > 1;
    let betaDeg = null;
    if (!tir) {
      const b = Math.asin(sinB);
      betaDeg = b * 180 / Math.PI;
      arrow(ix, iy, ix + L * Math.sin(b), iy + L * Math.cos(b), beamColor(state.wavelength), 5);
    }
    dot(ix, iy, '#b78355', 7);
    // дуги углов
    const aUp = -Math.PI / 2;
    if (state.angle >= 8) {
      const aFrom = Math.atan2(sy - iy, sx - ix);
      const m1 = angArc(ix, iy, 52, aUp, aFrom, '#a3483d', 2);
      chip('α = ' + fmt1(state.angle) + '°', ix + Math.cos(m1) * 80 - Math.sin(m1) * 15, iy + Math.sin(m1) * 80 + Math.cos(m1) * 15, { color: '#a3483d', align: 'center' });
      if (state.angle >= 15) {
        const aToRef = Math.atan2((iy - L * Math.cos(a)) - iy, (ix + L * Math.sin(a)) - ix);
        const m2 = angArc(ix, iy, 52, aUp, aToRef, '#3a6fd9', 2);
        chip('γ = ' + fmt1(state.angle) + '°', ix + Math.cos(m2) * 80 - Math.sin(m2) * 15, iy + Math.sin(m2) * 80 + Math.cos(m2) * 15, { color: '#3a6fd9', align: 'center' });
      }
    } else {
      chip('α = γ = ' + fmt1(state.angle) + '° (нормальное падение)', ix + 18, iy - 56, { color: '#a3483d' });
    }
    if (!tir) {
      const bAng = Math.asin(sinB);
      const aToRb = Math.atan2((iy + L * Math.cos(bAng)) - iy, (ix + L * Math.sin(bAng)) - ix);
      const m3 = angArc(ix, iy, 52, Math.PI / 2, aToRb, '#2f9d4f', 2);
      chip('β = ' + fmt1(betaDeg) + '°', ix + Math.cos(m3) * 80 - Math.sin(m3) * 15, iy + Math.sin(m3) * 80 + Math.cos(m3) * 15, { color: '#2f9d4f', align: 'center' });
    } else {
      const ac = Math.asin(n2 / n1) * 180 / Math.PI;
      chip('ПОЛНОЕ ВНУТРЕННЕЕ ОТРАЖЕНИЕ · αкр = ' + fmt1(ac) + '°', ix, iy + 74, { align: 'center', color: '#a3483d', bg: 'rgba(255,236,232,.95)', border: 'rgba(163,72,61,.5)' });
    }
    const rows = [
      ['Пара сред', MEDIA[state.pair][0]],
      ['Показатели преломления', 'n₁ = ' + fmt2(n1) + ' → n₂ = ' + fmt2(n2)],
      ['Угол падения α', fmt1(state.angle) + '°'],
      ['Угол отражения γ', fmt1(state.angle) + '°'],
    ];
    if (tir) {
      rows.push(['Угол преломления β', 'не существует — ТПВ']);
      rows.push(['Предельный (критический) угол', 'αкр = ' + fmt1(Math.asin(n2 / n1) * 180 / Math.PI) + '°']);
    } else {
      rows.push(['Угол преломления β', fmt1(betaDeg) + '°']);
      if (n1 > n2) rows.push(['Предельный угол (запас)', 'αкр = ' + fmt1(Math.asin(n2 / n1) * 180 / Math.PI) + '°']);
    }
    return {
      hint: tir
        ? 'Полное внутреннее отражение: луч идёт из более плотной среды в менее плотную, а угол падения превышает критический — преломлённого луча нет, весь луч отражается обратно. Критический угол: sin αкр = n₂/n₁.'
        : 'Закон Снеллиуса: sin β = (n₁/n₂)·sin α. При переходе в более плотную среду луч преломляется к нормали, в менее плотную — от нормали. Углы отсчитываются от нормали в точке падения.',
      rows,
    };
  }

  /* ================================================================ 6. Дисперсия */
  function drawDisperse() {
    // призма с углом у вершины ≈58°: для n≈1,51–1,53 внутреннее падение на
    // второй грани (39°) меньше критического (≈41°) — луч всегда выходит,
    // а разложение в спектр сохраняется
    const A = { x: 540, y: 77 }, BL = { x: 400, y: 330 }, BR = { x: 680, y: 330 };
    const inX = 80, inY = 185;
    // призма
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(BL.x, BL.y); ctx.lineTo(BR.x, BR.y); ctx.closePath();
    ctx.fillStyle = 'rgba(130,175,205,.16)'; ctx.fill();
    ctx.strokeStyle = '#6f93a8'; ctx.lineWidth = 3; ctx.stroke();
    chip('стеклянная призма', 540, 356, { align: 'center' });
    const centroid = { x: (A.x + BL.x + BR.x) / 3, y: (A.y + BL.y + BR.y) / 3 };
    const outNorm = (p, ax, ay, bx, by) => {              // наружная нормаль грани
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      let px = -dy / len, py = dx / len;
      if ((p.x - centroid.x) * px + (p.y - centroid.y) * py < 0) { px = -px; py = -py; }
      return { x: px, y: py };
    };
    const p1 = raySeg(inX, inY, 1, 0, A.x, A.y, BL.x, BL.y);
    if (!p1) return { hint: 'Пучок не попадает на грань призмы — измените источник.', rows: [['Результат', 'нет взаимодействия']] };
    const trace = (nm, color, width) => {                 // путь внутри призмы + выход по Коши
      const n = cauchy(nm);
      const N1 = outNorm(p1, A.x, A.y, BL.x, BL.y);
      const t1 = refractVec(1, 0, N1.x, N1.y, 1 / n);
      if (!t1) return null;
      const p2 = raySeg(p1.x, p1.y, t1.x, t1.y, A.x, A.y, BR.x, BR.y);
      if (!p2) return null;
      const N2 = outNorm(p2, A.x, A.y, BR.x, BR.y);
      const t2 = refractVec(t1.x, t1.y, N2.x, N2.y, n);
      if (!t2) return null;
      let tEnd = 1200;
      if (t2.x > 0) tEnd = Math.min(tEnd, (W - 24 - p2.x) / t2.x);
      if (t2.y > 0) tEnd = Math.min(tEnd, (424 - p2.y) / t2.y);
      if (t2.y < 0) tEnd = Math.min(tEnd, (26 - p2.y) / t2.y);
      if (!(tEnd > 10)) tEnd = 300;
      const ex = p2.x + t2.x * tEnd, ey = p2.y + t2.y * tEnd;
      line(p1.x, p1.y, p2.x, p2.y, color, Math.max(2, width - 1));
      line(p2.x, p2.y, ex, ey, color, width);
      return { ex, ey, sx: p2.x, sy: p2.y, n };
    };
    line(inX, inY, p1.x, p1.y, '#8f978b', 4);             // входящий пучок (общий для всех λ)
    let rows = [];
    if (state.source === 'white') {
      const LAM = [[700, '#e14c3a'], [610, '#e08b3a'], [530, '#3aa655'], [460, '#3d6fd9'], [400, '#8a55c9']];
      const FRACS = [0.30, 0.45, 0.60, 0.75, 0.90];   // плашки вдоль своих лучей, вразнобой
      chip('белый свет (смесь длин волн)', inX + 6, inY - 24, {});
      LAM.forEach(([lmb, c], i) => {
        const r = trace(lmb, c, 3.5);
        if (!r) return;
        const fx = r.sx + (r.ex - r.sx) * FRACS[i], fy = r.sy + (r.ey - r.sy) * FRACS[i];
        chip(lmb + ' нм', Math.min(fx + 60, W - 14), fy, { align: 'right', color: c, size: 12 });
      });
      rows = [
        ['Источник', 'белый свет (непрерывный спектр)'],
        ['Показатель преломления', 'n(700 нм) = ' + fmt2(cauchy(700)) + ' … n(400 нм) = ' + fmt2(cauchy(400))],
        ['Результат', 'луч раскладывается в спектр: красный отклоняется меньше фиолетового'],
      ];
    } else {
      const lmb = +state.source;
      const c = beamColor(lmb);
      const r = trace(lmb, c, 5);
      chip(SOURCES[state.source], inX + 6, inY - 24, { color: c });
      if (r) {
        const fx = r.sx + (r.ex - r.sx) * 0.7, fy = r.sy + (r.ey - r.sy) * 0.7;
        chip('λ = ' + lmb + ' нм · одно отклонение', Math.min(fx + 130, W - 14), fy, { align: 'right', color: c });
        chip('без разложения в спектр', 850, 404, { align: 'center', color: '#2f9d4f' });
      }
      rows = [
        ['Источник', SOURCES[state.source]],
        ['Показатель преломления', 'n(' + lmb + ' нм) = ' + fmt2(cauchy(lmb))],
        ['Результат', 'монохроматический луч преломляется, но НЕ раскладывается — доказательство монохроматичности лазера'],
      ];
    }
    return {
      hint: 'Дисперсия: показатель преломления стекла зависит от длины волны (формула Коши) — для фиолетового он больше, чем для красного, поэтому призма раскладывает белый свет в спектр (красный 700 нм отклоняется меньше фиолетового 400 нм). Монохроматический лазерный луч отклоняется на один фиксированный угол и спектр не образует.',
      rows,
    };
  }

  /* ============================================================= 7. Фокусировка */
  function drawFocus() {
    if (state.focusMode === 'B') return drawFocusImage();
    // ---- Режим А: параллельный пучок, кривизна линзы зависит от F
    const lensX = 440, pxPerCm = 3, h = 70;
    const Fcm = state.focus, Fpx = Fcm * pxPerCm;
    const col = beamColor(state.wavelength);
    line(70, CY, 1035, CY, '#66775e', 2, [10, 7]);           // главная оптическая ось
    // линза: два дуговых ребра, радиус R = F (тонкая линза, n = 1,5 → R = f)
    const R = Math.max(Fpx, h + 1);
    const sag = R - Math.sqrt(Math.max(0, R * R - h * h));
    const xR = lensX + sag, xL = lensX - sag;
    const cxR = xR - R, cxL = xL + R;
    ctx.beginPath();
    for (let y = -h; y <= h; y += 2) { const x = cxR + Math.sqrt(R * R - y * y); y === -h ? ctx.moveTo(x, CY + y) : ctx.lineTo(x, CY + y); }
    for (let y = h; y >= -h; y -= 2) { const x = cxL - Math.sqrt(R * R - y * y); ctx.lineTo(x, CY + y); }
    ctx.closePath();
    ctx.fillStyle = 'rgba(150,210,235,.35)'; ctx.fill();
    ctx.strokeStyle = '#5f9cc0'; ctx.lineWidth = 3; ctx.stroke();
    chip('линза · F = ' + Fcm + ' см', lensX, CY + h + 34, { align: 'center' });
    // параллельный пучок → сходятся в F' → расходятся
    const Fx = lensX + Fpx;
    for (const dy of [-60, -30, 0, 30, 60]) {
      line(95, CY + dy, lensX, CY + dy, col, 3.5);
      line(lensX, CY + dy, Fx, CY, col, 3.5);
      const slope = (CY - (CY + dy)) / (Fx - lensX);
      line(Fx, CY, 1030, CY + (1030 - Fx) * slope, col, 3);
    }
    dot(Fx, CY, '#a3483d', 8);
    // метки F и 2F (справа и слева, если помещаются)
    const marks = [[Fx, 'F'], [lensX + 2 * Fpx, '2F'], [lensX - Fpx, 'F'], [lensX - 2 * Fpx, '2F']];
    for (const [x, t] of marks) {
      if (x < 80 || x > 1030) continue;
      line(x, CY - 10, x, CY + 10, '#a3483d', 2.5);
      chip(t, x, CY + 26, { align: 'center', color: '#a3483d', size: 12 });
    }
    chip('параллельный пучок', 100, CY - 120, {});
    return {
      hint: 'Режим А: параллельный пучок после тонкой линзы сходится в главном фокусе F. Уменьшаете F — линза становится более выпуклой (толще по центру) и сильнее преломляет луч; увеличиваете — она делается плоской, фокус удаляется. Точки F и 2F отмечены на оси.',
      rows: [['Фокусное расстояние', Fcm + ' см'], ['Кривизна поверхности', Fcm <= 40 ? 'выпуклая (малый F — сильная преломление)' : Fcm >= 70 ? 'плоская (большой F — слабая преломление)' : 'умеренная'], ['Пучок', 'параллельный → сходится в точке F']],
    };
  }

  function drawFocusImage() {
    // ---- Режим Б: классическое построение изображения предмета AB
    const lensX = 560, pxPerCm = 3.2, fCm = 45, fPx = fCm * pxPerCm;   // f = 45 см = 144 px
    const sCm = state.obj, sPx = sCm * pxPerCm;
    const col = beamColor(state.wavelength);
    const nearF = Math.abs(sCm - fCm) < 1.5;
    const real = sCm > fCm;
    // высота предмета подобрана так, чтобы третий луч (через F) попадал в апертуру линзы (h = 74)
    const need = 74 * Math.abs(sPx - fPx) / fPx;    // предельная высота предмета: пересечение y3 ≤ 74
    const showR3 = !nearF && need >= 16;            // иначе луч3 уходит за край линзы — строим по двум лучам
    const hObj = nearF ? 40 : showR3 ? Math.round(Math.min(66, need * 66 / 74)) : 40;
    const objX = lensX - sPx, objTop = CY - hObj;
    line(70, CY, 1035, CY, '#66775e', 2, [10, 7]);
    // линза (в этом режиме F задан)
    const h = 74, R = Math.max(fPx, h + 1);
    const sag = R - Math.sqrt(Math.max(0, R * R - h * h));
    ctx.beginPath();
    for (let y = -h; y <= h; y += 2) { const x = lensX + sag - R + Math.sqrt(R * R - y * y); y === -h ? ctx.moveTo(x, CY + y) : ctx.lineTo(x, CY + y); }
    for (let y = h; y >= -h; y -= 2) { const x = lensX - sag + R - Math.sqrt(R * R - y * y); ctx.lineTo(x, CY + y); }
    ctx.closePath();
    ctx.fillStyle = 'rgba(150,210,235,.32)'; ctx.fill();
    ctx.strokeStyle = '#5f9cc0'; ctx.lineWidth = 3; ctx.stroke();
    // метки F, 2F по обе стороны
    for (const [x, t] of [[lensX - fPx, 'F'], [lensX - 2 * fPx, '2F'], [lensX + fPx, 'F'], [lensX + 2 * fPx, '2F']]) {
      if (x < 80 || x > 1030) continue;
      line(x, CY - 9, x, CY + 9, '#a3483d', 2.5);
      chip(t, x, CY + 24, { align: 'center', color: '#a3483d', size: 12 });
    }
    // предмет AB
    arrow(objX, CY, objX, objTop, '#24352a', 5, 11);
    chip('AB · предмет', objX, objTop - 20, { align: 'center' });
    if (hObj >= 28) chip('B', objX + 10, CY - 10, { size: 12 });
    chip('A', objX + 10, objTop + 15, { size: 12 });

    if (nearF) {
      // в фокусе лучи после линзы не сходятся — изображение в бесконечности
      const y1 = objTop;
      line(objX, y1, lensX, y1, col, 3);
      line(lensX, y1, 1030, y1 + (1030 - lensX) * ((CY - y1) / fPx), col, 3);
      const slope2 = (CY - objTop) / (lensX - objX);
      line(objX, objTop, 1030, CY + (1030 - lensX) * slope2, col, 3);
      chip('s = f: лучи после линзы не сходятся — изображение в бесконечности', lensX + 30, CY - 130, { color: '#a3483d' });
      return {
        hint: 'Когда предмет стоит в фокусе (s = f), изображение «уходит в бесконечность»: после линзы лучи выходят параллельными. Это граница между действительным (s > f) и мнимым (s < f) изображением.',
        rows: [['Предмет s', sCm + ' см (f = ' + fCm + ' см)'], ['Изображение s′', 'в бесконечности'], ['Увеличение', '—']],
      };
    }
    const spCm = (fCm * sCm) / (sCm - fCm);
    const spPx = spCm * pxPerCm;
    const m = -spCm / sCm;
    const imgX = lensX + spPx;
    const imgY = CY + m * (objTop - CY);

    // три классических луча из точки A
    const A = { x: objX, y: objTop };
    // 1) параллельно оси → через F′
    const y1 = A.y;
    line(A.x, A.y, lensX, y1, col, 3);
    const slope1 = (CY - y1) / fPx;
    line(lensX, y1, 1030, y1 + (1030 - lensX) * slope1, col, 3);
    // 2) через оптический центр — без отклонения
    const slope2 = (CY - A.y) / (lensX - A.x);
    line(A.x, A.y, 1030, CY + (1030 - lensX) * slope2, col, 3);
    // 3) через передний фокус F → после линзы параллельно оси (если луч попадает в апертуру)
    const Fx = lensX - fPx;
    if (showR3) {
      let d3x = Fx - A.x, d3y = CY - A.y;
      if (Math.abs(d3x) < 1) { d3x = 1; d3y = 0; }
      if (d3x < 0) { d3x = -d3x; d3y = -d3y; }             // направление к линзе
      const y3 = A.y + ((lensX - A.x) * d3y) / d3x;
      line(A.x, A.y, lensX, y3, col, 3);
      line(lensX, y3, 1030, y3, col, 3);
    } else {
      chip('луч через F уходит за апертуру линзы — изображение строим по двум лучам', lensX + 30, CY - 130, { color: '#a3483d' });
    }

    let kind;
    if (real && imgX <= 1030) {
      // действительное: пересечение лучей 1 и 2 после линзы
      arrow(imgX, CY, imgX, imgY, '#a3483d', 5, 11);
      dot(imgX, imgY, '#a3483d', 6);
      chip('A′B′ · действительное', imgX, imgY + (imgY > CY ? 26 : -20), { align: 'center', color: '#a3483d' });
      kind = 'действительное, перевёрнутое';
    } else if (real) {
      chip('изображение за пределами схемы (s′ = ' + Math.round(spCm) + ' см)', 1020, CY - 140, { align: 'right', color: '#a3483d' });
      kind = 'действительное (s′ за экраном)';
    } else {
      // мнимое: продолжения лучей 1 и 2 назад (пунктиром) к точке A′
      line(lensX, y1, imgX, imgY, col, 2, [7, 6]);
      line(imgX, imgY, A.x, A.y, col, 2, [7, 6]);
      if (imgX > 90) {
        arrow(imgX, CY, imgX, imgY, '#2f7d4f', 5, 11);
        dot(imgX, imgY, '#2f7d4f', 6);
        chip('A′B′ · мнимое', imgX, imgY + (imgY > CY ? 26 : -20), { align: 'center', color: '#2f7d4f' });
        kind = 'мнимое, прямое (видно «глазом» после линзы)';
      } else {
        chip('мнимое изображение далеко слева (s′ = ' + Math.round(-spCm) + ' см)', 100, CY - 140, { color: '#2f7d4f' });
        kind = 'мнимое, прямое (за пределами схемы)';
      }
    }
    return {
      hint: 'Режим Б: три классических луча из точки A — параллельный оси → через фокус F′; через оптический центр → без отклонения; через передний фокус F → параллельно оси. Их пересечение даёт изображение A′B′. При s > f изображение действительное и перевёрнутое, при s < f — мнимое и прямое (продолжения лучей показаны пунктиром).',
      rows: [['Предмет s', sCm + ' см (f = ' + fCm + ' см)'],
             ['Изображение s′', fmt1(Math.abs(spCm)) + ' см' + (spCm < 0 ? ' (слева от линзы)' : ' (справа от линзы)')],
             ['Увеличение |m|', Math.abs(m).toFixed(2).replace('.', ',')],
             ['Изображение', kind]],
    };
  }

  /* ================================================================ 8. Дифракция */
  function drawDiffract() {
    const slit = state.slit, col = beamColor(state.wavelength);
    line(180, CY, 430, CY, col, 5);
    ctx.fillStyle = '#586b59';
    ctx.fillRect(470, 85, 16, (H - 170) / 2 - slit / 2);
    ctx.fillRect(470, CY + slit / 2, 16, (H - 170) / 2 - slit / 2);
    chip('щель ' + slit + ' мкм', 462, 74, { align: 'center' });
    line(900, 80, 900, 400, '#786d5f', 3);
    const count = Math.max(8, Math.floor(2200 / slit));
    for (let i = -count; i <= count; i++) {
      const y = CY + i * 10, amp = Math.exp(-Math.pow(i / (count * 0.42), 2));
      if (amp > 0.025) { ctx.fillStyle = `rgba(164,83,65,${Math.min(0.95, amp)})`; ctx.fillRect(889, y - 4, 22, 8); }
    }
    for (let r = 1; r < 5; r++) {
      ctx.beginPath(); ctx.arc(478, CY, r * 42, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(163,84,66,.15)'; ctx.lineWidth = 2; ctx.stroke();
    }
    chip('экран', 900, 70, { align: 'center', size: 12 });
    return {
      hint: 'Дифракция: за узкой щелью волна распространяется в стороны, и на экране образуется система полос. Чем уже щель, тем шире центральный максимум — качественная модель волнового свойства света.',
      rows: [['Ширина щели', slit + ' мкм'], ['Эффект', slit < 40 ? 'щель узкая — дифракционная картина широкая' : 'щель широкая — картина сужается']],
    };
  }

  /* ============================================================ 9. Интерференция */
  function drawInterfere() {
    const sep = state.phase / 100 * Math.PI * 2, col = beamColor(state.wavelength);
    for (let x = 170; x < 530; x += 55) {
      ctx.beginPath(); ctx.arc(430, CY - 35, x * 0.45, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(165,84,66,.35)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(430, CY + 35, x * 0.45, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(102,127,93,.35)'; ctx.stroke();
    }
    line(430, CY - 35, 430, CY + 35, col, 5);
    line(530, 90, 530, 400, '#66775e', 2);
    for (let y = 100; y < 400; y += 3) {
      const u = (y - CY) / 70;
      const intensity = Math.pow(Math.cos(u * 3.1 + sep / 2), 2);
      if (intensity > 0.58) { ctx.fillStyle = `rgba(164,83,65,${intensity})`; ctx.fillRect(522, y, 16, 3); }
    }
    chip('два когерентных источника', 170, 66, {});
    chip('экран с полосами', 530, 80, { align: 'center', size: 12 });
    return {
      hint: 'Интерференция — сложение двух когерентных волн. В фазе волны усиливают друг друга (яркая полоса), в противофазе — гасят (тёмная). Сдвиг фаз меняет контраст и положение полос.',
      rows: [['Сдвиг фаз', state.phase + '% (' + fmt1(state.phase * 3.6) + '°)'], ['Картина', state.phase > 60 ? 'полосы смещены, контраст меняется' : 'полосы в зоне усиления']],
    };
  }

  /* ============================================================== 10. Рассеяние */
  function drawDiffuse() {
    const col = beamColor(state.wavelength);
    line(100, CY, 510, CY, col, 5);
    ctx.fillStyle = '#777e6e'; ctx.fillRect(510, 125, 22, 240);
    for (let a = -1.15; a <= 1.16; a += 0.17) {
      line(521, CY, 510 + Math.cos(a) * 320, CY + Math.sin(a) * 320, 'rgba(159,82,65,.55)', 2);
    }
    chip('матовая поверхность', 455, 392, { align: 'center' });
    chip('падающий луч', 105, CY - 22, {});
    return {
      hint: 'Диффузное (рассеянное) отражение: шероховатая поверхность отправляет свет во все стороны. Рассеянный свет не означает автоматически безопасность — учитывайте класс лазера, расстояние и условия работы.',
      rows: [['Тип отражения', 'диффузное (матовая поверхность)'], ['Направления', 'во все стороны полусферы']],
    };
  }

  /* ============================================================= 11. Поляризация */
  function drawPolarize() {
    const th = state.polar * Math.PI / 180;                 // ось поляризатора
    const col = beamColor(state.wavelength);
    const px = 560;                                         // пластина поляризатора
    line(70, CY, 1035, CY, 'rgba(65,80,65,.35)', 2, [8, 6]);   // оптическая ось (направление луча)
    // ---- до поляризатора: неполяризованный свет — стрелки E во всех направлениях
    const stations = [130, 220, 310, 400];
    const rosettes = [[90, 45, 0, -45], [90, 30, -60, 15], [75, -15, 45, -75], [90, 45, 0, -45]];
    stations.forEach((x, i) => {
      for (const deg of rosettes[i]) {
        const ang = deg * Math.PI / 180;
        const dx = Math.cos(ang) * 30, dy = Math.sin(ang) * 30;
        darrow(x - dx, CY - dy, x + dx, CY + dy, 'rgba(90,110,140,.85)', 2.5, 8);
      }
    });
    chip('НЕПОЛЯРИЗОВАННЫЙ СВЕТ: E колеблется во всех поперечных направлениях', 96, CY - 150, {});
    // ---- поляризатор: пластина с штриховкой (ось пропускания)
    const ph = 96, pw = 26;
    ctx.save();
    rr(px - pw / 2, CY - ph / 2, pw, ph, 4);
    ctx.fillStyle = 'rgba(210,220,215,.92)'; ctx.fill();
    ctx.strokeStyle = '#566b57'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.clip();
    ctx.strokeStyle = 'rgba(70,90,75,.75)'; ctx.lineWidth = 2;
    const u = { x: Math.cos(th), y: Math.sin(th) }, pv = { x: -u.y, y: u.x };   // ось пропускания и перпендикуляр
    for (let o = -ph; o <= ph; o += 12) {                   // штриховка — вдоль оси пропускания
      ctx.beginPath();
      ctx.moveTo(px + pv.x * o - u.x * 70, CY + pv.y * o - u.y * 70);
      ctx.lineTo(px + pv.x * o + u.x * 70, CY + pv.y * o + u.y * 70);
      ctx.stroke();
    }
    ctx.restore();
    // ось пропускания — сквозная стрелка + подпись (вращается ползунком)
    const ax = Math.cos(th), ay = Math.sin(th);
    darrow(px - ax * 78, CY - ay * 78, px + ax * 78, CY + ay * 78, '#2f7d4f', 3.5, 11);
    chip('Ось поляризатора · ' + state.polar + '°', px, CY - ph / 2 - 34, { align: 'center', color: '#2f7d4f' });
    chip('ползунок 0°…180°', px, CY + ph / 2 + 30, { align: 'center', size: 12 });
    // ---- после поляризатора: линейно поляризованный свет — все E параллельны оси
    const stations2 = [660, 760, 860, 960];
    for (const x of stations2) {
      const dx = Math.cos(th) * 34, dy = Math.sin(th) * 34;
      darrow(x - dx, CY - dy, x + dx, CY + dy, col, 3.5, 10);
    }
    arrow(px + 40, CY - 130, 1000, CY - 130, col, 3);
    chip('ЛИНЕЙНО ПОЛЯРИЗОВАННЫЙ СВЕТ: E — строго в одной плоскости, ∥ оси поляризатора', 640, CY + 150, {});
    // стрелка направления луча
    arrow(70, CY, 118, CY, col, 4);
    return {
      hint: 'До поляризатора векторы E неполяризованного света колеблются во всех поперечных направлениях. Пластина поляризатора пропускает только составляющую, параллельную его оси: поворачивайте ползунок — плоскость колебаний E после поляризатора поворачивается синхронно с осью.',
      rows: [['Ось поляризатора', state.polar + '°'], ['Плоскость колебаний E после', state.polar + '° (параллельно оси)'],
             ['Интенсивность (от неполяризованного)', '50 % (идеальный поляризатор)']],
    };
  }

  /* ================================================================ диспетчер */
  const DRAW = {
    coherent: drawCoherent, mono: drawMono, diverge: drawDiverge,
    reflect: drawReflect, refract: drawRefract, disperse: drawDisperse,
    focus: drawFocus, diffract: drawDiffract, interfere: drawInterfere,
    diffuse: drawDiffuse, polarize: drawPolarize,
  };

  function renderText() {
    drawBase();
    const fn = DRAW[state.mode] || drawMono;
    const info = fn();
    $('#phHint').textContent = info.hint;
    const rows = [['Явление', modeLabel(state.mode)]].concat(info.rows || []);
    out.innerHTML = rows.map(([k, v]) => `<div class="result-row"><span>${esc(k)}</span><b>${esc(String(v))}</b></div>`).join('');
    explain.innerHTML = `<p>${esc(info.hint)}</p><p>В реальной лаборатории геометрия луча, отражение и прохождение через материалы зависят от оптических свойств поверхностей и точных параметров установки. Не используйте модель для расчёта СИЗ или допустимой экспозиции.</p><button type="button" class="btn small" data-nav="quiz">Проверить себя по физике →</button>`;
  }

  function update() { getInput(); renderText(); }

  controls.addEventListener('input', (e) => { if (e.target.matches('input[type=range]')) update(); });
  controls.addEventListener('change', (e) => { if (e.target.matches('select')) update(); });
  controls.addEventListener('click', (e) => {
    const ph = e.target.closest('[data-phenomenon]');
    if (ph) {
      state.mode = ph.dataset.phenomenon;
      controls.querySelectorAll('[data-phenomenon]').forEach((x) => x.classList.toggle('active', x === ph));
      setInputVisibility(); update(); return;
    }
    const fm = e.target.closest('[data-focus-mode]');
    if (fm) {
      state.focusMode = fm.dataset.focusMode;
      controls.querySelectorAll('[data-focus-mode]').forEach((x) => x.classList.toggle('active', x === fm));
      setInputVisibility(); update(); return;
    }
  });

  setInputVisibility();
  update();
  window.addEventListener('resize', () => renderText());
  NDTP.physics = { draw: renderText, spots: () => chipSpots.slice(), labels: () => labelSpots.slice() };
})();
