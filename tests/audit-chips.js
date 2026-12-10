'use strict';
/* Аудит «слипания» подписей на canvas физики: для каждого режима берёт
   реестры chipSpots/labelSpots из NDTP.physics и сообщает пары с зазором
   меньше порога. Запуск: node tests/audit-chips.js */
const path = require('path');
const { JSDOM, VirtualConsole } = require(path.join(__dirname, '..', 'testenv', 'node_modules', 'jsdom'));
const { createCanvas } = require(path.join(__dirname, '..', 'testenv', 'node_modules', '@napi-rs', 'canvas'));

const INDEX = path.resolve(__dirname, '..', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHIP_MIN = 9, LABEL_MIN = 7;   // требуемые зазоры, px

function gap(a, b) {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
  const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
  if (dx > 0 && dy > 0) return Math.hypot(dx, dy);   // по диагонали
  return Math.max(dx, dy);                            // по одной оси; 0 = пересечение
}

(async () => {
  const vc = new VirtualConsole();
  const dom = await JSDOM.fromFile(INDEX, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.Element.prototype.setPointerCapture = w.Element.prototype.setPointerCapture || function () {};
      w.Element.prototype.releasePointerCapture = w.Element.prototype.releasePointerCapture || function () {};
      w.Element.prototype.hasPointerCapture = w.Element.prototype.hasPointerCapture || function () { return false; };
      w.confirm = () => true; w.alert = () => {}; w.scrollTo = () => {};
      w.HTMLCanvasElement.prototype.getContext = function (t) {
        if (t !== '2d') return null;
        if (!this.__nc2d) { this.__nc2d = createCanvas(this.width || 300, this.height || 150); this.__ncctx = this.__nc2d.getContext('2d'); }
        return this.__ncctx;
      };
      let real = null;
      class Stub {
        constructor(o) { this.domElement = (o && o.canvas) || w.document.createElement('canvas'); this.info = { render: {} }; this.shadowMap = {}; this.capabilities = { getMaxAnisotropy: () => 1 }; }
        setPixelRatio() {} setSize() {} render() {} compile() {} dispose() {} setAnimationLoop() {} setRenderTarget() {} forceContextLoss() {}
        getSize(t) { if (t) { t.width = 0; t.height = 0; return t; } return { width: 0, height: 0 }; } getContext() { return null; }
      }
      try {
        Object.defineProperty(w, 'THREE', { configurable: true,
          get() { if (!real) return undefined; return new Proxy(real, { get(t, k) { if (k === 'WebGLRenderer') return Stub; const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; }, set(t, k, v) { t[k] = v; return true; } }); },
          set(v) { real = v; } });
      } catch (e) { /* noop */ }
      try { const or = w.history.replaceState.bind(w.history); w.history.replaceState = (...a) => { try { or(...a); } catch (_) {} }; } catch (e) { /* noop */ }
      w.console.error = () => {};
    },
  });
  const w = dom.window, d = w.document;
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) { if (w.NDTP && w.NDTP.physics && w.NDTP.physics.spots) break; await sleep(50); }
  d.querySelector('[data-nav="physics"]').click(); await sleep(150);

  const scenarios = [];
  for (const b of d.querySelectorAll('[data-phenomenon]')) scenarios.push([b.dataset.phenomenon, null]);
  scenarios.push(['focus', 'B'], ['focus', 'B30'], ['disperse', '532'], ['refract', 'tir'], ['refract', 'a5'], ['polarize', '90']);

  let totalBad = 0;
  for (const [mode, variant] of scenarios) {
    d.querySelector(`[data-phenomenon="${mode}"]`).click(); await sleep(90);
    if (variant === 'B' || variant === 'B30') { d.querySelector('[data-focus-mode="B"]').click(); await sleep(90); }
    if (variant === 'B30') { const el = d.querySelector('#ph-obj'); el.value = '30'; el.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(90); }
    if (variant === '532') { const el = d.querySelector('#ph-source'); el.value = '532'; el.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(90); }
    if (variant === 'tir' || variant === 'a5') {
      const pr = d.querySelector('#ph-pair'); pr.value = variant === 'tir' ? 'ga' : 'ag'; pr.dispatchEvent(new w.Event('change', { bubbles: true }));
      const an = d.querySelector('#ph-angle'); an.value = variant === 'tir' ? '80' : '5'; an.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(90);
    }
    if (variant === '90') { const el = d.querySelector('#ph-polar'); el.value = '90'; el.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(90); }

    const chips = w.NDTP.physics.spots();
    const labels = w.NDTP.physics.labels();
    const name = mode + (variant ? ':' + variant : '');
    const bad = [];
    for (let i = 0; i < chips.length; i++) {
      for (let j = i + 1; j < chips.length; j++) {
        const g = gap(chips[i], chips[j]);
        if (g < CHIP_MIN) bad.push(`chip↔chip ${g.toFixed(1)}px  «${i}»/«${j}» [${chips[i].x},${chips[i].y}] [${chips[j].x},${chips[j].y}]`);
      }
      for (const lb of labels) {
        const g = gap(chips[i], lb);
        if (g < LABEL_MIN) bad.push(`chip↔label ${g.toFixed(1)}px  chip[${chips[i].x},${chips[i].y}]↔label[${lb.x.toFixed(0)},${lb.y.toFixed(0)}]`);
      }
    }
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const g = gap(labels[i], labels[j]);
        if (g < LABEL_MIN) bad.push(`label↔label ${g.toFixed(1)}px`);
      }
    }
    if (bad.length) { totalBad += bad.length; console.log(`✗ ${name} (${chips.length} chips, ${labels.length} labels)`); bad.forEach((b) => console.log('    ' + b)); }
    else console.log(`✓ ${name} (${chips.length} chips, ${labels.length} labels) — зазоры норм`);
  }
  console.log(totalBad ? `\nНарушений: ${totalBad}` : '\nВсе зазоры в норме ✓');
  w.close(); process.exit(totalBad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
