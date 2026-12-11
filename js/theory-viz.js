/* ==========================================================================
   theory-viz.js — движок интерактивных Canvas-визуализаций для теории.
   Каждая визуализация описана объектом { state, draw } и подключается в разметке
   тегом <section class="vsplit" data-viz="имя"> с canvas и элементами управления:

     range   <input type="range" data-viz-ctl="ключ" ...>   → state[ключ] = число
     output  <output data-viz-out="ключ">                    → подписывается автоматически
     кнопки  <button data-viz-set="ключ" data-viz-val="..."> → state[ключ] = значение
     чекбокс <input type="checkbox" data-viz-toggle="ключ">  → state[ключ] = boolean

   При любом изменении элемент испускает всплывающее событие «viz:change»
   (detail: { key, value, state }) — теория синхронизирует его с widgetState.
   Цикл отрисовки один на все визуализации: скрытые и удалённые из DOM
   экземпляры пропускаются и выгружаются автоматически.
   ========================================================================== */
(function () {
  'use strict';
  const NDTP = (window.NDTP = window.NDTP || {});

  // --------------------------------------------------------------------------
  //  Палитра: читается из CSS-переменных темы, обновляется при смене темы
  // --------------------------------------------------------------------------
  const FALLBACK = {
    panel: '#131c26', bg: '#0d141c', text: '#e8f0f7', muted: '#8ea2b4',
    line: 'rgba(150,200,235,.16)', accent: '#37d3f5', ok: '#3ddc84',
    warn: '#ffc24a', bad: '#ff5a5a', track: 'rgba(255,255,255,.10)',
  };
  let pal = null, palAt = -1e9;
  function cssVar(name, fallback) {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name);
      return v && v.trim() ? v.trim() : fallback;
    } catch (e) { return fallback; }
  }
  function colors(now) {
    if (!pal || now - palAt > 400) {
      pal = {
        panel: cssVar('--surface2', FALLBACK.panel), bg: cssVar('--surface', FALLBACK.bg),
        text: cssVar('--text', FALLBACK.text), muted: cssVar('--muted', FALLBACK.muted),
        line: cssVar('--line', FALLBACK.line), accent: cssVar('--accent', FALLBACK.accent),
        ok: cssVar('--ok', FALLBACK.ok), warn: cssVar('--warn', FALLBACK.warn),
        bad: cssVar('--bad', FALLBACK.bad), track: cssVar('--track', FALLBACK.track),
      };
      palAt = now;
    }
    return pal;
  }

  // --------------------------------------------------------------------------
  //  Утилиты рисования
  // --------------------------------------------------------------------------
  const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif';
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function txt(ctx, text, x, y, o) {
    o = o || {};
    ctx.save();
    ctx.font = `${o.weight || 600} ${o.size || 13}px ${FONT}`;
    ctx.fillStyle = o.color || '#e8f0f7';
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.base || 'alphabetic';
    if (o.glow) { ctx.shadowColor = o.color; ctx.shadowBlur = o.glow; }
    ctx.fillText(text, x, y);
    ctx.restore();
  }
  function seg(ctx, x1, y1, x2, y2, color, w, dash) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = w || 3;
    ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();
  }
  function dot(ctx, x, y, r, color, glow) {
    ctx.save();
    if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function arrow(ctx, x, y, ang, size, color) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-size, size * 0.5); ctx.lineTo(-size, -size * 0.5);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function panelBox(ctx, x, y, w, h, title, p) {
    rr(ctx, x, y, w, h, 10);
    ctx.fillStyle = p.panel; ctx.fill();
    ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.stroke();
    if (title) txt(ctx, title, x + 12, y + 18, { size: 11.5, weight: 800, color: p.muted });
  }
  /* Цвет видимого излучения по длине волны; для невидимого — условный серо-фиолетовый. */
  function wlColor(nm) {
    let r, g, b;
    if (nm < 380) { r = 130; g = 90; b = 220; }
    else if (nm < 440) { r = 120 - (nm - 380) * 1.4; g = 0; b = 255; }
    else if (nm < 490) { r = 0; g = (nm - 440) * 5.1; b = 255; }
    else if (nm < 510) { r = 0; g = 255; b = 255 - (nm - 490) * 12.7; }
    else if (nm < 580) { r = (nm - 510) * 4.5; g = 255; b = 0; }
    else if (nm < 645) { r = 255; g = 255 - (nm - 580) * 4.0; b = 0; }
    else if (nm <= 780) { r = 255; g = Math.max(0, 90 - (nm - 645) * 0.7); b = 0; }
    else { r = 170; g = 70; b = 90; }
    return `rgb(${Math.round(Math.max(0, Math.min(255, r)))},${Math.round(Math.max(0, Math.min(255, g)))},${Math.round(Math.max(0, Math.min(255, b)))})`;
  }
  const isVisibleWl = (nm) => nm >= 380 && nm <= 780;
  /* Шкала СанПиН сширина-видимый: видимый диапазон занимает половину ширины. */
  function specPos(nm) {
    nm = Math.max(180, Math.min(10600, nm));
    if (nm <= 380) return ((nm - 180) / 200) * 12;
    if (nm <= 780) return 12 + ((nm - 380) / 400) * 50;
    return 62 + ((nm - 780) / (10600 - 780)) * 38;
  }
  function fmtNm(nm) { return (Math.round(nm) + '') + ' нм'; }

  // Ход ползунка monoNm (0…100000): видимый диапазон — 85 % хода (линия ползёт
  // медленно), ИК — 10 % (быстро), УФ — 5 %. Ползунок хранит позицию, не нанометры.
  function posToNm(p) {
    p = Math.max(0, Math.min(100000, p));
    if (p <= 5000) return 180 + (p / 5000) * 200;
    if (p <= 90000) return 380 + ((p - 5000) / 8500) * 400;
    return 780 + ((p - 90000) / 10000) * 9820;
  }

  // --------------------------------------------------------------------------
  //  Регистрация, монтирование, цикл отрисовки
  // --------------------------------------------------------------------------
  const registry = Object.create(null);
  const live = new Map();               // canvas-элемент → экземпляр
  let rafId = null, lastT = 0;

  function register(name, def) { def.name = name; registry[name] = def; }

  function readControls(el, st) {
    el.querySelectorAll('[data-viz-ctl]').forEach((c) => {
      const k = c.dataset.vizCtl;
      let v = c.type === 'range' || c.type === 'number' ? Number(c.value) : c.value;
      if (k === 'monoNm') v = Math.round(posToNm(v));   // позиция ползунка → нанометры
      st[k] = v;
    });
    el.querySelectorAll('[data-viz-set][aria-pressed="true"], [data-viz-set].on').forEach((c) => {
      st[c.dataset.vizSet] = coerce(c.dataset.vizVal);
    });
    el.querySelectorAll('[data-viz-toggle]').forEach((c) => { st[c.dataset.vizToggle] = !!c.checked; });
  }
  function coerce(v) {
    if (v === 'true') return true;
    if (v === 'false') return false;
    const n = Number(v);
    return v !== '' && !Number.isNaN(n) ? n : v;
  }
  function fmtOut(def, key, value) {
    if (def && def.fmt) { const s = def.fmt(key, value); if (s != null) return s; }
    if (typeof value === 'number' && !Number.isInteger(value)) return String(Math.round(value * 10) / 10);
    return String(value);
  }
  function emitChange(inst, key, value) {
    // onCtl выполняется ДО диспатча: слушатели должны видеть уже обновлённое состояние
    if (inst.def.onCtl) { try { inst.def.onCtl(inst, key, value); } catch (err) { console.error('[NDTP.viz] onCtl', err); } }
    const detail = { key, value, state: inst.st };
    try {
      inst.el.dispatchEvent(new CustomEvent('viz:change', { bubbles: true, detail }));
    } catch (e) { /* IE-подобные окна — просто игнорируем */ }
  }
  function onControlEvent(e) {
    const inst = e.currentTarget ? live.get(e.currentTarget) : null;
    if (!inst) return;
    const c = e.target.closest && e.target.closest('[data-viz-ctl]');
    if (!c || !inst.el.contains(c)) return;
    const key = c.dataset.vizCtl;
    let value = c.type === 'range' || c.type === 'number' ? Number(c.value) : c.value;
    if (key === 'monoNm') value = Math.round(posToNm(value));   // позиция ползунка → нанометры
    inst.st[key] = value;
    const out = inst.el.querySelector(`[data-viz-out="${key}"]`);
    if (out) out.textContent = fmtOut(inst.def, key, value);
    emitChange(inst, key, value);
  }
  function onClickControl(e) {
    const inst = e.currentTarget ? live.get(e.currentTarget) : null;
    if (!inst) return;
    const b = e.target.closest && e.target.closest('[data-viz-set]');
    if (!b || !inst.el.contains(b)) return;
    const key = b.dataset.vizSet;
    const value = coerce(b.dataset.vizVal);
    inst.st[key] = value;
    inst.el.querySelectorAll(`[data-viz-set="${key}"]`).forEach((x) => {
      const on = x === b;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', String(on));
    });
    const out = inst.el.querySelector(`[data-viz-out="${key}"]`);
    if (out) out.textContent = fmtOut(inst.def, key, value);
    emitChange(inst, key, value);
  }

  function mountOne(el) {
    if (!el.isConnected || live.has(el)) return;
    const name = el.dataset.viz;
    const def = registry[name];
    if (!def) { console.warn('[NDTP.viz] неизвестная визуализация «' + name + '»'); return; }
    const canvas = el.querySelector('canvas');
    let ctx = null;
    if (canvas) { try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; } }
    const st = Object.assign({}, def.state || {});
    readControls(el, st);
    // стартовые значения активных кнопок-сегментов
    el.querySelectorAll('[data-viz-set]').forEach((b) => {
      if (b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true') st[b.dataset.vizSet] = coerce(b.dataset.vizVal);
    });
    const inst = { el, canvas, ctx, def, st, t: Math.random() * 4, tPrev: 0, blend: st.mode === 'laser' ? 1 : 0, bad: false, w: 0, h: 0 };
    live.set(el, inst);
    el.addEventListener('input', onControlEvent);
    el.addEventListener('change', onControlEvent);
    el.addEventListener('click', onClickControl);
    if (def.mount) { try { def.mount(inst); } catch (err) { console.error('[NDTP.viz] mount «' + name + '»', err); } }
    if (ctx) drawOne(inst, 0);
  }

  function mount(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-viz]').forEach(mountOne);
    startLoop();
  }

  function isVisible(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.classList && n.classList.contains('hidden')) return false;
      if (n.hasAttribute && n.hasAttribute('hidden')) return false;
      try { if (getComputedStyle(n).display === 'none') return false; } catch (e) { /* нет стилей — считаем видимым */ }
    }
    return true;
  }

  function prepare(inst) {
    const c = inst.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = c.clientWidth || Number(c.getAttribute('width')) || 640;
    const ch = c.clientHeight || Number(c.getAttribute('height')) || 300;
    const W = Math.max(1, Math.round(cw * dpr)), H = Math.max(1, Math.round(ch * dpr));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    inst.w = cw; inst.h = ch;
    try { inst.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); } catch (e) { /* noop */ }
  }

  function drawOne(inst, dt) {
    if (!inst.ctx || inst.bad) return;
    prepare(inst);
    try {
      inst.def.draw(inst.ctx, inst.w, inst.h, inst.t, inst.st, inst, dt, colors(performance.now()));
    } catch (err) {
      inst.bad = true;
      console.error('[NDTP.viz] ошибка отрисовки «' + inst.def.name + '»', err);
    }
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const t = now / 1000;
    let dt = t - lastT;
    lastT = t;
    if (!Number.isFinite(dt) || dt < 0 || dt > 0.1) dt = 0.016;
    for (const [el, inst] of Array.from(live)) {
      if (!el.isConnected) {
        el.removeEventListener('input', onControlEvent);
        el.removeEventListener('change', onControlEvent);
        el.removeEventListener('click', onClickControl);
        live.delete(el);
        continue;
      }
      if (inst.bad || !inst.ctx) continue;
      if (!isVisible(el)) continue;
      inst.tPrev = inst.t;
      inst.t += dt;
      drawOne(inst, dt);
    }
    if (!live.size && rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }
  function startLoop() { if (rafId == null) { lastT = performance.now() / 1000; rafId = requestAnimationFrame(frame); } }

  /* Обновить значение снаружи (например, селектом виджета) и перерисовать. */
  function setByName(name, key, value) {
    let found = false;
    for (const inst of live.values()) {
      if (inst.def.name !== name) continue;
      found = true;
      inst.st[key] = value;
      const out = inst.el.querySelector(`[data-viz-out="${key}"]`);
      if (out) out.textContent = fmtOut(inst.def, key, value);
      inst.el.querySelectorAll(`[data-viz-set="${key}"]`).forEach((x) => {
        const on = String(x.dataset.vizVal) === String(value);
        x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on));
      });
      drawOne(inst, 0);
    }
    return found;
  }

  NDTP.viz = { register, mount, setByName, colors, specPos, wlColor, isVisibleWl, fmtNm };

  // ==========================================================================
  //  ВИЗУАЛИЗАЦИИ
  // ==========================================================================

  // ---------------------------------------------------------------- 1. ЭМ-волна
  register('emwave', {
    state: { wl: 532 },
    fmt(k, v) { return k === 'wl' ? fmtNm(v) : String(v); },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const y0 = h * 0.52, A = h * 0.26;
      const lam = 55 + ((st.wl - 300) / 900) * 115;              // длина волны в пикселях
      const k = (Math.PI * 2) / lam;
      const v = 120;
      // Скорость колебаний переключена местами: невидимый диапазон (УФ/ИК)
      // колеблется быстро — с той скоростью, что раньше была у видимого, а
      // видимый — спокойно, с той, что была у невидимого. Пространственная λ
      // (расстояние между гребнями) остаётся физически верной.
      const wlSpd = st.wl < 380 ? 380 + ((st.wl - 300) / 80) * 400
        : st.wl <= 780 ? 780 + ((st.wl - 380) / 400) * 420
        : 380 + ((st.wl - 780) / 420) * 400;                                             // условная скорость распространения, px/с
      const om = ((Math.PI * 2) / (55 + ((wlSpd - 300) / 900) * 115)) * v;
      const x0 = 26, x1 = w - 26;

      // сетка и ось
      ctx.save();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1;
      seg(ctx, x0, y0, x1, y0, p.line, 1);
      ctx.restore();

      // Э-составляющая (вертикальная) и М-составляющая (перпендикулярная, проекция по диагонали)
      const ePts = [], bPts = [];
      for (let x = x0; x <= x1; x += 2) {
        const s = Math.sin(k * (x - x0) - om * t);
        ePts.push([x, y0 - A * s]);
        bPts.push([x + A * 0.5 * s, y0 + A * 0.3 * s]);
      }
      const strokePts = (pts, color, width, glow) => {
        ctx.save();
        if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
        ctx.stroke();
        ctx.restore();
      };
      strokePts(bPts, p.warn, 2.6, 6);
      strokePts(ePts, p.accent, 3, 8);

      // направление распространения
      arrow(ctx, x1 + 2, y0, 0, 9, p.muted);
      txt(ctx, 'направление', x1 - 6, y0 + 20, { size: 10.5, color: p.muted, align: 'right' });

      // линейка длины волны: между двумя гребнями
      const crest = (n) => x0 + (Math.PI / 2 + n * Math.PI * 2 + om * t) / k;
      const c1 = crest(0), c2 = crest(1);
      if (c2 < x1) {
        const ry = y0 - A - 16;
        seg(ctx, c1, ry, c2, ry, p.text, 1.4);
        seg(ctx, c1, ry - 5, c1, ry + 5, p.text, 1.4);
        seg(ctx, c2, ry - 5, c2, ry + 5, p.text, 1.4);
        txt(ctx, 'λ', (c1 + c2) / 2, ry - 8, { size: 13, weight: 800, color: p.text, align: 'center' });
      }

      // подписи составляющих
      txt(ctx, 'E · электрическое поле', x0 + 4, y0 - A - 8, { size: 11.5, weight: 700, color: p.accent });
      txt(ctx, 'M · магнитное поле (перпендикулярно E)', x0 + 4, y0 + A + 18, { size: 11.5, weight: 700, color: p.warn });

      // нижняя строка: λ и частота ν = c / λ
      const nu = 299792458 / (st.wl * 1e-9);
      const nuTxt = nu >= 1e12 ? (nu / 1e12).toFixed(nu / 1e12 >= 100 ? 0 : 1) + ' ТГц'
        : (nu / 1e9).toFixed(0) + ' ГГц';
      const y = h - 12;
      txt(ctx, `λ = ${fmtNm(st.wl)}`, 14, y, { size: 13, weight: 800, color: p.text });
      txt(ctx, `ν = c / λ ≈ ${nuTxt}`, 130, y, { size: 13, weight: 700, color: p.accent });
      txt(ctx, isVisibleWl(st.wl) ? 'видимый свет' : 'невидимое излучение', w - 14, y,
        { size: 12, color: p.muted, align: 'right' });
    },
  });

  // -------------------------------------- 1.5 Карточки классов опасности (HTML/SVG, без canvas)
  // Движок только читает/пишет состояние «класс» и запоминает посещённые карточки;
  // переключение панелей выполняет theory.js по событию viz:change.
  register('classes', {
    state: { class: '1', visited: ['1'] },
    onCtl: (inst, key, value) => {
      if (key === 'class') {
        const cls = String(value);            // идентификаторы классов — только строки ('3R', '3B')
        const v = (inst.st.visited || []).map(String);
        if (!v.includes(cls)) inst.st.visited = v.concat([cls]);
        inst.st.class = cls;
      }
    },
  });

  // ------------------------------------------------- 2. Монохроматичность
  register('mono', {
    state: { monoNm: 532 },
    fmt(k, v) { return k === 'monoNm' ? fmtNm(v) : String(v); },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const pad = 12, inner = w - pad * 2;
      const cardH = (h - 40) / 2;

      // --- карточка 1: обычная лампа — непрерывный спектр
      panelBox(ctx, pad, 8, inner, cardH, 'ОБЫЧНАЯ ЛАМПА · НЕПРЕРЫВНЫЙ СПЕКТР', p);
      const gy = 8 + 30, gh = cardH - 44, gx = pad + 10, gw = inner - 20;
      const grad = ctx.createLinearGradient(gx, 0, gx + gw, 0);
      for (let i = 0; i <= 20; i++) {
        const nm = 380 + (i / 20) * 400;
        grad.addColorStop(i / 20, wlColor(nm));
      }
      rr(ctx, gx, gy, gw, gh, 7); ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = p.line; ctx.stroke();
      // «все цвета сразу» — бегущие искры
      for (let i = 0; i < 14; i++) {
        const fx = gx + ((i / 14 + t * 0.05) % 1) * gw;
        const nm = 380 + ((fx - gx) / gw) * 400;
        dot(ctx, fx, gy + gh / 2 + Math.sin(t * 2 + i) * (gh / 3), 2, wlColor(nm), 6);
      }
      txt(ctx, 'смесь всех длин волн 380–780 нм', gx + 4, gy + gh + 14, { size: 11, color: p.muted });

      // --- карточка 2: лазер — один узкий пик
      const y2 = 8 + cardH + 14;
      panelBox(ctx, pad, y2, inner, cardH, 'ЛАЗЕР · ОДНА ДЛИНА ВОЛНЫ', p);
      const gy2 = y2 + 30, gh2 = cardH - 44;
      rr(ctx, gx, gy2, gw, gh2, 7);
      ctx.fillStyle = 'rgba(6,10,16,.75)'; ctx.fill();
      ctx.strokeStyle = p.line; ctx.stroke();
      const nm = st.monoNm;
      const lx = gx + (specPos(nm) / 100) * gw;
      const pulse = 0.75 + Math.sin(t * 3.4) * 0.25;
      const col = isVisibleWl(nm) ? wlColor(nm) : '#9f8ad6';
      ctx.save();
      ctx.shadowColor = col; ctx.shadowBlur = 16 * pulse;
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(lx, gy2 + 4); ctx.lineTo(lx, gy2 + gh2 - 4); ctx.stroke();
      ctx.restore();
      // базовая линия спектра
      seg(ctx, gx, gy2 + gh2 - 1, gx + gw, gy2 + gh2 - 1, p.track, 2);
      txt(ctx, isVisibleWl(nm) ? `${fmtNm(nm)} — узкий пик` : `${fmtNm(nm)} — невидимый пик`,
        lx + 8 > gx + gw - 130 ? lx - 8 : lx + 8, gy2 + 16,
        { size: 12, weight: 800, color: col, align: lx + 8 > gx + gw - 130 ? 'right' : 'left' });
      txt(ctx, 'ширина пика ≈ 0,001 нм', gx + 4, gy2 + gh2 + 14, { size: 11, color: p.muted });
      txt(ctx, 'λ', gx + gw - 4, gy2 + gh2 + 14, { size: 11, color: p.muted, align: 'right' });
    },
  });

  // ------------------------------------------------- 3. Когерентность
  register('coherence', {
    state: { mode: 'lamp' },
    fmt(k, v) { return k === 'mode' ? (v === 'laser' ? 'лазер' : 'обычный свет') : String(v); },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const laser = st.mode === 'laser';
      inst.blend += ((laser ? 1 : 0) - inst.blend) * Math.min(1, (dt || 0.016) * 3.5);
      const blend = inst.blend;
      const N = 5, lam = 74, k = (Math.PI * 2) / lam, v = 70, om = k * v;
      const top = 34, rowH = (h - top - 44) / N, amp = Math.min(rowH * 0.36, 16);
      const x0 = 20, x1 = w - 20;

      // заголовок-статус
      const msg = blend > 0.6 ? 'Лазер: волны синфазны — гребень к гребню'
        : blend < 0.4 ? 'Обычный свет: фазы случайны, волны идут вразнобой'
          : 'Переключите режим — волны выстраиваются';
      txt(ctx, msg, w / 2, 18, { size: 12.5, weight: 800, color: blend > 0.6 ? p.ok : p.warn, align: 'center' });

      // направляющие гребней (появляются при когерентности)
      if (blend > 0.05) {
        ctx.save();
        ctx.globalAlpha = blend * 0.5;
        for (let n = -1; n < Math.ceil((x1 - x0) / lam) + 1; n++) {
          const gx = x0 + ((n * lam + v * t) % ((x1 - x0) + lam));
          if (gx < x0 || gx > x1) continue;
          seg(ctx, gx, top - 6, gx, top + rowH * N + 6, p.accent, 1, [4, 5]);
        }
        ctx.restore();
      }

      for (let i = 0; i < N; i++) {
        const cy = top + rowH * (i + 0.5);
        // случайная фаза каждой волны (лампа) → общая фаза (лазер)
        const randPhase = i * 1.7 + Math.sin(i * 12.9) * 2 + t * (0.5 + i * 0.23) * (i % 2 ? 1 : -1);
        const common = om * t + i * 0.0;
        const phase = randPhase * (1 - blend) + common * blend;
        const col = blend > 0.5 ? p.accent : '#e0a95c';
        ctx.save();
        ctx.globalAlpha = 0.55 + 0.45 * blend;
        if (blend > 0.5) { ctx.shadowColor = p.accent; ctx.shadowBlur = 6; }
        ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let x = x0; x <= x1; x += 3) {
          const y = cy - amp * Math.sin(k * (x - x0) - phase);
          x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
        seg(ctx, x0, cy, x1, cy, p.line, 1);
      }

      const cap = blend > 0.5
        ? 'Одинаковая длина волны и фаза: волны складываются и усиливают друг друга'
        : 'Источники обычного света излучают независимо — разность фаз постоянно меняется';
      txt(ctx, cap, w / 2, h - 12, { size: 11.5, color: p.muted, align: 'center' });
    },
  });

  // ------------------------------------------------- 4. Направленность (расходимость)
  register('diverge', {
    state: { dist: 6 },
    fmt(k, v) { return k === 'dist' ? v + ' м' : String(v); },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const dist = Math.max(2, Math.min(10, st.dist));
      const pxm = 34;                                  // пикселей на метр
      const sx = 64 + dist * pxm;                      // позиция экрана
      const rows = [
        { y: h * 0.3, ang: 9 * Math.PI / 180, title: 'ФОНАРИК / ЛАМПА', col: '#e8b46a', wide: true },
        { y: h * 0.72, ang: 1.5 * Math.PI / 1000, title: 'ЛАЗЕР', col: '#ff6b6b', wide: false },
      ];
      const ex = 64;
      rows.forEach((r) => {
        // источник
        if (r.wide) {
          ctx.save(); ctx.fillStyle = r.col; ctx.shadowColor = r.col; ctx.shadowBlur = 10;
          ctx.beginPath(); ctx.arc(ex, r.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          // корпус
          rr(ctx, ex - 34, r.y - 10, 26, 20, 5); ctx.fillStyle = p.panel; ctx.fill();
          ctx.strokeStyle = p.line; ctx.stroke();
        } else {
          rr(ctx, ex - 40, r.y - 8, 34, 16, 4); ctx.fillStyle = p.panel; ctx.fill();
          ctx.strokeStyle = p.line; ctx.stroke();
          ctx.save(); ctx.fillStyle = r.col; ctx.shadowColor = r.col; ctx.shadowBlur = 8 + Math.sin(t * 4) * 4;
          ctx.beginPath(); ctx.arc(ex - 4, r.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }
        txt(ctx, r.title, ex - 40, r.y - 16, { size: 10.5, weight: 800, color: p.muted });

        // лучи конусом
        const n = r.wide ? 7 : 5;
        for (let i = 0; i < n; i++) {
          const f = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
          const a = r.ang * f;
          const len = sx - ex;
          const ey = r.y + Math.tan(a) * len;
          if (Math.abs(ey - r.y) > h * 0.46) continue;
          const alpha = r.wide ? 0.5 : 0.85;
          ctx.save(); ctx.globalAlpha = alpha;
          if (!r.wide) { ctx.shadowColor = r.col; ctx.shadowBlur = 7; }
          seg(ctx, ex, r.y, sx, ey, r.col, r.wide ? 1.6 : 2.4, r.wide ? null : null);
          ctx.restore();
          // бегущие импульсы
          const prog = ((t * (r.wide ? 0.55 : 1.4) + i * 0.17) % 1);
          const px = ex + (sx - ex) * prog, py = r.y + (ey - r.y) * prog;
          dot(ctx, px, py, r.wide ? 1.6 : 2.2, r.col, 5);
        }

        // экран и пятно
        const half = Math.tan(r.ang) * (sx - ex);
        const spotH = Math.max(r.wide ? 6 : 3, half * 2);
        ctx.save();
        ctx.fillStyle = r.col; ctx.globalAlpha = r.wide ? 0.35 : 0.9;
        if (!r.wide) { ctx.shadowColor = r.col; ctx.shadowBlur = 12; }
        ctx.beginPath(); ctx.ellipse(sx, r.y, 3.5, Math.min(spotH / 2, h * 0.2), 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        const dia = 2 * Math.tan(r.ang) * dist;
        const diaTxt = dia >= 1 ? dia.toFixed(1).replace('.', ',') + ' м' : Math.round(dia * 100) + ' см';
        txt(ctx, 'пятно ≈ ' + diaTxt, sx + 8, r.y - 8, { size: 11.5, weight: 800, color: r.col });
        const angTxt = r.wide ? 'расходимость ≈ 9°' : 'расходимость ≈ 1,5 мрад';
        txt(ctx, angTxt, ex + 6, r.y + (r.wide ? 34 : 30), { size: 11, color: p.muted });
      });

      // вертикальный экран
      seg(ctx, sx, h * 0.08, sx, h * 0.94, p.text, 3);
      txt(ctx, 'экран', sx, h * 0.06, { size: 11, color: p.muted, align: 'center' });
      txt(ctx, `расстояние ${dist} м`, (64 + sx) / 2, h - 10, { size: 11.5, weight: 700, color: p.text, align: 'center' });
      txt(ctx, 'Сравните пятна при одном расстоянии', w - 12, h - 10, { size: 11, color: p.muted, align: 'right' });
    },
  });

  // ------------------------------------------------- 5. Плотность мощности (фокусировка)
  register('focus', {
    state: { f: 110 },
    fmt(k, v) { return k === 'f' ? 'f = ' + Math.round(v) + ' усл.' : String(v); },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const cy = h * 0.46, lensX = w * 0.3, H = Math.min(h * 0.24, 70);
      const f = Math.max(46, Math.min(w * 0.5, st.f));
      const fx = lensX + f;
      const beam = '#ff7a6e';

      // входящий параллельный пучок
      const rays = [-1, -0.5, 0, 0.5, 1];
      rays.forEach((u) => {
        const y = cy + u * H;
        ctx.save();
        ctx.shadowColor = beam; ctx.shadowBlur = 5;
        seg(ctx, 16, y, lensX, y, beam, 2.4);
        ctx.restore();
        // после линзы — схождение, перетяжка и строго симметричное расхождение
        const slope = (y - cy) / f;                 // наклон до фокуса
        ctx.save();
        ctx.shadowColor = beam; ctx.shadowBlur = 5;
        seg(ctx, lensX, y, fx, cy, beam, 2.4);
        seg(ctx, fx, cy, w - 14, cy + slope * (w - 14 - fx), beam, 2.4);   // тот же угол после фокуса
        ctx.restore();
        // энергия, бегущая к фокусу
        const prog = ((t * 0.7 + u * 0.2 + 1) % 1);
        if (prog < 0.5) {
          const q = prog / 0.5;
          dot(ctx, 16 + (fx - 16) * q, y + (cy - y) * q, 2, '#ffd9a0', 6);
        } else {
          const q = (prog - 0.5) / 0.5;
          dot(ctx, fx + (w - 14 - fx) * q, cy + slope * (w - 14 - fx) * q, 2, '#ffd9a0', 6);
        }
      });

      // линза
      ctx.save();
      ctx.strokeStyle = '#8fd8ef'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(lensX, cy, 13, H + 14, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(120,200,230,.14)'; ctx.fill();
      ctx.restore();
      txt(ctx, 'линза', lensX - 4, cy + H + 34, { size: 11.5, color: p.muted, align: 'center' });

      // фокус: перетяжка
      const pulse = 6 + Math.sin(t * 5) * 2;
      dot(ctx, fx, cy, pulse, '#fff3c4', 18);
      dot(ctx, fx, cy, 3, '#ffffff', 0);
      txt(ctx, 'перетяжка (фокус)', fx, cy - 20, { size: 11.5, weight: 800, color: '#ffd9a0', align: 'center' });

      // линейка фокусного расстояния
      const ry = h - 34;
      seg(ctx, lensX, ry, fx, ry, p.text, 1.6);
      seg(ctx, lensX, ry - 5, lensX, ry + 5, p.text, 1.6);
      seg(ctx, fx, ry - 5, fx, ry + 5, p.text, 1.6);
      txt(ctx, 'f', (lensX + fx) / 2, ry - 8, { size: 13, weight: 800, color: p.text, align: 'center' });

      // равные углы схождения и расхождения
      const alpha = Math.atan2(H, f);
      ctx.save();
      ctx.strokeStyle = p.accent; ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(fx, cy, 40, Math.PI - alpha, Math.PI, false); ctx.stroke();
      ctx.beginPath(); ctx.arc(fx, cy, 40, 0, alpha, false); ctx.stroke();
      ctx.restore();
      txt(ctx, 'α', fx - 52, cy - 8, { size: 12.5, weight: 800, color: p.accent, align: 'center' });
      txt(ctx, 'α', fx + 46, cy - 8, { size: 12.5, weight: 800, color: p.accent, align: 'center' });
      txt(ctx, 'угол после фокуса = углу схождения', w - 12, 20, { size: 11.5, weight: 700, color: p.accent, align: 'right' });

      // индикатор плотности мощности (условно ∝ 1/f²)
      const rel = Math.pow(110 / Math.max(46, f), 2);
      const bx = 14, by = 14, bw = 118, bh = 10;
      txt(ctx, 'Плотность мощности', bx, by - 4, { size: 10.5, weight: 800, color: p.muted });
      rr(ctx, bx, by, bw, bh, 5); ctx.fillStyle = p.track; ctx.fill();
      const frac = Math.min(1, (rel - 0.4) / 3.2);
      rr(ctx, bx, by, Math.max(8, bw * frac), bh, 5);
      ctx.fillStyle = frac > 0.66 ? p.bad : frac > 0.35 ? p.warn : p.ok; ctx.fill();
      txt(ctx, '×' + rel.toFixed(1).replace('.', ','), bx + bw + 8, by + 9, { size: 11.5, weight: 800, color: p.text });
    },
  });

  // ------------------------------- 6. Поглощение, отражение, пропускание, рассеяние
  register('interact', {
    state: { medium: 'glass' },
    fmt(k, v) {
      const names = { glass: 'стекло/линза', metal: 'металл', matte: 'матовая поверхность', fabric: 'ткань' };
      return k === 'medium' ? (names[v] || v) : String(v);
    },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const bx = w * 0.46, cy = h * 0.52;
      const m = st.medium;
      const styles = {
        glass: { label: 'СТЕКЛО / ЛИНЗА · n ≈ 1,5', fill: 'rgba(120,190,220,.16)', edge: '#8fd8ef' },
        metal: { label: 'МЕТАЛЛ', fill: 'rgba(170,180,190,.20)', edge: '#c3ccd6' },
        matte: { label: 'МАТОВАЯ ПОВЕРХНОСТЬ', fill: 'rgba(150,160,120,.18)', edge: '#b9c48a' },
        fabric: { label: 'ТКАНЬ / МАТЕРИАЛ', fill: 'rgba(180,140,110,.18)', edge: '#d2a67e' },
      };
      const s = styles[m] || styles.glass;

      // среды
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.03)';
      ctx.fillRect(0, 0, bx, h);
      ctx.fillStyle = s.fill; ctx.fillRect(bx, 0, w - bx, h);
      ctx.restore();
      seg(ctx, bx, 0, bx, h, s.edge, 2.5);
      txt(ctx, 'ВОЗДУХ', 14, 22, { size: 11.5, weight: 800, color: p.muted });
      txt(ctx, s.label, bx + 12, 22, { size: 11.5, weight: 800, color: s.edge });
      // нормаль
      seg(ctx, bx - 60, cy, bx + 60, cy, p.muted, 1.2, [5, 5]);
      txt(ctx, 'нормаль', bx + 64, cy - 6, { size: 10.5, color: p.muted });

      // падающий луч (сверху слева, угол 45°)
      const px = bx - Math.round(h * 0.34), py = cy - Math.round(h * 0.34);
      const beam = '#ff8a70';
      ctx.save(); ctx.shadowColor = beam; ctx.shadowBlur = 6;
      seg(ctx, px, py, bx, cy, beam, 3);
      ctx.restore();
      // импульс вдоль луча
      const prog = (t * 0.9) % 1;
      dot(ctx, px + (bx - px) * prog, py + (cy - py) * prog, 3.4, '#ffe9c9', 8);
      // угол падения
      ctx.save();
      ctx.strokeStyle = p.accent; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(bx, cy, 46, Math.PI - Math.PI / 4, Math.PI, false); ctx.stroke();
      ctx.restore();
      txt(ctx, 'α', bx - 60, cy - 12, { size: 12.5, weight: 800, color: p.accent, align: 'center' });

      const caption = (text, col) => {
        rr(ctx, 12, h - 34, w - 24, 24, 8);
        ctx.fillStyle = 'rgba(8,12,18,.72)'; ctx.fill();
        txt(ctx, text, w / 2, h - 17, { size: 12, weight: 700, color: col || p.text, align: 'center' });
      };

      if (m === 'glass') {
        // преломлённый луч (ближе к нормали) + слабое отражение
        const tAng = Math.PI / 4 / 1.5;
        ctx.save(); ctx.shadowColor = beam; ctx.shadowBlur = 5;
        seg(ctx, bx, cy, bx + Math.cos(tAng) * (w - bx - 20), cy + Math.sin(tAng) * (w - bx - 20), beam, 2.6);
        ctx.restore();
        const rLen = 120;
        seg(ctx, bx, cy, bx - Math.cos(Math.PI / 4) * rLen, cy - Math.sin(Math.PI / 4) * rLen, 'rgba(255,138,112,.55)', 2, [6, 5]);
        txt(ctx, 'пропускание', bx + 26, cy + 46, { size: 11.5, weight: 800, color: '#ffd9a0' });
        txt(ctx, 'частичное', bx - 132, cy - 74, { size: 11, weight: 700, color: 'rgba(255,180,160,.9)' });
        txt(ctx, 'отражение', bx - 132, cy - 60, { size: 11, weight: 700, color: 'rgba(255,180,160,.9)' });
        caption('Прозрачная среда: часть энергии проходит сквозь, часть отражается от границы', p.text);
      } else if (m === 'metal') {
        const rLen = Math.hypot(bx - px, cy - py);
        ctx.save(); ctx.shadowColor = beam; ctx.shadowBlur = 7;
        seg(ctx, bx, cy, bx + rLen * Math.cos(Math.PI / 4), cy - rLen * Math.sin(Math.PI / 4), beam, 3);
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = p.accent; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.arc(bx, cy, 46, -Math.PI / 4, 0, false); ctx.stroke();
        ctx.restore();
        txt(ctx, 'β', bx + 60, cy - 12, { size: 12.5, weight: 800, color: p.accent, align: 'center' });
        txt(ctx, 'зеркальное отражение', bx + 24, cy - 60, { size: 11.5, weight: 800, color: '#ffd9a0' });
        caption('Металл: луч почти полностью отражается, угол отражения равен углу падения (β = α)', p.text);
      } else if (m === 'matte') {
        // диффузное рассеяние: во все стороны ТОЛЬКО обратно в воздух
        const n = 9;
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + (i / (n - 1)) * Math.PI;   // полукруг в сторону воздуха
          const len = 74 + Math.sin(t * 3 + i * 1.7) * 14;
          ctx.save();
          ctx.globalAlpha = 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(t * 3 + i));
          ctx.strokeStyle = '#ff9c80'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(bx, cy);
          ctx.lineTo(bx + Math.cos(Math.PI + a) * len, cy + Math.sin(Math.PI + a) * len);
          ctx.stroke(); ctx.restore();
        }
        // подтверждение: внутрь материала луч не уходит
        ctx.save(); ctx.globalAlpha = 0.5;
        txt(ctx, '× внутрь не проходит', bx + 16, cy + 66, { size: 11, weight: 700, color: p.bad });
        ctx.restore();
        txt(ctx, 'рассеяние во все стороны', bx - 210, cy - 74, { size: 11.5, weight: 800, color: '#ffd9a0' });
        caption('Матовая поверхность: диффузное рассеяние идёт обратно и во все стороны — не внутрь материала', p.text);
      } else {
        // поглощение: энергия уходит в материал и гаснет
        const grad = ctx.createLinearGradient(bx, cy, bx + 90, cy);
        grad.addColorStop(0, 'rgba(255,138,112,.95)');
        grad.addColorStop(1, 'rgba(255,138,112,0)');
        ctx.save(); ctx.shadowColor = beam; ctx.shadowBlur = 6;
        ctx.strokeStyle = grad; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(bx, cy); ctx.lineTo(bx + 92, cy + 62); ctx.stroke();
        ctx.restore();
        // тепло в месте поглощения
        const glow = 10 + Math.sin(t * 4) * 4;
        dot(ctx, bx, cy, glow, 'rgba(255,170,90,.5)', 14);
        txt(ctx, 'поглощение → тепло', bx + 20, cy + 40, { size: 11.5, weight: 800, color: '#ffb27a' });
        caption('Ткань и непрозрачные материалы поглощают излучение: энергия переходит в нагрев', p.text);
      }
    },
  });

  // ---------------------------------- 7. Схема строения лазера (симулятор накачки)
  register('laserbuild', {
    state: { type: 'solid', power: 50 },
    fmt(k, v) {
      if (k === 'power') return 'Накачка ' + Math.round(v) + '% (порог 30%)';
      if (k === 'type') return v === 'gas' ? 'газовый лазер' : 'твердотельный лазер';
      return String(v);
    },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const gas = st.type === 'gas';
      const power = Math.max(0, Math.min(100, st.power));
      const thr = 30;
      const on = power >= thr;
      const inten = on ? (power - thr) / (100 - thr) : 0;
      const cy = h * 0.44;
      const mL = w * 0.16, mR = w * 0.74;
      const nm = gas ? '10600 нм' : '1064 нм';
      const beamCol = gas ? '#ff9a4d' : '#ff6a8a';

      // --- резонатор: зеркала
      const mirror = (x, partial) => {
        ctx.save();
        ctx.fillStyle = partial ? 'rgba(200,225,240,.35)' : '#c9d6e2';
        ctx.strokeStyle = '#8fa6b8'; ctx.lineWidth = 2;
        ctx.fillRect(x - 3, cy - 46, 6, 92); ctx.strokeRect(x - 3, cy - 46, 6, 92);
        ctx.restore();
      };
      mirror(mL, false);
      mirror(mR, true);
      txt(ctx, 'полное зеркало', mL, cy - 56, { size: 10.5, weight: 700, color: p.muted, align: 'center' });
      txt(ctx, 'частично прозрачное', mR, cy - 56, { size: 10.5, weight: 700, color: p.muted, align: 'center' });

      // --- активная среда и накачка
      if (gas) {
        // разрядная трубка с газом
        rr(ctx, mL + 6, cy - 26, mR - mL - 12, 52, 24);
        ctx.fillStyle = 'rgba(255,170,190,.10)'; ctx.fill();
        ctx.strokeStyle = 'rgba(230,200,210,.5)'; ctx.lineWidth = 2.5; ctx.stroke();
        // свечение газа ∝ мощности накачки
        const a = 0.12 + (power / 100) * 0.8 + Math.sin(t * 6) * 0.04 * (power / 100);
        const g = ctx.createLinearGradient(mL, cy, mR, cy);
        g.addColorStop(0, `rgba(255,120,170,${a * 0.5})`);
        g.addColorStop(0.5, `rgba(255,150,200,${a})`);
        g.addColorStop(1, `rgba(255,120,170,${a * 0.5})`);
        rr(ctx, mL + 9, cy - 22, mR - mL - 18, 44, 20); ctx.fillStyle = g; ctx.fill();
        // электроды
        [mL + 26, mR - 26].forEach((x, i) => {
          ctx.fillStyle = '#9fb2c2';
          ctx.fillRect(x - 5, cy - 40, 10, 16);
          ctx.fillRect(x - 5, cy + 24, 10, 16);
          if (power > 6) {
            ctx.save(); ctx.strokeStyle = `rgba(180,220,255,${0.3 + 0.5 * Math.abs(Math.sin(t * 9 + i))})`;
            ctx.lineWidth = 2; ctx.beginPath();
            ctx.moveTo(x, cy - 24); ctx.lineTo(x + (i ? -6 : 6), cy); ctx.lineTo(x, cy + 24);
            ctx.stroke(); ctx.restore();
          }
        });
        txt(ctx, 'КОЛБА: CO₂ + N₂ + He', (mL + mR) / 2, cy + 4, { size: 12, weight: 800, color: '#ffd7e4', align: 'center' });
        txt(ctx, 'электроды · электрический разряд', (mL + mR) / 2, cy + 66, { size: 10.5, color: p.muted, align: 'center' });
        txt(ctx, 'НАКАЧКА: РАЗРЯД В ГАЗЕ', (mL + mR) / 2, h - 12, { size: 10.5, weight: 800, color: p.muted, align: 'center' });
      } else {
        // кристалл (активный элемент)
        rr(ctx, mL + 8, cy - 16, mR - mL - 16, 32, 8);
        ctx.fillStyle = 'rgba(140,230,255,.16)'; ctx.fill();
        ctx.strokeStyle = 'rgba(140,230,255,.6)'; ctx.lineWidth = 2; ctx.stroke();
        txt(ctx, 'КРИСТАЛЛ · активный элемент', (mL + mR) / 2, cy + 4, { size: 12, weight: 800, color: '#c9f3ff', align: 'center' });
        // лампа накачки над кристаллом
        const ly = cy - 52;
        rr(ctx, mL + 14, ly - 9, mR - mL - 28, 18, 9);
        ctx.fillStyle = 'rgba(255,240,200,.25)'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,200,.7)'; ctx.lineWidth = 2; ctx.stroke();
        const la = 0.15 + (power / 100) * 0.85;
        ctx.save();
        ctx.shadowColor = '#ffe9a8'; ctx.shadowBlur = 10 + (power / 100) * 26 + Math.sin(t * 7) * 4 * (power / 100);
        ctx.fillStyle = `rgba(255,236,170,${la})`;
        rr(ctx, mL + 18, ly - 6, mR - mL - 36, 12, 6); ctx.fill();
        ctx.restore();
        txt(ctx, 'ЛАМПА НАКАЧКИ', (mL + mR) / 2, ly - 16, { size: 10.5, weight: 800, color: '#ffe9a8', align: 'center' });
        txt(ctx, 'лампа накачивает кристалл светом', (mL + mR) / 2, cy + 66, { size: 10.5, color: p.muted, align: 'center' });
        txt(ctx, 'НАКАЧКА: СВЕТ ЛАМПЫ', (mL + mR) / 2, h - 12, { size: 10.5, weight: 800, color: p.muted, align: 'center' });
      }

      // --- фотоны внутри резонатора
      const nPhotons = on ? Math.round(4 + inten * 20) : (power > 4 ? 3 : 0);
      for (let i = 0; i < nPhotons; i++) {
        const dir = i % 2 ? 1 : -1;
        const span = mR - mL - 24;
        const speed = 90 + inten * 160;
        let x = mL + 12 + (((t * speed + i * 137) % span));
        if (dir < 0) x = mL + 12 + (span - ((t * speed + i * 137) % span));
        const y = cy + Math.sin(i * 2.4) * 11;
        ctx.save();
        ctx.globalAlpha = on ? 0.9 : 0.4;
        ctx.shadowColor = beamCol; ctx.shadowBlur = 8;
        seg(ctx, x - dir * 12, y, x, y, beamCol, 2.4);
        ctx.restore();
        dot(ctx, x, y, 2.4, '#ffffff', 6);
      }

      // --- выходной луч
      if (on) {
        const bx0 = mR + 4;
        ctx.save();
        ctx.shadowColor = beamCol; ctx.shadowBlur = 14 + Math.sin(t * 6) * 6;
        const g = ctx.createLinearGradient(bx0, 0, w, 0);
        g.addColorStop(0, beamCol); g.addColorStop(1, 'rgba(255,255,255,.15)');
        ctx.strokeStyle = g; ctx.lineWidth = 4 + inten * 4;
        ctx.beginPath(); ctx.moveTo(bx0, cy); ctx.lineTo(w - 12, cy); ctx.stroke();
        ctx.restore();
        txt(ctx, 'ВЫХОД: ' + nm, w - 14, cy - 16, { size: 12, weight: 800, color: beamCol, align: 'right' });
      } else {
        txt(ctx, 'выходного пучка нет', w - 14, cy - 12, { size: 11, color: p.muted, align: 'right' });
      }

      // --- шкала накачки с порогом + инверсия населённостей
      const bx = 14, by = h - 40, bw = w * 0.42, bh = 9;
      rr(ctx, bx, by, bw, bh, 5); ctx.fillStyle = p.track; ctx.fill();
      const pw = bw * (power / 100);
      if (pw > 1) { rr(ctx, bx, by, pw, bh, 5); ctx.fillStyle = on ? p.ok : p.warn; ctx.fill(); }
      const tx = bx + bw * (thr / 100);
      seg(ctx, tx, by - 4, tx, by + bh + 4, p.bad, 2);
      txt(ctx, 'порог', tx + 5, by - 7, { size: 9.5, weight: 800, color: p.bad });
      // инверсия: растёт с накачкой, насыщается на пороге генерации
      const inv = Math.min(100, (power / thr) * 100);
      txt(ctx, 'ИНВЕРСИЯ НАСЕЛЁННОСТЕЙ ' + Math.round(inv) + '%', bx, h - 24, { size: 9, weight: 800, color: p.muted });
      const invY = h - 17, invH = 7;
      rr(ctx, bx, invY, bw, invH, 4); ctx.fillStyle = p.track; ctx.fill();
      const iw = bw * (inv / 100);
      if (iw > 1) { rr(ctx, bx, invY, iw, invH, 4); ctx.fillStyle = inv >= 100 ? p.ok : p.warn; ctx.fill(); }

      // --- статус генерации
      const status = on ? 'ГЕНЕРАЦИЯ · накачка выше порога' : 'ПОРОГ НЕ ДОСТИГНУТ · генерации нет';
      rr(ctx, w * 0.5, h - 46, w * 0.48, 26, 8);
      ctx.fillStyle = on ? 'rgba(61,220,132,.16)' : 'rgba(255,194,74,.14)'; ctx.fill();
      ctx.strokeStyle = on ? p.ok : p.warn; ctx.lineWidth = 1; ctx.stroke();
      txt(ctx, status, w * 0.5 + w * 0.24, h - 28, { size: 12, weight: 800, color: on ? p.ok : p.warn, align: 'center' });
    },
  });

  // ---------------------------------- 8. Воздействие излучения на глаз
  register('eye', {
    state: { nm: 1064 },
    fmt(k, v) { return k === 'nm' ? fmtNm(v) : String(v); },
    draw(ctx, w, h, t, st, inst, dt, p) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
      const nm = Number(st.nm) || 1064;
      const cx = w * 0.62, cy = h * 0.52, R = Math.min(h * 0.36, w * 0.3);
      const retinaX = cx + R * 0.86;
      const beamCol = wlColor(nm);
      const visible = isVisibleWl(nm);
      const hitsCornea = nm > 1400 || nm < 380;            // передние среды поглощают
      const viaRetina = nm >= 380 && nm <= 1400;           // фокусируется на сетчатке

      // --- глаз: склера
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(232,240,247,.10)'; ctx.fill();
      ctx.strokeStyle = 'rgba(232,240,247,.55)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
      // роговица (выпуклость слева)
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx - R * 0.94, cy, R * 0.30, R * 0.62, 0, -Math.PI / 2, Math.PI / 2);
      ctx.fillStyle = 'rgba(143,216,239,.22)'; ctx.fill();
      ctx.strokeStyle = '#8fd8ef'; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
      // хрусталик
      ctx.save();
      ctx.beginPath(); ctx.ellipse(cx - R * 0.6, cy, R * 0.14, R * 0.3, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,240,190,.30)'; ctx.fill();
      ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
      // стекловидное тело — подпись внутри
      txt(ctx, 'стекловидное тело', cx + R * 0.1, cy + R * 0.52, { size: 10.5, color: p.muted, align: 'center' });
      // сетчатка — дуга справа
      ctx.save();
      ctx.strokeStyle = '#ff8a70'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.93, -Math.PI / 2.6, Math.PI / 2.6); ctx.stroke();
      ctx.restore();

      // --- луч слева
      const beamY = cy;
      const startX = 14;
      const corneaX = cx - R * 1.22;
      if (hitsCornea) {
        ctx.save();
        ctx.setLineDash([10, 6]);
        ctx.shadowColor = beamCol; ctx.shadowBlur = 8;
        ctx.strokeStyle = beamCol; ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.moveTo(startX, beamY); ctx.lineTo(corneaX + 6, beamY); ctx.stroke();
        ctx.restore();
        // вспышка поглощения на роговице
        const fl = 9 + Math.sin(t * 5) * 3;
        dot(ctx, corneaX + 8, beamY, fl, 'rgba(255,190,120,.9)', 18);
        txt(ctx, 'поглощается роговицей', corneaX - 6, beamY - 26, { size: 12, weight: 800, color: '#ffc27a', align: 'right' });
        txt(ctx, 'до сетчатки не доходит', corneaX - 6, beamY - 10, { size: 11, color: p.muted, align: 'right' });
      } else {
        // проходит через роговицу и хрусталик, фокусируется на сетчатке
        const lensX = cx - R * 0.6;
        ctx.save();
        ctx.shadowColor = beamCol; ctx.shadowBlur = 8;
        ctx.strokeStyle = beamCol; ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(startX, beamY); ctx.lineTo(lensX, beamY); ctx.stroke();
        // схождение к точке на сетчатке
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(lensX, beamY - R * 0.2); ctx.lineTo(retinaX, beamY - 3); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lensX, beamY + R * 0.2); ctx.lineTo(retinaX, beamY + 3); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lensX, beamY); ctx.lineTo(retinaX, beamY); ctx.stroke();
        ctx.restore();
        const fl = 7 + Math.sin(t * 5) * 3;
        dot(ctx, retinaX - 4, beamY, fl, '#fff3c4', 20);
        txt(ctx, viaRetina ? 'фокусируется хрусталиком прямо на сетчатке' : '', lensX + 16, beamY - R * 0.42,
          { size: 12, weight: 800, color: beamCol });
      }

      // --- подписи оптических сред (с выносками)
      const lead = (tx, ty, lx, ly, label, col) => {
        seg(ctx, lx, ly, tx, ty, 'rgba(232,240,247,.4)', 1);
        dot(ctx, lx, ly, 2.4, col || p.text, 0);
        txt(ctx, label, tx, ty + (ty < cy ? -6 : 14), { size: 11.5, weight: 700, color: col || p.text, align: tx < lx ? 'right' : 'left' });
      };
      lead(corneaX - 4, cy - R * 0.5, cx - R * 1.05, cy - R * 0.42, 'роговица', '#8fd8ef');
      lead(cx - R * 0.6, cy - R * 0.34, cx - R * 0.72, cy - R * 0.78, 'хрусталик', '#ffe9a8');
      lead(cx + R * 0.35, cy - R * 0.6, cx + R * 0.2, cy - R * 0.7, 'стекловидное тело');
      lead(retinaX - 8, cy + R * 0.62, cx + R * 0.5, cy + R * 0.8, 'сетчатка', '#ff8a70');

      // --- нижняя сводка
      let summary, sCol;
      if (nm > 1400) { summary = `${fmtNm(nm)} (дальний ИК) поглощается роговицей — опасны передние среды глаза`; sCol = '#ffc27a'; }
      else if (nm < 380) { summary = `${fmtNm(nm)} (УФ) поглощается передними средами глаза`; sCol = '#c9a6ff'; }
      else if (nm > 780) { summary = `${fmtNm(nm)} (ближний ИК) невидим, но фокусируется хрусталиком на сетчатке — рефлекс моргания не срабатывает`; sCol = '#ff9ab0'; }
      else { summary = `${fmtNm(nm)} проходит через среды глаза и фокусируется хрусталиком на сетчатке`; sCol = beamCol; }
      rr(ctx, 10, h - 32, w - 20, 24, 8);
      ctx.fillStyle = 'rgba(8,12,18,.7)'; ctx.fill();
      txt(ctx, summary, w / 2, h - 15, { size: 11.5, weight: 700, color: sCol, align: 'center' });
      // бейдж видимости
      txt(ctx, visible ? 'видимое' : 'невидимое', 14, 22, { size: 11, weight: 800, color: visible ? p.ok : p.muted });
      txt(ctx, fmtNm(nm), w - 14, 22, { size: 13, weight: 800, color: beamCol, align: 'right' });
    },
  });
})();
