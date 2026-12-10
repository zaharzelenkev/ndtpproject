/* ==========================================================================
   core.js — общие утилиты, хранилище прогресса (LocalStorage), маршрутизатор,
   тема оформления, модальное окно, уведомления, расчёт итогового балла
   ========================================================================== */
(function () {
  'use strict';
  const NDTP = (window.NDTP = window.NDTP || {});

  // ---------- утилиты ----------
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtTime = (s) => pad2(Math.floor(s / 60)) + ':' + pad2(Math.floor(s % 60));
  const fmtDate = (iso) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear() + ', ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const onReady = (fn) => { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn); else fn(); };

  // ---------- шина событий ----------
  const handlers = {};
  const bus = {
    on(type, fn) { (handlers[type] = handlers[type] || []).push(fn); return () => { handlers[type] = handlers[type].filter((f) => f !== fn); }; },
    emit(type, data) { for (const fn of handlers[type] || []) { try { fn(data); } catch (e) { console.error('[NDTP] ошибка обработчика ' + type, e); } } },
  };

  // ---------- хранилище прогресса ----------
  const KEY = 'ndtp-laser-safety-v1';
  const defaults = () => ({
    v: 1,
    theme: 'dark',
    profile: { name: '', author: 'Захар Зеленкевич', supervisor: '' },
    theory: {},                      // id темы -> { read, check: { correct, total }, done, time }
    practice: {},                    // id сценария -> { attempts, best, last }
    quiz: { attempts: [], best: null },
    history: [],                     // лента попыток
    settings: { sound: true, quality: 'auto' },
  });

  function load() {
    const base = defaults();
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') return base;
    const d = Object.assign({}, base, raw);
    d.profile = Object.assign({}, base.profile, raw.profile || {});
    d.settings = Object.assign({}, base.settings, raw.settings || {});
    d.theory = raw.theory && typeof raw.theory === 'object' ? raw.theory : {};
    d.practice = raw.practice && typeof raw.practice === 'object' ? raw.practice : {};
    d.quiz = Object.assign({}, base.quiz, raw.quiz || {});
    if (!Array.isArray(d.quiz.attempts)) d.quiz.attempts = [];
    if (!Array.isArray(d.history)) d.history = [];
    return d;
  }

  let data = load();
  let saveTimer = null;
  function saveNow() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { console.warn('[NDTP] Не удалось сохранить прогресс в LocalStorage:', e && e.message); }
  }
  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 120);
  }
  window.addEventListener('pagehide', () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveNow(); } });

  function pushHistory(entry) {
    data.history.unshift(Object.assign({ id: uid(), date: new Date().toISOString() }, entry));
    if (data.history.length > 300) data.history.length = 300;
  }

  const Store = {
    KEY,
    get() { return data; },
    update(fn) { fn(data); save(); bus.emit('store:change', data); },
    reset() {
      const theme = data.theme, profile = data.profile, settings = data.settings;
      data = defaults();
      data.theme = theme; data.profile = profile; data.settings = settings;
      saveNow(); bus.emit('store:change', data); bus.emit('store:reset', data);
    },

    // теория
    theoryState(id) { return data.theory[id] || { read: false, check: null, done: false }; },
    setTheoryRead(id) {
      const s = Object.assign({ read: false, check: null, done: false }, data.theory[id]);
      if (!s.read) { s.read = true; s.time = new Date().toISOString(); }
      s.done = !!(s.read && s.check && s.check.correct === s.check.total && s.check.total > 0);
      data.theory[id] = s; save(); bus.emit('store:change', data);
      return s;
    },
    setTheoryCheck(id, correct, total) {
      const s = Object.assign({ read: false, check: null, done: false }, data.theory[id]);
      s.check = { correct, total, time: new Date().toISOString() };
      s.done = !!(s.read && correct === total && total > 0);
      data.theory[id] = s; save(); bus.emit('store:change', data);
      return s;
    },

    // практика
    savePractice(r) {
      const p = data.practice[r.scenarioId] || { attempts: 0, best: null, last: null };
      p.attempts += 1; p.last = r;
      const better = !p.best || (r.passed && !p.best.passed) || (r.passed === p.best.passed && r.score > p.best.score);
      if (better) p.best = r;
      data.practice[r.scenarioId] = p;
      pushHistory({ type: 'practice', ref: r.scenarioId, title: r.title, mode: r.mode, score: r.score, passed: r.passed, critical: r.criticalCount, violations: r.violations.length });
      save(); bus.emit('store:change', data);
      return p;
    },

    // проверка знаний
    saveQuiz(r) {
      data.quiz.attempts.unshift(r);
      if (data.quiz.attempts.length > 60) data.quiz.attempts.length = 60;
      if (!data.quiz.best || r.score > data.quiz.best.score) data.quiz.best = { score: r.score, date: r.date, count: r.count, correct: r.correct };
      pushHistory({ type: 'quiz', ref: r.kind, title: r.kind === 'exam' ? 'Экзамен' : 'Тренировка по темам', score: r.score, passed: r.score >= 70, critical: 0, violations: 0 });
      save(); bus.emit('store:change', data);
    },
  };

  // ---------- расчёт итоговых показателей ----------
  // Итоговый балл = 0,25 × Теория + 0,35 × Практика + 0,40 × Проверка знаний.
  // Теория — доля тем, изученных и проверенных самопроверкой.
  // Практика — средний лучший балл по всем сценариям (непройденные считаются как 0).
  // Проверка знаний — лучший результат экзамена.
  const WEIGHTS = { theory: 0.25, practice: 0.35, quiz: 0.4 };
  const Scoring = {
    WEIGHTS,
    theory(topicIds) {
      let done = 0, read = 0;
      for (const id of topicIds) { const s = data.theory[id]; if (s && s.read) read++; if (s && s.done) done++; }
      return { done, read, total: topicIds.length, pct: topicIds.length ? Math.round((done / topicIds.length) * 100) : 0 };
    },
    practice(scenarioIds) {
      let sum = 0, passed = 0, attempted = 0, critical = 0, violations = 0, attempts = 0;
      for (const id of scenarioIds) {
        const p = data.practice[id];
        if (!p) continue;
        attempted++; attempts += p.attempts;
        if (p.best) { sum += p.best.passed ? p.best.score : Math.min(p.best.score, 50); if (p.best.passed) passed++; critical += p.best.criticalCount || 0; violations += Array.isArray(p.best.violations) ? p.best.violations.length : 0; }
      }
      const total = scenarioIds.length;
      return { pct: total ? Math.round(sum / total) : 0, passed, attempted, total, critical, violations, attempts };
    },
    quiz() {
      const b = data.quiz.best;
      return { pct: b ? b.score : 0, best: b, attempts: data.quiz.attempts.length, last: data.quiz.attempts[0] || null };
    },
    overall(topicIds, scenarioIds) {
      const t = Scoring.theory(topicIds), p = Scoring.practice(scenarioIds), q = Scoring.quiz();
      const score = Math.round(WEIGHTS.theory * t.pct + WEIGHTS.practice * p.pct + WEIGHTS.quiz * q.pct);
      let level, tone;
      if (score >= 85 && p.critical === 0) { level = 'Отличный уровень подготовки'; tone = 'ok'; }
      else if (score >= 70 && p.critical === 0) { level = 'Хороший уровень подготовки'; tone = 'ok'; }
      else if (score >= 50) { level = 'Требуется закрепление материала'; tone = 'warn'; }
      else { level = 'Требуется обучение'; tone = 'bad'; }
      return { score, level, tone, theory: t, practice: p, quiz: q, critical: p.critical };
    },
  };

  // ---------- маршрутизатор страниц ----------
  const PAGES = ['home', 'theory', 'physics', 'lab', 'practice', 'quiz', 'results', 'about'];
  const TITLES = {
    home: 'Главная', theory: 'Теоретическая подготовка', physics: 'Основы физики и оптики', lab: 'Виртуальная лаборатория',
    practice: 'Практические задания', quiz: 'Проверка знаний', results: 'Результаты обучения', about: 'О проекте',
  };
  let current = null;
  const Router = {
    PAGES,
    get current() { return current; },
    go(id, opts) {
      if (!PAGES.includes(id)) id = 'home';
      const prev = current;
      current = id;
      for (const p of $$('.page')) p.classList.toggle('active', p.dataset.page === id);
      for (const b of $$('#nav button')) b.classList.toggle('active', b.dataset.nav === id);
      $('#nav').classList.remove('open');
      const mb = $('#btnMenu'); if (mb) mb.setAttribute('aria-expanded', 'false');
      const want = '#' + id;
      if (location.hash !== want && !(opts && opts.keepHash)) history.replaceState(null, '', want);
      document.title = TITLES[id] + ' — Лазерная безопасность · НДТП';
      if (prev !== id) {
        if (prev === 'lab') bus.emit('lab:leave');
        if (id === 'lab') bus.emit('lab:enter');
        bus.emit('page:' + id, { from: prev });
      }
      if (!(opts && opts.noScroll)) window.scrollTo({ top: 0, behavior: 'auto' });
    },
    start() {
      const id = (location.hash || '').replace('#', '');
      Router.go(PAGES.includes(id) ? id : 'home', { keepHash: true });
      window.addEventListener('hashchange', () => {
        const h = (location.hash || '').replace('#', '');
        if (PAGES.includes(h) && h !== current) Router.go(h, { keepHash: true });
      });
    },
  };

  // ---------- тема ----------
  const Theme = {
    get() { return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; },
    set(t) {
      document.documentElement.setAttribute('data-theme', t);
      data.theme = t; save(); bus.emit('theme', t);
    },
    toggle() { Theme.set(Theme.get() === 'dark' ? 'light' : 'dark'); },
  };

  // ---------- модальное окно и уведомления ----------
  let lastFocus = null;
  const UI = {
    modal(html) {
      lastFocus = document.activeElement;
      const body = $('#appModalBody');
      body.innerHTML = html;
      $('#appModal').classList.remove('hidden');
      const f = body.querySelector('button, [href], input, select, textarea');
      if (f) f.focus();
      return body;
    },
    closeModal() {
      $('#appModal').classList.add('hidden');
      $('#appModalBody').innerHTML = '';
      if (lastFocus && lastFocus.focus) lastFocus.focus();
      lastFocus = null;
    },
    isModalOpen() { return !$('#appModal').classList.contains('hidden'); },
    toast(kind, title, text, ms) {
      const box = $('#appToasts');
      const el = document.createElement('div');
      el.className = 'toast ' + (kind || 'info');
      const b = document.createElement('b'); b.textContent = title; el.appendChild(b);
      if (text) { const sp = document.createElement('span'); sp.textContent = text; el.appendChild(sp); }
      box.appendChild(el);
      while (box.children.length > 4) box.firstChild.remove();
      setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, ms || 4800);
    },
  };
  onReady(() => {
    $('#appModalClose').addEventListener('click', UI.closeModal);
    $('#appModal').addEventListener('click', (e) => { if (e.target.id === 'appModal') UI.closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && UI.isModalOpen()) UI.closeModal(); });
  });

  // ---------- общие обработчики навигации ----------
  onReady(() => {
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-nav]');
      if (!t) return;
      e.preventDefault();
      Router.go(t.dataset.nav);
    });
    $('#btnTheme').addEventListener('click', Theme.toggle);
    $('#btnMenu').addEventListener('click', () => {
      const open = $('#nav').classList.toggle('open');
      $('#btnMenu').setAttribute('aria-expanded', String(open));
    });
    document.documentElement.setAttribute('data-theme', data.theme === 'light' ? 'light' : 'dark');
  });

  NDTP.core = { $, $$, esc, clamp, pad2, fmtTime, fmtDate, uid, shuffle, onReady, bus, Store, Scoring, Router, Theme, UI };
})();
