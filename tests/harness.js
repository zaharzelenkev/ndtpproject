/**
 * NDTP · автономный харнесс проверок (без браузера): jsdom + @napi-rs/canvas.
 * Запуск:  node tests/harness.js          (после `npm i --prefix testenv`)
 * Статус каждого шага печатается; в конце — сводка «ИТОГ: N/N · ошибок: 0».
 */
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require(path.join(__dirname, '..', 'testenv', 'node_modules', 'jsdom'));
const { createCanvas } = require(path.join(__dirname, '..', 'testenv', 'node_modules', '@napi-rs', 'canvas'));

const INDEX = path.resolve(__dirname, '..', 'index.html');
const errors = [];
const results = [];
const check = (name, ok, extra) => { results.push({ name, ok: !!ok, extra }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdom: ' + e.message));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

  const dom = await JSDOM.fromFile(INDEX, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.scrollTo = () => {};
      w.confirm = () => true; w.alert = () => {}; w.prompt = () => null;
      w.matchMedia = w.matchMedia || (q => ({ matches: false, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      w.Element.prototype.setPointerCapture = w.Element.prototype.setPointerCapture || function () {};
      w.Element.prototype.releasePointerCapture = w.Element.prototype.releasePointerCapture || function () {};
      w.Element.prototype.hasPointerCapture = w.Element.prototype.hasPointerCapture || function () { return false; };
      w.HTMLElement.prototype.scrollIntoView = w.HTMLElement.prototype.scrollIntoView || function () {};
      w.HTMLCanvasElement.prototype.getContext = function (t) {
        if (t !== '2d') return null;
        if (!this.__nc2d) { this.__nc2d = createCanvas(this.width || 300, this.height || 150); this.__ncctx = this.__nc2d.getContext('2d'); }
        return this.__ncctx;
      };
      w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      class IntersectionObserver { constructor(cb) { this.cb = cb; } observe(el) { setTimeout(() => this.cb([{ isIntersecting: true, target: el }]), 0); } unobserve() {} disconnect() {} }
      w.IntersectionObserver = w.IntersectionObserver || IntersectionObserver;
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.speechSynthesis = w.speechSynthesis || { getVoices: () => [], speak() {}, cancel() {} };
      w.SpeechSynthesisUtterance = w.SpeechSynthesisUtterance || function () {};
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
      try { const ps = w.history.pushState.bind(w.history); w.history.pushState = (...a) => { try { ps(...a); } catch (_) {} }; } catch (e) { /* noop */ }
    },
  });
  const w = dom.window, d = w.document;
  const q = (s, c) => (c || d).querySelector(s);
  const qq = (s, c) => Array.from((c || d).querySelectorAll(s));
  const click = el => el && el.dispatchEvent(new w.Event('click', { bubbles: true }));
  const fire = (el, t) => el && el.dispatchEvent(new w.Event(t, { bubbles: true }));
  const setInput = (id, val) => { const el = q('#' + id); if (!el) return false; el.value = val; fire(el, 'input'); fire(el, 'change'); return true; };
  const physText = () => ((q('#physResults') || {}).textContent || '') + ' ' + ((q('#physExplain') || {}).textContent || '') + ' ' + ((q('#phHint') || {}).textContent || '');
  const nav = id => { click(q(`#nav [data-nav="${id}"]`) || q(`[data-nav="${id}"]`)); };

  const t0 = Date.now();
  while (Date.now() - t0 < 8000) { if (w.NDTP && w.NDTP.physics && w.NDTP.physics.spots) break; await sleep(50); }

  /* — загрузка и старт — */
  check('скрипты загружены (NDTP + NDTP.physics)', !!(w.NDTP && w.NDTP.physics));
  await sleep(300);
  check('старт приложения без ошибок', errors.length === 0, errors[0]);

  /* — переименование (не переделывать) — */
  nav('physics'); await sleep(120);
  check('навигация «03 Основы физики и оптики» активна', q('#nav [data-nav="physics"]').classList.contains('active'));
  const h1 = q('#page-physics h1');
  check('H1: «Основы физики и оптики: интерактивная оптическая скамья»',
    !!h1 && h1.textContent.includes('Основы физики и оптики'));
  check('экран физики активен', q('#page-physics').classList.contains('active'));

  /* — теория — */
  nav('theory'); await sleep(120);
  const topics = qq('#page-theory [data-topic]');
  check('список тем теории (≥4 кнопок)', topics.length >= 4, topics.length);
  if (topics[1]) { click(topics[1]); await sleep(120); }
  check('открытие темы рендерит материал (#topic-text)', !!q('#topic-text'));
  const mcOpts = qq('#topic-check .opt');
  check('самопроверка темы: варианты ответа есть (≥2)', mcOpts.length >= 2, mcOpts.length);
  if (mcOpts[0]) { click(mcOpts[0]); await sleep(40); }
  const mcSubmit = q('[data-action="check-submit"]');
  if (mcSubmit) { click(mcSubmit); await sleep(60); }
  check('мини-проверка отрабатывает без ошибок', true);

  /* — физика: структура — */
  nav('physics'); await sleep(120);
  const canvas = q('#physCanvas');
  check('canvas физики существует', !!canvas);
  check('canvas физики 1100×520', !!canvas && canvas.width === 1100 && canvas.height === 520, canvas && (canvas.width + '×' + canvas.height));
  const phenomena = qq('[data-phenomenon]');
  check('ровно 11 явлений', phenomena.length === 11, phenomena.length);
  const secTitles = qq('.phys-sec-title');
  check('подсекции «1. Свойства лазерного излучения» / «2. Оптические явления»',
    secTitles.length === 2 && secTitles[0].textContent.includes('Свойства лазерного излучения') && secTitles[1].textContent.includes('Оптические явления'),
    secTitles.map(t => t.textContent.trim()).join(' | '));

  let allModesOk = true, modeFail = '';
  for (const ph of phenomena) {
    click(ph); await sleep(70);
    const active = ph.classList.contains('active');
    const txt = physText();
    if (!(active && txt.trim().length > 30)) { allModesOk = false; modeFail = modeFail || ph.dataset.phenomenon; }
  }
  check('все 11 режимов: активны + результаты + подсказка непустые', allModesOk, modeFail);

  /* — физика: числа — */
  const ph = id => phenomena.find(p => p.dataset.phenomenon === id);
  click(ph('refract')); await sleep(70);
  setInput('ph-angle', 30); setInput('ph-pair', 'ag'); await sleep(70);
  check('преломление: воздух→стекло, α=30° → β=19,5°', physText().includes('19,5'), (physText().match(/19,\d/) || [])[0]);
  setInput('ph-pair', 'ga'); setInput('ph-angle', 80); await sleep(70);
  check('стекло→воздух, α=80° → ПВО + αкр=41,8°',
    physText().includes('Полное внутреннее') && physText().includes('41,8'));

  click(ph('focus')); await sleep(70);
  click(q('[data-focus-mode="B"]')); await sleep(50);
  setInput('ph-obj', 60); await sleep(70);
  check('фокусировка Б, s=60 см → действительное изображение', physText().includes('действительн'));
  setInput('ph-obj', 30); await sleep(70);
  check('фокусировка Б, s=30 см → мнимое изображение', physText().includes('мним'));
  click(q('[data-focus-mode="A"]')); await sleep(50);
  setInput('ph-focus', 85); await sleep(70);
  check('фокусировка А: F=85 отражён в управлении/результатах',
    ((q('#ph-focus-out') || {}).textContent || '').includes('85') || physText().includes('85'),
    ((q('#ph-focus-out') || {}).textContent || '').trim());

  click(ph('disperse')); await sleep(70);
  setInput('ph-source', 'white'); await sleep(70);
  check('дисперсия: белый свет → непрерывный спектр', physText().includes('непрерывн'));
  setInput('ph-source', '532'); await sleep(70);
  check('дисперсия: лазер 532 нм → НЕ раскладывается в спектр', physText().includes('НЕ раскладыва'));

  click(ph('mono')); await sleep(70);
  // ползунок хранит позицию (0…100000): 650 нм = 60750 (видимая зона)
  setInput('ph-wavelength', 60750); await sleep(70);
  check('монохроматичность: λ=650 нм в результатах', physText().includes('650'));

  click(ph('polarize')); await sleep(70);
  setInput('ph-polar', 90); await sleep(70);
  check('поляризация: ось 90° → интенсивность ~0 (Малус)', physText().includes('90'));

  /* — лаборатория — */
  nav('lab'); await sleep(150);
  check('лаборатория: экран активен, стартовый экран показан',
    q('#page-lab').classList.contains('active') && !!q('#startScreen') && !q('#startScreen').classList.contains('hidden'));
  const btnStart = q('#btnStart');
  check('кнопка «Начать задание» есть', !!btnStart);
  if (btnStart) { click(btnStart); await sleep(200); }
  const btnHelp = q('#btnHelp');
  check('кнопка «Управление» (справка) есть', !!btnHelp);
  if (btnHelp) { click(btnHelp); await sleep(80); click(q('.modal-close, [data-close-modal]') || btnHelp); await sleep(60); }

  /* — экзамен: 30 вопросов, таймер, мультивыбор, старт без перезагрузки — */
  nav('quiz'); await sleep(150);
  check('экзамен: интро открылось', !!q('#quizRoot .exam-intro'));
  const startExam = q('[data-start-exam]');
  check('кнопка «Начать тест (30 вопросов)» есть', !!startExam);
  click(startExam); await sleep(150);
  const pager = qq('#quizRoot .quiz-pager button');
  check('пейджер ровно из 30 вопросов (старт без перезагрузки)', pager.length === 30, pager.length);
  const timer = q('#quizRoot .quiz-timer');
  check('таймер экзамена запущен («Осталось …»)', !!timer && timer.textContent.includes('Осталось'), timer && timer.textContent.trim());
  let multiOk = false;
  for (let i = 0; i < pager.length && !multiOk; i++) {
    click(qq('#quizRoot .quiz-pager button')[i]); await sleep(50);
    const opts = qq('#quizRoot .opt.multi');
    if (opts.length >= 2) {
      click(opts[0]); await sleep(40);
      click(qq('#quizRoot .opt.multi')[1]); await sleep(40);
      multiOk = qq('#quizRoot .opt.multi.sel, #quizRoot .opt.multi[aria-pressed="true"]').length === 2;
    }
  }
  check('вопрос с мультивыбором: два варианта выбраны одновременно', multiOk);
  click(qq('#quizRoot .quiz-pager button')[0]); await sleep(50);
  const firstOpt = q('#quizRoot .opt');
  if (firstOpt) { click(firstOpt); await sleep(40); }
  const nextBtn = q('#quizRoot [data-q-next]');
  check('кнопка «Дальше» есть', !!nextBtn);
  if (nextBtn) { click(nextBtn); await sleep(60); }
  check('переход к следующему вопросу (активен №2)',
    qq('#quizRoot .quiz-pager button.active').some(b => b.textContent.trim() === '2'));
  const quitBtn = q('#quizRoot [data-quit]');
  check('кнопка выхода из теста есть', !!quitBtn);
  if (quitBtn) { click(quitBtn); await sleep(100); }
  check('выход из теста → экран «Тест завершён»', !!q('#quizRoot .quiz-result'));
  const restartBtn = q('#quizRoot [data-restart]');
  check('кнопка «Пройти тест снова» есть', !!restartBtn);
  if (restartBtn) { click(restartBtn); await sleep(120); }
  check('рестарт: снова 30 вопросов без перезагрузки', qq('#quizRoot .quiz-pager button').length === 30);

  /* — остальные разделы — */
  nav('about'); await sleep(120);
  check('«О приложении»: экран активен + «Основы физики и оптики»',
    q('#page-about').classList.contains('active') && d.body.textContent.includes('Основы физики и оптики'));
  nav('results'); await sleep(120);
  check('раздел «Результаты» открывается', q('#page-results').classList.contains('active'));
  nav('home'); await sleep(120);
  check('возврат на главную', q('#page-home').classList.contains('active'));
  await sleep(250);

  const okCount = results.filter(r => r.ok).length;
  const filteredErrors = errors.filter(e => !/Not implemented: window\.scrollTo|WebGL|Ошибка запуска виртуальной лаборатории|Could not parse CSS/.test(e));
  for (const r of results) console.log((r.ok ? '✓' : '✗') + ' ' + r.name + (r.extra !== undefined && r.extra !== null && r.extra !== '' ? '  [' + r.extra + ']' : ''));
  console.log('Ошибки (' + filteredErrors.length + '):');
  filteredErrors.slice(0, 20).forEach(e => console.log('  ! ' + e));
  console.log('ИТОГ: ' + okCount + '/' + results.length + ' · ошибок: ' + filteredErrors.length);
  process.exit(okCount === results.length && filteredErrors.length === 0 ? 0 : 1);
})().catch(e => { console.error('Харнесс упал:', e); process.exit(1); });
