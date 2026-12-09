/* ==========================================================================
   lab.js — локальный движок виртуальной 3D-лаборатории (адаптация legacy)
   ========================================================================== */
(function(){
  'use strict';
  const NDTP=window.NDTP=window.NDTP||{};
  let booted=false, bootError=null;
  function boot(){
    if(booted)return;
    if(!window.THREE){bootError='Three.js не загружен';const l=document.getElementById('loadingText');if(l)l.textContent=bootError;return;}
    try{ startGame(window.THREE); booted=true; document.getElementById('loading').classList.add('hidden'); document.getElementById('startScreen').classList.remove('hidden'); }
    catch(e){console.error('[NDTP] Ошибка запуска виртуальной лаборатории',e);bootError=e.message||String(e);const l=document.getElementById('loading');if(l){l.classList.remove('hidden');l.innerHTML='<div class="card small"><div class="kicker">ОШИБКА</div><h2>Не удалось запустить лабораторию</h2><p>'+String(bootError).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))+'</p></div>';}}
  }
  NDTP.lab={boot,openScenario(id){boot();if(window.__ndtp&&window.__ndtp.selectScenario)window.__ndtp.selectScenario(id);},get error(){return bootError;}};
  if(NDTP.core){NDTP.core.bus.on('lab:enter',boot);NDTP.core.bus.on('three:ready',()=>{if(NDTP.core.Router.current==='lab')boot();});NDTP.core.bus.on('lab:leave',()=>{if(window.__ndtp&&window.__ndtp.leave)window.__ndtp.leave();});}
function startGame(THREE) {
  'use strict';

  // --------------------------------------------------------------------------
  //  2.1. Мелкие утилиты
  // --------------------------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  // Экспоненциальное сглаживание: плавное приближение значения к цели
  const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtTime = (s) => pad2(Math.floor(s / 60)) + ':' + pad2(Math.floor(s % 60));
  const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';

  // --------------------------------------------------------------------------
  //  2.2. Звук: всё синтезируется через WebAudio, файлов нет
  // --------------------------------------------------------------------------
  const Sfx = (() => {
    let ctx = null, master = null, noiseBuf = null, muted = false;
    const loops = {}, loopVol = {};

    function ensure() {
      if (ctx) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try { ctx = new AC(); } catch (e) { return false; }
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.6;
      master.connect(ctx.destination);
      // двухсекундный буфер белого шума — основа для «воздуха» и шипения
      const len = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return true;
    }

    function tone(freq, dur, o = {}) {
      if (!ctx || muted) return;
      const t0 = ctx.currentTime + (o.delay || 0);
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(o.vol || 0.2, t0 + (o.attack || 0.008));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(master);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
    }

    function noiseBurst(dur, o = {}) {
      if (!ctx || muted) return;
      const t0 = ctx.currentTime + (o.delay || 0);
      const src = ctx.createBufferSource(); src.buffer = noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.freq || 800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(o.vol || 0.2, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
    }

    // короткие сигналы
    const sounds = {
      click:   () => { tone(1500, 0.04, { type: 'square', vol: 0.05 }); tone(600, 0.07, { vol: 0.08 }); },
      beep:    () => tone(980, 0.12, { vol: 0.14 }),
      error:   () => { tone(240, 0.16, { type: 'square', vol: 0.09 }); tone(180, 0.2, { type: 'square', vol: 0.09, delay: 0.17 }); },
      alarm:   () => { for (let i = 0; i < 4; i++) tone(i % 2 ? 760 : 980, 0.2, { type: 'sawtooth', vol: 0.13, delay: i * 0.22 }); },
      success: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.34, { vol: 0.16, delay: i * 0.12, type: 'triangle' })),
      fail:    () => { tone(320, 0.7, { type: 'sawtooth', vol: 0.14, to: 70 }); noiseBurst(0.5, { vol: 0.12 }); },
      servo:   () => tone(170, 0.45, { type: 'triangle', vol: 0.07, to: 330 }),
      pickup:  () => tone(520, 0.11, { vol: 0.12, to: 900 }),
      place:   () => { tone(300, 0.14, { vol: 0.14, to: 160 }); noiseBurst(0.1, { vol: 0.1, freq: 500 }); },
      on:      () => { tone(660, 0.09, { vol: 0.12 }); tone(990, 0.14, { vol: 0.12, delay: 0.09 }); },
      off:     () => { tone(660, 0.09, { vol: 0.12 }); tone(440, 0.14, { vol: 0.12, delay: 0.09 }); },
    };

    // непрерывные источники (управляются только громкостью)
    const builders = {
      // вытяжной вентилятор: шум воздуха + низкий гул
      fan(out) {
        const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 240; f.Q.value = 0.6;
        const g = ctx.createGain(); g.gain.value = 1.4;
        s.connect(f); f.connect(g); g.connect(out); s.start();
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 50;
        const og = ctx.createGain(); og.gain.value = 0.35;
        o.connect(og); og.connect(out); o.start();
      },
      // чиллер: гул компрессора
      chiller(out) {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 98;
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
        const g = ctx.createGain(); g.gain.value = 0.5;
        o.connect(f); f.connect(g); g.connect(out); o.start();
        const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
        const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 500;
        const g2 = ctx.createGain(); g2.gain.value = 0.5;
        s.connect(f2); f2.connect(g2); g2.connect(out); s.start();
      },
      // работа лазера: шипение + гудение
      laser(out) {
        const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2200;
        const g = ctx.createGain(); g.gain.value = 0.7;
        s.connect(f); f.connect(g); g.connect(out); s.start();
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 118;
        const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 700;
        const g2 = ctx.createGain(); g2.gain.value = 0.25;
        o.connect(f2); f2.connect(g2); g2.connect(out); o.start();
      },
    };

    return {
      unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume(); },
      play(name) { if (ctx && sounds[name]) sounds[name](); },
      loop(name, vol) {
        if (!ctx || loopVol[name] === vol) return;
        loopVol[name] = vol;
        if (!loops[name]) {
          const g = ctx.createGain(); g.gain.value = 0; g.connect(master);
          builders[name](g); loops[name] = g;
        }
        loops[name].gain.setTargetAtTime(vol, ctx.currentTime, 0.3);
      },
      toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.6; return muted; },
    };
  })();

  // --------------------------------------------------------------------------
  //  2.3. Рендерер, сцена, камера, освещение
  // --------------------------------------------------------------------------
  const canvas = $('scene');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const labSize = () => ({ width: canvas.clientWidth || window.innerWidth, height: canvas.clientHeight || window.innerHeight });
  const initialLabSize = labSize();
  renderer.setSize(initialLabSize.width, initialLabSize.height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0d12);
  const FOG_BASE = 0.006, FOG_SMOKE = 0.085;          // плотность тумана: чистый воздух / задымление
  scene.fog = new THREE.FogExp2(0xb4bcc3, FOG_BASE);

  const camera = new THREE.PerspectiveCamera(70, initialLabSize.width / initialLabSize.height, 0.05, 80);
  camera.rotation.order = 'YXZ';
  scene.add(camera);                                   // к камере крепится заготовка «в руках»

  // мягкий заполняющий свет + направленный свет с тенями (имитирует потолочные панели)
  scene.add(new THREE.HemisphereLight(0xeaf3ff, 0x3a3f46, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3.5, 9, 4.5);
  sun.target.position.set(0, 0, -1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -10; sun.shadow.camera.right = 10;
  sun.shadow.camera.top = 8; sun.shadow.camera.bottom = -8;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 22;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // локальные «световые пятна» над рабочими зонами
  for (const x of [-4.9, 0, 4.9]) {
    const pl = new THREE.PointLight(0xfff3df, 7, 7.5, 2);
    pl.position.set(x, 2.75, -0.4);
    scene.add(pl);
  }

  // В учебной визуализации не создаём зеркальных отражений или окружения.
  scene.environment = null;

  // --------------------------------------------------------------------------
  //  2.4. Материалы (общая палитра лаборатории)
  // --------------------------------------------------------------------------
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: Math.max(0.82, roughness), metalness: 0, ...extra });
  const M = {
    wallTop: std(0xdfe6e8, 0.92), wallBottom: std(0x5d7f8d, 0.78), wallStripe: std(0xf0b429, 0.6),
    ceiling: std(0xeef1f3, 0.95),
    steel: std(0x9ea79f, 0.86, 0.08), alu: std(0xa7ada6, 0.9, 0.04),
    darkMetal: std(0x343c35, 0.9, 0.06), black: std(0x1a1f1b, 0.92, 0.03),
    white: std(0xe2e4db, 0.9, 0.02), grey: std(0x929a90, 0.9, 0.05), lightGrey: std(0xc6c9bd, 0.9, 0.03),
    blue: std(0x1e63c8, 0.4, 0.3), red: std(0xd42a2a, 0.4, 0.2), green: std(0x1faa55, 0.4, 0.2),
    yellow: std(0xf2b90f, 0.4, 0.2), orange: std(0xff7a1a, 0.45, 0.1),
    rubber: std(0x1a1c1f, 0.9), tableTop: std(0x39414a, 0.5, 0.15), wood: std(0xc49a62, 0.7),
    duct: std(0x9ba49a, 0.9, 0.04), ductDark: std(0x717a70, 0.92, 0.02),
    ductDS: std(0x9ba49a, 0.9, 0.04, { side: THREE.DoubleSide }),
    glass: std(0xbac8bb, 0.95, 0, { transparent: true, opacity: 0.27, depthWrite: false, side: THREE.DoubleSide }),
    led: std(0xffffff, 0.4, 0, { emissive: 0xffffff, emissiveIntensity: 1.7 }),
  };

  // --------------------------------------------------------------------------
  //  2.5. Помощники построения: CanvasTexture, примитивы, лампы, кнопки, трубки
  // --------------------------------------------------------------------------
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function texFrom(canvas, repeat) {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, maxAniso);
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    return t;
  }
  function rr(ctx, x, y, w, h, r) {            // скруглённый прямоугольник (путь)
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function fillText(ctx, text, x, y, o = {}) {
    ctx.font = (o.weight || 600) + ' ' + (o.size || 24) + 'px ' + FONT;
    ctx.fillStyle = o.color || '#fff';
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.base || 'alphabetic';
    ctx.fillText(text, x, y);
  }
  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {   // перенос по словам, возвращает Y следующей строки
    let line = '';
    for (const word of text.split(' ')) {
      const test = line ? line + ' ' + word : word;
      if (line && ctx.measureText(test).width > maxWidth) { ctx.fillText(line, x, y); line = word; y += lineHeight; }
      else line = test;
    }
    if (line) { ctx.fillText(line, x, y); y += lineHeight; }
    return y;
  }

  function addMesh(parent, geo, mat, x = 0, y = 0, z = 0, cast = true, receive = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast; m.receiveShadow = receive;
    parent.add(m);
    return m;
  }
  const box = (parent, w, h, d, mat, x, y, z, cast) => addMesh(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z, cast);
  const cyl = (parent, r1, r2, h, mat, x, y, z, seg = 24, cast) => addMesh(parent, new THREE.CylinderGeometry(r1, r2, h, seg), mat, x, y, z, cast);
  const plane = (parent, w, h, mat, x, y, z) => addMesh(parent, new THREE.PlaneGeometry(w, h), mat, x, y, z, false, false);

  // Плоскость с CanvasTexture: табличка, плакат, надпись. draw(ctx, w, h) рисует содержимое.
  function signPlane(parent, wM, hM, pxPerM, draw, o = {}) {
    const w = Math.round(wM * pxPerM), h = Math.round(hM * pxPerM);
    const c = makeCanvas(w, h), ctx = c.getContext('2d');
    draw(ctx, w, h);
    const mat = o.lit
      ? new THREE.MeshBasicMaterial({ map: texFrom(c), toneMapped: false, transparent: !!o.transparent })
      : new THREE.MeshStandardMaterial({ map: texFrom(c), roughness: 0.62, metalness: 0, transparent: !!o.transparent });
    const m = plane(parent, wM, hM, mat, o.x || 0, o.y || 0, o.z || 0);
    m.rotation.set(o.rx || 0, o.ry || 0, 0);
    if (!o.lit) m.receiveShadow = true;
    return m;
  }

  // Динамический экран: CanvasTexture, который можно перерисовывать (draw(fn)).
  function makeScreen(parent, wM, hM, wPx, hPx, x, y, z, rx = 0, ry = 0) {
    const c = makeCanvas(wPx, hPx), ctx = c.getContext('2d');
    const tex = texFrom(c);
    const mesh = plane(parent, wM, hM, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), x, y, z);
    mesh.rotation.set(rx, ry, 0);
    return { canvas: c, ctx, tex, mesh, w: wPx, h: hPx,
      draw(fn) { ctx.save(); fn(ctx, wPx, hPx); ctx.restore(); tex.needsUpdate = true; } };
  }

  // Небольшая табличка с одной строкой текста
  function labelPlate(parent, text, wM, hM, x, y, z, o = {}) {
    return signPlane(parent, wM, hM, 1600, (ctx, w, h) => {
      ctx.fillStyle = o.bg || '#10151b'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, text, w / 2, h / 2, { size: h * (o.size || 0.56), weight: 700, color: o.fg || '#e8eef4', align: 'center', base: 'middle' });
    }, { x, y, z, rx: o.rx || 0, ry: o.ry || 0 });
  }

  // Светящийся индикатор: красный — выключено, зелёный — включено
  function makeLamp(radius = 0.018) {
    const mat = std(0x202428, 0.3, 0, { emissive: 0xff2a2a, emissiveIntensity: 0.9 });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), mat);
    mesh.userData.set = (on) => { mat.emissive.setHex(on ? 0x2bff7a : 0xff2a2a); mat.emissiveIntensity = on ? 2.6 : 0.9; };
    return mesh;
  }

  // Кнопка на панели (ось кнопки направлена вдоль +Z)
  function makeButton(parent, radius, mat, x, y, z) {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
    cyl(g, radius + 0.007, radius + 0.007, 0.008, M.darkMetal, 0, 0, 0, 24).rotation.x = Math.PI / 2;
    cyl(g, radius, radius, 0.018, mat, 0, 0, 0.008, 24).rotation.x = Math.PI / 2;
    return g;
  }

  // Подпись к кнопке — входит в группу кнопки, чтобы по ней тоже можно было кликнуть
  function addButtonLabel(btn, text, dx, dy, wM = 0.08, hM = 0.022) {
    return labelPlate(btn, text, wM, hM, dx, -dy, 0.002);
  }

  const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();
  // Луч/тяга между двумя точками: тонкий цилиндр единичной высоты
  function setBeam(mesh, a, b) {
    _dir.subVectors(b, a);
    const len = _dir.length();
    mesh.position.copy(a).addScaledVector(_dir, 0.5);
    mesh.scale.set(1, Math.max(len, 1e-4), 1);
    mesh.quaternion.setFromUnitVectors(_up, _dir.normalize());
    mesh.visible = len > 1e-4;
  }

  // Гибкий шланг/кабель из цепочки коротких цилиндров (обновляется при движении головы)
  function makeFlexTube(parent, mat, nSeg, radius = 0.005) {
    const segs = [], pts = [];
    const geo = new THREE.CylinderGeometry(radius, radius, 1, 6);
    for (let i = 0; i < nSeg; i++) { const m = new THREE.Mesh(geo, mat); m.castShadow = false; parent.add(m); segs.push(m); }
    for (let i = 0; i <= nSeg; i++) pts.push(new THREE.Vector3());
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
    return {
      update(p0, p1, p2, p3) {
        curve.points[0].copy(p0); curve.points[1].copy(p1); curve.points[2].copy(p2); curve.points[3].copy(p3);
        for (let i = 0; i <= nSeg; i++) curve.getPoint(i / nSeg, pts[i]);
        for (let i = 0; i < nSeg; i++) {
          _dir.subVectors(pts[i + 1], pts[i]);
          const len = _dir.length(), m = segs[i];
          m.position.copy(pts[i]).addScaledVector(_dir, 0.5);
          m.scale.set(1, len, 1);
          m.quaternion.setFromUnitVectors(_up, _dir.normalize());
        }
      },
    };
  }

  // Статичный шланг по опорным точкам
  function hose(parent, pts, radius, mat) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, radius, 8, false), mat);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  // Мягкое круглое пятно — текстура частиц дыма и искр
  function softDotTexture() {
    const c = makeCanvas(64, 64), ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return texFrom(c);
  }

  // --------------------------------------------------------------------------
  //  2.6. Размеры помещения и столкновения
  // --------------------------------------------------------------------------
  const ROOM = { w: 16, d: 12, h: 3.4 };
  const EYE = 1.65;                       // высота глаз игрока
  const colliders = [];                   // прямоугольные препятствия в плане (X, Z)
  function addCollider(minX, minZ, maxX, maxZ) {
    const c = { minX, minZ, maxX, maxZ, off: false };
    colliders.push(c);
    return c;
  }

  // Лабораторный стол на металлическом каркасе (верхняя плоскость на высоте h)
  function buildTable(parent, w, d, h, topMat = M.tableTop) {
    const t = new THREE.Group(); parent.add(t);
    box(t, w, 0.05, d, topMat, 0, h - 0.025, 0);
    const lx = w / 2 - 0.05, lz = d / 2 - 0.05;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(t, 0.06, h - 0.05, 0.06, M.steel, sx * lx, (h - 0.05) / 2, sz * lz);
    box(t, w - 0.1, 0.03, 0.04, M.steel, 0, 0.18, lz);  box(t, w - 0.1, 0.03, 0.04, M.steel, 0, 0.18, -lz);
    box(t, 0.04, 0.03, d - 0.1, M.steel, lx, 0.18, 0);  box(t, 0.04, 0.03, d - 0.1, M.steel, -lx, 0.18, 0);
    box(t, w - 0.12, 0.02, d - 0.12, M.lightGrey, 0, 0.205, 0);
    return t;
  }

  // --------------------------------------------------------------------------
  //  2.7. Помещение: пол, стены, потолок, дверь, коридор
  // --------------------------------------------------------------------------
  const door = { panel: null, open: false, t: 0, collider: null };
  const beacon = { mat: null, on: false };

  function floorDecal(mesh) {       // декаль на полу: без z-fighting и без записи глубины
    mesh.material.depthWrite = false;
    mesh.material.polygonOffset = true;
    mesh.material.polygonOffsetFactor = -2; mesh.material.polygonOffsetUnits = -2;
    return mesh;
  }

  function buildRoom() {
    const { w: W, d: D, h: H } = ROOM, T = 0.2, hw = W / 2, hd = D / 2;

    // --- пол: эпоксидная плитка 1×1 м ---
    const fc = makeCanvas(512, 512), f = fc.getContext('2d');
    f.fillStyle = '#8b959d'; f.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2600; i++) {
      const a = Math.random() * 0.07;
      f.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,' + a + ')' : 'rgba(0,0,0,' + a + ')';
      f.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    f.strokeStyle = 'rgba(40,50,58,.55)'; f.lineWidth = 3; f.strokeRect(0, 0, 512, 512);
    f.strokeStyle = 'rgba(255,255,255,.10)'; f.lineWidth = 1; f.strokeRect(3, 3, 506, 506);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std(0xffffff, 0.38, 0, { map: texFrom(fc, [W, D]) }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

    // --- потолок, светодиодные панели, приточные диффузоры ---
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), M.ceiling);
    ceil.rotation.x = Math.PI / 2; ceil.position.y = H; scene.add(ceil);
    for (const x of [-5.3, 0, 5.3]) for (const z of [-3.2, 0, 3.2]) {
      box(scene, 1.38, 0.02, 0.7, M.lightGrey, x, H - 0.01, z, false);
      box(scene, 1.3, 0.03, 0.62, M.led, x, H - 0.02, z, false);
    }
    for (const x of [-2.65, 2.65]) {
      box(scene, 0.66, 0.03, 0.66, M.lightGrey, x, H - 0.015, 2.2, false);
      signPlane(scene, 0.6, 0.6, 400, (ctx, w, h) => {
        ctx.fillStyle = '#e9edf0'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#7d868e'; ctx.lineWidth = 5;
        for (let i = 0; i < 6; i++) { const s = 20 + i * 16; ctx.strokeRect(w / 2 - s, h / 2 - s, s * 2, s * 2); }
      }, { x, y: H - 0.032, z: 2.2, rx: Math.PI / 2 });
    }

    // --- стены: двухцветная окраска с сигнальной полосой ---
    function wallSeg(x1, z1, x2, z2, y0 = 0, y1 = H) {
      const horiz = Math.abs(z1 - z2) < 1e-6;
      const len = horiz ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
      const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
      const bands = [[y0, Math.min(1.05, y1), M.wallBottom], [Math.max(y0, 1.05), Math.min(1.11, y1), M.wallStripe], [Math.max(y0, 1.11), y1, M.wallTop]];
      for (const [a, b, mat] of bands) {
        if (b - a < 0.001) continue;
        const m = new THREE.Mesh(horiz ? new THREE.BoxGeometry(len, b - a, T) : new THREE.BoxGeometry(T, b - a, len), mat);
        m.position.set(cx, (a + b) / 2, cz); m.receiveShadow = true; scene.add(m);
      }
    }
    wallSeg(-hw - T, -hd - T / 2, hw + T, -hd - T / 2);        // северная
    wallSeg(-hw - T / 2, -hd, -hw - T / 2, hd);                // западная
    wallSeg(hw + T / 2, -hd, hw + T / 2, hd);                  // восточная
    wallSeg(-hw - T, hd + T / 2, 4.2, hd + T / 2);             // южная слева от двери
    wallSeg(5.2, hd + T / 2, hw + T, hd + T / 2);              // южная справа от двери
    wallSeg(4.2, hd + T / 2, 5.2, hd + T / 2, 2.1, H);         // перемычка над дверью

    // столкновения со стенами
    addCollider(-8.3, -6.3, 8.3, -6.0); addCollider(-8.3, -6.3, -8.0, 6.3); addCollider(8.0, -6.3, 8.3, 6.3);
    addCollider(-8.3, 6.0, 4.2, 6.3); addCollider(5.2, 6.0, 8.3, 6.3);
    addCollider(3.0, 6.2, 3.2, 9.0); addCollider(6.2, 6.2, 6.4, 9.0); addCollider(3.0, 8.8, 6.4, 9.0);
    door.collider = addCollider(4.2, 6.0, 5.2, 6.2);

    // --- раздвижная дверь лаборатории ---
    const dg = new THREE.Group(); dg.position.set(4.7, 0, hd); scene.add(dg);
    box(dg, 0.06, 2.16, 0.26, M.darkMetal, -0.53, 1.08, 0.1);
    box(dg, 0.06, 2.16, 0.26, M.darkMetal, 0.53, 1.08, 0.1);
    box(dg, 1.12, 0.06, 0.26, M.darkMetal, 0, 2.13, 0.1);
    box(dg, 2.25, 0.07, 0.07, M.steel, 0.56, 2.2, -0.05);               // направляющая
    const panel = new THREE.Group(); panel.position.set(0, 0, -0.05); dg.add(panel); door.panel = panel;
    box(panel, 1.04, 2.1, 0.05, M.lightGrey, 0, 1.05, 0);
    box(panel, 1.042, 0.16, 0.052, M.blue, 0, 1.22, 0);
    box(panel, 0.34, 0.42, 0.056, M.glass, 0, 1.7, 0, false);
    box(panel, 0.03, 0.3, 0.05, M.steel, -0.4, 1.05, -0.045);
    signPlane(panel, 0.5, 0.5, 600, (ctx, w, h) => {
      ctx.fillStyle = '#ffd21f'; rr(ctx, 4, 4, w - 8, h - 8, 18); ctx.fill();
      drawLaserSymbol(ctx, w / 2, h * 0.42, w * 0.62);
      fillText(ctx, 'ЛАЗЕР', w / 2, h * 0.9, { size: h * 0.13, weight: 900, color: '#111', align: 'center' });
    }, { y: 0.72, z: -0.0265, ry: Math.PI });
    signPlane(scene, 0.5, 0.16, 800, (ctx, w, h) => {
      ctx.fillStyle = '#0b4f33'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'ВЫХОД', w / 2, h / 2, { size: h * 0.6, weight: 800, color: '#fff', align: 'center', base: 'middle' });
    }, { x: 4.7, y: 2.42, z: hd - 0.012, ry: Math.PI, lit: true });

    // сигнальный маячок: горит, пока работает любой лазер
    const bg = new THREE.Group(); bg.position.set(4.7, 2.66, hd - 0.1); scene.add(bg);
    cyl(bg, 0.07, 0.08, 0.05, M.darkMetal, 0, 0, 0, 20);
    beacon.mat = std(0xff9a1f, 0.25, 0, { emissive: 0xff7a00, emissiveIntensity: 0, transparent: true, opacity: 0.88 });
    cyl(bg, 0.055, 0.065, 0.11, beacon.mat, 0, 0.08, 0, 20, false);

    // --- коридор за дверью ---
    const cg = new THREE.Group(); cg.position.set(4.7, 0, hd + T); scene.add(cg);
    const cf = new THREE.Mesh(new THREE.PlaneGeometry(3, 2.6), std(0x59626a, 0.6));
    cf.rotation.x = -Math.PI / 2; cf.position.set(0, 0, 1.3); cf.receiveShadow = true; cg.add(cf);
    const cc = new THREE.Mesh(new THREE.PlaneGeometry(3, 2.6), M.ceiling);
    cc.rotation.x = Math.PI / 2; cc.position.set(0, 2.8, 1.3); cg.add(cc);
    box(cg, 0.1, 2.8, 2.6, M.wallTop, -1.5, 1.4, 1.3, false);
    box(cg, 0.1, 2.8, 2.6, M.wallTop, 1.5, 1.4, 1.3, false);
    box(cg, 3.1, 2.8, 0.1, M.wallTop, 0, 1.4, 2.65, false);
    box(cg, 1.0, 2.1, 0.05, M.grey, 0, 1.05, 2.58, false);
    box(cg, 0.6, 0.03, 0.3, M.led, 0, 2.77, 1.3, false);
    signPlane(cg, 0.5, 0.16, 800, (ctx, w, h) => {
      ctx.fillStyle = '#0b4f33'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'ВЫХОД', w / 2, h / 2, { size: h * 0.6, weight: 800, color: '#fff', align: 'center', base: 'middle' });
    }, { y: 2.35, z: 2.59, ry: Math.PI, lit: true });
    const cl = new THREE.PointLight(0xfff1d6, 3, 5, 2); cl.position.set(0, 2.5, 1.3); cg.add(cl);

    // --- разметка зоны лазерной опасности и подписи станков ---
    floorDecal(signPlane(scene, 14.6, 3.0, 128, (ctx, w, h) => {
      const bw = 16;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(bw, bw, w - 2 * bw, h - 2 * bw); ctx.clip('evenodd');
      ctx.fillStyle = '#f2c200'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#15171a'; ctx.lineWidth = 9;
      for (let x = -h; x < w + h; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + h, h); ctx.stroke(); }
      ctx.restore();
      fillText(ctx, 'ЗОНА ЛАЗЕРНОЙ ОПАСНОСТИ', w / 2, h - bw - 14, { size: 44, weight: 800, color: 'rgba(255,255,255,.9)', align: 'center' });
    }, { y: 0.004, z: -1.75, rx: -Math.PI / 2, transparent: true }));
    const floorLabel = (text, x) => floorDecal(signPlane(scene, 1.5, 0.26, 700, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(16,22,30,.85)'; rr(ctx, 2, 2, w - 4, h - 4, 26); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 5; ctx.stroke();
      fillText(ctx, text, w / 2, h / 2, { size: h * 0.46, weight: 800, color: '#fff', align: 'center', base: 'middle' });
    }, { x, y: 0.004, z: 0.1, rx: -Math.PI / 2, transparent: true }));
    floorLabel('CO₂-ЛАЗЕР · 10600 нм', 0);
    floorLabel('ВОЛОКОННЫЙ · 1064 нм', -4.9);
    floorLabel('ДИОДНЫЙ · 450 нм', 4.9);
  }

  // --------------------------------------------------------------------------
  //  2.8. Плакаты по технике безопасности (CanvasTexture)
  // --------------------------------------------------------------------------
  // Знак лазерной опасности: треугольник, «солнце» и линия луча
  function drawLaserSymbol(ctx, cx, cy, size, mono) {
    ctx.save(); ctx.translate(cx, cy);
    const ink = mono ? '#2b2f35' : '#111';
    ctx.beginPath(); ctx.moveTo(0, -size * 0.56); ctx.lineTo(size * 0.56, size * 0.44); ctx.lineTo(-size * 0.56, size * 0.44); ctx.closePath();
    if (!mono) { ctx.fillStyle = '#ffd21f'; ctx.fill(); }
    ctx.lineWidth = size * (mono ? 0.055 : 0.07); ctx.strokeStyle = ink; ctx.lineJoin = 'round'; ctx.stroke();
    const sx = -size * 0.13, sy = size * 0.12;
    ctx.lineCap = 'round'; ctx.lineWidth = size * 0.035;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * size * 0.075, sy + Math.sin(a) * size * 0.075);
      ctx.lineTo(sx + Math.cos(a) * size * 0.155, sy + Math.sin(a) * size * 0.155);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(sx, sy, size * 0.045, 0, Math.PI * 2); ctx.fillStyle = ink; ctx.fill();
    ctx.lineWidth = size * 0.04; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(size * 0.36, sy); ctx.stroke();
    ctx.restore();
  }

  function drawRulesPoster(ctx, w, h) {
    ctx.fillStyle = '#f3f5f6'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b3261e'; ctx.fillRect(0, 0, w, h * 0.2);
    fillText(ctx, 'ПРАВИЛА ТЕХНИКИ', w / 2, h * 0.085, { size: w * 0.07, weight: 800, color: '#fff', align: 'center' });
    fillText(ctx, 'БЕЗОПАСНОСТИ', w / 2, h * 0.16, { size: w * 0.07, weight: 800, color: '#fff', align: 'center' });
    const rules = [
      'Наденьте защитные очки, соответствующие длине волны лазера.',
      'Включите вытяжную вентиляцию.',
      'Включите чиллер и дождитесь рабочей температуры.',
      'Уложите заготовку и сфокусируйте луч.',
      'Перед запуском закройте крышку станка.',
      'Не снимайте очки и не открывайте крышку при работе лазера.',
      'При неисправности нажмите аварийный стоп.',
    ];
    let y = h * 0.275;
    const fs = w * 0.045;
    rules.forEach((r, i) => {
      ctx.fillStyle = '#b3261e'; ctx.beginPath(); ctx.arc(w * 0.085, y - fs * 0.32, fs * 0.55, 0, Math.PI * 2); ctx.fill();
      fillText(ctx, String(i + 1), w * 0.085, y - fs * 0.32, { size: fs * 0.8, weight: 800, color: '#fff', align: 'center', base: 'middle' });
      ctx.font = '600 ' + fs + 'px ' + FONT; ctx.fillStyle = '#1c2228'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      y = wrapText(ctx, r, w * 0.15, y, w * 0.78, fs * 1.22) + fs * 0.5;
    });
    ctx.fillStyle = '#1c2228'; ctx.fillRect(0, h * 0.955, w, h * 0.045);
    fillText(ctx, 'ЛАБОРАТОРИЯ ЛАЗЕРНЫХ ТЕХНОЛОГИЙ НДТП', w / 2, h * 0.978, { size: w * 0.028, weight: 700, color: '#fff', align: 'center', base: 'middle' });
  }

  function drawHazardPoster(ctx, w, h) {
    ctx.fillStyle = '#ffd21f'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#111'; ctx.lineWidth = w * 0.02; ctx.strokeRect(w * 0.04, w * 0.04, w * 0.92, h - w * 0.08);
    drawLaserSymbol(ctx, w / 2, h * 0.36, w * 0.62);
    fillText(ctx, 'ОПАСНО!', w / 2, h * 0.74, { size: w * 0.13, weight: 900, color: '#111', align: 'center' });
    fillText(ctx, 'ЛАЗЕРНОЕ ИЗЛУЧЕНИЕ', w / 2, h * 0.83, { size: w * 0.068, weight: 800, color: '#111', align: 'center' });
    fillText(ctx, 'КЛАСС ОПАСНОСТИ 4', w / 2, h * 0.9, { size: w * 0.055, weight: 700, color: '#111', align: 'center' });
  }

  function drawChecklistPoster(ctx, w, h) {
    ctx.fillStyle = '#f3f5f6'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1459a8'; ctx.fillRect(0, 0, w, h * 0.2);
    fillText(ctx, 'ПЕРЕД ЗАПУСКОМ', w / 2, h * 0.085, { size: w * 0.075, weight: 800, color: '#fff', align: 'center' });
    fillText(ctx, 'ЛАЗЕРА', w / 2, h * 0.16, { size: w * 0.075, weight: 800, color: '#fff', align: 'center' });
    const items = ['Защитные очки по длине волны', 'Вытяжная вентиляция', 'Чиллер охлаждения', 'Заготовка на столе', 'Фокусировка луча', 'Крышка закрыта', 'Кнопка «Старт»'];
    items.forEach((it, i) => {
      const y = h * (0.29 + i * 0.093);
      ctx.strokeStyle = '#1459a8'; ctx.lineWidth = w * 0.012; ctx.strokeRect(w * 0.09, y - w * 0.055, w * 0.07, w * 0.07);
      fillText(ctx, String(i + 1), w * 0.125, y - w * 0.02, { size: w * 0.045, weight: 800, color: '#1459a8', align: 'center', base: 'middle' });
      fillText(ctx, it, w * 0.21, y - w * 0.006, { size: w * 0.052, weight: 600, color: '#1c2228' });
    });
  }

  function drawGlassesPoster(ctx, w, h) {
    ctx.fillStyle = '#f3f5f6'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0b4f33'; ctx.fillRect(0, 0, w, h * 0.2);
    fillText(ctx, 'ЗАЩИТА ГЛАЗ', w / 2, h * 0.085, { size: w * 0.085, weight: 800, color: '#fff', align: 'center' });
    fillText(ctx, 'ПО ДЛИНЕ ВОЛНЫ', w / 2, h * 0.16, { size: w * 0.065, weight: 800, color: '#fff', align: 'center' });
    const rows = [['450 нм', 'маркировка 450 нм', 'диодный лазер', '#ff9a2e'], ['1064 нм', 'маркировка 1064 нм', 'волоконный лазер', '#3ddc84'], ['10600 нм', 'маркировка 10600 нм', 'CO₂-лазер', '#cfe6f7']];
    rows.forEach((r, i) => {
      const y = h * (0.34 + i * 0.19);
      ctx.fillStyle = r[3]; rr(ctx, w * 0.08, y - w * 0.075, w * 0.2, w * 0.1, w * 0.045); ctx.fill();
      ctx.strokeStyle = '#1c2228'; ctx.lineWidth = w * 0.01; ctx.stroke();
      fillText(ctx, r[0], w * 0.33, y - w * 0.012, { size: w * 0.075, weight: 800, color: '#1c2228' });
      fillText(ctx, r[1] + ' · ' + r[2], w * 0.33, y + w * 0.05, { size: w * 0.042, weight: 600, color: '#4a5560' });
    });
    fillText(ctx, 'Неправильные очки не защищают глаза!', w / 2, h * 0.93, { size: w * 0.046, weight: 800, color: '#b3261e', align: 'center' });
  }

  function drawFirstAidPoster(ctx, w, h) {
    ctx.fillStyle = '#f3f5f6'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0b4f33'; ctx.fillRect(0, 0, w, h * 0.2);
    fillText(ctx, 'ПЕРВАЯ ПОМОЩЬ', w / 2, h * 0.085, { size: w * 0.078, weight: 800, color: '#fff', align: 'center' });
    fillText(ctx, 'ПРИ ПОРАЖЕНИИ ЛАЗЕРОМ', w / 2, h * 0.16, { size: w * 0.052, weight: 800, color: '#fff', align: 'center' });
    const items = ['Отключите лазер (аварийный стоп)', 'Не трите глаза и не смотрите на свет', 'Промойте глаза чистой водой', 'Вызовите врача-офтальмолога', 'Сообщите руководителю работ'];
    items.forEach((it, i) => {
      const y = h * (0.31 + i * 0.125);
      ctx.fillStyle = '#0b4f33'; ctx.fillRect(w * 0.08, y - w * 0.05, w * 0.05, w * 0.05);
      ctx.fillStyle = '#fff'; ctx.fillRect(w * 0.1, y - w * 0.042, w * 0.01, w * 0.034); ctx.fillRect(w * 0.093, y - w * 0.035, w * 0.024, w * 0.01);
      fillText(ctx, it, w * 0.17, y - w * 0.01, { size: w * 0.048, weight: 600, color: '#1c2228' });
    });
  }

  function drawTitleSign(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#0b2540'); g.addColorStop(1, '#123a63');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(120,200,255,.5)'; ctx.lineWidth = h * 0.02; ctx.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
    drawLaserSymbol(ctx, h * 0.55, h * 0.5, h * 0.6);
    fillText(ctx, 'НДТП', h * 1.05, h * 0.56, { size: h * 0.44, weight: 900, color: '#fff' });
    fillText(ctx, 'ЛАБОРАТОРИЯ ЛАЗЕРНЫХ ТЕХНОЛОГИЙ', h * 2.75, h * 0.44, { size: h * 0.2, weight: 800, color: '#bfe6ff' });
    fillText(ctx, 'Тренажёр по технике безопасности и запуску оборудования', h * 2.75, h * 0.68, { size: h * 0.125, weight: 600, color: '#9fb6c9' });
  }

  // Плакат в рамке на стене
  function poster(x, y, z, ry, wM, hM, draw) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
    box(g, wM + 0.05, hM + 0.05, 0.02, M.darkMetal, 0, 0, 0, false);
    signPlane(g, wM, hM, 640, draw, { z: 0.012 });
    return g;
  }

  function buildPosters() {
    const X = 7.985, Z = 5.985, E = Math.PI / 2, W = -Math.PI / 2, N = Math.PI;
    // западная стена
    poster(-X, 1.75, -0.5, E, 0.9, 1.2, drawRulesPoster);
    poster(-X, 1.75, -2.0, E, 0.9, 1.2, drawChecklistPoster);
    poster(-X, 1.75, -3.6, E, 0.9, 1.2, drawHazardPoster);
    // восточная стена
    poster(X, 1.75, -3.2, W, 0.9, 1.2, drawFirstAidPoster);
    poster(X, 1.75, 0.2, W, 0.9, 1.2, drawHazardPoster);
    poster(X, 1.75, 1.5, W, 0.9, 1.2, drawGlassesPoster);
    // южная стена
    poster(-1.2, 1.75, Z, N, 0.9, 1.2, drawRulesPoster);
    poster(0.5, 1.75, Z, N, 0.9, 1.2, drawGlassesPoster);
    signPlane(scene, 4.2, 0.7, 700, drawTitleSign, { x: -3.6, y: 2.55, z: Z });
    box(scene, 4.3, 0.8, 0.02, M.darkMetal, -3.6, 2.55, Z + 0.005, false);
    // северная стена
    poster(-5.6, 1.75, -Z, 0, 0.9, 1.2, drawChecklistPoster);
    poster(5.9, 1.75, -Z, 0, 0.9, 1.2, drawHazardPoster);
  }

  // --------------------------------------------------------------------------
  //  2.9. Дополнительная обстановка: шкаф, стол, огнетушитель, аптечка, часы
  // --------------------------------------------------------------------------
  const decor = { clock: null, clockLast: -1, logbook: null };
  function buildDecor() {
    // шкаф с запчастями в северо-восточном углу
    const cab = new THREE.Group(); cab.position.set(7.6, 0, -5.1); scene.add(cab);
    box(cab, 0.6, 2.0, 1.2, M.lightGrey, 0, 1.0, 0);
    box(cab, 0.012, 1.86, 0.56, M.white, -0.306, 1.0, -0.29); box(cab, 0.012, 1.86, 0.56, M.white, -0.306, 1.0, 0.29);
    box(cab, 0.02, 0.2, 0.02, M.steel, -0.32, 1.0, -0.04); box(cab, 0.02, 0.2, 0.02, M.steel, -0.32, 1.0, 0.04);
    labelPlate(cab, 'ЗАПЧАСТИ И РАСХОДНИКИ', 0.5, 0.07, -0.314, 1.8, 0, { ry: -Math.PI / 2, bg: '#1459a8' });
    addCollider(7.3, -5.7, 8.0, -4.5);

    // рабочий стол с ноутбуком и журналом инструктажа
    const desk = new THREE.Group(); desk.position.set(7.3, 0, 3.0); scene.add(desk);
    buildTable(desk, 0.9, 1.5, 0.75, M.white);
    addCollider(6.85, 2.25, 8.0, 3.75);
    box(desk, 0.34, 0.015, 0.24, M.darkMetal, 0.1, 0.758, -0.35);
    box(desk, 0.012, 0.22, 0.34, M.darkMetal, 0.27, 0.865, -0.35);
    signPlane(desk, 0.3, 0.19, 700, (ctx, w, h) => {
      ctx.fillStyle = '#0e1620'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1b6fd1'; ctx.fillRect(0, 0, w, h * 0.14);
      fillText(ctx, 'Журнал инструктажа', w / 2, h * 0.07, { size: h * 0.08, weight: 700, color: '#fff', align: 'center', base: 'middle' });
      ctx.strokeStyle = '#4fd8ff'; ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(w * 0.1, h * (0.3 + i * 0.11)); ctx.lineTo(w * (0.55 + (i % 3) * 0.14), h * (0.3 + i * 0.11)); ctx.stroke(); }
    }, { x: 0.262, y: 0.865, z: -0.35, ry: -Math.PI / 2, lit: true });
    const book = new THREE.Group(); book.position.set(-0.12, 0.75, 0.32); book.rotation.y = 0.22; desk.add(book);
    box(book, 0.3, 0.03, 0.42, M.blue, 0, 0.015, 0);
    signPlane(book, 0.25, 0.36, 800, (ctx, w, h) => {
      ctx.fillStyle = '#1e63c8'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.strokeRect(10, 10, w - 20, h - 20);
      fillText(ctx, 'ЖУРНАЛ', w / 2, h * 0.36, { size: h * 0.13, weight: 800, color: '#fff', align: 'center' });
      fillText(ctx, 'ИНСТРУКТАЖА', w / 2, h * 0.52, { size: h * 0.09, weight: 800, color: '#fff', align: 'center' });
      fillText(ctx, 'по ТБ', w / 2, h * 0.66, { size: h * 0.08, weight: 600, color: '#cfe3ff', align: 'center' });
    }, { y: 0.031, rx: -Math.PI / 2 });
    decor.logbook = book;
    // стул
    const chair = new THREE.Group(); chair.position.set(6.5, 0, 3.0); scene.add(chair);
    cyl(chair, 0.19, 0.19, 0.05, M.black, 0, 0.5, 0, 24); cyl(chair, 0.025, 0.025, 0.46, M.steel, 0, 0.25, 0, 12);
    cyl(chair, 0.2, 0.22, 0.03, M.darkMetal, 0, 0.015, 0, 24);
    box(chair, 0.05, 0.34, 0.34, M.black, -0.2, 0.72, 0);
    addCollider(6.3, 2.8, 6.7, 3.2);

    // огнетушитель у двери
    const ext = new THREE.Group(); ext.position.set(3.4, 0, 5.84); scene.add(ext);
    cyl(ext, 0.075, 0.075, 0.46, M.red, 0, 0.33, 0, 24);
    cyl(ext, 0.03, 0.075, 0.05, M.red, 0, 0.585, 0, 24);
    box(ext, 0.03, 0.08, 0.05, M.black, 0, 0.65, 0);
    box(ext, 0.1, 0.02, 0.03, M.black, 0.04, 0.68, 0);
    hose(ext, [[0.05, 0.62, 0], [0.12, 0.5, 0], [0.11, 0.25, 0]], 0.012, M.rubber);
    labelPlate(scene, 'ОГНЕТУШИТЕЛЬ ОП-5', 0.42, 0.1, 3.4, 1.2, 5.985, { ry: Math.PI, bg: '#b3261e' });
    addCollider(3.28, 5.7, 3.52, 6.0);

    // аптечка
    const aid = new THREE.Group(); aid.position.set(2.4, 1.5, 5.93); scene.add(aid);
    box(aid, 0.36, 0.26, 0.12, M.white, 0, 0, 0);
    signPlane(aid, 0.2, 0.2, 500, (ctx, w, h) => {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0f9d58'; ctx.fillRect(w * 0.38, h * 0.1, w * 0.24, h * 0.8); ctx.fillRect(w * 0.1, h * 0.38, w * 0.8, h * 0.24);
    }, { z: -0.061, ry: Math.PI });
    labelPlate(scene, 'АПТЕЧКА', 0.3, 0.07, 2.4, 1.72, 5.985, { ry: Math.PI, bg: '#0b4f33' });

    // настенные часы (показывают реальное время)
    const clock = new THREE.Group(); clock.position.set(-0.4, 2.45, -5.985); scene.add(clock);
    cyl(clock, 0.22, 0.22, 0.03, M.darkMetal, 0, 0, 0, 40).rotation.x = Math.PI / 2;
    decor.clock = makeScreen(clock, 0.38, 0.38, 256, 256, 0, 0, 0.017);

    // табуреты
    for (const [x, z] of [[2.9, 1.3], [-2.3, 1.6]]) {
      const st = new THREE.Group(); st.position.set(x, 0, z); scene.add(st);
      cyl(st, 0.17, 0.17, 0.045, M.black, 0, 0.5, 0, 24); cyl(st, 0.025, 0.025, 0.46, M.steel, 0, 0.25, 0, 12);
      cyl(st, 0.18, 0.2, 0.03, M.darkMetal, 0, 0.015, 0, 24);
      addCollider(x - 0.18, z - 0.18, x + 0.18, z + 0.18);
    }
  }

  function updateClock() {
    const now = new Date(), sec = now.getSeconds();
    if (sec === decor.clockLast) return;
    decor.clockLast = sec;
    const h = now.getHours() % 12, m = now.getMinutes();
    decor.clock.draw((ctx, w, hgt) => {
      const c = w / 2, R = w * 0.46;
      ctx.fillStyle = '#f6f8f9'; ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#1c2228'; ctx.lineCap = 'round';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, r1 = R * (i % 3 ? 0.82 : 0.74);
        ctx.lineWidth = i % 3 ? 3 : 6;
        ctx.beginPath(); ctx.moveTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1); ctx.lineTo(c + Math.sin(a) * R * 0.92, c - Math.cos(a) * R * 0.92); ctx.stroke();
      }
      const hand = (a, len, lw, color) => { ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(c + Math.sin(a) * len, c - Math.cos(a) * len); ctx.stroke(); };
      hand((h + m / 60) / 12 * Math.PI * 2, R * 0.5, 8, '#1c2228');
      hand(m / 60 * Math.PI * 2, R * 0.74, 5, '#1c2228');
      hand(sec / 60 * Math.PI * 2, R * 0.8, 2, '#d42a2a');
      ctx.fillStyle = '#d42a2a'; ctx.beginPath(); ctx.arc(c, c, 6, 0, Math.PI * 2); ctx.fill();
    });
  }

  // --------------------------------------------------------------------------
  //  2.10. Вытяжная вентиляция: воздуховоды, зонты, вентилятор, пульт
  // --------------------------------------------------------------------------
  const vent = { rotor: null, speed: 0, flow: 0, lamp: null, screen: null, startBtn: null, stopBtn: null, hoods: [] };
  function buildVent() {
    // магистральный воздуховод вдоль северной стены
    box(scene, 13.8, 0.42, 0.5, M.duct, 0, 3.05, -5.55);
    for (let x = -6; x <= 6; x += 2) box(scene, 0.04, 0.46, 0.54, M.ductDark, x, 3.05, -5.55);
    // три отвода к вытяжным зонтам над станками
    for (const hx of [-4.9, 0, 4.9]) {
      cyl(scene, 0.11, 0.11, 3.95, M.duct, hx, 3.05, -3.575, 20).rotation.x = Math.PI / 2;
      cyl(scene, 0.11, 0.11, 0.72, M.duct, hx, 2.69, -1.6, 20);
      const hood = addMesh(scene, new THREE.CylinderGeometry(0.13, 0.5, 0.33, 4, 1, true), M.ductDS, hx, 2.165, -1.6);
      hood.rotation.y = Math.PI / 4; hood.scale.set(1.3, 1, 1);
      const rim = addMesh(scene, new THREE.CylinderGeometry(0.5, 0.5, 0.03, 4, 1, true), M.ductDark, hx, 2.0, -1.6);
      rim.rotation.y = Math.PI / 4; rim.scale.set(1.3, 1, 1);
      vent.hoods.push(new THREE.Vector3(hx, 2.08, -1.6));
    }

    // вытяжной вентилятор в трубе на северной стене
    const fan = new THREE.Group(); fan.position.set(3.3, 1.75, -5.9); scene.add(fan);
    addMesh(fan, new THREE.CylinderGeometry(0.6, 0.6, 0.36, 48, 1, true), M.ductDS).rotation.x = Math.PI / 2;
    addMesh(fan, new THREE.RingGeometry(0.5, 0.6, 48), M.ductDark, 0, 0, 0.18, false);
    addMesh(fan, new THREE.CircleGeometry(0.6, 48), M.black, 0, 0, -0.17, false);
    const rotor = new THREE.Group(); rotor.position.z = 0.02; fan.add(rotor); vent.rotor = rotor;
    cyl(rotor, 0.1, 0.1, 0.14, M.darkMetal, 0, 0, 0, 24).rotation.x = Math.PI / 2;
    for (let i = 0; i < 6; i++) {
      const pivot = new THREE.Group(); pivot.rotation.z = (i * Math.PI) / 3; rotor.add(pivot);
      box(pivot, 0.4, 0.16, 0.012, M.steel, 0.3, 0, 0).rotation.x = 0.55;
    }
    for (const r of [0.16, 0.33, 0.5]) addMesh(fan, new THREE.TorusGeometry(r, 0.006, 6, 48), M.darkMetal, 0, 0, 0.19, false);
    for (let i = 0; i < 4; i++) box(fan, 1.0, 0.012, 0.012, M.darkMetal, 0, 0, 0.195, false).rotation.z = (i * Math.PI) / 4;
    box(fan, 0.5, 0.52, 0.3, M.duct, 0, 0.85, -0.03);                       // патрубок к магистрали
    labelPlate(scene, 'ВЫТЯЖНОЙ ВЕНТИЛЯТОР', 0.7, 0.09, 3.3, 2.5, -5.985, { bg: '#1459a8' });

    // пульт управления вентиляцией
    const panel = new THREE.Group(); panel.position.set(1.6, 1.5, -5.985); scene.add(panel);
    box(panel, 0.54, 0.74, 0.1, M.white, 0, 0, 0.05);
    box(panel, 0.47, 0.2, 0.012, M.black, 0, 0.21, 0.104);
    vent.screen = makeScreen(panel, 0.43, 0.16, 344, 128, 0, 0.21, 0.112);
    vent.lamp = makeLamp(0.024); vent.lamp.position.set(0, 0.045, 0.105); panel.add(vent.lamp);
    vent.startBtn = makeButton(panel, 0.045, M.green, -0.115, -0.15, 0.1);
    vent.stopBtn = makeButton(panel, 0.045, M.red, 0.115, -0.15, 0.1);
    addButtonLabel(vent.startBtn, 'ПУСК', 0, 0.085, 0.12, 0.035);
    addButtonLabel(vent.stopBtn, 'СТОП', 0, 0.085, 0.12, 0.035);
    labelPlate(scene, 'ВЫТЯЖНАЯ ВЕНТИЛЯЦИЯ', 0.62, 0.09, 1.6, 2.02, -5.985, { bg: '#1459a8' });
  }

  function drawVentScreen() {
    const on = state.ventOn;
    vent.screen.draw((ctx, w, h) => {
      ctx.fillStyle = '#06131c'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'ВЫТЯЖКА', 14, 30, { size: 22, weight: 800, color: '#7fb6d6' });
      fillText(ctx, on ? 'ВКЛ' : 'ВЫКЛ', w - 14, 32, { size: 28, weight: 800, color: on ? '#3fe08f' : '#ff5b5b', align: 'right' });
      fillText(ctx, 'Поток: ' + Math.round(vent.flow) + ' м³/ч', 14, 72, { size: 22, weight: 600, color: '#d6e6f2' });
      ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(14, 92, w - 28, 14);
      ctx.fillStyle = on ? '#3fe08f' : '#ff5b5b'; ctx.fillRect(14, 92, (w - 28) * clamp(vent.flow / 1250, 0, 1), 14);
    });
  }

  // --------------------------------------------------------------------------
  //  2.11. Чиллер охлаждения
  // --------------------------------------------------------------------------
  const chiller = { group: null, btn: null, lamp: null, screen: null, fan: null, spin: 0, screenTimer: 0 };
  function buildChiller() {
    const g = new THREE.Group(); g.position.set(-2.2, 0, -5.4); scene.add(g); chiller.group = g;
    addCollider(-2.52, -5.66, -1.88, -5.14);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, 0.04, 0.04, 0.03, M.rubber, sx * 0.24, 0.04, sz * 0.17, 16).rotation.z = Math.PI / 2;
    box(g, 0.62, 0.74, 0.48, M.white, 0, 0.47, 0);                          // корпус
    box(g, 0.626, 0.07, 0.486, M.blue, 0, 0.18, 0);
    box(g, 0.52, 0.27, 0.012, M.black, 0, 0.67, 0.243);                     // панель управления
    chiller.screen = makeScreen(g, 0.27, 0.135, 320, 160, -0.1, 0.68, 0.251);
    chiller.btn = makeButton(g, 0.032, M.green, 0.16, 0.7, 0.249);
    chiller.lamp = makeLamp(0.014); chiller.lamp.position.set(0.16, 0.628, 0.25); g.add(chiller.lamp);
    addButtonLabel(chiller.btn, 'ПИТАНИЕ', 0, 0.112, 0.1, 0.025);
    for (let i = 0; i < 7; i++) box(g, 0.46, 0.012, 0.01, M.darkMetal, 0, 0.27 + i * 0.032, 0.242);   // решётка
    cyl(g, 0.2, 0.2, 0.02, M.darkMetal, 0, 0.845, 0, 32);                   // верхний вентилятор
    chiller.fan = new THREE.Group(); chiller.fan.position.set(0, 0.86, 0); g.add(chiller.fan);
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Group(); p.rotation.y = (i * Math.PI) / 3; chiller.fan.add(p);
      box(p, 0.17, 0.006, 0.05, M.steel, 0.1, 0, 0, false).rotation.x = 0.4;
    }
    cyl(g, 0.04, 0.04, 0.03, M.steel, 0, 0.866, 0, 16);
    labelPlate(g, 'ЧИЛЛЕР ОХЛАЖДЕНИЯ CW-5200', 0.56, 0.06, 0, 0.455, 0.242, { bg: '#1459a8' });
    // шланги охлаждения к CO₂-станку (синий — подача, красный — обратка)
    const base = [[-1.86, 0.42, -5.42], [-1.62, 0.06, -5.25], [-1.35, 0.03, -4.5], [-0.95, 0.03, -3.3], [-0.78, 0.03, -2.65], [-0.7, 0.45, -2.3], [-0.62, 0.86, -2.14]];
    hose(scene, base, 0.016, std(0x1f6fd6, 0.5));
    hose(scene, base.map((p) => [p[0] + 0.07, p[1], p[2] + 0.03]), 0.016, std(0xc8322b, 0.5));
  }

  function drawChillerScreen() {
    const on = state.chillerOn, t = state.coolantTemp;
    chiller.screen.draw((ctx, w, h) => {
      ctx.fillStyle = '#04121a'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'CW-5200', 12, 28, { size: 22, weight: 800, color: '#7fb6d6' });
      fillText(ctx, on ? 'ОХЛАЖДЕНИЕ' : 'ОЖИДАНИЕ', w - 12, 28, { size: 19, weight: 800, color: on ? '#3fe08f' : '#ffc84a', align: 'right' });
      fillText(ctx, t.toFixed(1) + ' °C', w / 2, 92, { size: 58, weight: 800, color: on && t <= 22 ? '#58f0a6' : '#ffffff', align: 'center' });
      fillText(ctx, 'Поток: ' + (on ? '12.0' : '0.0') + ' л/мин', 12, 132, { size: 20, weight: 600, color: '#cfe0ec' });
      fillText(ctx, 'Уставка 18.0 °C', w - 12, 132, { size: 18, weight: 600, color: '#8fa1b3', align: 'right' });
    });
  }

  // --------------------------------------------------------------------------
  //  2.12. Стенд со средствами защиты: три пары очков
  // --------------------------------------------------------------------------
  const GLASSES = {
    '450':   { nm: '450 нм',   name: 'Защитные очки · маркировка 450 нм',    desc: 'для выбранной длины волны 450 нм', color: 0xff8a1e, opacity: 0.62, css: 'orange', dot: '#ff9a2e' },
    '1064':  { nm: '1064 нм',  name: 'Защитные очки · маркировка 1064 нм',   desc: 'для выбранной длины волны 1064 нм', color: 0x2fbf6a, opacity: 0.62, css: 'green', dot: '#3ddc84' },
    '10600': { nm: '10600 нм', name: 'Защитные очки · маркировка 10600 нм',  desc: 'для выбранной длины волны 10600 нм', color: 0xe6f4ff, opacity: 0.22, css: 'clear', dot: '#dff1f7' },
  };
  const ppe = { items: {}, tray: null };

  function makeGlasses(color, opacity) {
    const g = new THREE.Group();
    const lensMat = std(color, 0.12, 0.1, { transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
    // панорамная линза — дуга цилиндра, обращённая вперёд (+Z)
    addMesh(g, new THREE.CylinderGeometry(0.085, 0.085, 0.058, 28, 1, true, -Math.PI * 0.45, Math.PI * 0.9), lensMat, 0, 0, 0, false, false);
    // верхняя и нижняя дуги оправы
    for (const y of [0.031, -0.031]) {
      const arc = addMesh(g, new THREE.TorusGeometry(0.085, 0.0055, 8, 28, Math.PI * 0.9), M.black, 0, y, 0, true, false);
      arc.rotation.set(Math.PI / 2, 0, Math.PI * 0.05);
    }
    box(g, 0.006, 0.012, 0.13, M.black, 0.084, 0.012, -0.06);       // заушники
    box(g, 0.006, 0.012, 0.13, M.black, -0.084, 0.012, -0.06);
    box(g, 0.018, 0.014, 0.008, M.black, 0, 0.012, 0.086);           // переносица
    return g;
  }

  function buildPPE() {
    const g = new THREE.Group(); g.position.set(-7.985, 0, 2.0); g.rotation.y = Math.PI / 2; scene.add(g);
    const BW = 2.3;
    box(g, BW, 1.3, 0.03, M.white, 0, 1.62, 0.015);
    box(g, BW, 0.035, 0.32, M.steel, 0, 1.2, 0.175);
    signPlane(g, BW, 0.22, 700, (ctx, w, h) => {
      ctx.fillStyle = '#1459a8'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'СРЕДСТВА ИНДИВИДУАЛЬНОЙ ЗАЩИТЫ', w / 2, h / 2, { size: h * 0.42, weight: 800, color: '#fff', align: 'center', base: 'middle' });
    }, { y: 2.1, z: 0.033 });
    const slots = [
      { id: '450',   x: -0.78, sub: 'диодный лазер' },
      { id: '1064',  x: -0.22, sub: 'волоконный лазер' },
      { id: '10600', x: 0.34,  sub: 'CO₂-лазер' },
    ];
    for (const s of slots) {
      const def = GLASSES[s.id];
      box(g, 0.36, 0.02, 0.2, M.darkMetal, s.x, 1.228, 0.17);
      const model = makeGlasses(def.color, def.opacity);
      model.position.set(s.x, 1.325, 0.17); model.scale.setScalar(1.7); g.add(model);
      signPlane(g, 0.46, 0.17, 1200, (ctx, w, h) => {
        ctx.fillStyle = '#10151b'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = def.dot; ctx.fillRect(0, 0, w * 0.035, h);
        fillText(ctx, def.nm, w * 0.08, h * 0.46, { size: h * 0.4, weight: 800, color: def.dot });
        fillText(ctx, s.sub, w * 0.08, h * 0.82, { size: h * 0.2, weight: 600, color: '#b9c6d2' });
      }, { x: s.x, y: 1.085, z: 0.337 });
      const wornTag = signPlane(g, 0.3, 0.075, 1200, (ctx, w, h) => {
        ctx.fillStyle = '#0d2b1a'; ctx.fillRect(0, 0, w, h);
        fillText(ctx, 'НАДЕТЫ', w / 2, h / 2, { size: h * 0.55, weight: 800, color: '#3fe08f', align: 'center', base: 'middle' });
      }, { x: s.x, y: 1.56, z: 0.034 });
      wornTag.visible = false;
      ppe.items[s.id] = { model, wornTag };
    }
    // лоток для снятых очков
    const tray = new THREE.Group(); tray.position.set(0.88, 1.235, 0.17); g.add(tray);
    box(tray, 0.36, 0.03, 0.22, M.blue, 0, 0, 0);
    signPlane(tray, 0.3, 0.08, 1200, (ctx, w, h) => {
      ctx.fillStyle = '#0d2b5c'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'СНЯТЬ ОЧКИ', w / 2, h / 2, { size: h * 0.5, weight: 800, color: '#fff', align: 'center', base: 'middle' });
    }, { y: 0.0165, rx: -Math.PI / 2 });
    ppe.tray = tray;
  }

  // --------------------------------------------------------------------------
  //  2.13. Текстуры заготовок и вспомогательные функции пути инструмента
  // --------------------------------------------------------------------------
  function honeycombTexture() {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.fillStyle = '#23272c'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#8d959c'; ctx.lineWidth = 2;
    const r = 16, dx = r * 1.5, dy = r * Math.sqrt(3);
    for (let i = -1; i < 14; i++) for (let j = -1; j < 12; j++) {
      const cx = i * dx, cy = j * dy + (i % 2 ? dy / 2 : 0);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
    }
    return texFrom(c, [7, 3]);
  }

  function drawPlywood(ctx, w, h) {            // фанера: светлое дерево с волокнами
    ctx.fillStyle = '#d8b684'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) {
      const y = Math.random() * h, amp = 2 + Math.random() * 5, ph = Math.random() * 6;
      ctx.strokeStyle = 'rgba(120,78,36,' + (0.08 + Math.random() * 0.16) + ')';
      ctx.lineWidth = 0.6 + Math.random() * 1.6;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 20) { const yy = y + Math.sin(x * 0.012 + ph) * amp; if (x) ctx.lineTo(x, yy); else ctx.moveTo(x, yy); }
      ctx.stroke();
    }
  }
  function drawMetal(ctx, w, h) {              // шлифованный алюминий
    ctx.fillStyle = '#c7ccd2'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const a = Math.random() * 0.1;
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,' + a + ')' : 'rgba(0,0,0,' + a + ')';
      ctx.fillRect(Math.random() * w, Math.random() * h, 30 + Math.random() * 120, 1);
    }
  }
  function drawAcrylic(ctx, w, h) {            // белый акрил
    ctx.fillStyle = '#f1f3f5'; ctx.fillRect(0, 0, w, h);
  }

  // Заготовка на столе станка: тонкая плита + верхняя грань с динамической CanvasTexture.
  // Координаты холста: ppm пикселей на метр, начало — центр заготовки.
  function makeWorkpiece(parent, w, d, y, x, z, drawFn, edgeColor, roughness, ppm = 1000) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); parent.add(grp);
    box(grp, w, 0.004, d, std(edgeColor, 0.8), 0, -0.0026, 0);
    const c = makeCanvas(Math.round(w * ppm), Math.round(d * ppm)), ctx = c.getContext('2d');
    const tex = texFrom(c);
    const top = plane(grp, w, d, std(0xffffff, roughness, 0, { map: tex }), 0, 0, 0);
    top.rotation.x = -Math.PI / 2; top.receiveShadow = true;
    const wp = {
      group: grp, ctx, tex, w, d, ppm,
      px: (lx) => (lx + w / 2) * ppm,
      pz: (lz) => (lz + d / 2) * ppm,
      reset() { drawFn(ctx, c.width, c.height); tex.needsUpdate = true; },
      show(v) { grp.visible = v; },
    };
    wp.reset();
    return wp;
  }

  function roundedRectPath(w, h, r, n = 8) {   // контур в координатах (x, z)
    const pts = [], hw = w / 2, hh = h / 2;
    const corners = [[hw - r, -hh + r, -Math.PI / 2], [hw - r, hh - r, 0], [-hw + r, hh - r, Math.PI / 2], [-hw + r, -hh + r, Math.PI]];
    for (const [cx, cz, a0] of corners) for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * Math.PI / 2;
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    pts.push(pts[0].slice());
    return pts;
  }
  function circlePath(r, n = 40) {
    const pts = [];
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
    return pts;
  }
  // segments: [{ cut, pts: [[x, z], …] }] — отрезки пути инструмента; cut = true — лазер включён
  function makePath(segments) {
    let totalCut = 0;
    for (const s of segments) {
      s.cum = [0];
      for (let i = 1; i < s.pts.length; i++) s.cum.push(s.cum[i - 1] + Math.hypot(s.pts[i][0] - s.pts[i - 1][0], s.pts[i][1] - s.pts[i - 1][1]));
      s.len = s.cum[s.cum.length - 1];
      if (s.cut) totalCut += s.len;
    }
    return { segments, totalCut };
  }
  function pathPoint(seg, dist) {             // точка на отрезке пути и номер её вершины
    const { pts, cum } = seg;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < dist) i++;
    const span = cum[i] - cum[i - 1];
    const t = span > 1e-9 ? clamp((dist - cum[i - 1]) / span, 0, 1) : 0;
    return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t), i];
  }

  // --------------------------------------------------------------------------
  //  2.14. Станок CO₂ лазерной резки (10600 нм)
  // --------------------------------------------------------------------------
  const CO2 = {
    BED_Y: 0.89,          // верх сотового стола
    BED_Z: 0.085,         // центр стола по Z (в координатах станка)
    SHEET_Y: 0.894,       // поверхность фанеры
    LID_OPEN: 1.72,       // угол открытия крышки, рад (~98°)
    FOCUS_DROP: 0.086,    // ход головы при фокусировке
    NOZZLE: 0.09,         // от оси портала до среза сопла
    HEAD_Z: 0.07,         // вынос оси сопла относительно балки портала
    CUT_SPEED: 0.14,      // скорость реза, м/с
    TRAVEL_SPEED: 0.55,   // скорость холостого перехода, м/с
  };
  const co2 = {
    group: null, gantry: null, head: null, lidPivot: null, bed: null, workpiece: null, lamp: null, lcd: null,
    focusBtn: null, permitBtn: null, startBtn: null, stopBtn: null,
    lidAngle: 0, focusK: 0, gx: 0, gz: 0,
    glow: null, light: null, beam: null, pointerDot: null, pointerBeam: null, tubeCore: null,
    path: null, runPath: null, segIndex: 0, segDist: 0, cutDone: 0, lcdTimer: 0, lcdMsg: '', lcdMsgT: 0, lampBlink: 0,
  };

  function buildCO2() {
    const g = new THREE.Group(); g.position.set(0, 0, -1.6); scene.add(g); co2.group = g;
    addCollider(-0.92, -2.22, 0.92, -0.98);
    const Y0 = 0.74;
    buildTable(g, 1.8, 1.2, Y0);

    // --- корпус: основание, стенки, отсек лазерной трубки ---
    box(g, 1.6, 0.06, 1.0, M.darkMetal, 0, Y0 + 0.03, 0);
    const WH = 0.42, WY = Y0 + 0.06 + WH / 2;                        // боковые стенки: 0.80…1.22
    box(g, 0.04, WH, 1.0, M.white, -0.78, WY, 0);
    box(g, 0.04, WH, 1.0, M.white, 0.78, WY, 0);
    box(g, 1.6, WH, 0.04, M.white, 0, WY, -0.48);
    box(g, 1.6, 0.2, 0.04, M.white, 0, Y0 + 0.16, 0.48);              // передняя стенка: 0.80…1.00
    box(g, 1.52, WH, 0.02, M.white, 0, WY, -0.30);
    // лазерная трубка (видна через стекло сверху)
    const tubeMat = std(0x20242a, 0.3, 0, { emissive: 0x9db8ff, emissiveIntensity: 0 });
    co2.tubeCore = cyl(g, 0.02, 0.02, 1.24, tubeMat, 0, 1.0, -0.39, 16, false);
    co2.tubeCore.rotation.z = Math.PI / 2;
    cyl(g, 0.036, 0.036, 1.3, M.glass, 0, 1.0, -0.39, 20, false).rotation.z = Math.PI / 2;
    box(g, 0.05, 0.08, 0.08, M.darkMetal, -0.67, 1.0, -0.39); box(g, 0.05, 0.08, 0.08, M.darkMetal, 0.67, 1.0, -0.39);
    plane(g, 1.5, 0.15, M.glass, 0, 1.222, -0.39).rotation.x = -Math.PI / 2;

    // --- рабочий стол с сотовой структурой ---
    co2.bed = box(g, 1.4, 0.02, 0.62, std(0xffffff, 0.5, 0.8, { map: honeycombTexture() }), 0, CO2.BED_Y - 0.01, CO2.BED_Z);
    for (const sx of [-0.6, 0.6]) for (const sz of [-0.2, 0.37]) box(g, 0.03, 0.07, 0.03, M.darkMetal, sx, CO2.BED_Y - 0.055, sz);

    // --- направляющие, портал, лазерная голова ---
    box(g, 1.5, 0.03, 0.03, M.steel, 0, 1.06, -0.27);
    box(g, 1.5, 0.03, 0.03, M.steel, 0, 1.06, 0.44);
    const gantry = new THREE.Group(); gantry.position.set(0, 1.1, CO2.BED_Z - CO2.HEAD_Z); g.add(gantry); co2.gantry = gantry;
    box(gantry, 0.06, 0.05, 0.76, M.alu, 0, 0, 0);                    // балка вдоль Z
    box(gantry, 0.1, 0.07, 0.05, M.darkMetal, 0, -0.035, -0.355);     // каретки на направляющих
    box(gantry, 0.1, 0.07, 0.05, M.darkMetal, 0, -0.035, 0.355);
    const head = new THREE.Group(); gantry.add(head); co2.head = head;
    box(head, 0.1, 0.24, 0.025, M.darkMetal, 0, 0.1, 0.0425);         // вертикальная каретка (ход фокусировки)
    box(head, 0.05, 0.03, 0.05, M.alu, 0, -0.035, 0.07);              // держатель сопла
    cyl(head, 0.018, 0.006, 0.04, M.steel, 0, -0.07, 0.07, 16);       // сопло, срез на -0.09
    box(head, 0.012, 0.012, 0.012, M.red, 0.03, -0.035, 0.1, false);  // излучатель целеуказателя

    // --- прозрачная крышка на петлях ---
    const lid = new THREE.Group(); lid.position.set(0, 1.22, -0.30); g.add(lid); co2.lidPivot = lid;
    const LW = 1.56, LD = 0.78, LH = 0.16, fr = 0.025;
    for (const y of [fr / 2, LH - fr / 2]) {
      box(lid, LW, fr, fr, M.darkMetal, 0, y, fr / 2); box(lid, LW, fr, fr, M.darkMetal, 0, y, LD - fr / 2);
      box(lid, fr, fr, LD, M.darkMetal, -LW / 2 + fr / 2, y, LD / 2); box(lid, fr, fr, LD, M.darkMetal, LW / 2 - fr / 2, y, LD / 2);
    }
    for (const sx of [-1, 1]) for (const sz of [0, 1]) box(lid, fr, LH, fr, M.darkMetal, sx * (LW / 2 - fr / 2), LH / 2, sz * (LD - fr / 2) + fr / 2);
    plane(lid, LW - 2 * fr, LD - 2 * fr, M.glass, 0, LH - 0.004, LD / 2).rotation.x = -Math.PI / 2;
    plane(lid, LW - 2 * fr, LH - 2 * fr, M.glass, 0, LH / 2, LD - 0.004);
    plane(lid, LD - 2 * fr, LH - 2 * fr, M.glass, -LW / 2 + 0.004, LH / 2, LD / 2).rotation.y = -Math.PI / 2;
    plane(lid, LD - 2 * fr, LH - 2 * fr, M.glass, LW / 2 - 0.004, LH / 2, LD / 2).rotation.y = Math.PI / 2;
    box(lid, 0.24, 0.02, 0.03, M.steel, 0, LH / 2, LD + 0.018);       // ручка

    // --- заготовка (фанера) ---
    co2.workpiece = makeWorkpiece(g, 0.6, 0.4, CO2.SHEET_Y, 0, CO2.BED_Z, drawPlywood, 0xc49a62, 0.85);
    co2.workpiece.show(false);

    // --- панель управления: ЖК-экран, кнопки «Фокус», «Старт», «Аварийный стоп» ---
    const panel = new THREE.Group(); panel.position.set(0.5, 0.9, 0.502); g.add(panel);
    box(panel, 0.5, 0.16, 0.012, M.black, 0, 0, 0);
    co2.lcd = makeScreen(panel, 0.2, 0.1, 256, 128, -0.12, 0.012, 0.0075);
    co2.focusBtn = makeButton(panel, 0.022, M.yellow, 0.04, 0.022, 0.006);
    co2.permitBtn = makeButton(panel, 0.022, M.blue, 0.04, -0.052, 0.006);
    co2.startBtn = makeButton(panel, 0.03, M.green, 0.125, 0.022, 0.006);
    co2.stopBtn = makeButton(panel, 0.03, M.red, 0.21, 0.022, 0.006);
    addButtonLabel(co2.focusBtn, 'ФОКУС', 0, 0.067, 0.075, 0.022);
    addButtonLabel(co2.permitBtn, 'РАЗРЕШЕНИЕ РЕЗКИ', 0, 0.067, 0.13, 0.022);
    addButtonLabel(co2.startBtn, 'СТАРТ', 0, 0.067, 0.075, 0.022);
    addButtonLabel(co2.stopBtn, 'СТОП', 0, 0.067, 0.065, 0.022);
    co2.lamp = makeLamp(0.016); co2.lamp.position.set(-0.74, 0.965, 0.505); g.add(co2.lamp);
    labelPlate(g, 'CO₂-ЛАЗЕРНЫЙ СТАНОК · 10600 нм · 100 Вт', 0.72, 0.09, -0.34, 0.9, 0.502, { bg: '#1459a8' });

    // --- визуализация реза: свечение, свет, луч, красный целеуказатель ---
    co2.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(), color: 0xffb060, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    co2.glow.scale.setScalar(0.2); co2.glow.visible = false; g.add(co2.glow);
    co2.light = new THREE.PointLight(0xffa040, 0, 2.4, 2); g.add(co2.light);
    co2.beam = addMesh(g, new THREE.CylinderGeometry(0.0025, 0.0025, 1, 8), new THREE.MeshBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, false, false);
    co2.pointerBeam = addMesh(g, new THREE.CylinderGeometry(0.0013, 0.0013, 1, 6), new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.8, depthWrite: false }), 0, 0, 0, false, false);
    co2.pointerDot = addMesh(g, new THREE.CircleGeometry(0.006, 16), new THREE.MeshBasicMaterial({ color: 0xff3030, toneMapped: false }), 0, 0, 0, false, false);
    co2.pointerDot.rotation.x = -Math.PI / 2;
    co2.beam.visible = co2.pointerBeam.visible = co2.pointerDot.visible = false;

    // контур реза: скруглённый прямоугольник и круглое отверстие
    co2.path = makePath([
      { cut: true, pts: roundedRectPath(0.4, 0.26, 0.03) },
      { cut: true, pts: circlePath(0.075) },
    ]);
  }

  function drawCO2Lcd() {
    const s = state.co2, t = state.tubeTemp;
    let title = 'ГОТОВ', color = '#3fe08f', sub = '';
    if (state.overheat) { title = 'ПЕРЕГРЕВ!'; color = '#ff5b5b'; sub = 'Трубка: ' + t.toFixed(0) + ' °C'; }
    else if (state.phase === 'failed') { title = 'АВАРИЯ'; color = '#ff5b5b'; sub = 'Требуется перезапуск'; }
    else if (s.running) { title = 'РЕЗКА ' + Math.round(s.progress * 100) + '%'; color = '#ffc84a'; sub = 'Трубка: ' + t.toFixed(0) + ' °C'; }
    else if (s.completed) { title = 'РЕЗКА ЗАВЕРШЕНА'; color = '#3fe08f'; }
    else if (co2.lcdMsgT > 0) { title = co2.lcdMsg; color = '#ffc84a'; }
    else sub = 'Крышка: ' + (s.lidOpen ? 'открыта' : 'закрыта') + ' · Заг.: ' + (s.workpiece ? 'да' : 'нет');
    co2.lcd.draw((ctx, w, h) => {
      ctx.fillStyle = '#06131c'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'CO₂ · 10600 нм', 10, 24, { size: 18, weight: 800, color: '#7fb6d6' });
      fillText(ctx, title, 10, 62, { size: title.length > 12 ? 24 : 30, weight: 800, color });
      fillText(ctx, sub, 10, 90, { size: 15, weight: 600, color: '#cfe0ec' });
      if (s.running || state.overheat) {
        ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(10, 104, w - 20, 12);
        ctx.fillStyle = color; ctx.fillRect(10, 104, (w - 20) * (state.overheat ? clamp(t / 100, 0, 1) : s.progress), 12);
      } else {
        fillText(ctx, 'Фокус: ' + (s.focused ? 'настроен' : 'нет'), 10, 116, { size: 15, weight: 600, color: s.focused ? '#58f0a6' : '#ffc84a' });
      }
    });
  }

  // --------------------------------------------------------------------------
  //  2.15. Волоконный лазерный маркировщик Wattsan (1064 нм)
  // --------------------------------------------------------------------------
  const FIBER = {
    FX: 0.05, FZ: 0.155,        // центр поля маркировки (в координатах стола)
    PLATE_Y: 0.7645,            // поверхность пластины
    SLIDE_PARK: 1.32,           // высота каретки Z: парковка
    SLIDE_FOCUS: 1.229,         // высота каретки Z: фокусное расстояние
    LENS: 0.165,                // от оси каретки до нижней линзы
    CUT_SPEED: 0.14, TRAVEL_SPEED: 0.6,
  };
  // Штриховой шрифт для маркировки: буквы в клетке 1×1 (y вверх)
  const LETTERS = {
    'Н': [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
    'Д': [[[0.12, 0], [0.3, 1], [0.78, 1], [0.94, 0]], [[-0.05, 0], [1.05, 0]], [[-0.05, 0], [-0.05, -0.14]], [[1.05, 0], [1.05, -0.14]]],
    'Т': [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
    'П': [[[0, 0], [0, 1], [1, 1], [1, 0]]],
  };
  const QR = [[1, 1, 1, 0, 1, 0], [1, 0, 1, 1, 0, 1], [1, 1, 1, 0, 0, 0], [0, 1, 0, 1, 1, 1], [1, 0, 1, 0, 1, 0], [1, 1, 0, 1, 0, 1]];
  const QR_X0 = 0.04, QR_Z0 = -0.0195, QR_STEP = 0.0065, QR_SIZE = 0.0055;
  const fiber = {
    group: null, slide: null, field: null, plate: null, cable: null, mon: null,
    lampPower: null, lampLaser: null, keyBtn: null, focusBtn: null, startBtn: null, stopBtn: null,
    frame: null, dot: null, glow: null, light: null, beam: null,
    focusK: 0, boot: 0, cx: 0, cz: 0, path: null, runPath: null, monTimer: 0,
  };

  function buildFiber() {
    const g = new THREE.Group(); g.position.set(-4.9, 0, -1.6); scene.add(g); fiber.group = g;
    addCollider(-5.72, -2.07, -4.08, -1.13);
    const Y0 = 0.74;
    buildTable(g, 1.6, 0.9, Y0);

    // --- платформа маркировки и колонна ---
    const field = new THREE.Group(); field.position.set(FIBER.FX, Y0, FIBER.FZ); g.add(field); fiber.field = field;
    box(field, 0.56, 0.02, 0.42, M.alu, 0, 0.01, 0);
    box(g, 0.36, 0.02, 0.34, M.darkMetal, FIBER.FX, Y0 + 0.01, -0.3);
    box(g, 0.08, 0.98, 0.08, M.alu, FIBER.FX, Y0 + 0.51, -0.3);
    // каретка Z с консолью и сканаторной головой
    const slide = new THREE.Group(); slide.position.set(FIBER.FX, FIBER.SLIDE_PARK, -0.245); g.add(slide); fiber.slide = slide;
    box(slide, 0.12, 0.18, 0.035, M.darkMetal, 0, 0, 0);
    box(slide, 0.07, 0.07, 0.42, M.alu, 0, 0, 0.2);
    box(slide, 0.15, 0.15, 0.17, M.white, 0, -0.035, 0.4);
    box(slide, 0.152, 0.025, 0.172, M.blue, 0, 0.045, 0.4);
    cyl(slide, 0.055, 0.055, 0.05, M.darkMetal, 0, -0.14, 0.4, 24);       // F-theta объектив
    box(slide, 0.012, 0.012, 0.012, M.red, 0.05, -0.02, 0.486, false);
    // пульт фокусировки на колонне
    const fb = new THREE.Group(); fb.position.set(FIBER.FX + 0.115, 1.02, -0.3); g.add(fb);
    box(fb, 0.12, 0.17, 0.06, M.white, 0, 0, 0);
    fiber.focusBtn = makeButton(fb, 0.028, M.yellow, 0, 0.025, 0.03);
    addButtonLabel(fiber.focusBtn, 'ФОКУС', 0, 0.075, 0.1, 0.028);
    labelPlate(g, 'WATTSAN · 1064 нм', 0.34, 0.05, FIBER.FX, 1.66, -0.258, { bg: '#1459a8' });

    // --- заготовка (алюминиевая пластина) и красный целеуказатель ---
    fiber.plate = makeWorkpiece(field, 0.3, 0.21, 0.0245, 0, 0, drawMetal, 0xb9bec4, 0.35, 2000);
    fiber.plate.show(false);
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false });
    fiber.frame = new THREE.Group(); fiber.frame.position.set(FIBER.FX, FIBER.PLATE_Y + 0.0012, FIBER.FZ); g.add(fiber.frame);
    box(fiber.frame, 0.17, 0.0012, 0.0016, redMat, 0, 0, -0.06, false); box(fiber.frame, 0.17, 0.0012, 0.0016, redMat, 0, 0, 0.06, false);
    box(fiber.frame, 0.0016, 0.0012, 0.12, redMat, -0.085, 0, 0, false); box(fiber.frame, 0.0016, 0.0012, 0.12, redMat, 0.085, 0, 0, false);
    fiber.dot = addMesh(fiber.frame, new THREE.CircleGeometry(0.004, 16), redMat, 0, 0.0004, 0, false, false);
    fiber.dot.rotation.x = -Math.PI / 2;
    fiber.frame.visible = false;

    // --- стойка управления: источник, монитор, клавиатура, ключ и кнопки ---
    const rack = new THREE.Group(); rack.position.set(-1.25, 0, 0.05); g.add(rack);
    addCollider(-6.47, -1.9, -5.83, -1.0);
    box(rack, 0.56, 1.05, 0.6, M.white, 0, 0.575, 0);
    box(rack, 0.5, 0.6, 0.012, M.lightGrey, 0, 0.45, 0.302);
    for (let i = 0; i < 6; i++) box(rack, 0.36, 0.012, 0.014, M.darkMetal, 0, 0.2 + i * 0.035, 0.304);
    labelPlate(rack, 'WATTSAN · 1064 нм', 0.46, 0.06, 0, 0.69, 0.31, { bg: '#1459a8' });
    box(rack, 0.5, 0.1, 0.012, M.black, 0, 0.86, 0.302);
    fiber.keyBtn = makeButton(rack, 0.022, M.steel, -0.17, 0.868, 0.308);
    box(fiber.keyBtn, 0.006, 0.03, 0.02, M.steel, 0, 0, 0.022);
    fiber.startBtn = makeButton(rack, 0.026, M.green, -0.03, 0.868, 0.308);
    fiber.stopBtn = makeButton(rack, 0.026, M.red, 0.08, 0.868, 0.308);
    fiber.lampPower = makeLamp(0.013); fiber.lampPower.position.set(0.19, 0.882, 0.31); rack.add(fiber.lampPower);
    fiber.lampLaser = makeLamp(0.013); fiber.lampLaser.position.set(0.19, 0.842, 0.31); rack.add(fiber.lampLaser);
    addButtonLabel(fiber.keyBtn, 'ПИТАНИЕ', 0, 0.043, 0.08, 0.02);
    addButtonLabel(fiber.startBtn, 'СТАРТ', 0, 0.043, 0.07, 0.02);
    addButtonLabel(fiber.stopBtn, 'СТОП', 0, 0.043, 0.06, 0.02);
    const mon = new THREE.Group(); mon.position.set(0, 1.1, 0.08); rack.add(mon);
    box(mon, 0.22, 0.015, 0.16, M.darkMetal, 0, 0.008, 0);
    box(mon, 0.06, 0.16, 0.05, M.darkMetal, 0, 0.08, -0.03);
    box(mon, 0.58, 0.37, 0.03, M.black, 0, 0.34, 0);
    fiber.mon = makeScreen(mon, 0.54, 0.33, 512, 312, 0, 0.34, 0.0165);
    box(rack, 0.62, 0.02, 0.24, M.darkMetal, 0, 0.99, 0.43);            // полка с клавиатурой
    box(rack, 0.42, 0.016, 0.15, M.black, -0.04, 1.008, 0.43);
    box(rack, 0.06, 0.02, 0.1, M.black, 0.24, 1.01, 0.43);
    // оптоволоконный кабель от стойки к сканаторной голове
    fiber.cable = makeFlexTube(g, std(0xf2c230, 0.5), 16, 0.006);

    // --- визуализация маркировки ---
    fiber.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(), color: 0xfff0c0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    fiber.glow.scale.setScalar(0.07); fiber.glow.visible = false; g.add(fiber.glow);
    fiber.light = new THREE.PointLight(0xffe0a0, 0, 1.5, 2); g.add(fiber.light);
    fiber.beam = addMesh(g, new THREE.CylinderGeometry(0.0012, 0.0012, 1, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, false, false);
    fiber.beam.visible = false;

    // --- программа маркировки: рамка, надпись «НДТП», QR-код ---
    const segs = [{ cut: true, pts: roundedRectPath(0.17, 0.12, 0.008, 5) }];
    const text = 'НДТП', cw = 0.02, ch = 0.046, x0 = -0.078, z0 = -0.023, pitch = 0.031;
    for (let i = 0; i < text.length; i++) {
      for (const stroke of LETTERS[text[i]]) {
        segs.push({ cut: true, pts: stroke.map(([u, v]) => [x0 + i * pitch + u * cw, z0 + (1 - v) * ch]) });
      }
    }
    for (let j = 0; j < QR.length; j++) for (let i = 0; i < QR[j].length; i++) {
      if (!QR[j][i]) continue;
      const cx = QR_X0 + i * QR_STEP + QR_SIZE / 2, cz = QR_Z0 + j * QR_STEP + QR_SIZE / 2;
      segs.push({ cut: true, pts: [[cx - 0.0004, cz], [cx + 0.0004, cz]], qr: [i, j] });
    }
    fiber.path = makePath(segs);
  }

  function drawFiberMonitor() {
    const s = state.fiber;
    fiber.mon.draw((ctx, w, h) => {
      if (!s.power) {
        ctx.fillStyle = '#05070a'; ctx.fillRect(0, 0, w, h);
        fillText(ctx, 'НЕТ СИГНАЛА', w / 2, h / 2, { size: 22, weight: 700, color: '#3a4654', align: 'center', base: 'middle' });
        return;
      }
      if (fiber.boot < 1) {                                           // загрузка ПО после включения питания
        ctx.fillStyle = '#0b1622'; ctx.fillRect(0, 0, w, h);
        fillText(ctx, 'ЗАГРУЗКА EzCad…', w / 2, h * 0.42, { size: 26, weight: 800, color: '#bfe6ff', align: 'center', base: 'middle' });
        ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(w * 0.2, h * 0.56, w * 0.6, 12);
        ctx.fillStyle = '#4fd8ff'; ctx.fillRect(w * 0.2, h * 0.56, w * 0.6 * fiber.boot, 12);
        return;
      }
      ctx.fillStyle = '#1b2129'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2b66c3'; ctx.fillRect(0, 0, w, 30);
      fillText(ctx, 'EzCad 2 — Wattsan 1064 нм', 10, 21, { size: 17, weight: 700, color: '#fff' });
      ctx.fillStyle = '#252c36'; ctx.fillRect(0, 30, 56, h - 58);     // панель инструментов
      ['#4fd8ff', '#ffc84a', '#3fe08f', '#ff5b5b', '#b38cff', '#ffffff'].forEach((c, i) => { ctx.fillStyle = c; rr(ctx, 12, 42 + i * 38, 32, 26, 5); ctx.fill(); });
      ctx.fillStyle = '#0b0e12'; ctx.fillRect(66, 38, w - 76, h - 86);   // предпросмотр
      const k = 1500, ox = 66 + (w - 76) / 2, oy = 38 + (h - 86) / 2;
      ctx.save(); ctx.translate(ox, oy);
      ctx.strokeStyle = '#ffd21f'; ctx.lineWidth = 2;
      rr(ctx, -0.085 * k, -0.06 * k, 0.17 * k, 0.12 * k, 0.008 * k); ctx.stroke();
      fillText(ctx, 'НДТП', -0.022 * k, 0.002 * k, { size: 0.05 * k, weight: 800, color: '#ffd21f', align: 'center', base: 'middle' });
      ctx.fillStyle = '#ffd21f';
      QR.forEach((row, j) => row.forEach((v, i) => { if (v) ctx.fillRect((QR_X0 + i * QR_STEP) * k, (QR_Z0 + j * QR_STEP) * k, QR_SIZE * k, QR_SIZE * k); }));
      ctx.restore();
      ctx.fillStyle = '#252c36'; ctx.fillRect(0, h - 28, w, 28);
      const status = s.running ? 'МАРКИРОВКА ' + Math.round(s.progress * 100) + '%' : s.completed ? 'Маркировка завершена' : s.focused ? 'Готов. Фокус настроен' : 'Готов. Фокус не настроен';
      fillText(ctx, status, 10, h - 9, { size: 16, weight: 700, color: s.running ? '#ffc84a' : '#3fe08f' });
      if (s.running) {
        ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.fillRect(66, h - 20, w - 76, 12);
        ctx.fillStyle = '#ffc84a'; ctx.fillRect(66, h - 20, (w - 76) * s.progress, 12);
      }
    });
  }

  // --------------------------------------------------------------------------
  //  2.16. Диодный лазерный гравёр TwoTrees TTS-PRO TF (450 нм) с модулем обдува
  // --------------------------------------------------------------------------
  const DIODE = {
    BED_Y: 0.774, SHEET_Y: 0.777, GANTRY_Y: 0.31, TIP: 0.14, NOZ_Z: 0.045,
    FOCUS_DROP: 0.108, LINES: 50, SPEED: 1.15, AREA_W: 0.26, AREA_D: 0.16,
  };
  const diode = {
    group: null, eng: null, gantry: null, head: null, field: null, sheet: null, tube: null, fan: null,
    lampPower: null, lampAir: null, lcd: null, powerBtn: null, airBtn: null, focusBtn: null, startBtn: null,
    focusK: 0, hx: 0, hz: 0, line: 0, lineX: 0, glow: null, light: null, beam: null, dot: null, target: null, lcdTimer: 0, airSpin: 0,
  };

  // кнопка на горизонтальной (верхней) грани
  function makeButtonUp(parent, radius, mat, x, y, z) {
    const holder = new THREE.Group(); holder.position.set(x, y, z); holder.rotation.x = -Math.PI / 2; parent.add(holder);
    return makeButton(holder, radius, mat, 0, 0, 0);
  }

  function buildDiode() {
    const g = new THREE.Group(); g.position.set(4.9, 0, -1.6); scene.add(g); diode.group = g;
    addCollider(4.13, -2.07, 5.67, -1.13);
    const Y0 = 0.74;
    buildTable(g, 1.5, 0.9, Y0);

    // --- открытая рама гравёра из алюминиевого профиля ---
    const E = new THREE.Group(); E.position.set(0.12, Y0, 0); g.add(E); diode.eng = E;
    const FW = 0.56, FD = 0.5, FH = 0.36, pr = 0.02;
    for (const sz of [-1, 1]) { box(E, FW, pr, pr, M.alu, 0, pr / 2, sz * (FD / 2 - pr / 2)); box(E, FW, pr, pr, M.alu, 0, FH - pr / 2, sz * (FD / 2 - pr / 2)); }
    for (const sx of [-1, 1]) { box(E, pr, pr, FD, M.alu, sx * (FW / 2 - pr / 2), pr / 2, 0); box(E, pr, pr, FD, M.alu, sx * (FW / 2 - pr / 2), FH - pr / 2, 0); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(E, pr, FH, pr, M.alu, sx * (FW / 2 - pr / 2), FH / 2, sz * (FD / 2 - pr / 2));
    const field = new THREE.Group(); E.add(field); diode.field = field;
    box(field, 0.5, 0.008, 0.44, M.darkMetal, 0, 0.03, 0);              // стол: верх на 0.034
    labelPlate(g, 'TWOTREES TTS-PRO TF · 450 нм', 0.44, 0.05, 0.12, Y0 + 0.05, -0.256, { bg: '#1459a8' });

    // --- портал и лазерный модуль ---
    for (const sx of [-1, 1]) box(E, 0.02, 0.02, FD - 0.04, M.steel, sx * (FW / 2 - 0.03), 0.29, 0);
    const gantry = new THREE.Group(); gantry.position.set(0, DIODE.GANTRY_Y, -DIODE.NOZ_Z); E.add(gantry); diode.gantry = gantry;
    box(gantry, FW - 0.06, 0.03, 0.03, M.alu, 0, 0, 0);
    box(gantry, 0.03, 0.05, 0.05, M.darkMetal, -(FW / 2 - 0.035), -0.01, 0); box(gantry, 0.03, 0.05, 0.05, M.darkMetal, FW / 2 - 0.035, -0.01, 0);
    const head = new THREE.Group(); gantry.add(head); diode.head = head;
    box(head, 0.07, 0.05, 0.06, M.darkMetal, 0, 0, 0.02);
    box(head, 0.045, 0.1, 0.045, M.black, 0, -0.05, DIODE.NOZ_Z);
    for (let i = 0; i < 5; i++) box(head, 0.052, 0.03, 0.004, M.alu, 0, -0.012, 0.029 + i * 0.008, false);
    cyl(head, 0.012, 0.005, 0.04, M.steel, 0, -0.12, DIODE.NOZ_Z, 12);   // сопло: срез на -0.14
    cyl(head, 0.004, 0.004, 0.05, M.steel, 0.03, -0.1, DIODE.NOZ_Z, 8).rotation.z = 0.5;   // трубка обдува

    // --- заготовка (акрил) ---
    diode.sheet = makeWorkpiece(field, 0.3, 0.2, DIODE.SHEET_Y - Y0, 0, 0, drawAcrylic, 0xe2e6ea, 0.3);
    diode.sheet.show(false);
    // целевое изображение гравировки (предпросмотр на холсте заготовки)
    diode.target = makeCanvas(300, 200);
    {
      const ctx = diode.target.getContext('2d'), ink = '#33373d';
      ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 4;
      rr(ctx, 22, 22, 256, 156, 8); ctx.stroke();
      drawLaserSymbol(ctx, 84, 100, 104, true);
      fillText(ctx, 'НДТП', 208, 92, { size: 56, weight: 800, color: ink, align: 'center' });
      fillText(ctx, 'ЛАЗЕРНАЯ', 208, 126, { size: 20, weight: 700, color: ink, align: 'center' });
      fillText(ctx, 'ЛАБОРАТОРИЯ', 208, 150, { size: 20, weight: 700, color: ink, align: 'center' });
    }

    // --- контроллер: экран и кнопки ---
    const ctrl = new THREE.Group(); ctrl.position.set(0.52, Y0 + 0.05, 0.3); ctrl.rotation.x = 0.55; g.add(ctrl);
    box(ctrl, 0.23, 0.05, 0.14, M.black, 0, 0, 0);
    diode.lcd = makeScreen(ctrl, 0.13, 0.065, 260, 130, -0.045, 0.0255, -0.025, -Math.PI / 2);
    diode.lampPower = makeLamp(0.007); diode.lampPower.position.set(0.045, 0.031, 0.058); ctrl.add(diode.lampPower);
    diode.powerBtn = makeButtonUp(ctrl, 0.013, M.red, 0.09, 0.025, -0.045);
    diode.focusBtn = makeButtonUp(ctrl, 0.013, M.yellow, 0.09, 0.025, -0.005);
    diode.startBtn = makeButtonUp(ctrl, 0.015, M.green, 0.09, 0.025, 0.04);
    addButtonLabel(diode.powerBtn, 'ПИТАНИЕ', -0.045, 0, 0.05, 0.014);
    addButtonLabel(diode.focusBtn, 'ФОКУС', -0.045, 0, 0.05, 0.014);
    addButtonLabel(diode.startBtn, 'СТАРТ', -0.045, 0, 0.05, 0.014);

    // --- модуль обдува: компрессор с манометром и трубкой к лазерной голове ---
    const air = new THREE.Group(); air.position.set(-0.5, Y0, 0.05); g.add(air);
    box(air, 0.22, 0.18, 0.28, M.blue, 0, 0.09, 0);
    box(air, 0.224, 0.02, 0.284, M.darkMetal, 0, 0.19, 0);
    cyl(air, 0.036, 0.036, 0.02, M.steel, -0.05, 0.105, 0.145, 20).rotation.x = Math.PI / 2;
    signPlane(air, 0.06, 0.06, 600, (ctx, w, h) => {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.47, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.stroke();
      for (let i = 0; i <= 8; i++) { const a = Math.PI * 0.8 + (i / 8) * Math.PI * 1.4; ctx.beginPath(); ctx.moveTo(w / 2 + Math.cos(a) * w * 0.3, h / 2 + Math.sin(a) * h * 0.3); ctx.lineTo(w / 2 + Math.cos(a) * w * 0.4, h / 2 + Math.sin(a) * h * 0.4); ctx.stroke(); }
      ctx.strokeStyle = '#d42a2a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(w / 2, h / 2); ctx.lineTo(w * 0.68, h * 0.3); ctx.stroke();
    }, { x: -0.05, y: 0.105, z: 0.156 });
    diode.lampAir = makeLamp(0.012); diode.lampAir.position.set(0.06, 0.135, 0.142); air.add(diode.lampAir);
    diode.airBtn = makeButton(air, 0.022, M.green, 0.06, 0.075, 0.14);
    addButtonLabel(diode.airBtn, 'ОБДУВ', 0, 0.045, 0.09, 0.025);
    labelPlate(air, 'МОДУЛЬ ОБДУВА', 0.2, 0.03, 0, 0.165, 0.141, { bg: '#0d2b5c' });
    cyl(air, 0.006, 0.006, 0.03, M.steel, 0.07, 0.215, -0.08, 10);
    // вентилятор охлаждения компрессора (вращается при включённом обдуве)
    cyl(air, 0.07, 0.07, 0.012, M.darkMetal, 0, 0.1, -0.142, 20).rotation.x = Math.PI / 2;
    diode.fan = new THREE.Group(); diode.fan.position.set(0, 0.1, -0.15); air.add(diode.fan);
    for (let i = 0; i < 5; i++) { const p = new THREE.Group(); p.rotation.z = (i * Math.PI * 2) / 5; diode.fan.add(p); box(p, 0.055, 0.018, 0.004, M.steel, 0.035, 0, 0, false); }
    diode.tube = makeFlexTube(g, std(0x9fd0ff, 0.4, 0, { transparent: true, opacity: 0.9 }), 14, 0.004);

    // --- визуализация гравировки: синий луч 450 нм, свечение, точка ---
    diode.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(), color: 0x9cc4ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    diode.glow.scale.setScalar(0.09); diode.glow.visible = false; g.add(diode.glow);
    diode.light = new THREE.PointLight(0x6fa0ff, 0, 1.6, 2); g.add(diode.light);
    diode.beam = addMesh(g, new THREE.CylinderGeometry(0.0016, 0.0016, 1, 6), new THREE.MeshBasicMaterial({ color: 0x4f8dff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, false, false);
    diode.beam.visible = false;
    diode.dot = addMesh(g, new THREE.CircleGeometry(0.004, 16), new THREE.MeshBasicMaterial({ color: 0x6fa8ff, toneMapped: false }), 0, 0, 0, false, false);
    diode.dot.rotation.x = -Math.PI / 2; diode.dot.visible = false;
  }

  function drawDiodeLcd() {
    const s = state.diode;
    let st = 'ВЫКЛ', col = '#ff5b5b';
    if (s.power) {
      if (s.running) { st = 'ГРАВИРОВКА ' + Math.round(s.progress * 100) + '%'; col = '#ffc84a'; }
      else if (s.completed) { st = 'ГОТОВО'; col = '#3fe08f'; }
      else { st = 'ГОТОВ'; col = '#3fe08f'; }
    }
    diode.lcd.draw((ctx, w, h) => {
      ctx.fillStyle = '#0a1a2a'; ctx.fillRect(0, 0, w, h);
      fillText(ctx, 'TTS-PRO TF · 450 нм', 10, 26, { size: 20, weight: 800, color: '#7fb6d6' });
      fillText(ctx, st, 10, 72, { size: st.length > 9 ? 26 : 32, weight: 800, color: col });
      fillText(ctx, 'Фокус: ' + (s.focused ? 'настроен' : 'не настроен'), 10, 102, { size: 18, weight: 600, color: '#cfe0ec' });
      fillText(ctx, 'Обдув: ' + (s.air ? 'ВКЛ' : 'ВЫКЛ'), w - 10, 102, { size: 18, weight: 700, color: s.air ? '#3fe08f' : '#ff5b5b', align: 'right' });
      if (s.running) { ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.fillRect(10, 112, w - 20, 10); ctx.fillStyle = '#ffc84a'; ctx.fillRect(10, 112, (w - 20) * s.progress, 10); }
    });
  }

  // --------------------------------------------------------------------------
  //  2.17. Стопки заготовок рядом со станками
  // --------------------------------------------------------------------------
  const SHEETS = {
    plywood: { name: 'лист фанеры',          for: 'co2',   size: [0.6, 0.012, 0.4],  mat: null, edge: 0xc49a62, label: 'ФАНЕРА' },
    metal:   { name: 'алюминиевая пластина', for: 'fiber', size: [0.3, 0.004, 0.21], mat: null, edge: 0xb9bec4, label: 'АЛЮМИНИЙ' },
    acrylic: { name: 'акриловая пластина',   for: 'diode', size: [0.3, 0.004, 0.2],  mat: null, edge: 0xe2e6ea, label: 'АКРИЛ' },
  };
  const stacks = {};
  function buildStack(kind, x, z) {
    const def = SHEETS[kind], [w, t, d] = def.size;
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    buildTable(g, w + 0.18, d + 0.34, 0.74);
    addCollider(x - w / 2 - 0.09, z - d / 2 - 0.17, x + w / 2 + 0.09, z + d / 2 + 0.17);
    const pile = new THREE.Group(); g.add(pile);
    const sheets = [];
    for (let i = 0; i < 6; i++) sheets.push(box(pile, w, t, d, def.mat, (i % 2 ? 0.005 : -0.004), 0.74 + t / 2 + i * (t + 0.0012), (i % 3 - 1) * 0.004));
    labelPlate(g, def.label, Math.min(w + 0.1, 0.5), 0.06, 0, 0.69, d / 2 + 0.171, { bg: '#1459a8' });
    stacks[kind] = { group: g, pile, sheets, count: 6 };
  }
  function buildStacks() {
    const pc = makeCanvas(300, 200); drawPlywood(pc.getContext('2d'), 300, 200);
    SHEETS.plywood.mat = std(0xffffff, 0.85, 0, { map: texFrom(pc) });
    SHEETS.metal.mat = std(0xc7ccd2, 0.35, 0.85);
    SHEETS.acrylic.mat = std(0xf1f3f5, 0.3, 0);
    buildStack('plywood', 1.78, -1.6);
    buildStack('metal', -3.2, -1.6);
    buildStack('acrylic', 6.2, -1.6);
  }

  // --------------------------------------------------------------------------
  //  2.18. Состояние игры
  // --------------------------------------------------------------------------
  const state = {
    started: false, paused: true, phase: 'play', time: 0, scenario: 'co2-cut', mode: 'learning', difficulty: 'intermediate', hints: 0, incident: null,
    large: { grounded: false, compressor: false, armed: false, completed: false },
    welding: { grounded: false, screen: false, exhaust: false, completed: false },
    glasses: null,                      // '450' | '1064' | '10600' | null
    carried: null,                      // 'plywood' | 'metal' | 'acrylic' | null
    ventOn: false, chillerOn: false, coolantTemp: 26, tubeTemp: 24, overheat: false,
    smoke: 0, safety: 100, violations: [],
    co2:   { lidOpen: false, workpiece: false, focused: false, cutPermit: false, running: false, cutting: false, completed: false, progress: 0, cutDone: 0, segIndex: 0, segDist: 0, ventFlag: false },
    fiber: { power: false, workpiece: false, focused: false, running: false, cutting: false, completed: false, progress: 0, cutDone: 0, segIndex: 0, segDist: 0, ventFlag: false },
    diode: { power: false, air: false, workpiece: false, focused: false, running: false, cutting: false, completed: false, progress: 0, ventFlag: false, airFlag: false },
  };
  const ui = {
    modalOpen: false, hudTimer: 0, hudDirty: true, stepsSig: '', smokeShown: -1, finalShown: false,
    // наведение: цель под курсором, цель под прицелом в центре и активная цель (для подсказки и действия)
    lastHover: null, cursorDef: null, centerDef: null, activeDef: null, hintSig: '', crossCls: '', hintPos: '', cursorStyle: '',
    // режимы управления: свободный курсор (по умолчанию) и захват курсора на время удержания Shift
    fpsMode: false, shiftHeld: false, lockHintShown: false, dragLook: false, mouseInside: false,
    lockTime: 0, unlockTime: 0, skipMove: false,
  };

  // --------------------------------------------------------------------------
  //  2.19. Интерактивные объекты: регистрация, наведение прицела, подсветка
  // --------------------------------------------------------------------------
  const interactables = [];
  let rayTargets = [];
  const raycaster = new THREE.Raycaster();
  raycaster.far = 3.0;                                   // максимальная дистанция взаимодействия, м
  const CENTER = new THREE.Vector2(0, 0);
  const highlightMat = new THREE.MeshBasicMaterial({ color: 0x4fd8ff, side: THREE.BackSide, toneMapped: false });
  const highlightLineMat = new THREE.LineBasicMaterial({ color: 0x4fd8ff, toneMapped: false });

  // def: { name, action (строка или функция), onUse, enabled?, why? }
  function registerInteractable(objects, def) {
    def.objects = Array.isArray(objects) ? objects : [objects];
    for (const o of def.objects) o.userData.interactable = def;
    interactables.push(def);
    return def;
  }

  // «Контурная» подсветка: увеличенная копия меша, вывернутая наизнанку
  function setHighlight(def, on) {
    if (!def.shells) {
      def.shells = [];
      const meshes = [];                                // сначала собираем меши, потом добавляем оболочки (не во время обхода)
      for (const root of def.objects) root.traverse((o) => { if (o.isMesh && !o.userData.noHighlight) meshes.push(o); });
      for (const o of meshes) {
        const g = o.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const bb = g.boundingBox, size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
        let sh;
        if (o.material.transparent) {                    // прозрачные детали обводим рёбрами
          sh = new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), highlightLineMat);
        } else {
          const t = 0.005;
          sh = new THREE.Mesh(g, highlightMat);
          sh.scale.set((size.x + 2 * t) / Math.max(size.x, 1e-4), (size.y + 2 * t) / Math.max(size.y, 1e-4), (size.z + 2 * t) / Math.max(size.z, 1e-4));
          sh.position.set(c.x * (1 - sh.scale.x), c.y * (1 - sh.scale.y), c.z * (1 - sh.scale.z));
        }
        sh.visible = false; sh.raycast = () => {}; sh.userData.noRay = true;
        o.add(sh); def.shells.push(sh);
      }
    }
    for (const s of def.shells) s.visible = on;
  }

  function isVisible(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }

  const MOUSE = new THREE.Vector2(0, 0);                 // положение курсора в координатах экрана (-1…1)
  const mousePx = { x: 0, y: 0 };                       // положение курсора в пикселях (для подсказки)

  // Луч через заданную точку экрана: первый видимый объект либо интерактивен, либо заслоняет цель
  function pickAt(ndc) {
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(rayTargets, false);
    for (const h of hits) {
      if (!isVisible(h.object)) continue;
      let o = h.object;
      while (o && !o.userData.interactable) o = o.parent;
      return o ? o.userData.interactable : null;
    }
    return null;
  }
  function isEnabled(def) { return def.enabled ? def.enabled() : true; }
  function actionText(def) { return typeof def.action === 'function' ? def.action() : def.action; }

  // Активная цель: при захваченном курсоре — прицел в центре экрана; при свободном курсоре — объект под курсором,
  // а если под курсором ничего нет — прицел в центре (им можно управлять стрелками)
  function updateInteraction() {
    const free = !ui.fpsMode;
    const center = pickAt(CENTER);
    const cursor = free && ui.mouseInside ? pickAt(MOUSE) : null;
    const def = free ? (cursor || center) : center;
    ui.centerDef = center; ui.cursorDef = cursor; ui.activeDef = def;
    if (def !== ui.lastHover) {                         // подсветка контура выбранного объекта
      if (ui.lastHover) setHighlight(ui.lastHover, false);
      if (def) setHighlight(def, true);
      ui.lastHover = def;
    }
    // подсказка с названием и действием
    let sig = '';
    if (def) {
      const en = isEnabled(def);
      sig = def.name + '|' + (en ? 'ЛКМ / E — ' + actionText(def) : (def.why ? def.why() : 'сейчас недоступно'));
      $('hint').className = 'show' + (en ? '' : ' off');
    } else $('hint').className = '';
    if (sig !== ui.hintSig) {                           // обновляем DOM только при изменении текста
      ui.hintSig = sig;
      if (def) { $('hintName').textContent = def.name; $('hintAction').textContent = sig.slice(def.name.length + 1); }
    }
    // положение подсказки: рядом с курсором, если цель под курсором; иначе под прицелом
    const hint = $('hint');
    const pos = free && cursor ? Math.round(mousePx.x / 3) + ',' + Math.round(mousePx.y / 3) : 'center';
    if (pos !== ui.hintPos) {
      ui.hintPos = pos;
      if (pos === 'center') { hint.style.left = ''; hint.style.top = ''; } else {
        const y = mousePx.y + 28;
        hint.style.left = clamp(mousePx.x, 170, window.innerWidth - 170) + 'px';
        hint.style.top = (y + 80 > window.innerHeight ? mousePx.y - 78 : y) + 'px';
      }
    }
    // прицел в центре: показывает, какой объект выберет клавиша E, когда курсор не наведён на объект
    const cls = (center ? (isEnabled(center) ? 'hot' : 'blocked') : '') + (free ? ' free' : '');
    if (cls !== ui.crossCls) { ui.crossCls = cls; $('crosshair').className = cls; }
    // вид курсора при свободном режиме
    const cur = ui.dragLook ? 'grabbing' : (free && cursor ? 'pointer' : 'default');
    if (cur !== ui.cursorStyle) { ui.cursorStyle = cur; canvas.style.cursor = cur; }
  }

  function useDef(def) {
    if (!def || state.phase === 'failed') return;
    if (!isEnabled(def)) {
      Sfx.play('error');
      if (def.why) toast('info', def.name, def.why());
      return;
    }
    def.onUse();
  }
  function useHovered() { useDef(ui.activeDef); }

  // --------------------------------------------------------------------------
  //  2.20. Игрок: ходьба, обзор, столкновения
  // --------------------------------------------------------------------------
  const player = { x: 0, z: 4.4, yaw: 0, pitch: 0, vx: 0, vz: 0, bob: 0 };
  const keys = {};
  const PLAYER_R = 0.3;

  function collides(x, z) {
    for (const c of colliders) {
      if (c.off) continue;
      if (x + PLAYER_R > c.minX && x - PLAYER_R < c.maxX && z + PLAYER_R > c.minZ && z - PLAYER_R < c.maxZ) return true;
    }
    return false;
  }

  function updatePlayer(dt) {
    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const speed = keys.Space ? 5.2 : 3.2;               // бег — на пробеле (Shift — переключатель режима обзора)
    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    let tx = 0, tz = 0;
    if (f || s) {                                       // вперёд = (-sin, -cos), вправо = (cos, -sin)
      tx = -sin * f + cos * s; tz = -cos * f - sin * s;
      const l = Math.hypot(tx, tz);
      tx = (tx / l) * speed; tz = (tz / l) * speed;
    }
    player.vx = damp(player.vx, tx, 12, dt);
    player.vz = damp(player.vz, tz, 12, dt);
    const nx = player.x + player.vx * dt, nz = player.z + player.vz * dt;
    if (!collides(nx, player.z)) player.x = nx; else player.vx = 0;
    if (!collides(player.x, nz)) player.z = nz; else player.vz = 0;
    // лёгкое покачивание головы при ходьбе
    const moving = Math.hypot(player.vx, player.vz);
    player.bob += moving * dt * 2.6;
    const bobY = Math.sin(player.bob * 2) * 0.016 * clamp(moving / 3, 0, 1);
    // стрелки — обзор с клавиатуры (работает при свободном курсоре)
    const turn = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);
    const look = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
    player.yaw += turn * 1.9 * dt;
    player.pitch = clamp(player.pitch + look * 1.3 * dt, -1.45, 1.45);
    camera.position.set(player.x, EYE + bobY, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    camera.updateMatrixWorld();                          // чтобы луч прицела в этом же кадре видел актуальный поворот камеры
  }

  // --------------------------------------------------------------------------
  //  2.21. Частицы: искры и дым (Points с собственным шейдером)
  // --------------------------------------------------------------------------
  function makeParticles(max, additive) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3), col = new Float32Array(max * 3);
    const size = new Float32Array(max), alpha = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softDotTexture() }, uScale: { value: 600 } },
      vertexShader: [
        'attribute float aSize; attribute float aAlpha; attribute vec3 aColor;',
        'uniform float uScale; varying float vAlpha; varying vec3 vColor;',
        'void main() {',
        '  vAlpha = aAlpha; vColor = aColor;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  gl_PointSize = aSize * uScale / max(0.05, -mv.z);',
        '  gl_Position = projectionMatrix * mv;',
        '}'].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap; varying float vAlpha; varying vec3 vColor;',
        'void main() {',
        '  float a = texture2D(uMap, gl_PointCoord).a * vAlpha;',
        '  if (a < 0.004) discard;',
        '  gl_FragColor = vec4(vColor, a);',
        '}'].join('\n'),
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false; points.renderOrder = 5;
    scene.add(points);
    return {
      max, geo, mat, pos, col, size, alpha,
      vel: new Float32Array(max * 3), life: new Float32Array(max), maxLife: new Float32Array(max),
      grow: new Float32Array(max), baseA: new Float32Array(max), mode: new Uint8Array(max),
      tx: new Float32Array(max * 3), next: 0,
    };
  }
  const sparks = makeParticles(420, true);       // искры (аддитивное смешивание)
  const smokeP = makeParticles(340, false);      // дым (обычное смешивание)

  function updateParticleScale() {
    const s = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    sparks.mat.uniforms.uScale.value = s; smokeP.mat.uniforms.uScale.value = s;
  }

  // mode: 0 — искра (гравитация), 1 — дым, утягиваемый вытяжкой, 2 — дым, рассеивающийся в комнате
  function emit(P, x, y, z, vx, vy, vz, life, size, r, g, b, grow, mode, baseA, tx, ty, tz) {
    const i = P.next, k = i * 3;
    P.next = (P.next + 1) % P.max;
    P.pos[k] = x; P.pos[k + 1] = y; P.pos[k + 2] = z;
    P.vel[k] = vx; P.vel[k + 1] = vy; P.vel[k + 2] = vz;
    P.life[i] = life; P.maxLife[i] = life; P.size[i] = size; P.grow[i] = grow;
    P.col[k] = r; P.col[k + 1] = g; P.col[k + 2] = b;
    P.mode[i] = mode; P.baseA[i] = baseA;
    P.tx[k] = tx || 0; P.tx[k + 1] = ty || 0; P.tx[k + 2] = tz || 0;
  }
  const rnd = (v) => (Math.random() - 0.5) * 2 * v;

  function emitSpark(x, y, z, power) {
    const a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random() * 1.1) * power;
    emit(sparks, x, y, z, Math.cos(a) * sp * 0.6, (0.5 + Math.random() * 1.3) * power, Math.sin(a) * sp * 0.6,
      0.22 + Math.random() * 0.45, 0.013 + Math.random() * 0.015, 1, 0.72, 0.32, 0, 0, 1);
  }
  function emitSmoke(x, y, z, hood) {
    const on = state.ventOn, t = vent.hoods[hood];
    emit(smokeP, x + rnd(0.02), y, z + rnd(0.02), rnd(0.12), 0.25 + Math.random() * 0.25, rnd(0.12),
      on ? 1.5 + Math.random() : 4.5 + Math.random() * 2.5, 0.06, 0.62, 0.64, 0.66, 0.45, on ? 1 : 2, 0.34, t.x, t.y, t.z);
  }

  function updateParticles(P, dt) {
    for (let i = 0; i < P.max; i++) {
      if (P.life[i] <= 0) continue;
      const k = i * 3;
      P.life[i] -= dt;
      if (P.life[i] <= 0) { P.alpha[i] = 0; P.size[i] = 0; continue; }
      const t = P.life[i] / P.maxLife[i];               // 1 → 0
      if (P.mode[i] === 1) {                            // вытяжка тянет дым к зонту
        const dx = P.tx[k] - P.pos[k], dy = P.tx[k + 1] - P.pos[k + 1], dz = P.tx[k + 2] - P.pos[k + 2];
        const d = Math.hypot(dx, dy, dz) || 1, pull = 3.4 * dt, drag = Math.exp(-1.2 * dt);
        P.vel[k] = (P.vel[k] + (dx / d) * pull) * drag;
        P.vel[k + 1] = (P.vel[k + 1] + (dy / d) * pull + 0.3 * dt) * drag;
        P.vel[k + 2] = (P.vel[k + 2] + (dz / d) * pull) * drag;
        if (d < 0.3) P.life[i] = Math.min(P.life[i], 0.3);
        P.alpha[i] = Math.min(1, (1 - t) * 6) * Math.min(1, t * 2.5) * P.baseA[i];
      } else if (P.mode[i] === 2) {                     // без вытяжки дым всплывает и рассеивается
        const drag = Math.exp(-0.5 * dt);
        P.vel[k] = P.vel[k] * drag + rnd(0.25) * dt;
        P.vel[k + 1] = damp(P.vel[k + 1], 0.2, 1, dt);
        P.vel[k + 2] = P.vel[k + 2] * drag + rnd(0.25) * dt;
        P.alpha[i] = Math.min(1, (1 - t) * 6) * Math.min(1, t * 2.5) * P.baseA[i];
      } else {                                          // искра: полёт с гравитацией
        P.vel[k + 1] -= 4.5 * dt;
        P.alpha[i] = Math.min(1, t * 3);
      }
      P.pos[k] += P.vel[k] * dt; P.pos[k + 1] += P.vel[k + 1] * dt; P.pos[k + 2] += P.vel[k + 2] * dt;
      P.size[i] += P.grow[i] * dt;
    }
    P.geo.attributes.position.needsUpdate = true;
    P.geo.attributes.aSize.needsUpdate = true;
    P.geo.attributes.aAlpha.needsUpdate = true;
    P.geo.attributes.aColor.needsUpdate = true;
  }
  function clearParticles() {
    for (const P of [sparks, smokeP]) { P.life.fill(0); P.alpha.fill(0); P.size.fill(0); P.geo.attributes.aSize.needsUpdate = true; P.geo.attributes.aAlpha.needsUpdate = true; }
  }

  // Заготовка «в руках» — крепится к камере
  const carry = {};
  function buildCarry() {
    const mk = (kind, scale) => {                       // заготовка в руках: уменьшенная копия листа перед камерой
      const [w, , d] = SHEETS[kind].size;
      const m = box(camera, w * scale, 0.006, d * scale, SHEETS[kind].mat, 0.3, -0.27, -0.62, false);
      m.rotation.set(-0.95, 0.25, 0.12);
      m.visible = false; m.userData.noRay = true; m.receiveShadow = false;
      return m;
    };
    carry.plywood = mk('plywood', 0.5);
    carry.metal = mk('metal', 0.75);
    carry.acrylic = mk('acrylic', 0.8);
  }
  function updateCarryModel() { for (const k of Object.keys(carry)) carry[k].visible = state.carried === k; }

  // --------------------------------------------------------------------------
  //  2.22. Игровая логика: средства защиты, жизнеобеспечение, заготовки
  // --------------------------------------------------------------------------
  const WAVELENGTH = { co2: '10600', fiber: '1064', diode: '450' };
  const RISK = { co2: 'роговицы', fiber: 'сетчатки глаза', diode: 'сетчатки глаза' };

  function toast(kind, title, text, ms = 5200) {
    const box = $('toasts');
    const el = document.createElement('div'); el.className = 'toast ' + kind;
    const b = document.createElement('b'); b.textContent = title; el.appendChild(b);
    if (text) { const sp = document.createElement('span'); sp.textContent = text; el.appendChild(sp); }
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, ms);
  }

  // --- защитные очки: фильтр экрана, HUD, стенд ---
  function applyGlasses() {
    const id = state.glasses;
    $('tint').className = 'fx' + (id ? ' ' + GLASSES[id].css : '');
    $('goggle').className = 'fx' + (id ? ' on' : '');
    for (const k of Object.keys(ppe.items)) { ppe.items[k].model.visible = k !== id; ppe.items[k].wornTag.visible = k === id; }
    $('glassesDot').style.background = id ? GLASSES[id].dot : 'transparent';
    $('glassesText').textContent = id ? 'Очки: ' + GLASSES[id].nm + ' — ' + GLASSES[id].desc : 'Очки не надеты';
  }
  function wearGlasses(id) {
    if (state.glasses === id) return;
    state.glasses = id; applyGlasses(); Sfx.play('click');
    toast('ok', 'Очки надеты: ' + GLASSES[id].nm, GLASSES[id].desc);
    ui.hudDirty = true;
  }
  function removeGlasses() {
    if (!state.glasses) return;
    state.glasses = null; applyGlasses(); Sfx.play('click');
    toast('info', 'Очки сняты', 'Вы снова без защиты глаз.');
    ui.hudDirty = true;
  }

  // --- вытяжка и чиллер ---
  function setVent(on) {
    if (state.ventOn === on) return;
    state.ventOn = on;
    vent.lamp.userData.set(on); drawVentScreen();
    Sfx.play(on ? 'on' : 'off');
    toast(on ? 'ok' : 'info', on ? 'Вытяжка включена' : 'Вытяжка выключена',
      on ? 'Вентилятор выходит на режим, дым удаляется через зонты.' : 'Удаление дыма прекращено.');
    ui.hudDirty = true;
  }
  function toggleChiller() {
    state.chillerOn = !state.chillerOn;
    chiller.lamp.userData.set(state.chillerOn); drawChillerScreen();
    Sfx.play(state.chillerOn ? 'on' : 'off');
    toast(state.chillerOn ? 'ok' : 'info', state.chillerOn ? 'Чиллер включён' : 'Чиллер выключен',
      state.chillerOn ? 'Охлаждающая жидкость выходит на режим 18 °C.' : 'Охлаждение лазерной трубки прекращено.');
    ui.hudDirty = true;
  }

  // --- крышка, заготовки, фокусировка ---
  function toggleLid() {
    if (state.co2.running) { toast('warn', 'БЛОКИРОВКА', 'Крышка заблокирована на время работы лазера.'); Sfx.play('error'); return; }
    state.co2.lidOpen = !state.co2.lidOpen;
    if (state.co2.lidOpen) state.co2.cutPermit = false;
    Sfx.play('servo'); ui.hudDirty = true;
  }
  function takeSheet(kind) {
    const st = stacks[kind];
    if (state.carried === kind) {                         // вернуть обратно в стопку
      state.carried = null; st.count++; st.sheets[st.count - 1].visible = true;
      Sfx.play('place'); toast('info', 'Заготовка возвращена в стопку', '');
    } else {
      state.carried = kind; st.count--; st.sheets[st.count].visible = false;
      Sfx.play('pickup'); toast('info', 'Заготовка в руках: ' + SHEETS[kind].name, 'Уложите её на рабочий стол станка.');
    }
    updateCarryModel(); ui.hudDirty = true;
  }
  function placeWorkpiece(m) {
    const kind = state.carried;
    if (SHEETS[kind].for !== m) {
      toast('warn', 'Не та заготовка', 'Эта заготовка предназначена для другого станка.');
      Sfx.play('error'); return;
    }
    state[m].workpiece = true; state.carried = null;
    if (m === 'co2') co2.workpiece.show(true); else if (m === 'fiber') fiber.plate.show(true); else diode.sheet.show(true);
    updateCarryModel(); Sfx.play('place'); ui.hudDirty = true;
  }
  function toggleFocus(m) {
    const s = state[m];
    if (s.running) return;
    if (!s.workpiece) {
      toast('warn', 'Нет заготовки', 'Сначала уложите заготовку на рабочий стол станка.');
      Sfx.play('error'); return;
    }
    s.focused = !s.focused;
    Sfx.play('servo');
    if (s.focused) toast('ok', 'Фокусировка выполнена', 'Лазерная голова опущена на фокусное расстояние, горит красный целеуказатель.');
    ui.hudDirty = true;
  }

  // --- питание станков, обдув, дверь ---
  function toggleFiberPower() {
    const s = state.fiber;
    s.power = !s.power; fiber.boot = 0;
    fiber.lampPower.userData.set(s.power); drawFiberMonitor();
    Sfx.play(s.power ? 'on' : 'off');
    toast(s.power ? 'ok' : 'info', s.power ? 'Питание стойки включено' : 'Питание стойки выключено',
      s.power ? 'Загружается программа управления маркировкой.' : '');
    ui.hudDirty = true;
  }
  function toggleDiodePower() {
    const s = state.diode;
    s.power = !s.power;
    diode.lampPower.userData.set(s.power); drawDiodeLcd();
    Sfx.play(s.power ? 'on' : 'off');
    toast(s.power ? 'ok' : 'info', s.power ? 'Питание гравёра включено' : 'Питание гравёра выключено', '');
    ui.hudDirty = true;
  }
  function toggleAir() {
    const s = state.diode;
    s.air = !s.air;
    diode.lampAir.userData.set(s.air);
    Sfx.play(s.air ? 'on' : 'off');
    toast(s.air ? 'ok' : 'info', s.air ? 'Модуль обдува включён' : 'Модуль обдува выключен',
      s.air ? 'В зону обработки подаётся воздух.' : 'Риск возгорания заготовки при гравировке.');
    ui.hudDirty = true;
  }
  function toggleDoor() { door.open = !door.open; Sfx.play('servo'); }

  // --------------------------------------------------------------------------
  //  2.23. Нарушения ТБ, блокировки, аварии
  // --------------------------------------------------------------------------
  function addViolation(title, text, penalty) {
    const critical = penalty >= 20;
    state.violations.push({ title, text, penalty, critical });
    if (state.mode !== 'learning') state.safety = Math.max(0, state.safety - penalty);
    toast('warn', 'НАРУШЕНИЕ ТБ: ' + title, text + (state.mode === 'learning' ? ' (режим обучения: штраф не начислен)' : ' (−' + penalty + '% безопасности)'), 6500);
    Sfx.play('error');
    ui.hudDirty = true;
    if (state.mode === 'exam' && critical) setTimeout(() => emergency('Критическое нарушение требований безопасности: ' + title, [text, 'Экзаменационное задание завершено. Повторите материал и попробуйте снова.']), 0);
  }
  function interlock(title, text) {                      // блокировка без нарушения: станок просто не запустится
    toast('warn', 'БЛОКИРОВКА: ' + title, text, 6000);
    Sfx.play('error');
  }

  function stopMachine(m) {
    const s = state[m];
    s.running = false; s.cutting = false;
    if (m === 'co2') { co2.glow.visible = false; co2.beam.visible = false; co2.light.intensity = 0; }
    if (m === 'fiber') { fiber.glow.visible = false; fiber.beam.visible = false; fiber.light.intensity = 0; fiber.lampLaser.userData.set(false); }
    if (m === 'diode') { diode.glow.visible = false; diode.beam.visible = false; diode.light.intensity = 0; }
    ui.hudDirty = true;
  }
  function stopAllMachines() { stopMachine('co2'); stopMachine('fiber'); stopMachine('diode'); }

  function emergency(text, details) {
    if (state.phase === 'failed') return;
    state.phase = 'failed'; state.safety = 0;
    if (!state.violations.some(v => v.critical)) state.violations.push({ title: 'Аварийная остановка задания', text, penalty: 100, critical: true });
    savePracticeResult(false);
    stopAllMachines();
    const fl = $('flash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');   // красная вспышка
    Sfx.play('fail'); Sfx.play('alarm');
    ui.hudDirty = true;
    setTimeout(() => {
      showModal({
        kind: 'danger', kicker: 'АВАРИЯ:', text, list: details || [],
        buttons: [
          { label: 'Начать заново', cls: 'danger', onClick: () => restart() },
          { label: 'Выбрать сценарий', onClick: () => openScenarioModal() },
        ],
      });
    }, 700);
  }
  function emergencyGlasses(m) {
    const wave = WAVELENGTH[m];
    const worn = state.glasses ? 'Надето: ' + GLASSES[state.glasses].nm + ' — не защищают от ' + wave + ' нм.' : 'Защитные очки не надеты.';
    emergency('Неверная защита глаз для длины волны ' + wave + ' нм! Риск повреждения ' + RISK[m],
      [worn, 'Перед запуском наденьте очки, соответствующие длине волны лазера.']);
  }

  // Перегрев CO₂-трубки: идёт ~3–4 с, затем авария
  function beginOverheat() {
    if (state.overheat) return;
    state.overheat = true; state.phase = 'overheat';
    state.co2.running = true; state.co2.cutting = false; state.co2.progress = 0;
    toast('bad', 'ПЕРЕГРЕВ ЛАЗЕРНОЙ ТРУБКИ', 'Охлаждение отключено — температура стремительно растёт!', 4500);
    Sfx.play('alarm');
    ui.hudDirty = true;
  }

  // Проверки во время работы лазера (каждый кадр)
  function runningChecks(m) {
    const s = state[m];
    if (state.glasses !== WAVELENGTH[m]) { emergencyGlasses(m); return false; }
    if (m === 'co2' && !state.chillerOn) { beginOverheat(); return false; }
    if (m === 'co2' && !state.ventOn) { stopMachine('co2'); emergency('Отказ вытяжки CO₂-станка', ['Виртуальная установка немедленно остановлена. Не возобновляйте резку и не пытайтесь обходить блокировки.', 'Оповестите руководителя лаборатории и действуйте по утверждённой локальной аварийной процедуре и инструкции именно этого станка.', 'Окно открывают только если это прямо предусмотрено местным аварийным планом; это не универсальная мера.']); return false; }
    if (m !== 'co2' && !state.ventOn) { stopMachine(m); emergency(m === 'fiber' ? 'Отказ удаления аэрозоля на волоконном маркировщике' : 'Отказ удаления дыма на диодном гравёре', ['Виртуальная обработка остановлена. Не продолжайте цикл и не возобновляйте его до разрешения ответственного лица.', 'Ограничьте доступ к рабочей зоне, сообщите руководителю лаборатории и следуйте инструкции соответствующего станка и местному аварийному плану.']); return false; }
    if (state.ventOn) s.ventFlag = false;
    else if (!s.ventFlag) { s.ventFlag = true; addViolation('Вытяжка отключена во время работы', 'Дым не удаляется из зоны обработки.', 20); }
    if (m === 'diode') {
      if (s.air) s.airFlag = false;
      else if (!s.airFlag) { s.airFlag = true; addViolation('Обдув отключён во время гравировки', 'Риск возгорания заготовки.', 15); }
    }
    if (m === 'fiber' && !s.power) {
      stopMachine('fiber'); Sfx.play('off');
      toast('warn', 'Маркировка остановлена', 'Питание стойки отключено.');
      return false;
    }
    return true;
  }

  function emergencyStop(m) {                             // красная кнопка «Стоп»
    if (m === 'co2' && state.overheat) return;
    if (!state[m].running) return;
    stopMachine(m);
    Sfx.play('off');
    toast('info', 'Станок остановлен', 'Нажата кнопка аварийного останова. Запуск можно повторить.');
  }

  // --------------------------------------------------------------------------
  //  2.24. Запуск станков (с проверками ТБ) и движение инструмента
  // --------------------------------------------------------------------------
  function beginRun(m) {
    const s = state[m];
    s.running = true; s.cutting = false; s.completed = false; s.progress = 0; s.cutDone = 0; s.segIndex = 0; s.segDist = 0;
    if (m === 'co2') {
      const segs = co2.path.segments, last = segs[segs.length - 1].pts;
      co2.runPath = makePath([{ cut: false, pts: [[co2.gx, co2.gz], segs[0].pts[0]] }, ...segs, { cut: false, pts: [last[last.length - 1], [0, 0]] }]);
    } else if (m === 'fiber') {
      const segs = fiber.path.segments, last = segs[segs.length - 1].pts;
      fiber.runPath = makePath([{ cut: false, pts: [[fiber.cx, fiber.cz], segs[0].pts[0]] }, ...segs, { cut: false, pts: [last[last.length - 1], [0, 0]] }]);
    } else {
      diode.line = 0; diode.lineX = -DIODE.AREA_W / 2;
    }
    Sfx.play('on');
    ui.hudDirty = true;
  }

  function startCO2() {
    const s = state.co2;
    if (s.running || state.phase !== 'play') return;
    if (state.glasses !== '10600') return emergencyGlasses('co2');                 // 1. очки
    if (!state.chillerOn) return beginOverheat();                                 // 2. охлаждение
    if (state.coolantTemp > 24) return interlock('Охлаждающая жидкость не вышла на режим', 'Сейчас ' + state.coolantTemp.toFixed(1) + ' °C — дождитесь охлаждения до 24 °C.');
    if (s.lidOpen) {                                                              // 3. крышка
      co2.lcdMsg = 'БЛОКИРОВКА: КРЫШКА'; co2.lcdMsgT = 3.5;
      return interlock('Крышка станка открыта', 'Сработала блокировка безопасности: лазер не запустится, пока крышка не закрыта.');
    }
    if (!s.workpiece) {                                                           // 4. заготовка
      co2.lcdMsg = 'НЕТ ЗАГОТОВКИ'; co2.lcdMsgT = 3.5;
      return interlock('На столе нет заготовки', 'Луч попадёт на стол станка — риск пожара. Уложите фанеру.');
    }
    if (!s.cutPermit) return interlock('Разрешение резки не подтверждено', 'Учебная блокировка не даст запустить цикл без отдельной кнопки и выполненных проверок.');
    if (!s.focused) addViolation('Запуск без фокусировки', 'Луч не сфокусирован на поверхности: риск возгорания и брака детали.', 10);
    if (!state.ventOn) addViolation('Резка без вытяжки', 'Дым от резки не удаляется и заполняет лабораторию.', 20);
    s.ventFlag = !state.ventOn;
    beginRun('co2');
  }

  function startFiber() {
    const s = state.fiber;
    if (s.running || state.phase !== 'play') return;
    if (state.glasses !== '1064') return emergencyGlasses('fiber');
    if (!s.power) return interlock('Питание стойки выключено', 'Включите питание ключом на стойке управления.');
    if (!s.workpiece) return interlock('На столе нет заготовки', 'Уложите алюминиевую пластину на стол маркировки.');
    if (!s.focused) addViolation('Запуск без фокусировки', 'Луч не сфокусирован: маркировка будет нечёткой, риск повреждения стола.', 10);
    if (!state.ventOn) addViolation('Маркировка без вытяжки', 'Аэрозоли и дым не удаляются из зоны обработки.', 20);
    s.ventFlag = !state.ventOn;
    fiber.lampLaser.userData.set(true);
    beginRun('fiber');
  }

  function startDiode() {
    const s = state.diode;
    if (s.running || state.phase !== 'play') return;
    if (state.glasses !== '450') return emergencyGlasses('diode');
    if (!s.power) return interlock('Питание гравёра выключено', 'Включите питание на контроллере.');
    if (!s.workpiece) return interlock('На столе нет заготовки', 'Уложите акриловую пластину на стол гравёра.');
    if (!s.focused) addViolation('Запуск без фокусировки', 'Луч не сфокусирован: риск возгорания заготовки.', 10);
    if (!s.air) addViolation('Гравировка без обдува', 'Обдув не подаётся: риск возгорания и обугливания заготовки.', 15);
    if (!state.ventOn) addViolation('Гравировка без вытяжки', 'Дым не удаляется из зоны обработки.', 20);
    s.ventFlag = !state.ventOn; s.airFlag = !s.air;
    beginRun('diode');
  }

  // Движение по пути: отрезки с включённым лазером (cut) и холостые переходы
  function advancePath(m, dt, path, cutSpeed, travelSpeed, onCut) {
    const st = state[m];
    let remaining = dt, guard = 0;
    while (remaining > 1e-7 && guard++ < 64) {
      const seg = path.segments[st.segIndex];
      if (!seg) break;
      const speed = seg.cut ? cutSpeed : travelSpeed;
      const step = Math.min(seg.len - st.segDist, remaining * speed);
      const prev = pathPoint(seg, st.segDist);
      st.segDist += step; remaining -= step / speed;
      const cur = pathPoint(seg, st.segDist);
      if (seg.cut) { st.cutDone += step; onCut(seg, prev, cur); }
      if (st.segDist >= seg.len - 1e-7) { st.segIndex++; st.segDist = 0; }
    }
    const seg = path.segments[st.segIndex];
    if (!seg) {                                          // программа завершена: инструмент в конечной точке
      const pts = path.segments[path.segments.length - 1].pts;
      st.cutting = false; st.progress = 1;
      finishMachine(m);
      return pts[pts.length - 1];
    }
    st.cutting = seg.cut;
    st.progress = clamp(st.cutDone / path.totalCut, 0, 1);
    return pathPoint(seg, st.segDist);
  }

  function onCO2Cut(seg, a, b) {                           // линия реза на фанере
    const wp = co2.workpiece;
    wp.ctx.strokeStyle = '#1c0f06'; wp.ctx.lineWidth = 3.2; wp.ctx.lineCap = 'round';
    wp.ctx.beginPath(); wp.ctx.moveTo(wp.px(a[0]), wp.pz(a[1])); wp.ctx.lineTo(wp.px(b[0]), wp.pz(b[1])); wp.ctx.stroke();
    wp.tex.needsUpdate = true;
  }
  function onFiberCut(seg, a, b) {                         // маркировка на алюминии
    const pl = fiber.plate;
    pl.ctx.fillStyle = '#15171a'; pl.ctx.strokeStyle = '#15171a';
    if (seg.qr) {
      const [i, j] = seg.qr;
      pl.ctx.fillRect(pl.px(QR_X0 + i * QR_STEP), pl.pz(QR_Z0 + j * QR_STEP), QR_SIZE * pl.ppm, QR_SIZE * pl.ppm);
    } else {
      pl.ctx.lineWidth = 0.0016 * pl.ppm; pl.ctx.lineCap = 'round';
      pl.ctx.beginPath(); pl.ctx.moveTo(pl.px(a[0]), pl.pz(a[1])); pl.ctx.lineTo(pl.px(b[0]), pl.pz(b[1])); pl.ctx.stroke();
    }
    pl.tex.needsUpdate = true;
  }

  function finishMachine(m) {
    const s = state[m];
    s.running = false; s.cutting = false; s.completed = true; s.progress = 1;
    if (m === 'fiber') fiber.lampLaser.userData.set(false);
    Sfx.play('success');
    ui.hudDirty = true;
    if ((SCENARIOS[state.scenario] && SCENARIOS[state.scenario].template || state.scenario) === m) setTimeout(showFinal, 1300);
    else toast('ok', 'Цикл завершён', 'Оборудование отработало программу.');
  }

  // --------------------------------------------------------------------------
  //  2.25. Обновление оборудования (каждый кадр)
  // --------------------------------------------------------------------------
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

  function updateVent(dt) {
    vent.speed = damp(vent.speed, state.ventOn ? 15 : 0, 1.4, dt);
    vent.rotor.rotation.z += vent.speed * dt;
    const target = state.ventOn ? 1250 : 0;
    if (Math.abs(vent.flow - target) > 0.5) {
      vent.flow = damp(vent.flow, target, 1.6, dt);
      if (Math.abs(vent.flow - target) <= 0.5) vent.flow = target;
      vent.screenTimer = (vent.screenTimer || 0) - dt;
      if (vent.screenTimer <= 0) { drawVentScreen(); vent.screenTimer = 0.12; }
    }
  }

  function updateChiller(dt) {
    const target = state.chillerOn ? 18 : 26, rate = state.chillerOn ? 1.7 : 0.35;
    if (state.coolantTemp > target) state.coolantTemp = Math.max(target, state.coolantTemp - rate * dt);
    else state.coolantTemp = Math.min(target, state.coolantTemp + rate * dt);
    chiller.spin = damp(chiller.spin, state.chillerOn ? 20 : 0, 1.5, dt);
    chiller.fan.rotation.y += chiller.spin * dt;
    chiller.screenTimer -= dt;
    if (chiller.screenTimer <= 0) { drawChillerScreen(); chiller.screenTimer = 0.15; }
  }

  function updateCO2(dt) {
    const s = state.co2, gx0 = co2.group.position.x, gz0 = co2.group.position.z;
    // крышка и фокусировка — плавные анимации
    co2.lidAngle = damp(co2.lidAngle, s.lidOpen ? CO2.LID_OPEN : 0, 5, dt);
    co2.lidPivot.rotation.x = -co2.lidAngle;
    co2.focusK = damp(co2.focusK, s.focused ? 1 : 0, 6, dt);
    co2.head.position.y = -CO2.FOCUS_DROP * co2.focusK;
    // движение портала по программе реза
    if (s.running && !state.overheat && runningChecks('co2')) {
      const p = advancePath('co2', dt, co2.runPath, CO2.CUT_SPEED, CO2.TRAVEL_SPEED, onCO2Cut);
      if (p) { co2.gx = p[0]; co2.gz = p[1]; }
    }
    co2.gantry.position.x = co2.gx;
    co2.gantry.position.z = CO2.BED_Z + co2.gz - CO2.HEAD_Z;
    const x = co2.gx, z = CO2.BED_Z + co2.gz;
    const tipY = 1.1 + co2.head.position.y - CO2.NOZZLE;
    // красный целеуказатель
    const pointer = s.focused && !s.running && !s.completed && state.phase !== 'failed';
    co2.pointerBeam.visible = pointer;
    co2.pointerDot.visible = pointer && s.workpiece;
    if (pointer) {
      co2.pointerDot.position.set(x, CO2.SHEET_Y + 0.0006, z);
      setBeam(co2.pointerBeam, _a.set(x, tipY, z), _b.set(x, CO2.SHEET_Y, z));
    }
    // свечение, искры и дым в точке реза
    if (s.running && s.cutting) {
      const wx = gx0 + x, wy = CO2.SHEET_Y + 0.004, wz = gz0 + z;
      co2.glow.visible = true; co2.glow.position.set(x, CO2.SHEET_Y + 0.008, z);
      co2.glow.scale.setScalar(0.16 + Math.random() * 0.09);
      co2.light.position.set(x, CO2.SHEET_Y + 0.06, z); co2.light.intensity = 1.6 + Math.random() * 1.8;
      setBeam(co2.beam, _a.set(x, tipY, z), _b.set(x, CO2.SHEET_Y, z));
      for (let i = 0; i < 3; i++) emitSpark(wx, wy, wz, 1);
      if (Math.random() < dt * 40) emitSmoke(wx, wy + 0.01, wz, 1);
    } else { co2.glow.visible = false; co2.beam.visible = false; co2.light.intensity = 0; }

    // лазерная трубка: свечение при работе, перегрев без чиллера
    if (state.overheat) {
      if (state.phase === 'overheat') {
        if (state.chillerOn) {                             // охлаждение восстановлено — трубка остывает
          state.tubeTemp -= 14 * dt;
          if (state.tubeTemp <= 60) {
            state.overheat = false; state.phase = 'play';
            stopMachine('co2');
            toast('ok', 'Охлаждение восстановлено', 'Трубка остывает. Станок остановлен — повторите запуск.', 6000);
          }
        } else {
          state.tubeTemp += 21 * dt;
          co2.beepT = (co2.beepT || 0) - dt;
          if (co2.beepT <= 0) { Sfx.play('beep'); co2.beepT = 0.32; }
          if (Math.random() < dt * 16) emitSmoke(gx0 + rnd(0.5), 1.1, gz0 - 0.39, 1);
          if (state.tubeTemp >= 96) {
            emergency('Лазерная трубка перегрелась и вышла из строя из-за отсутствия охлаждения!',
              ['Чиллер охлаждения был выключен.', 'Перед запуском CO₂-лазера включите чиллер и дождитесь рабочей температуры.']);
          }
        }
      }
    } else {
      state.tubeTemp = damp(state.tubeTemp, s.running ? state.coolantTemp + 7 : 24, s.running ? 0.8 : 0.5, dt);
    }
    const core = co2.tubeCore.material;
    core.emissive.setHex(state.overheat ? 0xff4a2a : 0x9db8ff);
    core.emissiveIntensity = damp(core.emissiveIntensity, state.overheat ? 3.4 : s.running ? 1.7 : 0, 4, dt);

    // индикатор: зелёный — готов, мигает при работе, красный — авария
    co2.lampBlink += dt;
    if (s.running && !state.overheat) co2.lamp.userData.set(Math.floor(co2.lampBlink * 3) % 2 === 0);
    else co2.lamp.userData.set(!state.overheat && state.phase !== 'failed');
    co2.lcdMsgT = Math.max(0, co2.lcdMsgT - dt);
    co2.lcdTimer -= dt;
    if (co2.lcdTimer <= 0) { drawCO2Lcd(); co2.lcdTimer = 0.2; }
  }

  function updateFiber(dt) {
    const s = state.fiber, gx0 = fiber.group.position.x, gz0 = fiber.group.position.z;
    fiber.focusK = damp(fiber.focusK, s.focused ? 1 : 0, 6, dt);
    fiber.slide.position.y = lerp(FIBER.SLIDE_PARK, FIBER.SLIDE_FOCUS, fiber.focusK);
    if (s.power && fiber.boot < 1) { fiber.boot = Math.min(1, fiber.boot + dt / 1.6); fiber.monTimer = 0; }
    if (s.running && runningChecks('fiber')) {
      const p = advancePath('fiber', dt, fiber.runPath, FIBER.CUT_SPEED, FIBER.TRAVEL_SPEED, onFiberCut);
      if (p) { fiber.cx = p[0]; fiber.cz = p[1]; }
    }
    const x = FIBER.FX + fiber.cx, z = FIBER.FZ + fiber.cz, lensY = fiber.slide.position.y - FIBER.LENS;
    fiber.frame.visible = s.focused && !s.running && !s.completed && s.power;   // красный целеуказатель
    fiber.cable.update(_a.set(FIBER.FX, fiber.slide.position.y + 0.06, FIBER.FZ), _b.set(FIBER.FX, 1.74, 0.02), _c.set(-0.4, 1.55, -0.32), _d.set(-1.25, 1.12, -0.1));
    if (s.running && s.cutting) {
      const wx = gx0 + x, wy = FIBER.PLATE_Y + 0.002, wz = gz0 + z;
      fiber.glow.visible = true; fiber.glow.position.set(x, FIBER.PLATE_Y + 0.004, z);
      fiber.glow.scale.setScalar(0.035 + Math.random() * 0.025);
      fiber.light.position.set(x, FIBER.PLATE_Y + 0.05, z); fiber.light.intensity = 0.5 + Math.random() * 0.7;
      setBeam(fiber.beam, _a.set(FIBER.FX, lensY, FIBER.FZ), _b.set(x, FIBER.PLATE_Y, z));
      if (Math.random() < dt * 60) emitSpark(wx, wy, wz, 0.45);
      if (Math.random() < dt * 10) emitSmoke(wx, wy + 0.01, wz, 0);
    } else { fiber.glow.visible = false; fiber.beam.visible = false; fiber.light.intensity = 0; }
    fiber.monTimer -= dt;
    if (fiber.monTimer <= 0) { drawFiberMonitor(); fiber.monTimer = s.running ? 0.1 : 0.4; }
  }

  // Гравировка: построчное сканирование (змейка) с проявлением изображения на заготовке
  function advanceRaster(dt) {
    const s = state.diode, N = DIODE.LINES, hw = DIODE.AREA_W / 2;
    if (diode.line >= N) { finishMachine('diode'); return; }
    const dir = diode.line % 2 ? -1 : 1;
    diode.lineX += dir * DIODE.SPEED * dt;
    const done = dir > 0 ? diode.lineX >= hw : diode.lineX <= -hw;
    if (done) diode.lineX = dir * hw;
    const cv = diode.sheet.ctx.canvas, sh = cv.height / N, sy = diode.line * sh;
    const f = clamp((diode.lineX + hw) / DIODE.AREA_W, 0, 1);
    const sx = dir > 0 ? 0 : f * cv.width, sw = dir > 0 ? f * cv.width : cv.width - f * cv.width;
    if (sw > 0.5) { diode.sheet.ctx.drawImage(diode.target, sx, sy, sw, sh, sx, sy, sw, sh); diode.sheet.tex.needsUpdate = true; }
    diode.hx = diode.lineX; diode.hz = -DIODE.AREA_D / 2 + (diode.line + 0.5) * (DIODE.AREA_D / N);
    s.cutting = true; s.progress = (diode.line + f) / N;
    if (done) { diode.line++; if (diode.line >= N) finishMachine('diode'); }   // следующая строка идёт в обратную сторону с того же края
  }

  function updateDiode(dt) {
    const s = state.diode, gx0 = diode.group.position.x + diode.eng.position.x, gz0 = diode.group.position.z, Y0 = 0.74;
    diode.focusK = damp(diode.focusK, s.focused ? 1 : 0, 6, dt);
    diode.head.position.y = -DIODE.FOCUS_DROP * diode.focusK;
    if (s.running && runningChecks('diode')) advanceRaster(dt);
    diode.gantry.position.z = diode.hz - DIODE.NOZ_Z;
    diode.head.position.x = diode.hx;
    const hy = DIODE.GANTRY_Y + diode.head.position.y, tipY = hy - DIODE.TIP;
    diode.tube.update(_a.set(-0.43, Y0 + 0.23, -0.03), _b.set(-0.3, Y0 + 0.46, -0.16), _c.set(0.0, Y0 + 0.5, -0.22), _d.set(diode.eng.position.x + diode.hx + 0.03, Y0 + hy - 0.07, diode.hz));
    diode.airSpin = damp(diode.airSpin, s.air ? 26 : 0, 2, dt);
    diode.fan.rotation.z += diode.airSpin * dt;
    const x = diode.eng.position.x + diode.hx, z = diode.hz;
    diode.dot.visible = s.focused && !s.running && !s.completed && s.workpiece && s.power;   // синяя точка целеуказателя
    if (diode.dot.visible) diode.dot.position.set(x, DIODE.SHEET_Y + 0.0006, z);
    if (s.running && s.cutting) {
      const wx = gx0 + diode.hx, wy = DIODE.SHEET_Y + 0.002, wz = gz0 + diode.hz;
      diode.glow.visible = true; diode.glow.position.set(x, DIODE.SHEET_Y + 0.006, z);
      diode.glow.scale.setScalar(0.07 + Math.random() * 0.04);
      diode.light.position.set(x, DIODE.SHEET_Y + 0.05, z); diode.light.intensity = 0.8 + Math.random() * 0.8;
      setBeam(diode.beam, _a.set(x, Y0 + tipY, z), _b.set(x, DIODE.SHEET_Y, z));
      if (Math.random() < dt * 25) emitSpark(wx, wy, wz, 0.35);
      if (Math.random() < dt * 22) emitSmoke(wx, wy + 0.01, wz, 2);
    } else { diode.glow.visible = false; diode.beam.visible = false; diode.light.intensity = 0; }
    diode.lcdTimer -= dt;
    if (diode.lcdTimer <= 0) { drawDiodeLcd(); diode.lcdTimer = 0.2; }
  }

  function updateDoor(dt) {
    door.t = damp(door.t, door.open ? 1 : 0, 4, dt);
    door.panel.position.x = door.t * 1.04;
    door.collider.off = door.t > 0.6;
  }

  // задымление помещения: без вытяжки дым накапливается, с вытяжкой — быстро уходит
  function updateSmoke(dt) {
    const working = state.co2.running || state.fiber.running || state.diode.running;
    if (working && !state.ventOn) state.smoke = Math.min(1, state.smoke + dt / 7);
    else if (state.ventOn) state.smoke = Math.max(0, state.smoke - dt / 6);
    else state.smoke = Math.max(0, state.smoke - dt / 25);
    scene.fog.density = FOG_BASE + FOG_SMOKE * state.smoke;
    const shown = Math.round(state.smoke * 500) / 500;
    if (shown !== ui.smokeShown) { ui.smokeShown = shown; $('smoke').style.opacity = String(shown * 0.62); }
  }

  // --------------------------------------------------------------------------
  //  2.26. Сценарии тренировки (чек-лист инженера)
  // --------------------------------------------------------------------------
  const SCENARIOS = {
    co2: {
      id: 'co2', title: 'Сценарий 1: Резка фанеры на CO2-станке', tag: '10600 нм', tagColor: '#dff1ff',
      desc: 'Очки 10600 нм, вытяжка, чиллер, фанера и фокусировка — затем запуск резки.',
      steps: [
        { text: 'Надеть защитные очки 10600 нм', note: 'маркировка должна покрывать 10600 нм и режим работы',
          done: (s) => s.glasses === '10600', target: () => ppe.items['10600'].model, where: 'Стенд СИЗ' },
        { text: 'Включить вытяжную вентиляцию',
          done: (s) => s.ventOn, target: () => vent.startBtn, where: 'Пульт вытяжки' },
        { text: 'Включить чиллер охлаждения', note: 'дождаться температуры ≤ 22 °C',
          done: (s) => s.chillerOn && s.coolantTemp <= 22, target: () => chiller.btn, where: 'Чиллер' },
        { text: 'Подготовить станок к резке',
          done: (s) => s.co2.workpiece && s.co2.focused && !s.co2.lidOpen,
          sub: [
            { text: 'Открыть крышку', done: (s) => s.co2.lidOpen || s.co2.workpiece, target: () => co2.lidPivot, where: 'Крышка CO₂-станка' },
            { text: 'Уложить заготовку — фанеру', done: (s) => s.co2.workpiece,
              target: (s) => (s.carried === 'plywood' ? co2.bed : stacks.plywood.pile),
              where: (s) => (s.carried === 'plywood' ? 'Рабочий стол CO₂-станка' : 'Стопка фанеры') },
            { text: 'Сфокусировать луч', done: (s) => s.co2.focused, target: () => co2.focusBtn, where: 'Кнопка «Фокус»' },
            { text: 'Закрыть крышку', done: (s) => s.co2.workpiece && s.co2.focused && !s.co2.lidOpen, target: () => co2.lidPivot, where: 'Крышка CO₂-станка' },
            { text: 'Подтвердить межблокировку кнопкой разрешения резки', note: 'Модель требует СИЗ, работающую вытяжку и охлаждение; реальная схема зависит от станка.', done: s => s.co2.cutPermit, target: () => co2.permitBtn, where: 'Кнопка «Разрешение резки»' },
          ] },

        { text: 'Нажать «Запуск резки»', done: (s) => s.co2.completed, target: () => co2.startBtn, where: 'Кнопка «Старт»' },
      ],
    },
    fiber: {
      id: 'fiber', title: 'Сценарий 2: Маркировка металла на Wattsan 1064 нм', tag: '1064 нм', tagColor: '#3ddc84',
      desc: 'Очки 1064 нм, вытяжка, питание стойки, пластина и фокусировка — затем маркировка.',
      steps: [
        { text: 'Надеть защитные очки 1064 нм', note: 'проверьте маркировку и режим работы лазера',
          done: (s) => s.glasses === '1064', target: () => ppe.items['1064'].model, where: 'Стенд СИЗ' },
        { text: 'Включить вытяжную вентиляцию',
          done: (s) => s.ventOn, target: () => vent.startBtn, where: 'Пульт вытяжки' },
        { text: 'Включить питание стойки', note: 'ключ на стойке управления, дождаться загрузки ПО',
          done: (s) => s.fiber.power && fiber.boot >= 1, target: () => fiber.keyBtn, where: 'Ключ питания стойки' },
        { text: 'Уложить алюминиевую пластину',
          done: (s) => s.fiber.workpiece,
          target: (s) => (s.carried === 'metal' ? fiber.field : stacks.metal.pile),
          where: (s) => (s.carried === 'metal' ? 'Стол маркировки' : 'Стопка пластин') },
        { text: 'Сфокусировать луч', note: 'опустить голову до красного целеуказателя',
          done: (s) => s.fiber.focused, target: () => fiber.focusBtn, where: 'Кнопка «Фокус»' },
        { text: 'Нажать «Старт» — запуск маркировки', done: (s) => s.fiber.completed, target: () => fiber.startBtn, where: 'Кнопка «Старт» на стойке' },
      ],
    },
    diode: {
      id: 'diode', title: 'Сценарий 3: Гравировка акрила на TwoTrees TTS-PRO TF', tag: '450 нм', tagColor: '#ff9a2e',
      desc: 'Бонусный сценарий: очки 450 нм, вытяжка, обдув, заготовка и фокусировка — затем гравировка.',
      steps: [
        { text: 'Надеть защитные очки 450 нм', note: 'проверьте маркировку и режим работы лазера',
          done: (s) => s.glasses === '450', target: () => ppe.items['450'].model, where: 'Стенд СИЗ' },
        { text: 'Включить вытяжную вентиляцию',
          done: (s) => s.ventOn, target: () => vent.startBtn, where: 'Пульт вытяжки' },
        { text: 'Включить модуль обдува',
          done: (s) => s.diode.air, target: () => diode.airBtn, where: 'Модуль обдува' },
        { text: 'Включить питание гравёра',
          done: (s) => s.diode.power, target: () => diode.powerBtn, where: 'Кнопка питания' },
        { text: 'Уложить акриловую заготовку',
          done: (s) => s.diode.workpiece,
          target: (s) => (s.carried === 'acrylic' ? diode.field : stacks.acrylic.pile),
          where: (s) => (s.carried === 'acrylic' ? 'Стол гравёра' : 'Стопка акрила') },
        { text: 'Сфокусировать луч',
          done: (s) => s.diode.focused, target: () => diode.focusBtn, where: 'Кнопка «Фокус»' },
        { text: 'Нажать «Старт» — запуск гравировки', done: (s) => s.diode.completed, target: () => diode.startBtn, where: 'Кнопка «Старт»' },
      ],
    },
  };

  const auxiliary = { large: {}, welding: {}, window: {}, incidents: {}, visitor: null };
  // Расширяем три физических шаблона десятью отдельными учебными сценариями.
  for (const def of NDTP.labScenarioDefinitions || []) {
    const base = SCENARIOS[def.template];
    if (!base) continue;
    SCENARIOS[def.id] = Object.assign({}, base, def, { id: def.id, steps: base.steps, template: def.template });
  }
  // Комплексная практическая часть экзамена: подготовить и безопасно запустить
  // все установки в заданное время, включая крупный станок и сварочный пост.
  const allSteps = [
    ...SCENARIOS['co2-cut'].steps,
    ...SCENARIOS['fiber-mark'].steps,
    ...SCENARIOS['diode-engrave'].steps,
    { text: 'Проверить заземление крупного металлорежущего станка', done: s => s.large.grounded, target: () => auxiliary.large.groundBtn, where: 'Точка контроля защитного заземления' },
    { text: 'Включить компрессор и дождаться рабочего давления', done: s => s.large.compressor, target: () => auxiliary.large.compressorBtn, where: 'Компрессор станка' },
    { text: 'Снять блокировку предохранителя перед резкой', done: s => s.large.armed, target: () => auxiliary.large.guardBtn, where: 'Предохранитель разрешения резки' },
    { text: 'Запустить контрольный цикл станка по металлу', done: s => s.large.completed, target: () => auxiliary.large.startBtn, where: 'Пульт крупного станка' },
    { text: 'Проверить заземление сварочного поста', done: s => s.welding.grounded, target: () => auxiliary.welding.groundBtn, where: 'Точка контроля заземления сварочного поста' },
    { text: 'Развернуть защитную штору сварочного поста', done: s => s.welding.screen, target: () => auxiliary.welding.screenBtn, where: 'Защитные шторы сварочного поста' },
    { text: 'Включить местную вытяжку сварочного поста', done: s => s.welding.exhaust, target: () => auxiliary.welding.exhaustBtn, where: 'Пульт местной вытяжки' },
    { text: 'Выполнить контрольный цикл сварочного поста', done: s => s.welding.completed, target: () => auxiliary.welding.startBtn, where: 'Пульт сварочного поста' },
  ];
  SCENARIOS['all-machines-exam'] = { id: 'all-machines-exam', title: 'Практический экзамен · все установки', tag: '10–20 минут', tagColor: '#e1bd72', desc: 'Проверьте заземление, инженерные системы, защитные устройства и запустите все учебные установки без подсказок.', brief: 'Комплексный запуск CO₂, волоконного и диодного станков, станка по металлу и сварочного поста.', template: 'all', steps: allSteps };
  // Внутренние шаблоны не показываем как отдельные сценарии.
  for (const id of ['co2', 'fiber', 'diode']) delete SCENARIOS[id];

  // Текущий шаг (или подшаг) чек-листа
  function currentNode() {
    for (const st of SCENARIOS[state.scenario].steps) {
      if (st.done(state)) continue;
      if (st.sub) for (const sb of st.sub) if (!sb.done(state)) return sb;
      return st;
    }
    return null;
  }
  function objectiveInfo() {
    const node = currentNode();
    if (!node) return null;
    return {
      target: typeof node.target === 'function' ? node.target(state) : node.target,
      where: typeof node.where === 'function' ? node.where(state) : node.where,
    };
  }

  // Маркер цели: стрелка над объектом следующего шага (виден сквозь препятствия)
  let marker = null;
  const markerPos = new THREE.Vector3();
  function buildMarker() {
    const c = makeCanvas(128, 128), ctx = c.getContext('2d');
    ctx.translate(64, 64);
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 60);
    g.addColorStop(0, 'rgba(79,216,255,.6)'); g.addColorStop(1, 'rgba(79,216,255,0)');
    ctx.fillStyle = g; ctx.fillRect(-64, -64, 128, 128);
    ctx.fillStyle = '#4fd8ff'; ctx.strokeStyle = '#04121a'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-30, -26); ctx.lineTo(30, -26); ctx.lineTo(0, 30); ctx.closePath(); ctx.fill(); ctx.stroke();
    marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: texFrom(c), transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false }));
    marker.scale.set(0.05, 0.05, 1); marker.renderOrder = 999; marker.visible = false;
    scene.add(marker);
  }
  function updateMarker() {
    const info = objectiveInfo();
    if (!info || state.phase !== 'play') { marker.visible = false; ui.markerTarget = null; return; }
    if (info.target !== ui.markerTarget) {
      ui.markerTarget = info.target;
      const bb = new THREE.Box3().setFromObject(info.target);
      bb.getCenter(markerPos); markerPos.y = bb.max.y + 0.2;
    }
    marker.visible = true;
    marker.position.set(markerPos.x, markerPos.y + Math.sin(state.time * 3) * 0.03, markerPos.z);
  }

  // --------------------------------------------------------------------------
  //  2.27. HUD, модальные окна, управление
  // --------------------------------------------------------------------------
  function buildStepsDom() {
    const ol = $('steps'); ol.innerHTML = '';
    for (const st of SCENARIOS[state.scenario].steps) {
      const li = document.createElement('li');
      const ico = document.createElement('i'); ico.className = 'ico';
      const txt = document.createElement('span'); txt.className = 'txt'; txt.textContent = st.text;
      if (st.note) { const note = document.createElement('span'); note.className = 'note'; note.textContent = st.note; txt.appendChild(note); }
      li.append(ico, txt);
      if (st.sub) {
        const ul = document.createElement('ul');
        for (const sb of st.sub) {
          const sli = document.createElement('li');
          const sico = document.createElement('i'); sico.className = 'ico';
          const stxt = document.createElement('span'); stxt.className = 'txt'; stxt.textContent = sb.text;
          sli.append(sico, stxt); ul.appendChild(sli);
        }
        li.appendChild(ul);
      }
      ol.appendChild(li);
    }
    $('scenarioName').textContent = SCENARIOS[state.scenario].title;
    $('scenarioMode').textContent = (NDTP.labModes.find(m => m.id === state.mode) || {}).label || 'Обучение';
    const scInfo = SCENARIOS[state.scenario];
    $('labTask').innerHTML = `<div class="lab-task-card"><span class="badge">${scInfo.tag || 'Практическая задача'}</span><h3>${scInfo.title}</h3><p>${scInfo.desc || scInfo.brief || ''}</p><p><b>Цель:</b> ${state.scenario === 'all-machines-exam' ? 'завершить комплексную проверку всех учебных установок до истечения времени.' : 'безопасно выполнить полный цикл подготовки и запуска, соблюдая порядок действий и СИЗ.'}</p><p><b>Режим:</b> ${(NDTP.labModes.find(m => m.id === state.mode) || {}).description || ''}</p><p class="note">Все опасные ситуации моделируются виртуально и не заменяют работу по утверждённой инструкции.</p></div>`;
    const hintButton = $('btnHint'); if (hintButton) hintButton.hidden = state.mode === 'exam';
    ui.stepsSig = '';
    ui.hudDirty = true;
  }

  function setChip(id, cls, text) {
    const el = $(id), b = el.querySelector('b');
    if (el.className !== 'chip ' + cls) el.className = 'chip ' + cls;
    if (b.textContent !== text) b.textContent = text;
  }

  function refreshHud() {
    const sc = SCENARIOS[state.scenario], ol = $('steps');
    if (ol.children.length !== sc.steps.length) buildStepsDom();   // страховка: DOM чек-листа должен соответствовать сценарию
    let firstOpen = true, subOpen = true;
    sc.steps.forEach((st, i) => {
      const done = st.done(state);
      const cls = done ? 'done' : firstOpen ? 'cur' : 'todo';
      if (!done) firstOpen = false;
      const li = ol.children[i];
      if (li.className !== cls) li.className = cls;          // значки шагов рисуются средствами CSS
      if (st.sub) {
        subOpen = !done;
        st.sub.forEach((sb, j) => {
          const sd = sb.done(state);
          const c2 = sd ? 'done' : subOpen ? 'cur' : 'todo';
          if (!sd) subOpen = false;
          const sli = li.querySelector('ul').children[j];
          if (sli.className !== c2) sli.className = c2;
        });
      }
    });
    // показываем только текущий шаг — один понятный шаг за раз
    let curIdx = -1;
    for (let i = 0; i < ol.children.length; i++) { if (ol.children[i].className !== 'done') { curIdx = i; break; } }
    for (let i = 0; i < ol.children.length; i++) ol.children[i].hidden = i !== curIdx;
    const head = $('stepsHead');
    if (head) {
      if (!ol.children.length) head.innerHTML = '';
      else if (curIdx >= 0) head.innerHTML = '<b>Шаг ' + (curIdx + 1) + ' / ' + ol.children.length + '</b><span>выполнено ' + curIdx + '</span>';
      else head.innerHTML = '<b>Готово!</b><span>все шаги выполнены</span>';
    }
    // следующее действие и расстояние до цели
    const info = objectiveInfo();
    if (info) {
      const p = new THREE.Vector3(); new THREE.Box3().setFromObject(info.target).getCenter(p);
      $('objText').textContent = 'Следующее действие: ' + info.where;
      $('objDist').textContent = Math.hypot(p.x - player.x, p.z - player.z).toFixed(1) + ' м';
    } else { $('objText').textContent = 'Все шаги чек-листа выполнены'; $('objDist').textContent = ''; }
    // шкала безопасности
    $('safetyVal').textContent = state.safety + '%';
    const bar = $('safetyBar');
    bar.style.width = state.safety + '%';
    bar.style.background = state.safety >= 80 ? 'linear-gradient(90deg,#2bd17c,#58f0a6)' : state.safety >= 50 ? 'linear-gradient(90deg,#e0a52b,#ffd35a)' : 'linear-gradient(90deg,#d63a2f,#ff6f61)';
    $('violCount').textContent = 'Нарушений: ' + state.violations.length;
    $('timer').textContent = state.scenario === 'all-machines-exam' ? 'Осталось ' + fmtTime(Math.max(0, (({easy:1200,intermediate:900,hard:600})[state.difficulty]||900) - state.time)) : fmtTime(state.time);
    // состояние систем
    const working = state.co2.running || state.fiber.running || state.diode.running;
    setChip('chipVent', state.ventOn ? 'on' : '', state.ventOn ? 'ВКЛ' : 'ВЫКЛ');
    setChip('chipChiller', state.chillerOn ? (state.coolantTemp <= 22 ? 'on' : 'warn') : '', (state.chillerOn ? 'ВКЛ' : 'ВЫКЛ') + ' · ' + state.coolantTemp.toFixed(1) + ' °C');
    setChip('chipSmoke', state.smoke > 0.02 ? 'warn' : 'on', Math.round(state.smoke * 100) + '%');
    setChip('chipLaser', working ? 'warn' : '', working ? 'РАБОТА' : 'ВЫКЛ');
    refreshModeChip();
  }

  // Универсальное модальное окно
  function showModal(o) {
    ui.modalOpen = true; ui.modalEscape = o.onEscape || null; ui.dragLook = false;
    $('modalBox').className = 'card small ' + (o.kind || 'info');
    $('modalKicker').textContent = o.kicker || '';
    $('modalTitle').textContent = o.title || '';
    $('modalText').textContent = o.text || '';
    $('modalList').innerHTML = '';
    for (const item of o.list || []) {
      const li = document.createElement('li');
      if (typeof item === 'string') li.textContent = item; else li.append(...item);   // элемент списка может содержать значки
      $('modalList').appendChild(li);
    }
    $('modalCards').innerHTML = '';
    $('modalStats').textContent = o.stats || '';
    $('modalButtons').innerHTML = '';
    for (const b of o.buttons || []) {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn ' + (b.cls || '');
      btn.textContent = b.label; btn.addEventListener('click', b.onClick);
      $('modalButtons').appendChild(btn);
    }
    $('modal').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function closeModal() { ui.modalOpen = false; ui.modalEscape = null; $('modal').classList.add('hidden'); }
  const closeAndResume = () => { closeModal(); tryResume(); };

  function buildScenarioCards(container, onPick) {
    container.innerHTML = '';
    const scenarioIds = NDTP.labScenarioDefinitions ? NDTP.labScenarioDefinitions.map(x => x.id) : Object.keys(SCENARIOS);
    if ((container.id === 'startCards' || container.id === 'modalCards') && SCENARIOS['all-machines-exam']) scenarioIds.push('all-machines-exam');
    for (const id of scenarioIds) {
      const sc = SCENARIOS[id];
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sc-card' + (id === state.scenario ? ' sel' : '');
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = sc.tag; tag.style.background = sc.tagColor;
      // контраст подписи: на светлый фон — тёмный (графитовый) текст, на тёмный — светлый
      if (sc.tagColor) {
        const hex = sc.tagColor.replace('#', '');
        if (hex.length === 6) {
          const lum = (0.2126 * parseInt(hex.slice(0, 2), 16) + 0.7152 * parseInt(hex.slice(2, 4), 16) + 0.0722 * parseInt(hex.slice(4, 6), 16)) / 255;
          tag.style.color = lum > 0.55 ? '#131a15' : '#f4f8f4';
        }
      }
      const h = document.createElement('h3'); h.textContent = sc.title;
      const p = document.createElement('p'); p.textContent = sc.desc;
      b.append(tag, h, p);
      b.addEventListener('click', () => onPick(id));
      container.appendChild(b);
    }
  }
  function openScenarioModal() {
    showModal({
      kind: 'info', kicker: 'РЕЖИМ ТРЕНИРОВКИ', title: 'Выберите сценарий',
      text: 'При смене сценария лаборатория возвращается в исходное состояние.',
      buttons: [{ label: 'Отмена', onClick: closeAndResume }],
      onEscape: closeAndResume,
    });
    buildScenarioCards($('modalCards'), (id) => { closeModal(); setScenario(id); restart(); });
  }
  function showRulesModal() {
    showModal({
      kind: 'info', kicker: 'ЖУРНАЛ ИНСТРУКТАЖА', title: 'Правила работы в лаборатории',
      list: [
        'Наденьте очки с маркировкой для рабочей длины волны и режима лазера; убедитесь в достаточной степени защиты и целостности светофильтра.',
        'Перед запуском включите вытяжную вентиляцию и чиллер охлаждения.',
        'Уложите заготовку, сфокусируйте луч и закройте крышку станка.',
        'Не снимайте очки и не открывайте крышку во время работы лазера.',
        'При перегреве, дыме или сбое нажмите аварийный стоп.',
      ],
      buttons: [{ label: 'Закрыть', cls: 'primary', onClick: closeAndResume }],
      onEscape: closeAndResume,
    });
  }
  function showHelpModal() {
    const tri = document.createElement('i'); tri.className = 'tri';
    showModal({
      kind: 'info', kicker: 'УПРАВЛЕНИЕ', title: 'Как работать с тренажёром',
      list: [
        'W, A, S, D — ходьба; Пробел — бег; стрелки — поворот камеры с клавиатуры.',
        'Курсор свободен: наведите его на объект и кликните ЛКМ (или нажмите E). Перетаскивание мышью по пустому месту (или с зажатой ПКМ) тоже поворачивает камеру.',
        'Нажмите Shift — включается обзор мышью, как в шутере: камера следует за мышью, целью становится прицел в центре экрана. Ещё раз Shift (или Esc) — и курсор снова свободен.',
        'Esc — пауза, T — выбор сценария, H — справка, M — звук.',
        ['Маркер ', tri, ' над объектом и строка «Следующее действие» подсказывают, куда идти.'],
        'Шкала безопасности снижается при каждом нарушении ТБ; авария завершает сценарий.',
      ],
      buttons: [{ label: 'Понятно', cls: 'primary', onClick: closeAndResume }],
      onEscape: closeAndResume,
    });
  }

  function savePracticeResult(passed) {
    if (ui.resultSaved) return;
    ui.resultSaved = true;
    const sc = SCENARIOS[state.scenario];
    if (!sc || !NDTP.core || !NDTP.core.Store) return;
    const criticalCount = state.violations.filter(v => v.critical || v.penalty >= 20).length;
    NDTP.core.Store.savePractice({ scenarioId: state.scenario, title: sc.title, mode: state.mode, score: Math.round(state.safety), passed: !!passed, criticalCount, violations: state.violations.map(v => ({ title: v.title, text: v.text, penalty: v.penalty, critical: !!(v.critical || v.penalty >= 20) })) });
  }

  function showFinal() {
    const sc = SCENARIOS[state.scenario];
    const m = sc && sc.template || state.scenario;
    if (state.scenario === 'all-machines-exam') { if (!SCENARIOS[state.scenario].steps.every(st => st.done(state)) || state.phase !== 'play') return; state.large.completed = true; }
    else if (!state[m] || !state[m].completed || state.phase !== 'play') return;
    const critical = state.violations.some(v => v.critical || v.penalty >= 20);
    savePracticeResult(state.safety >= 70 && !critical);
    const stats = 'Время: ' + fmtTime(state.time) + ' · Безопасность: ' + state.safety + '% · Нарушений: ' + state.violations.length;
    const buttons = [
      { label: 'Пройти ещё раз', cls: 'primary', onClick: () => restart() },
      { label: 'Выбрать сценарий', onClick: () => openScenarioModal() },
    ];
    if (state.violations.length === 0) {
      showModal({ kind: 'success', kicker: 'ИНСТРУКТАЖ ЗАВЕРШЁН', title: 'Успешный запуск!', text: 'Вы прошли инструктаж без нарушений', stats, buttons });
    } else {
      showModal({
        kind: 'warn', kicker: 'ЗАПУСК ВЫПОЛНЕН', title: 'Допущены нарушения ТБ',
        text: 'Оборудование запущено, но инструктаж не засчитан. Разберите ошибки и пройдите сценарий заново.',
        list: state.violations.map((v) => v.title + ' (−' + v.penalty + '%)'), stats, buttons,
      });
    }
  }

  // --- сброс мира, смена сценария, пауза ---
  function resetWorld() {
    ui.resultSaved = false; ui.finalShown = false;
    stopAllMachines();
    state.phase = 'play'; state.time = 0; state.safety = 100; state.violations = []; state.incident = null;
    Object.assign(state.large,{grounded:false,compressor:false,armed:false,completed:false}); Object.assign(state.welding,{grounded:false,screen:false,exhaust:false,completed:false});
    state.glasses = null; state.carried = null; state.ventOn = false; state.chillerOn = false;
    state.coolantTemp = 26; state.tubeTemp = 24; state.overheat = false; state.smoke = 0;
    Object.assign(state.co2, { lidOpen: false, workpiece: false, focused: false, cutPermit: false, running: false, cutting: false, completed: false, progress: 0, cutDone: 0, segIndex: 0, segDist: 0, ventFlag: false });
    Object.assign(state.fiber, { power: false, workpiece: false, focused: false, running: false, cutting: false, completed: false, progress: 0, cutDone: 0, segIndex: 0, segDist: 0, ventFlag: false });
    Object.assign(state.diode, { power: false, air: false, workpiece: false, focused: false, running: false, cutting: false, completed: false, progress: 0, ventFlag: false, airFlag: false });
    // 3D-объекты
    co2.lidAngle = 0; co2.focusK = 0; co2.gx = 0; co2.gz = 0; co2.lcdMsgT = 0;
    co2.tubeCore.material.emissiveIntensity = 0; co2.lamp.userData.set(true);
    co2.workpiece.show(false); co2.workpiece.reset();
    fiber.focusK = 0; fiber.boot = 0; fiber.cx = 0; fiber.cz = 0;
    fiber.plate.show(false); fiber.plate.reset();
    fiber.lampPower.userData.set(false); fiber.lampLaser.userData.set(false);
    diode.focusK = 0; diode.hx = 0; diode.hz = 0; diode.line = 0; diode.lineX = 0;
    diode.sheet.show(false); diode.sheet.reset();
    diode.lampPower.userData.set(false); diode.lampAir.userData.set(false);
    for (const k of Object.keys(stacks)) { const st = stacks[k]; st.count = st.sheets.length; st.sheets.forEach((m) => { m.visible = true; }); }
    door.open = false; vent.speed = 0; vent.flow = 0; vent.lamp.userData.set(false);
    chiller.spin = 0; chiller.lamp.userData.set(false);
    clearParticles();
    applyGlasses(); updateCarryModel();
    drawVentScreen(); drawChillerScreen(); drawCO2Lcd(); drawFiberMonitor(); drawDiodeLcd();
    auxiliary.large.screen.draw((ctx,w,h)=>{ctx.fillStyle='#17231b';ctx.fillRect(0,0,w,h);fillText(ctx,'УПРАВЛЕНИЕ СТАНКОМ',w/2,50,{size:25,weight:700,color:'#d8e1d3',align:'center'});fillText(ctx,'СИСТЕМЫ ГОТОВЫ',w/2,128,{size:24,weight:700,color:'#91c39a',align:'center'});fillText(ctx,'Компрессор: ожидание',w/2,184,{size:20,color:'#c9d2c4',align:'center'});});
    $('toasts').innerHTML = '';
    player.x = 0; player.z = 4.4; player.yaw = 0; player.pitch = 0; player.vx = 0; player.vz = 0;
    ui.hudDirty = true; ui.hudTimer = 0;
  }
  function applyScenarioSetup() {
    const cfg = (SCENARIOS[state.scenario] && SCENARIOS[state.scenario].initial) || {};
    if (cfg.lidOpen) { state.co2.lidOpen = true; co2.lidAngle = CO2.LID_OPEN; co2.lidPivot.rotation.x = -CO2.LID_OPEN; }
    if (Number.isFinite(cfg.smoke)) { state.smoke = cfg.smoke; scene.fog.density = FOG_BASE + FOG_SMOKE * state.smoke; $('smoke').style.opacity = String(state.smoke * 0.62); }
    if (Number.isFinite(cfg.coolantTemp)) { state.coolantTemp = cfg.coolantTemp; drawChillerScreen(); }
    if (cfg.glasses) { state.glasses = cfg.glasses; applyGlasses(); }
    if (cfg.fiberPower) { state.fiber.power = true; fiber.boot = 1; fiber.lampPower.userData.set(true); drawFiberMonitor(); }
    if (cfg.diodeAir) { state.diode.air = true; diode.lampAir.userData.set(true); drawDiodeLcd(); }
    if (cfg.diodeFocused) { state.diode.focused = true; diode.focusK = 1; drawDiodeLcd(); }
    ui.hudDirty = true;
  }
  function setScenario(id) { state.scenario = id; resetWorld(); applyScenarioSetup(); buildStepsDom(); }
  function restart() {
    closeModal();
    resetWorld(); applyScenarioSetup(); buildStepsDom();
    toast('info', 'Сценарий начат заново', SCENARIOS[state.scenario].title);
    tryResume();
  }

  const PAUSE_NOTE = 'Курсор свободен. Нажмите «Продолжить», чтобы вернуться в лабораторию.';
  function pause() {
    if (!state.started) return;
    state.paused = true;
    ui.dragLook = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    $('pauseNote').textContent = PAUSE_NOTE;
    $('pauseScreen').classList.remove('hidden');
    Sfx.loop('fan', 0); Sfx.loop('chiller', 0); Sfx.loop('laser', 0);
  }
  function resume() {
    state.paused = false;
    $('pauseScreen').classList.add('hidden');
  }
  function tryResume() { Sfx.unlock(); resume(); }      // возвращаемся в игру со свободным курсором

  // --- два режима управления ---
  //  1) Свободный курсор (по умолчанию): курсор виден, объект выбирается наведением и кликом,
  //     камера поворачивается стрелками или перетаскиванием мыши.
  //  2) Захват курсора (переключатель Shift): одно нажатие — камера управляется движением мыши,
  //     цель становится прицелом в центре экрана; повторное нажатие Shift или Esc — снова свободный курсор.
  function refreshModeChip() {
    if (ui.fpsMode) setChip('chipMode', 'on', 'ОБЗОР МЫШЬЮ');
    else if (ui.shiftHeld && canPlay() && canvas.requestPointerLock) setChip('chipMode', 'warn', 'КЛИКНИТЕ');
    else setChip('chipMode', '', 'КУРСОР');
  }
  function onLockError() {                              // браузер отказал: обычно нет «жеста пользователя» — нужен клик
    ui.fpsMode = false;
    if (ui.shiftHeld && !ui.lockHintShown) {
      ui.lockHintShown = true;
      toast('info', 'Обзор мышью', 'Нажмите Shift — а если браузер попросит, кликните по экрану: захват курсора разрешается только после клика.', 6500);
    }
    refreshModeChip();
  }
  function requestLock() {
    if (!canvas.requestPointerLock) {
      toast('warn', 'Захват курсора недоступен', 'В этом браузере обзор мышью не поддерживается — поворачивайте камеру стрелками.');
      return;
    }
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(onLockError);
    } catch (err) { onLockError(); }
  }
  function enterFpsMode() {                             // Shift нажат
    ui.shiftHeld = true;
    refreshModeChip();
    if (!canPlay() || ui.fpsMode) return;
    requestLock();
  }
  function exitFpsMode() {                              // Shift отпущен
    ui.shiftHeld = false; ui.dragLook = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    refreshModeChip();
  }
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      if (!ui.shiftHeld) { document.exitPointerLock(); return; }   // Shift успели отпустить, пока браузер подтверждал захват
      ui.fpsMode = true; ui.dragLook = false;
      ui.lockTime = performance.now(); ui.skipMove = true;
    } else {
      ui.fpsMode = false; ui.unlockTime = performance.now();
      ui.shiftHeld = false;                       // захват снят (Esc или выход) — режим обзора выключен
    }
    refreshModeChip();
  });
  document.addEventListener('pointerlockerror', onLockError);

  const canPlay = () => state.started && !state.paused && !ui.modalOpen;
  function toggleMute() {
    const muted = Sfx.toggleMute();
    $('btnMute').textContent = muted ? 'Звук: выключен' : 'Звук: включён';
    toast('info', muted ? 'Звук выключен' : 'Звук включён', '');
  }
  function beginTraining() {
    state.started = true; state.paused = false; state.hints = 0;
    $('startScreen').classList.add('hidden');
    $('hud').classList.remove('hidden');
    resetWorld(); applyScenarioSetup(); buildStepsDom();
    $('scenarioMode').textContent = (NDTP.labModes.find(m => m.id === state.mode) || {}).label || 'Обучение';
    $('btnHint').hidden = state.mode === 'exam';
    if (state.mode === 'learning') { const n=currentNode(); if(n) toast('info','Подсказка · '+(NDTP.labModes.find(m=>m.id===state.mode)||{}).label, (typeof n.where==='function'?n.where(state):n.where)+': '+n.text); }
    tryResume();
  }

  // --- ввод: клавиатура и мышь ---
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.key === 'Shift') {                                // Shift — переключатель: одно нажатие включает обзор мышью, второе — возвращает курсор
      if (!e.repeat) { if (ui.shiftHeld) exitFpsMode(); else enterFpsMode(); }
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyE') { if (canPlay()) useHovered(); }
    else if (e.code === 'KeyM') toggleMute();
    else if (e.code === 'KeyT') { if (state.started && !ui.modalOpen) openScenarioModal(); }
    else if (e.code === 'KeyH') { if (state.started && !ui.modalOpen) showHelpModal(); }
    else if (e.code === 'Escape') {
      if (document.pointerLockElement) document.exitPointerLock();      // выход из захвата — обратно в свободный курсор
      else if (ui.modalOpen) { if (ui.modalEscape) ui.modalEscape(); }
      else if (state.started && performance.now() - ui.unlockTime > 400) { if (state.paused) tryResume(); else pause(); }
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });   // отпускание Shift ничего не выключает — режим переключается нажатием
  window.addEventListener('blur', () => {
    for (const k of Object.keys(keys)) keys[k] = false;
    ui.dragLook = false;                              // если кнопку мыши отпустили вне окна — обзор не залипает
    if (ui.shiftHeld) exitFpsMode();
  });
  // Движение мыши: запоминаем положение курсора; при захвате — обзор, при свободном курсоре — обзор перетаскиванием
  function trackMouse(e) {
    const r = canvas.getBoundingClientRect();
    mousePx.x = e.clientX; mousePx.y = e.clientY;
    MOUSE.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ui.mouseInside = e.target === canvas;
  }
  document.addEventListener('mousemove', (e) => {
    trackMouse(e);
    if (!canPlay()) return;
    const locked = document.pointerLockElement === canvas;
    if (!locked && !ui.dragLook) return;
    if (locked) {
      if (performance.now() - ui.lockTime < 150) return;        // рывок мыши сразу после захвата курсора — игнорируем
      if (ui.skipMove) { ui.skipMove = false; return; }         // первое событие движения после захвата часто содержит ложное смещение
    }
    const k = locked ? 0.0016 : 0.0024;   // ×2 к прошлой правке: обзор живой, но без рывков
    player.yaw -= clamp(e.movementX || 0, -260, 260) * k;
    player.pitch = clamp(player.pitch - clamp(e.movementY || 0, -260, 260) * k, -1.45, 1.45);
  });
  // Клик по холсту: при свободном курсоре — действие с объектом под курсором либо начало обзора перетаскиванием
  canvas.addEventListener('mousedown', (e) => {
    if (!canPlay()) return;
    const locked = document.pointerLockElement === canvas;
    if (ui.shiftHeld && !locked) { requestLock(); return; }      // браузер требует клик для захвата курсора
    if (e.button === 0) {
      if (locked) { useHovered(); return; }
      trackMouse(e);
      const def = pickAt(MOUSE);
      if (def) { useDef(def); return; }
      ui.dragLook = true;
    } else if (e.button === 2 && !locked) ui.dragLook = true;    // ПКМ — обзор перетаскиванием
  });
  window.addEventListener('mouseup', () => { ui.dragLook = false; });
  canvas.addEventListener('mouseleave', () => { ui.mouseInside = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('resize', () => {
    const size = labSize(); camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix(); renderer.setSize(size.width, size.height, false); updateParticleScale();
  });

  // Дополнительные учебные посты и человеческие фигуры-«посетители».
  // Все органы управления — только элементы виртуальной модели.
  function buildAuxiliaryStations() {
    const makePanel = (parent, x, y, z, title) => {
      const g = new THREE.Group(); g.position.set(x,y,z); parent.add(g);
      box(g,0.7,0.58,0.08,M.white,0,0,0);
      labelPlate(g,title,0.58,0.075,0,0.38,0.045,{bg:'#41634d'});
      return g;
    };
    const button = (parent, x, y, color, text) => {
      const b=makeButton(parent,0.045,color,x,y,0.055); addButtonLabel(b,text,0,0.07,0.16,0.032); return b;
    };
    // Крупный станок по металлу в углу помещения.
    const lg=new THREE.Group(); lg.position.set(-6.0,0,3.55); scene.add(lg);
    box(lg,1.8,1.05,1.35,M.white,0,0.75,0);
    box(lg,1.92,0.12,1.45,M.darkMetal,0,0.18,0);
    box(lg,1.45,0.55,0.035,M.glass,0,0.82,0.69);
    box(lg,1.1,0.04,0.04,M.green,0,1.12,0.72);
    addCollider(-7.05,2.65,-4.95,4.5);
    labelPlate(lg,'МЕТАЛЛООБРАБАТЫВАЮЩИЙ СТАНОК',1.55,0.11,0,1.35,0.69,{bg:'#41634d'});
    box(lg,0.49,0.3,0.045,M.darkMetal,-0.5,1.08,0.71);
    auxiliary.large.screen=makeScreen(lg,0.43,0.24,430,240,-0.5,1.08,0.738);
    auxiliary.large.screen.draw((ctx,w,h)=>{ctx.fillStyle='#17231b';ctx.fillRect(0,0,w,h);fillText(ctx,'УПРАВЛЕНИЕ СТАНКОМ',w/2,50,{size:25,weight:700,color:'#d8e1d3',align:'center'});fillText(ctx,'СИСТЕМЫ ГОТОВЫ',w/2,128,{size:24,weight:700,color:'#91c39a',align:'center'});fillText(ctx,'Компрессор: ожидание',w/2,184,{size:20,color:'#c9d2c4',align:'center'});});
    const lp=makePanel(lg,0.62,1.05,0.72,'ПУЛЬТ / КОНТРОЛЬ');
    auxiliary.large.groundBtn=button(lp,-0.19,0.08,M.green,'ЗЕМЛЯ');
    auxiliary.large.compressorBtn=button(lp,0,0.08,M.blue,'КОМПРЕССОР');
    auxiliary.large.guardBtn=button(lp,0.19,0.08,M.amber||M.yellow||M.green,'ПРЕДОХРАНИТЕЛЬ');
    auxiliary.large.startBtn=button(lp,0,-0.17,M.green,'СТАРТ');
    auxiliary.large.faultBtn=button(lp,0.2,-0.17,M.red,'ОШИБКА');
    // Отдельный сварочный пост: защитная штора, вытяжка и контроль заземления.
    const wg=new THREE.Group(); wg.position.set(2.4,0,3.65); scene.add(wg);
    box(wg,1.65,0.08,1.25,M.darkMetal,0,0.8,0);
    for(const x of [-0.85,0.85]) for(const z of [-0.62,0.62]) box(wg,0.05,1.65,0.05,M.steel,x,0.83,z);
    box(wg,1.65,0.04,0.04,M.blue,0,1.62,0.62);
    box(wg,1.56,1.35,0.025,M.glass,0,1.03,0.59);
    labelPlate(wg,'СВАРОЧНЫЙ ПОСТ · УЧЕБНАЯ МОДЕЛЬ',1.35,0.1,0,1.83,0.62,{bg:'#41634d'});
    const wp=makePanel(wg,0.63,1.08,0.66,'ПУЛЬТ СВАРКИ');
    auxiliary.welding.groundBtn=button(wp,-0.19,0.08,M.green,'ЗЕМЛЯ');
    auxiliary.welding.screenBtn=button(wp,0,0.08,M.blue,'ШТОРА');
    auxiliary.welding.exhaustBtn=button(wp,0.19,0.08,M.green,'ВЫТЯЖКА');
    auxiliary.welding.startBtn=button(wp,0,-0.17,M.green,'СТАРТ');
    auxiliary.welding.faultBtn=button(wp,0.2,-0.17,M.red,'АВАРИЯ');
    addCollider(1.35,2.78,3.45,4.55);
    // Иллюстративное окно со шторой. Его открытие не является универсальной мерой
    // при аварии: действия определяются локальным аварийным планом.
    const win=new THREE.Group(); win.position.set(0,2.15,-5.84); scene.add(win);
    box(win,2.15,1.28,0.08,M.darkMetal,0,0,0);
    box(win,2.02,1.15,0.035,M.glass,0,0,0.05);
    box(win,0.035,1.15,0.04,M.white,0,0,0.08);
    auxiliary.window.curtain=new THREE.Group(); win.add(auxiliary.window.curtain);
    box(auxiliary.window.curtain,0.96,1.09,0.025,M.blue,-0.51,-0.015,0.09);
    box(auxiliary.window.curtain,0.96,1.09,0.025,M.blue,0.51,-0.015,0.09);
    auxiliary.window.button=makeButton(win,0.045,M.blue,1.02,-0.48,0.08);
    labelPlate(win,'ОКНО · ШТОРА / ПО ЛОКАЛЬНОМУ ПЛАНУ',1.85,0.1,0,0.75,0.08,{bg:'#41634d'});
    // Отдельные аварийные сценарии: реакция безопасно завершает виртуальную попытку.
    const ig=new THREE.Group(); ig.position.set(6.25,1.25,2.0); scene.add(ig);
    box(ig,1.1,1.2,0.09,M.white,0,0,0);
    labelPlate(ig,'УЧЕБНЫЕ АВАРИИ',0.95,0.09,0,0.69,0.052,{bg:'#805d36'});
    auxiliary.incidents.co2=button(ig,-0.3,0.32,M.red,'CO₂');
    auxiliary.incidents.fiber=button(ig,0,0.32,M.red,'FIBER');
    auxiliary.incidents.diode=button(ig,0.3,0.32,M.red,'DIODE');
    labelPlate(ig,'Выберите отказ для разбора',0.92,0.07,0,-0.39,0.052,{bg:'#596957'});
    // Условные посетители находятся за разметкой; взаимодействие выводит правила допуска.
    const people=new THREE.Group(); people.position.set(0.7,0,4.8); scene.add(people);
    for (const [x,color] of [[-0.24,0x597b68],[0.24,0xb27b54]]) {
      cyl(people,0.105,0.105,0.58,std(color,0.9,0),x,0.93,0,12);
      const head=new THREE.Mesh(new THREE.SphereGeometry(0.12,14,10),M.lightGrey); head.position.set(x,1.34,0); people.add(head);
      box(people,0.16,0.045,0.02,M.darkMetal,x,1.35,0.11);
    }
    labelPlate(people,'ПОСЕТИТЕЛИ · ДОПУСК С СОПРОВОЖДАЮЩИМ',1.35,0.09,0,1.58,0.12,{bg:'#805d36'});
    auxiliary.visitor=people;
    const visitorZone=new THREE.Mesh(new THREE.PlaneGeometry(1.5,0.8),std(0x9e8a62,0.95,0,{transparent:true,opacity:0.22,side:THREE.DoubleSide})); visitorZone.rotation.x=-Math.PI/2; visitorZone.position.set(0.7,0.012,4.8); scene.add(visitorZone);
    // Безопасные матовые поверхности и визуальная разметка без зеркал/декоративного хрома.
  }

  function registerAll() {
    // стенд СИЗ
    for (const id of Object.keys(GLASSES)) {
      registerInteractable(ppe.items[id].model, {
        name: GLASSES[id].name, action: 'надеть', enabled: () => state.glasses !== id, why: () => 'уже надеты',
        onUse: () => wearGlasses(id),
      });
    }
    registerInteractable(ppe.tray, { name: 'Лоток СИЗ', action: 'снять очки', enabled: () => !!state.glasses, why: () => 'очки не надеты', onUse: removeGlasses });

    // вытяжка и чиллер
    registerInteractable(vent.startBtn, { name: 'Пульт вытяжки — ПУСК', action: 'включить вытяжку', enabled: () => !state.ventOn, why: () => 'вытяжка уже включена', onUse: () => setVent(true) });
    registerInteractable(vent.stopBtn, { name: 'Пульт вытяжки — СТОП', action: 'выключить вытяжку', enabled: () => state.ventOn, why: () => 'вытяжка уже выключена', onUse: () => setVent(false) });
    registerInteractable(chiller.btn, { name: 'Чиллер охлаждения', action: () => (state.chillerOn ? 'выключить чиллер' : 'включить чиллер'), onUse: toggleChiller });

    // CO₂-станок
    registerInteractable(co2.lidPivot, { name: 'Крышка CO₂-станка', action: () => (state.co2.lidOpen ? 'закрыть крышку' : 'открыть крышку'), onUse: toggleLid });
    registerInteractable([co2.bed, co2.workpiece.group], {
      name: 'Рабочий стол CO₂-станка', action: 'уложить фанеру',
      enabled: () => state.carried === 'plywood' && state.co2.lidOpen && !state.co2.workpiece,
      why: () => (!state.co2.lidOpen ? 'сначала откройте крышку' : state.co2.workpiece ? 'заготовка уже уложена' : 'сначала возьмите лист фанеры'),
      onUse: () => placeWorkpiece('co2'),
    });
    registerInteractable(co2.focusBtn, { name: 'Кнопка «Фокус» (CO₂)', action: () => (state.co2.focused ? 'поднять лазерную голову' : 'сфокусировать луч'), enabled: () => !state.co2.running, why: () => 'лазер работает', onUse: () => toggleFocus('co2') });
    registerInteractable(co2.permitBtn, { name: 'Кнопка разрешения резки (CO₂)', action: 'подтвердить межблокировку резки', enabled: () => !state.co2.lidOpen && state.co2.workpiece && state.co2.focused && state.glasses === '10600' && state.ventOn && state.chillerOn && state.coolantTemp <= 24 && !state.co2.running, why: () => 'нужны подходящие СИЗ, готовые вытяжка и охлаждение, заготовка, фокусировка и закрытая крышка', onUse: () => { state.co2.cutPermit=true; toast('ok','Разрешение резки подтверждено','Дополнительная блокировка учебной модели. Следуйте инструкции конкретного оборудования.'); ui.hudDirty=true; } });
    registerInteractable(co2.startBtn, { name: 'Кнопка «Старт» (CO₂)', action: 'запустить резку', enabled: () => !state.co2.running && state.phase === 'play', why: () => 'станок уже работает', onUse: startCO2 });
    registerInteractable(co2.stopBtn, { name: 'Аварийный стоп (CO₂)', action: 'остановить станок', enabled: () => state.co2.running && !state.overheat, why: () => 'станок не работает', onUse: () => emergencyStop('co2') });

    // волоконный маркировщик Wattsan
    registerInteractable(fiber.keyBtn, { name: 'Ключ питания стойки Wattsan', action: () => (state.fiber.power ? 'выключить питание' : 'включить питание'), enabled: () => !state.fiber.running, why: () => 'идёт маркировка', onUse: toggleFiberPower });
    registerInteractable([fiber.field, fiber.plate.group], {
      name: 'Стол маркировки Wattsan', action: 'уложить пластину',
      enabled: () => state.carried === 'metal' && !state.fiber.workpiece,
      why: () => (state.fiber.workpiece ? 'пластина уже уложена' : 'сначала возьмите алюминиевую пластину'),
      onUse: () => placeWorkpiece('fiber'),
    });
    registerInteractable(fiber.focusBtn, { name: 'Кнопка «Фокус» (Wattsan)', action: () => (state.fiber.focused ? 'поднять сканаторную голову' : 'сфокусировать луч'), enabled: () => !state.fiber.running, why: () => 'лазер работает', onUse: () => toggleFocus('fiber') });
    registerInteractable(fiber.startBtn, { name: 'Кнопка «Старт» (Wattsan)', action: 'запустить маркировку', enabled: () => !state.fiber.running && state.phase === 'play', why: () => 'маркировка уже идёт', onUse: startFiber });
    registerInteractable(fiber.stopBtn, { name: 'Кнопка «Стоп» (Wattsan)', action: 'остановить маркировку', enabled: () => state.fiber.running, why: () => 'маркировка не идёт', onUse: () => emergencyStop('fiber') });

    // диодный гравёр TwoTrees
    registerInteractable(diode.airBtn, { name: 'Модуль обдува', action: () => (state.diode.air ? 'выключить обдув' : 'включить обдув'), onUse: toggleAir });
    registerInteractable(diode.powerBtn, { name: 'Кнопка питания (TTS-PRO TF)', action: () => (state.diode.power ? 'выключить питание' : 'включить питание'), enabled: () => !state.diode.running, why: () => 'идёт гравировка', onUse: toggleDiodePower });
    registerInteractable([diode.field, diode.sheet.group], {
      name: 'Стол гравёра TTS-PRO TF', action: 'уложить заготовку',
      enabled: () => state.carried === 'acrylic' && !state.diode.workpiece,
      why: () => (state.diode.workpiece ? 'заготовка уже уложена' : 'сначала возьмите акриловую пластину'),
      onUse: () => placeWorkpiece('diode'),
    });
    registerInteractable(diode.focusBtn, { name: 'Кнопка «Фокус» (TTS-PRO TF)', action: () => (state.diode.focused ? 'поднять лазерную голову' : 'сфокусировать луч'), enabled: () => !state.diode.running, why: () => 'лазер работает', onUse: () => toggleFocus('diode') });
    registerInteractable(diode.startBtn, { name: 'Кнопка «Старт» (TTS-PRO TF)', action: 'запустить гравировку', enabled: () => !state.diode.running && state.phase === 'play', why: () => 'гравировка уже идёт', onUse: startDiode });

    // Крупный станок и сварочный пост. Предохранитель является обязательной блокировкой запуска.
    registerInteractable(auxiliary.large.groundBtn,{name:'Проверка заземления крупного станка',action:'подтвердить заземление',onUse:()=>{state.large.grounded=true;toast('ok','Заземление отмечено','В учебной модели; перед реальной работой сверяйтесь с инструкцией станка.');ui.hudDirty=true;}});
    registerInteractable(auxiliary.large.compressorBtn,{name:'Компрессор крупного станка',action:'включить компрессор',onUse:()=>{state.large.compressor=true;auxiliary.large.screen.draw((ctx,w,h)=>{ctx.fillStyle='#17231b';ctx.fillRect(0,0,w,h);fillText(ctx,'УПРАВЛЕНИЕ СТАНКОМ',w/2,50,{size:25,weight:700,color:'#d8e1d3',align:'center'});fillText(ctx,'СИСТЕМЫ ГОТОВЫ',w/2,128,{size:24,weight:700,color:'#91c39a',align:'center'});fillText(ctx,'Компрессор: давление в норме',w/2,184,{size:19,color:'#c9d2c4',align:'center'});});toast('ok','Компрессор включён','В модели дождитесь готовности системы.');ui.hudDirty=true;}});
    registerInteractable(auxiliary.large.guardBtn,{name:'Предохранитель разрешения резки',action:'разрешить контрольный цикл',enabled:()=>state.large.grounded&&state.large.compressor,why:()=> 'сначала подтвердите заземление и готовность компрессора',onUse:()=>{state.large.armed=true;toast('ok','Блокировка снята','Только для виртуального контрольного цикла.');ui.hudDirty=true;}});
    registerInteractable(auxiliary.large.startBtn,{name:'Пульт крупного станка — Старт',action:'запустить контрольный цикл',enabled:()=>state.large.grounded&&state.large.compressor&&state.large.armed,why:()=> 'запуск заблокирован: нужны заземление, компрессор и предохранитель',onUse:()=>{state.large.completed=true;toast('ok','Контрольный цикл завершён','Реальный запуск выполняется только по локальной инструкции и с разрешения ответственного.');ui.hudDirty=true;}});
    registerInteractable(auxiliary.large.faultBtn,{name:'Компьютерная ошибка компрессора',action:'смоделировать отказ компрессора',onUse:()=>{auxiliary.large.screen.draw((ctx,w,h)=>{ctx.fillStyle='#260f0e';ctx.fillRect(0,0,w,h);fillText(ctx,'АВАРИЙНАЯ ОШИБКА',w/2,62,{size:28,weight:800,color:'#ff9b8b',align:'center'});fillText(ctx,'КОМПРЕССОР НЕ ГОТОВ',w/2,132,{size:25,weight:700,color:'#f2d2ca',align:'center'});fillText(ctx,'Цикл заблокирован',w/2,188,{size:20,color:'#d9b9b1',align:'center'});});emergency('Отказ компрессора крупного станка',['На экране управления показана ошибка: «Компрессор не готов».','Не запускать и не перезапускать обработку; сообщить руководителю лаборатории и действовать по инструкции именно этого станка.']);}});
    registerInteractable(auxiliary.welding.groundBtn,{name:'Заземление сварочного поста',action:'подтвердить заземление поста',onUse:()=>{state.welding.grounded=true;ui.hudDirty=true;toast('ok','Заземление отмечено','Проверка в модели; реальные требования берите из инструкции поста.');}});
    registerInteractable(auxiliary.welding.screenBtn,{name:'Защитная штора сварочного поста',action:'развернуть защитную штору',onUse:()=>{state.welding.screen=true;toast('ok','Штора развернута','Визуальная модель ограждения; не заменяет проверку соответствия реального экрана.');ui.hudDirty=true;}});
    registerInteractable(auxiliary.welding.exhaustBtn,{name:'Местная вытяжка сварочного поста',action:'включить вытяжку поста',onUse:()=>{state.welding.exhaust=true;ui.hudDirty=true;toast('ok','Вытяжка включена','Проверка условная, виртуальная.');}});
    registerInteractable(auxiliary.welding.startBtn,{name:'Пульт сварочного поста — Старт',action:'выполнить контрольный цикл',enabled:()=>state.welding.grounded&&state.welding.screen&&state.welding.exhaust,why:()=> 'сначала проверьте заземление, защитную штору и вытяжку',onUse:()=>{state.welding.completed=true;ui.hudDirty=true;toast('ok','Контрольный цикл завершён','Только учебная модель; реальную сварку выполняют по инструкции и допуску.');}});
    registerInteractable(auxiliary.welding.faultBtn,{name:'Авария сварочного поста',action:'смоделировать нештатную ситуацию',onUse:()=>emergency('Нештатная ситуация на сварочном посту',['Прекратить виртуальный цикл и не возобновлять его до проверки.','Следовать инструкции сварочного поста и локальному аварийному плану; оповестить руководителя лаборатории.'])});
    registerInteractable(auxiliary.incidents.co2,{name:'Отказ вытяжки CO₂-станка',action:'разобрать отказ вытяжки CO₂',onUse:()=>{stopMachine('co2');emergency('Отказ вытяжки CO₂-станка',['Учебная установка остановлена. Не возобновляйте резку и не обходите блокировки.','Оповестите руководителя лаборатории, выполняйте локальный аварийный план и инструкцию именно этого станка.','Окно открывайте только если это прямо предусматривает местный план; это не универсальная мера.']);}});
    registerInteractable(auxiliary.incidents.fiber,{name:'Отказ защитного экрана волоконного маркировщика',action:'разобрать отказ экрана',onUse:()=>{stopMachine('fiber');emergency('Нарушена защита волоконного маркировщика',['Виртуальную маркировку остановить. Не смотреть в оптический тракт и не возобновлять работу до проверки защитного экрана.','Ограничить доступ, сообщить ответственному и действовать по инструкции маркировщика и локальному аварийному плану.']);}});
    registerInteractable(auxiliary.incidents.diode,{name:'Потеря обдува диодного гравёра',action:'разобрать потерю обдува',onUse:()=>{stopMachine('diode');emergency('Потеря обдува диодного гравёра',['Виртуальную гравировку остановить; не продолжать цикл при неисправности обдува.','Если есть дым или возгорание, оповестить ответственного и выполнять локальный план эвакуации/пожара. Не возобновлять работу до проверки станка.']);}});
    registerInteractable(auxiliary.window.button,{name:'Окно и штора',action:()=>auxiliary.window.open?'закрыть окно':'открыть окно',onUse:()=>{auxiliary.window.open=!auxiliary.window.open;auxiliary.window.curtain.position.x=auxiliary.window.open?1.02:0;toast('info',auxiliary.window.open?'Окно отмечено открытым':'Окно отмечено закрытым','Элемент виртуальной сцены. Открывать окно при аварии можно только если это прямо предусмотрено местным аварийным планом.');}});
    registerInteractable(auxiliary.visitor,{name:'Посетители в лаборатории',action:'объяснить правила допуска',onUse:()=>showModal({kind:'warn',kicker:'ПОСЕТИТЕЛИ',title:'Безопасный допуск',list:['Посетители не должны находиться в рабочей зоне действующего лазера.','Назначьте сопровождающего и выполните локальный инструктаж.','При нештатной ситуации следуйте плану лаборатории.'],buttons:[{label:'Понятно',cls:'primary',onClick:closeAndResume}]})});

    // стопки заготовок
    for (const kind of Object.keys(stacks)) {
      const st = stacks[kind];
      registerInteractable(st.pile, {
        name: 'Стопка: ' + SHEETS[kind].name,
        action: () => (state.carried === kind ? 'вернуть в стопку' : 'взять заготовку'),
        enabled: () => st.count > 0 && (!state.carried || state.carried === kind),
        why: () => (st.count === 0 ? 'заготовки закончились' : 'руки заняты другой заготовкой'),
        onUse: () => takeSheet(kind),
      });
    }
    // дверь и журнал
    registerInteractable(door.panel, { name: 'Дверь лаборатории', action: () => (door.open ? 'закрыть дверь' : 'открыть дверь'), onUse: toggleDoor });
    registerInteractable(decor.logbook, { name: 'Журнал инструктажа', action: 'открыть', onUse: showRulesModal });
  }

  // --------------------------------------------------------------------------
  //  2.29. Главный цикл
  // --------------------------------------------------------------------------
  let idleT = 0;
  function idleCamera(dt) {                             // плавный облёт на стартовом экране
    idleT += dt;
    camera.position.set(Math.sin(idleT * 0.12) * 1.2, 1.9, 4.9);
    camera.rotation.set(-0.08, Math.sin(idleT * 0.1) * 0.3, 0);
  }

  function simulate(dt) {
    state.time += dt;
    if (state.scenario === 'all-machines-exam') { const limit = ({easy:1200,intermediate:900,hard:600})[state.difficulty] || 900; if (state.time >= limit) { emergency('Время комплексного экзамена истекло', ['Остановитесь и сообщите руководителю лаборатории.', 'Разберите незавершённые этапы по инструкции конкретного оборудования.']); return; } }
    updatePlayer(dt);
    updateInteraction();
    updateVent(dt); updateChiller(dt);
    updateCO2(dt); updateFiber(dt); updateDiode(dt);
    updateDoor(dt);
    updateSmoke(dt);
    updateParticles(sparks, dt); updateParticles(smokeP, dt);
    updateMarker();
    updateClock();
    if (state.scenario === 'all-machines-exam' && SCENARIOS[state.scenario].steps.every(st => st.done(state)) && !ui.finalShown) { ui.finalShown = true; setTimeout(showFinal, 300); }
    const cutting = (state.co2.running && state.co2.cutting) || (state.fiber.running && state.fiber.cutting) || (state.diode.running && state.diode.cutting);
    const beaconOn = state.co2.running || state.fiber.running || state.diode.running || state.overheat;
    beacon.mat.emissiveIntensity = beaconOn ? 1.6 + Math.sin(state.time * 9) * 1.2 : 0;
    Sfx.loop('fan', state.ventOn ? 0.2 : 0);
    Sfx.loop('chiller', state.chillerOn ? 0.16 : 0);
    Sfx.loop('laser', cutting ? 0.2 : 0);
    ui.hudTimer -= dt;
    if (ui.hudDirty || ui.hudTimer <= 0) { refreshHud(); ui.hudTimer = 0.25; ui.hudDirty = false; }
  }

  // Один шаг логики: до старта — облёт камеры, на паузе и при открытом окне — ничего
  function step(dt) {
    if (!state.started) idleCamera(dt);
    else if (!state.paused && !ui.modalOpen) simulate(dt);
  }

  const clock = new THREE.Clock();
  function frame() {
    requestAnimationFrame(frame);
    step(Math.min(clock.getDelta(), 0.05));
    renderer.render(scene, camera);
  }

  // --------------------------------------------------------------------------
  //  2.30. Сборка сцены и запуск
  // --------------------------------------------------------------------------
  buildRoom(); buildPosters(); buildDecor(); buildVent(); buildChiller(); buildPPE();
  buildCO2(); buildFiber(); buildDiode(); buildStacks(); buildCarry(); buildAuxiliaryStations(); buildMarker();
  registerAll();
  scene.traverse((o) => { if (o.isMesh && !o.userData.noRay) rayTargets.push(o); });
  updateParticleScale();
  $('objective').innerHTML = '<span id="objText"></span><span id="objDist"></span>';
  resetWorld(); buildStepsDom();

  // Выбор режима и сценария перед началом.
  const modeBox = $('startModes');
  if (modeBox) {
    modeBox.innerHTML = (NDTP.labModes || []).map(m => `<button type="button" class="mode-opt ${m.id === state.mode ? 'sel' : ''}" data-mode-choice="${m.id}"><b>${m.label}</b><small>${m.description}</small></button>`).join('');
    modeBox.addEventListener('click', e => { const b = e.target.closest('[data-mode-choice]'); if (!b) return; if (state.scenario === 'all-machines-exam' && b.dataset.modeChoice !== 'exam') { toast('warn','Экзамен без подсказок','Для комплексного практического экзамена доступен только режим экзамена.'); return; } state.mode = b.dataset.modeChoice; modeBox.querySelectorAll('[data-mode-choice]').forEach(x => x.classList.toggle('sel', x === b)); const hint = $('btnHint'); if (hint) hint.hidden = state.mode === 'exam'; });
  }
  function pickStartScenario(id) { state.scenario = id; if (id === 'all-machines-exam') state.mode = 'exam'; buildScenarioCards($('startCards'), pickStartScenario); if (id === 'all-machines-exam') { const b = document.querySelector('[data-mode-choice=exam]'); if (b) b.click(); } }
  buildScenarioCards($('startCards'), pickStartScenario);
  const difficultyBox = $('startDifficulty');
  if (difficultyBox) {
    const levels = [{id:'easy',label:'Базовый',minutes:20},{id:'intermediate',label:'Стандартный',minutes:15},{id:'hard',label:'Продвинутый',minutes:10}];
    difficultyBox.innerHTML = levels.map(x => `<button type="button" data-difficulty="${x.id}" class="${x.id===state.difficulty?'sel':''}"><b>${x.label}</b><small>${x.minutes} мин · экзамен</small></button>`).join('');
    difficultyBox.addEventListener('click', e => { const b=e.target.closest('[data-difficulty]'); if(!b)return; state.difficulty=b.dataset.difficulty; difficultyBox.querySelectorAll('[data-difficulty]').forEach(x=>x.classList.toggle('sel',x===b)); });
  }
  const startCancel = $('btnStartCancel'); if (startCancel) startCancel.addEventListener('click', () => { if (NDTP.core) NDTP.core.Router.go('home'); });
  $('btnHint').addEventListener('click', () => {
    if (state.mode === 'exam') { toast('warn', 'Подсказки отключены', 'В экзаменационном режиме помощь недоступна.'); return; }
    const n = currentNode(); if (!n) { toast('info', 'Все шаги выполнены', ''); return; }
    state.hints += 1; if (state.mode === 'training') state.safety = Math.max(0, state.safety - 2);
    toast('info', 'Подсказка' + (state.mode === 'training' ? ' (−2%)' : ''), (typeof n.where === 'function' ? n.where(state) : n.where) + ': ' + n.text);
    ui.hudDirty = true;
  });
  document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    const tab=b.dataset.tab; document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));
    $('labTask').classList.toggle('hidden',tab!=='task'); $('labSteps').classList.toggle('hidden',tab!=='steps');
  }));
  $('btnStart').addEventListener('click', beginTraining);
  $('btnResume').addEventListener('click', tryResume);
  $('btnPauseScenario').addEventListener('click', openScenarioModal);
  $('btnPauseRestart').addEventListener('click', restart);
  $('btnPauseHelp').addEventListener('click', () => { $('pauseScreen').classList.add('hidden'); showHelpModal(); });
  $('btnMute').addEventListener('click', toggleMute);
  // после клика снимаем фокус с кнопки, иначе Пробел (бег) или Enter нажимали бы её снова
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b) b.blur(); });
  $('btnScenario').addEventListener('click', openScenarioModal);
  $('btnRestart').addEventListener('click', restart);
  $('btnHelp').addEventListener('click', showHelpModal);

  // Отладочный интерфейс (доступен из консоли браузера: window.__ndtp)
  window.__ndtp = {
    THREE, state, ui, player, camera, scene, renderer, SCENARIOS, interactables, colliders, objectCatalog: NDTP.labObjectCatalog || [],
    objects: { co2, fiber, diode, vent, chiller, ppe, stacks, door },
    start: beginTraining,
    selectScenario(id) { if (!SCENARIOS[id]) return false; if(state.started){state.started=false;state.paused=true;$('hud').classList.add('hidden');$('pauseScreen').classList.add('hidden');$('startScreen').classList.remove('hidden');} state.scenario=id; buildScenarioCards($('startCards'), pickStartScenario); return true; },
    setMode(id) { if (!(NDTP.labModes||[]).some(m=>m.id===id) || (state.scenario==='all-machines-exam'&&id!=='exam')) return false; state.mode=id; const box=$('startModes'); if(box)box.querySelectorAll('[data-mode-choice]').forEach(b=>b.classList.toggle('sel',b.dataset.modeChoice===id)); const h=$('btnHint');if(h)h.hidden=id==='exam';$('scenarioMode').textContent=(NDTP.labModes.find(m=>m.id===id)||{}).label||id;return true; },
    leave() { if (state.started && !state.paused) pause(); },
    advance(seconds, dtStep = 1 / 60) { for (let t = 0; t < seconds; t += dtStep) step(dtStep); },   // прокрутка времени без рендера
    teleport(x, z, yaw = 0, pitch = 0) { player.x = x; player.z = z; player.yaw = yaw; player.pitch = pitch; updatePlayer(0); },
    lookAt(obj, ox = 0, oy = 0, oz = 0) {                    // навести прицел на центр объекта (с необязательным смещением)
      const c = new THREE.Vector3(); new THREE.Box3().setFromObject(obj).getCenter(c); c.x += ox; c.y += oy; c.z += oz;
      const dx = c.x - player.x, dy = c.y - EYE, dz = c.z - player.z;
      player.yaw = Math.atan2(-dx, -dz); player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      updatePlayer(0); camera.updateMatrixWorld();
    },
    use(name) {
      const def = interactables.find((d) => d.name === name);
      if (!def) return 'не найден: ' + name;
      def.onUse(); return 'ok';
    },
  };

  frame();
}

})();
