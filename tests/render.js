'use strict';
/* Рендер всех режимов физики в PNG (jsdom + @napi-rs/canvas).
   Запуск: node tests/render.js → PNG в tests/render/ */
const path = require('path');
const fs = require('fs');
const { JSDOM, VirtualConsole } = require(path.join(__dirname, '..', 'testenv', 'node_modules', 'jsdom'));
const { createCanvas } = require(path.join(__dirname, '..', 'testenv', 'node_modules', '@napi-rs', 'canvas'));

const INDEX = path.resolve(__dirname, '..', 'index.html');
const OUT = path.join(__dirname, 'render');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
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
        constructor(o) {
          this.domElement = (o && o.canvas) || w.document.createElement('canvas');
          this.info = { render: {} }; this.shadowMap = {};
          this.capabilities = { getMaxAnisotropy: () => 1, isWebGL2: false };
        }
        setPixelRatio() {} setSize() {} render() {} compile() {} dispose() {}
        setAnimationLoop() {} setRenderTarget() {} forceContextLoss() {}
        getSize(t) { if (t) { t.width = 0; t.height = 0; return t; } return { width: 0, height: 0 }; }
        getContext() { return null; }
      }
      try {
        Object.defineProperty(w, 'THREE', {
          configurable: true,
          get() {
            if (!real) return undefined;
            return new Proxy(real, {
              get(t, k) { if (k === 'WebGLRenderer') return Stub; const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; },
              set(t, k, v) { t[k] = v; return true; },
            });
          },
          set(v) { real = v; },
        });
      } catch (e) { /* noop */ }
      try { const or = w.history.replaceState.bind(w.history); w.history.replaceState = (...a) => { try { or(...a); } catch (_) {} }; } catch (e) { /* noop */ }
      w.console.error = () => {};
    },
  });
  const w = dom.window, d = w.document;
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) { if (w.NDTP && w.NDTP.core && w.NDTP.physics) break; await sleep(50); }
  d.querySelector('[data-nav="physics"]').click(); await sleep(150);
  const save = (name) => {
    const c = d.querySelector('#physCanvas');
    fs.writeFileSync(path.join(OUT, name + '.png'), c.__nc2d.toBuffer('image/png'));
    console.log('saved', name);
  };
  const modes = [...d.querySelectorAll('[data-phenomenon]')].map((b) => b.dataset.phenomenon);
  for (const m of modes) { d.querySelector(`[data-phenomenon="${m}"]`).click(); await sleep(140); save(m); }
  // варианты
  d.querySelector('[data-phenomenon="focus"]').click(); await sleep(80);
  d.querySelector('[data-focus-mode="B"]').click(); await sleep(140); save('focusB');
  const obj = d.querySelector('#ph-obj'); obj.value = '30'; obj.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(140); save('focusB_virtual');
  d.querySelector('[data-phenomenon="disperse"]').click(); await sleep(80);
  const src = d.querySelector('#ph-source'); src.value = '532'; src.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(140); save('disperse532');
  d.querySelector('[data-phenomenon="refract"]').click(); await sleep(80);
  const pair = d.querySelector('#ph-pair'); pair.value = 'ga'; pair.dispatchEvent(new w.Event('change', { bubbles: true }));
  const ang = d.querySelector('#ph-angle'); ang.value = '80'; ang.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(140); save('refract_tir');
  ang.value = '5'; ang.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(140); save('refract_small');
  d.querySelector('[data-phenomenon="polarize"]').click(); await sleep(80);
  const pol = d.querySelector('#ph-polar'); pol.value = '90'; pol.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(140); save('polarize90');
  w.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
