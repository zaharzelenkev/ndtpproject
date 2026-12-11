/* ==========================================================================
   theory.js — навигация, интерактивные задания и самопроверка по 11 темам.
   Интерактивные Canvas-модули подключаются через NDTP.viz (theory-viz.js):
   событие «viz:change» синхронизируется с widgetState текущей темы.
   ========================================================================== */
(function () {
  'use strict';
  const NDTP = window.NDTP = window.NDTP || {};
  const C = NDTP.core;
  if (!C) return;
  const { $, $$, esc, Store, UI, bus, clamp } = C;
  const nav = $('#theoryNav'), content = $('#theoryContent');
  if (!nav || !content) return;

  let currentId = null;
  const widgetState = Object.create(null);
  const checks = Object.create(null);
  const topic = (id) => NDTP.theoryTopics.find((x) => x.id === id);
  const questionsFor = (id) => (NDTP.quizQuestions || []).filter((q) => q.topicId === id && ['single', 'multi'].includes(q.type)).slice(0, 2);
  const sourceLinks = (ids) => (ids || []).map((id) => {
    const s = NDTP.theorySources[id];
    const checked = ['sanpin','gost60825','stb60825','en207','znaki','trud','fire','mchs'].includes(id) ? 'Актуальность и применимость редакции не проверены; перед использованием сверьте действующий документ.' : (['wattsan','twotrees'].includes(id) ? 'Источник производителя; не является универсальным нормативным требованием. Сверьте с руководством конкретной установки.' : 'Справочный учебный источник.');
    return s ? `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="${esc((s.note || s.label) + ' · ' + checked)}">${esc(s.label)}</a>` : '';
  }).join('');

  // ---------------------------------------------------------------- спектральная шкала
  // Видимый диапазон (380–780 нм) занимает половину ширины, УФ и ИК сжаты.
  const specPos = (nm) => {
    nm = Math.max(180, Math.min(10600, nm));
    if (nm <= 380) return ((nm - 180) / 200) * 12;
    if (nm <= 780) return 12 + ((nm - 380) / 400) * 50;
    return 62 + ((nm - 780) / (10600 - 780)) * 38;
  };
  const specNm = (pos) => {
    pos = Math.max(0, Math.min(100, pos));
    if (pos <= 12) return 180 + (pos / 12) * 200;
    if (pos <= 62) return 380 + ((pos - 12) / 50) * 400;
    return Math.round(780 + ((pos - 62) / 38) * (10600 - 780));
  };
  const SPECTRUM_QUICK = [450, 532, 650, 1064, 10600];
  // Ход ползунка (0…100000) распределён так, что видимый диапазон занимает
  // 85 % хода: линия в видимом ползёт медленно, в ИК (10 %) — быстро, в УФ (5 %) —
  // средне. Раньше ползунок был линейным по нанометрам и видимое «дёргалось».
  const posToNm = (p) => {
    p = Math.max(0, Math.min(100000, p));
    if (p <= 5000) return 180 + (p / 5000) * 200;
    if (p <= 90000) return 380 + ((p - 5000) / 8500) * 400;
    return 780 + ((p - 90000) / 10000) * 9820;
  };
  const nmToPos = (nm) => {
    if (nm <= 380) return ((nm - 180) / 200) * 5000;
    if (nm <= 780) return 5000 + ((nm - 380) / 400) * 8500;
    return 90000 + ((nm - 780) / 9820) * 10000;
  };

  // ---------------------------------------------------------------- карточки классов опасности
  const ppeIcon = {
    goggles: '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M6 18c0-3 2-5 5-5h8c2 0 3 1 3 3v6c0 2-1 4-4 4s-5-2-6-5l-1-3c-1-2-2-2-5-2v2zm32 0c-3 0-4 0-5 2l-1 3c-1 3-3 5-6 5s-4-2-4-4v-6c0-2 1-3 3-3h8c3 0 5 2 5 5v2z" class="ic-f"/></svg>',
    sign: '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M22 6l16 30H6z" class="ic-warn"/><path d="M22 16v10" stroke="#1b1405" stroke-width="3.4" stroke-linecap="round"/><circle cx="22" cy="31" r="2" fill="#1b1405"/></svg>',
    mirror: '<svg viewBox="0 0 44 44" aria-hidden="true"><rect x="9" y="9" width="26" height="26" rx="3" class="ic-mirror"/><path d="M13 31L31 13" stroke="rgba(255,255,255,.5)" stroke-width="2"/><path d="M8 36L36 8" stroke="#ff5a5a" stroke-width="4" stroke-linecap="round"/></svg>',
    shield: '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M22 6l13 5v10c0 8-6 14-13 17-7-3-13-9-13-17V11z" class="ic-shield"/><path d="M15 22l5 5 9-10" stroke="rgba(10,26,16,.9)" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const CLASS_PANES = {
    '1': {
      title: 'Класс 1 · полностью безопасные лазеры',
      def: 'При предсказуемых условиях эксплуатации излучение уровня класса 1 недоступно для человека — луч закрыт корпусом (ГОСТ IEC 60825-1, п. 3.18; СанПиН, п. 44).',
      art: `<svg viewBox="0 0 320 140" role="img" aria-label="Лазерный принтер — пример класса 1">
        <rect x="30" y="52" width="146" height="64" rx="9" class="a-body"/><rect x="50" y="30" width="106" height="24" rx="5" class="a-top"/>
        <rect x="62" y="106" width="82" height="12" rx="3" class="a-paper"/>
        <path class="a-beam" d="M103 62 V94"/><circle cx="103" cy="98" r="4.5" class="a-hot"/>
        <text x="196" y="62" class="a-t">ЛАЗЕРНЫЙ</text><text x="196" y="82" class="a-t">ПРИНТЕР</text>
        <text x="196" y="104" class="a-s">луч закрыт корпусом</text></svg>`,
      examples: 'Лазерный принтер, CD/DVD-привод, бытовой лазерный уровень — рабочее излучение не выходит за пределы корпуса.',
      ppe: [
        ['goggles', 'Очки не требуются', 'Излучение недоступно при обычной эксплуатации изделия.'],
        ['sign', 'Маркировка изделия', 'Класс указывает изготовитель на шильдике и в документации.'],
        ['shield', 'Обычные требования к помещению', 'Открытого излучения нет — отражающие поверхности не критичны.'],
      ],
    },
    '2': {
      title: 'Класс 2 · видимое излучение до 1 мВт',
      def: 'Опасен коллимированный (узкий) пучок видимого диапазона 400–700 нм; диффузно отражённое излучение безопасно. Естественный рефлекс моргания защищает при случайном воздействии, но смотреть в луч нельзя (СанПиН, п. 45).',
      art: `<svg viewBox="0 0 320 140" role="img" aria-label="Лазерная указка — пример класса 2">
        <rect x="26" y="74" width="96" height="16" rx="8" class="a-body"/><path d="M122 74l16 8-16 8z" class="a-top"/>
        <path class="a-beam" d="M140 82 H246"/><rect x="246" y="34" width="10" height="96" rx="3" class="a-paper"/>
        <circle cx="251" cy="82" r="5" class="a-hot"/>
        <path d="M60 44c6-7 16-7 22 0-6 7-16 7-22 0z" class="a-eye"/><circle cx="71" cy="44" r="3.4" class="a-hot"/>
        <text x="150" y="40" class="a-t">ЛАЗЕРНАЯ УКАЗКА</text><text x="150" y="132" class="a-s">видимый синий/зелёный луч · нельзя смотреть в пучок</text></svg>`,
      examples: 'Лазерная указка, лазерный дальномер и рулетка, указка для презентаций — видимый диапазон, малая мощность.',
      ppe: [
        ['goggles', 'Очки при случайном воздействии не требуются', 'Но намеренно смотреть в пучок 400–700 нм запрещено.'],
        ['sign', 'Знаки и предупреждения', 'Изделия II–IV класса маркируются знаком лазерной опасности.'],
        ['mirror', 'Зона луча без отражателей', 'Уберите зеркальные предметы: отражённый пучок остаётся опасным для глаз.'],
      ],
    },
    '3R': {
      title: 'Класс 3R · прямой взгляд потенциально опасен',
      def: 'Прямое воздействие коллимированного пучка потенциально опасно, но риск ниже, чем у классов 3B и 4 (ГОСТ IEC 60825-1, п. 3.20). Мощность — до 5·МПД предела класса 2 в видимом диапазоне.',
      art: `<svg viewBox="0 0 320 140" role="img" aria-label="Лабораторный модуль — пример класса 3R">
        <rect x="30" y="96" width="200" height="14" rx="4" class="a-body"/>
        <rect x="52" y="62" width="70" height="30" rx="6" class="a-top"/><circle cx="126" cy="77" r="5" class="a-hot"/>
        <path class="a-beam" d="M131 77 H236"/><rect x="236" y="52" width="12" height="50" rx="3" class="a-paper"/>
        <g class="a-goggle"><rect x="170" y="18" width="52" height="16" rx="7" class="a-body"/><path d="M196 18v-6" class="a-body"/></g>
        <text x="30" y="36" class="a-t">ЛАБОРАТОРНЫЙ МОДУЛЬ</text><text x="30" y="132" class="a-s">открытый пучок · при юстировке надевайте очки</text></svg>`,
      examples: 'Демонстрационные лабораторные модули, оптические скамьи малой мощности, отдельные указки повышенной мощности.',
      ppe: [
        ['goggles', 'Очки — при юстировке и настройке', 'Подберите по длине волны и режиму (ГОСТ EN 207).'],
        ['sign', 'Знаки в зоне излучения', 'Зоны распространения излучения обозначают знаками (СанПиН, п. 99).'],
        ['mirror', 'Уберите отражающие предметы', 'Зеркала, часы и украшения в зоне луча создают опасные отражения.'],
      ],
    },
    '3B': {
      title: 'Класс 3B · прямой и отражённый луч опасны',
      def: 'Прямой взгляд опасен; опасны также зеркально отражённые лучи. Диффузно отражённое излучение обычно безопасно (ГОСТ IEC 60825-1, п. 3.22; СанПиН — аналог III класса). Мощность — от 5 мВт до 500 мВт.',
      art: `<svg viewBox="0 0 320 140" role="img" aria-label="Мощный лабораторный модуль — пример класса 3B">
        <rect x="24" y="100" width="240" height="14" rx="4" class="a-body"/>
        <rect x="40" y="64" width="66" height="32" rx="6" class="a-top"/><circle cx="110" cy="80" r="5" class="a-hot"/>
        <path class="a-beam" d="M115 80 H176"/><path d="M176 56l20 48" class="a-mirror"/>
        <path class="a-beam a-dim" d="M196 80 L254 46"/><rect x="248" y="26" width="12" height="42" rx="3" class="a-paper"/>
        <g class="a-goggle"><rect x="36" y="18" width="54" height="17" rx="8" class="a-body"/></g>
        <text x="106" y="32" class="a-t">ОБЯЗАТЕЛЬНЫ ОЧКИ</text><text x="24" y="132" class="a-s">прямой и зеркально отражённый луч опасны для глаз</text></svg>`,
      examples: 'Мощные лабораторные модули и открытые оптические скамьи, некоторые промышленные маркировщики в открытом исполнении.',
      ppe: [
        ['goggles', 'Очки обязательны: OD ≥ по расчёту', 'Маркировка: длина волны + режим D + степень LB (ГОСТ EN 207).'],
        ['sign', 'Знак W10 + табло на двери', '«Опасно, работает лазер!» — сигнализация и знаки на входе (СанПиН, п. 109).'],
        ['mirror', 'Нет зеркальных поверхностей', 'Юстировка только в очках; пучок ограничивают поглотителем (СанПиН, пп. 88, 96).'],
      ],
    },
    '4': {
      title: 'Класс 4 · наиболее опасный класс',
      def: 'Прямой и отражённый луч опасны для глаз и кожи, возможно возгорание материалов и опасные аэрозоли (ГОСТ IEC 60825-1, п. 3.23; СанПиН — IV класс). Обязательны кожух, блокировки, ключ, сигнализация и поглотитель луча.',
      art: `<svg viewBox="0 0 320 140" role="img" aria-label="Промышленный CO2-резчик и волоконный маркировщик — пример класса 4">
        <rect x="22" y="40" width="150" height="76" rx="8" class="a-body"/><rect x="34" y="52" width="126" height="34" rx="4" class="a-top"/>
        <path class="a-beam" d="M97 58 V78"/><circle cx="97" cy="82" r="4.5" class="a-hot"/>
        <rect x="34" y="96" width="60" height="12" rx="3" class="a-paper"/>
        <path d="M186 34l24 42h-48z" class="a-warn"/><path d="M186 46v12" stroke="#1b1405" stroke-width="3.4" stroke-linecap="round"/><circle cx="186" cy="64" r="2.2" fill="#1b1405"/>
        <rect x="226" y="56" width="72" height="52" rx="7" class="a-body"/><circle cx="244" cy="74" r="5" class="a-hot"/>
        <path class="a-beam a-dim" d="M249 74 H288"/><text x="226" y="46" class="a-t">Wattsan</text>
        <text x="22" y="132" class="a-s">CO₂-резчик + волоконный маркировщик · открытый луч опасен</text></svg>`,
      examples: 'Промышленный CO₂-резчик, волоконный маркировщик Wattsan, диодный гравёр TwoTrees, высокомощные лабораторные установки — свыше 500 мВт.',
      ppe: [
        ['goggles', 'Очки + спецодежда / лицевой щиток', 'Очки по длине волны и режиму, защита кожи от ожогов (СанПиН, пп. 123–125).'],
        ['sign', 'Кожух, блокировки, ключ, сигнализация', 'Требования к изделиям класса 4: ГОСТ IEC 60825-1, пп. 4.2–4.8.'],
        ['mirror', 'Матовые поверхности и поглотитель', 'Стены и выгородки — матовые (СанПиН, п. 104); пучок ограничивают поглотителем.'],
      ],
    },
  };

  // ---------------------------------------------------------------- виджеты
  function spectrumText(nm) {
    let range, visible, organ;
    if (nm < 380) { range = 'I · ультрафиолет'; visible = 'Невидимое'; organ = 'Передние среды глаза'; }
    else if (nm <= 1400) { range = 'II · видимое и ближнее ИК'; visible = nm >= 380 && nm <= 780 ? 'Видимое излучение' : 'Невидимое'; organ = 'Сетчатка глаза'; }
    else { range = 'III · инфракрасное'; visible = 'Невидимое'; organ = 'Передние среды глаза'; }
    return `<span class="big">${nm} нм</span><span><b>${range}</b> · ${visible}</span><span>Основная зона поражения: ${organ}</span>`;
  }
  function resonatorText(power) {
    return power < 30
      ? '<b>Порог не достигнут</b><span>Накачки недостаточно для инверсии населённостей: фотоны гаснут, выходного пучка нет.</span>'
      : '<b>Генерация идёт</b><span>Накачка поддерживает инверсию, резонатор усиливает излучение — часть луча выходит через частично прозрачное зеркало.</span>';
  }
  function classText(cl) {
    const map = { '1': 'Полностью безопасен при предсказуемых условиях эксплуатации.', '1M': 'Безопасен для невооружённого глаза, но оптические приборы могут повысить опасность.', '2': 'Видимое излучение; защита связана с рефлексом моргания, но намеренно смотреть в пучок нельзя.', '2M': 'Видимое излучение; оптические приборы могут повысить опасность.', '3R': 'Прямой взгляд потенциально опасен; риск выше, чем у классов 1 и 2.', '3B': 'Прямой взгляд опасен; зеркальные отражения также могут быть опасны.', '4': 'Прямой и отражённый луч опасны для глаз и кожи; возможны пожар и опасные аэрозоли.' };
    return `<span class="big">Класс ${cl}</span><span>${map[cl] || ''}</span><span>Класс присваивает изготовитель; реальный класс сверьте с паспортом оборудования.</span>`;
  }
  function eyeText(nm) {
    return `<span class="big">${nm} нм</span><span>${nm > 1400 ? 'Излучение поглощается роговицей (передние среды глаза); до сетчатки не доходит.' : nm < 380 ? 'Ультрафиолет поглощается передними средами глаза — роговицей и хрусталиком.' : 'Излучение проходит через роговицу и хрусталик и фокусируется хрусталиком прямо на сетчатке.'}</span><span>${nm > 780 || nm < 380 ? 'Невидимый луч не вызывает рефлекса моргания. ' : ''}Это учебная схема, а не медицинская модель.</span>`;
  }
  function goggleText(laser, goggles) {
    const ok = String(laser) === String(goggles);
    return `<span class="big ${ok ? '' : 'bad-text'}">${ok ? 'Подбор по длине волны совпадает' : 'Очки не соответствуют лазеру'}</span><span>Лазер: ${laser} нм · очки: ${goggles} нм.</span><span>${ok ? 'Проверьте дополнительно режим (D/I/R/M), степень защиты, исправность и маркировку.' : 'Очки с такой маркировкой не подтверждают защиту от выбранной длины волны.'} Для выбора используйте паспорт и маркировку по ГОСТ EN 207.</span>`;
  }

  function renderNav() {
    const saved = Store.get().theory || {};
    nav.innerHTML = '<div class="nav-title">Содержание курса</div>' + NDTP.theoryTopics.map((t) => {
      const s = saved[t.id] || {};
      const cls = ['tnav', currentId === t.id ? 'active' : '', s.done ? 'done' : (s.read ? 'read' : '')].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}" data-topic="${t.id}" aria-current="${currentId === t.id ? 'page' : 'false'}"><span class="n">${String(t.num).padStart(2, '0')}</span><span>${esc(t.title)}</span><i class="s" aria-hidden="true"></i></button>`;
    }).join('');
  }

  function widgetHtml(t) {
    const id = t.id, s = widgetState[id] || (widgetState[id] = {});
    let body = '';
    if (t.widget === 'spectrum') {
      const nm = s.nm == null ? 1064 : s.nm;
      body = `
        <div class="wrow"><label for="wv-${id}">Длина волны</label><input id="wv-${id}" type="range" min="0" max="100000" step="1" value="${Math.round(nmToPos(nm))}" data-widget-range="nm"><output data-out="nm">${nm} нм</output></div>
        <div class="spectrum spec-pw" data-spectrum aria-label="Спектральная шкала: видимый диапазон увеличен по ширине">
          <i class="band uv" style="left:0;width:12%"></i>
          <i class="band vis" style="left:12%;width:50%"></i>
          <i class="band ir" style="left:62%;width:38%"></i>
          ${SPECTRUM_QUICK.map((q) => `<i class="tick${q === 10600 ? ' edge' : ''}" data-spectrum-jump="${q}" style="left:${specPos(q).toFixed(2)}%" title="${q} нм — перейти"><b>${q}</b></i>`).join('')}
          <i class="mark" data-spectrum-mark style="left:${specPos(nm).toFixed(2)}%"></i>
          <span class="spec-tip" data-spectrum-tip hidden></span>
        </div>
        <div class="spec-quick"><span>Быстрый выбор:</span>${SPECTRUM_QUICK.map((q) => `<button type="button" class="${q === nm ? 'on' : ''}" data-widget-jump="${q}">${q} нм</button>`).join('')}</div>
        <div class="spectrum-scale"><span>УФ · 180–380 нм</span><span>ВИДИМОЕ · 380–780 нм — половина шкалы</span><span>ИК · 780–10600 нм</span></div>
        <div class="wout" data-widget-out>${spectrumText(nm)}</div>`;
    } else if (t.widget === 'resonator') {
      const power = s.power == null ? 50 : s.power;
      const type = s.type || 'solid';
      body = `
        <div class="viz-box" data-viz="laserbuild">
          <div class="wrow"><span class="wlabel">Тип лазера</span><span class="seg">
            <button type="button" class="${type === 'solid' ? 'on' : ''}" data-viz-set="type" data-viz-val="solid" aria-pressed="${type === 'solid'}">Твердотельный</button>
            <button type="button" class="${type === 'gas' ? 'on' : ''}" data-viz-set="type" data-viz-val="gas" aria-pressed="${type === 'gas'}">Газовый</button>
          </span></div>
          <div class="wrow"><label for="pump-${id}">Мощность накачки</label><input id="pump-${id}" type="range" min="0" max="100" value="${power}" data-viz-ctl="power"><output data-viz-out="power">Накачка ${power}% (порог 30%)</output></div>
          <div class="viz-stage"><canvas width="640" height="300" aria-label="Симулятор накачки лазера"></canvas></div>
        </div>
        <div class="wout" data-widget-out>${resonatorText(power)}</div>`;
    } else if (t.widget === 'classes') {
      const cls = String(s.class || '1');
      body = `
        <div class="class-widget" data-viz="classes">
          <div class="class-picker" role="tablist" aria-label="Классы опасности">
            ${Object.keys(CLASS_PANES).map((c) => `<button type="button" role="tab" class="${c === cls ? 'on' : ''}" data-viz-set="class" data-viz-val="${c}" aria-pressed="${c === cls}"><b>${c}</b><small>${c === '1' ? 'безопасен' : c === '2' ? 'рефлекс' : c === '3R' ? 'взгляд' : c === '3B' ? 'очки' : 'максимум'}</small></button>`).join('')}
          </div>
          ${Object.entries(CLASS_PANES).map(([c, d]) => `
            <div class="class-pane" data-pane="${c}" ${c === cls ? '' : 'hidden'}>
              <div class="class-zone eq">
                <h5>Примеры оборудования</h5>
                <div class="class-art">${d.art}</div>
                <p class="def">${esc(d.def)}</p>
                <p class="ex"><b>Где встречается:</b> ${esc(d.examples)}</p>
              </div>
              <div class="class-zone ppe">
                <h5>СИЗ и требования к помещению</h5>
                <ul class="ppe-list">${d.ppe.map(([ic, tt, note]) => `<li><span class="ppe-ico">${ppeIcon[ic]}</span><span><b>${esc(tt)}</b><small>${esc(note)}</small></span></li>`).join('')}</ul>
              </div>
            </div>`).join('')}
        </div>
        <div class="wout" data-widget-out>${classText(cls)}</div>`;
    } else if (t.widget === 'eye') {
      const nm = Number(s.nm || 1064);
      body = `
        <div class="viz-box" data-viz="eye">
          <div class="wrow"><span class="wlabel">Длина волны</span><span class="seg">
            ${[450, 532, 1064, 10600].map((q) => `<button type="button" class="${nm === q ? 'on' : ''}" data-viz-set="nm" data-viz-val="${q}" aria-pressed="${nm === q}">${q} нм</button>`).join('')}
          </span></div>
          <div class="viz-stage"><canvas width="640" height="320" aria-label="Схема глаза с подписанной оптическими средами"></canvas></div>
        </div>
        <div class="wout" data-widget-out>${eyeText(nm)}</div>`;
    } else if (t.widget === 'ppe') {
      const selected = s.selected || [];
      const choices = [['glasses','Защитные очки'],['shield','Лицевой щиток'],['gloves','Перчатки'],['coat','Специальная одежда'],['hood','Вытяжная вентиляция']];
      body = `<div class="ppe-choices">${choices.map(([v,l])=>`<label><input type="checkbox" data-ppe="${v}" ${selected.includes(v)?'checked':''}> ${l}</label>`).join('')}</div><div class="wout" data-widget-out>Отметьте все СИЗ, которые предусмотрены СанПиН (п. 122). Вытяжная вентиляция — коллективное, а не индивидуальное средство защиты.</div>`;
    } else if (t.widget === 'goggles') {
      body = `<div class="wrow"><label for="laser-${id}">Лазер</label><select id="laser-${id}" data-widget-select="laser"><option value="10600">CO₂ · 10600 нм</option><option value="1064" selected>Волоконный · 1064 нм</option><option value="450">Диодный · 450 нм</option></select></div><div class="wrow"><label for="goggles-${id}">Маркировка очков</label><select id="goggles-${id}" data-widget-select="goggles"><option value="10600">10600 нм</option><option value="1064" selected>1064 нм</option><option value="450">450 нм</option></select></div><div class="wout" data-widget-out>${goggleText(s.laser || '1064',s.goggles || '1064')}</div>`;
    } else if (t.widget === 'room') {
      const choice=s.group||'room';
      const groups={room:['Помещение','Несгораемые материалы с матовой поверхностью стен и выгородок; свободные расстояния у оборудования III–IV класса: 1,5 м / 2 м спереди и 1 м у задних и боковых сторон при наличии дверей или съёмных панелей.','СанПиН, пп. 102–105'],beam:['Зона луча','Защитный кожух, блокировки, ограничитель или поглотитель пучка; не размещайте зеркальные предметы и не выполняйте визуальную юстировку без СИЗ.','СанПиН, пп. 67–74, 88–97, 114'],people:['Персонал','Обучение, инструктаж и проверка знаний; к обслуживанию допускаются лица не моложе 18 лет, прошедшие медосмотр.','СанПиН, пп. 110–111, 128'],signs:['Знаки','Знак лазерной опасности W10 и сигнализация на двери; знак на входе относится ко всему помещению.','СанПиН, п. 109; ГОСТ 12.4.026-2015, п. 6.2.2']};
      body=`<div class="seg">${Object.entries(groups).map(([v,x])=>`<button type="button" class="${choice===v?'on':''}" data-room="${v}">${x[0]}</button>`).join('')}</div><div class="wout" data-widget-out><b>${groups[choice][0]}</b><span>${groups[choice][1]}</span><small>${groups[choice][2]}</small></div>`;
    } else if (t.widget === 'emergency' || t.widget === 'actions') {
      const actions={eye:['Подозрение на облучение глаза','Остановите лазер, не трите глаз, немедленно обратитесь к офтальмологу и сообщите руководителю.'],smoke:['Дым или возгорание','Остановите лазер, сообщите 101/112; тушите небольшой очаг подходящим огнетушителем только если путь к выходу свободен, иначе эвакуируйтесь.'],cooling:['Отказ охлаждения','Немедленно остановите лазер. Не возобновляйте работу, пока неисправность не устранена.'],shock:['Поражение током','Не касаясь пострадавшего под напряжением, обесточьте установку; вызовите 103 и окажите обученную первую помощь.'],reflection:['Опасное отражение','Остановите лазер, устраните отражающий предмет и установите поглотитель/экран до возобновления работы.']};
      const choice=s.action||'eye';
      body=`<div class="wrow"><label for="action-${id}">Ситуация</label><select id="action-${id}" data-widget-select="action">${Object.entries(actions).map(([v,x])=>`<option value="${v}" ${choice===v?'selected':''}>${x[0]}</option>`).join('')}</select></div><div class="wout" data-widget-out><b>${actions[choice][0]}</b><span>${actions[choice][1]}</span></div>`;
    } else if (t.widget === 'checklist') {
      const steps=['Вытяжная вентиляция включена','Система охлаждения проверена','Заготовка входит в перечень разрешённых материалов','Защитные очки соответствуют длине волны','Крышка или экран закрыты; дверь с блокировкой закрыта'];
      body=`<div class="checklist-widget">${steps.map((x,i)=>`<label><input type="checkbox" data-check-step="${i}" ${(s.steps||[]).includes(i)?'checked':''}> ${x}</label>`).join('')}</div><div class="wout" data-widget-out>Выполнено: ${(s.steps||[]).length} из ${steps.length}. Это учебный список; при работе следуйте руководству конкретного станка.</div>`;
    } else if (t.widget === 'order') {
      const steps=['Завершить программу и выключить лазер','Дать трубке остыть; затем выключить чиллер','Проветрить помещение и выключить вытяжку','Убрать заготовку, СИЗ и инструмент','Сделать запись в журнале и закрыть дверь'];
      const done=s.order||[];
      body=`<p>Нажимайте пункты в правильной последовательности:</p><div class="order-widget">${steps.map((x,i)=>`<button type="button" class="${done.includes(i)?'selected':''}" data-order-step="${i}" ${done.includes(i)?'disabled':''}><span>${done.includes(i)?done.indexOf(i)+1:'·'}</span>${x}</button>`).join('')}</div><div class="wout" data-widget-out>${done.length?`Выбрано ${done.length} из ${steps.length} шагов. Напоминание: вентилятор и охлаждение выключают после лазера в соответствии с руководством.`:'Сначала остановите излучение. Порядок выключения сверяйте с руководством станка.'}</div><div class="wrow"><button class="btn small" type="button" data-action="widget-reset">Сбросить порядок</button></div>`;
    } else {
      body=`<div class="wout">Изучите материал темы, затем подтвердите выполнение интерактивного задания.</div>`;
    }
    return `<section class="widget" data-widget-topic="${id}"><h3>${esc(t.widgetTitle)}</h3><p class="wdesc">${esc(t.widgetDesc)}</p>${body}</section>`;
  }

  // ------------------------------------------------- обновление выходного блока виджета
  function updateWidgetOut() {
    const t = topic(currentId); if (!t) return;
    const s = widgetState[currentId] || {};
    const out = content.querySelector('[data-widget-out]'); if (!out) return;
    switch (t.widget) {
      case 'spectrum': {
        const nm = Number(s.nm) || 1064;
        out.innerHTML = spectrumText(nm);
        const mark = content.querySelector('[data-spectrum-mark]');
        if (mark) mark.style.left = Math.min(100, Math.max(0, specPos(nm))).toFixed(2) + '%';
        const o = content.querySelector('[data-out="nm"]'); if (o) o.textContent = nm + ' нм';
        content.querySelectorAll('[data-widget-jump]').forEach((b) => b.classList.toggle('on', Number(b.dataset.widgetJump) === nm));
        break;
      }
      case 'resonator': {
        const power = Number(s.power) || 0;
        out.innerHTML = resonatorText(power);
        const o = content.querySelector('[data-viz-out="power"]'); if (o) o.textContent = 'Накачка ' + Math.round(power) + '% (порог 30%)';
        break;
      }
      case 'classes': {
        const cls = String(s.class || '1');
        out.innerHTML = classText(cls);
        content.querySelectorAll('.class-pane').forEach((p) => { p.hidden = p.dataset.pane !== cls; });
        content.querySelectorAll('.class-picker [data-viz-set]').forEach((b) => {
          const on = b.dataset.vizVal === cls;
          b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
        });
        break;
      }
      case 'eye': {
        const nm = Number(s.nm) || 1064;
        out.innerHTML = eyeText(nm);
        break;
      }
      case 'goggles': out.innerHTML = goggleText(s.laser || '1064', s.goggles || '1064'); break;
      case 'emergency': case 'actions': {
        const map = { eye: ['Подозрение на облучение глаза', 'Остановите лазер, не трите глаз, немедленно обратитесь к офтальмологу и сообщите руководителю.'], smoke: ['Дым или возгорание', 'Остановите лазер, сообщите 101/112; тушите небольшой очаг подходящим огнетушителем только если путь к выходу свободен, иначе эвакуируйтесь.'], cooling: ['Отказ охлаждения', 'Немедленно остановите лазер. Не возобновляйте работу, пока неисправность не устранена.'], shock: ['Поражение током', 'Не касаясь пострадавшего под напряжением, обесточьте установку; вызовите 103 и окажите обученную первую помощь.'], reflection: ['Опасное отражение', 'Остановите лазер, устраните отражающий предмет и установите поглотитель/экран до возобновления работы.'] };
        const x = map[s.action || 'eye']; if (x) out.innerHTML = `<b>${x[0]}</b><span>${x[1]}</span>`;
        break;
      }
      case 'checklist': out.innerHTML = `Выполнено: ${(s.steps || []).length} из 5. Это учебный список; при работе следуйте руководству конкретного станка.`; break;
      case 'ppe': out.textContent = `Отмечено: ${(s.selected || []).length}. Нужны очки, щиток, защита рук и специальная одежда. Вытяжная вентиляция — коллективное средство.`; break;
      default: break;
    }
  }

  function renderCheck(t) {
    const qs=questionsFor(t.id);
    checks[t.id]=[];
    return `<section class="card"><div class="sec-head"><h3>Самопроверка</h3><span class="badge">${qs.length} вопроса</span></div><p class="note">Для зачёта темы необходимо правильно ответить на оба вопроса.</p><div class="mini-check">${qs.map((q,qi)=>`<div class="mc-q" data-check-q="${qi}"><div class="qtext">${qi+1}. ${esc(q.question)}</div><div class="opts">${q.options.map((o,oi)=>`<button type="button" class="opt ${q.type==='multi'?'multi':''}" data-check-option="${oi}" aria-pressed="false"><i class="mk">${q.type==='multi'?'':' '}</i><span>${esc(o)}</span></button>`).join('')}</div><div class="explain" data-check-explain hidden></div></div>`).join('')}</div><div class="topic-foot" style="margin-top:14px"><span class="note" data-check-status>Ответьте на вопросы и нажмите «Проверить ответы».</span><button type="button" class="btn primary" data-action="check-submit">Проверить ответы</button></div></section>`;
  }

  function renderTopic(id) {
    const t=topic(id); if(!t) return;
    currentId=id;
    const state=Store.theoryState(id);
    renderNav();
    content.innerHTML=`<header class="card"><div class="topic-head"><span class="num">ТЕМА ${String(t.num).padStart(2,'0')}</span><div><h2>${esc(t.title)}</h2><p>${esc(t.summary)}</p></div><span class="badge topic-status" data-topic-status>${state.done?'Изучено':state.read?'Прочитано':'Не начато'}</span></div><nav class="lesson-steps" aria-label="Три шага темы"><a href="#topic-text"><b>1</b><span><strong>Прочитать</strong><small>Изучить объяснение</small></span></a><a href="#topic-widget"><b>2</b><span><strong>Увидеть</strong><small>Схема или модель</small></span></a><a href="#topic-check"><b>3</b><span><strong>Решить</strong><small>Проверить себя</small></span></a></nav></header><section id="topic-text" class="card prose"><div class="lesson-stage"><span>ШАГ 1</span><h3>Прочитать</h3><p>Ключевые понятия и правила темы</p></div>${t.html}</section><div class="src-list">${sourceLinks(t.sources)}</div><div id="topic-widget"><div class="lesson-stage"><span>ШАГ 2</span><h3>Увидеть</h3><p>Изучите схему и поэкспериментируйте с параметрами</p></div>${widgetHtml(t)}</div><div id="topic-check"><div class="lesson-stage"><span>ШАГ 3</span><h3>Решить</h3><p>Ответьте на вопросы и закрепите материал</p></div>${renderCheck(t)}</div><footer class="topic-foot"><button type="button" class="btn" data-action="topic-prev" ${t.num===1?'disabled':''}>← Предыдущая тема</button><span class="note" data-topic-completion>${state.done?'Тема зачтена. Отличная работа!':'Прочитайте материал, изучите схему и решите 2 задания.'}</span><button type="button" class="btn" data-action="topic-next">Следующая тема →</button></footer>`;
    updateWidgetOut();
    autoCompleteWidget();
    if (NDTP.viz) {
      NDTP.viz.mount(content);                       // запуск Canvas-анимаций темы
      // восстановление состояния виджетов после перерисовки темы
      const saved = widgetState[id];
      if (saved) content.querySelectorAll('[data-viz]').forEach((box) => {
        Object.keys(saved).forEach((k) => { if (saved[k] !== undefined) NDTP.viz.setByName(box.dataset.viz, k, saved[k]); });
      });
    }
    updateProgress();
    if (state.read) renderNav();
  }

  function updateProgress() {
    const sc=C.Scoring.theory(NDTP.theoryTopics.map(t=>t.id));
    const label=$('#theoryProgressText'), bar=$('#theoryProgressBar'), note=$('#theoryProgressNote');
    if(label) label.textContent=`${sc.done} из ${sc.total}`;
    if(bar) bar.style.width=`${sc.pct}%`;
    if(note) note.textContent=`Прочитано ${sc.read}; полностью завершено ${sc.done}.`;
  }
  function widgetStatus() {
    const t=topic(currentId), s=widgetState[currentId]||{};
    let ok=false, msg='';
    switch(t.widget){
      case 'spectrum': ok=Number(s.nm)===450 || Number(s.nm)===1064 || Number(s.nm)===10600; msg='Выберите примерную длину волны одного из станков лаборатории (450, 1064 или 10600 нм).'; break;
      case 'resonator': ok=Number(s.power)>=30; msg='Увеличьте накачку выше порога (30%), чтобы увидеть генерацию.'; break;
      case 'classes': {const visited=(s.visited||[]).map(String); ok=['1','2','3R','3B','4'].every(c=>visited.includes(c)); msg='Изучите все пять классов: переключите карточки 1, 2, 3R, 3B и 4.'; break;}
      case 'eye': ok=Number(s.nm||1064)===10600; msg='Выберите CO₂-лазер 10600 нм: он поглощается роговицей.'; break;
      case 'ppe': {const selected=s.selected||[]; ok=['glasses','shield','gloves','coat'].every(x=>selected.includes(x))&&!selected.includes('hood'); msg='СИЗ по СанПиН, п. 122: очки, щиток, защита рук и специальная одежда. Вытяжка — коллективная защита.';break;}
      case 'goggles': ok=s.laser!=null && s.goggles!=null && String(s.laser)===String(s.goggles); msg='Сначала подберите очки с маркировкой по выбранной длине волны.';break;
      case 'room': ok=!!s.group; msg='Выберите и изучите одну из групп требований.';break;
      case 'emergency': case 'actions': ok=!!s.action; msg='Выберите нештатную ситуацию и ознакомьтесь с алгоритмом.';break;
      case 'checklist': ok=(s.steps||[]).length===5; msg='Отметьте все пять пунктов предпускового осмотра.';break;
      case 'order': ok=JSON.stringify(s.order||[])===JSON.stringify([0,1,2,3,4]); msg='Соблюдайте порядок: лазер → остывание и чиллер → вентиляция → уборка → журнал.';break;
      default: ok=true;
    }
    return { ok, msg };
  }
  function markWidgetDone() {
    const s=widgetState[currentId]||{};
    const status=widgetStatus();
    if(!status.ok){UI.toast('warn','Задание ещё не выполнено',status.msg);return;}
    s.widgetDone=true;
    Store.setTheoryRead(currentId);
    UI.toast('ok','Интерактивное задание выполнено','Теперь ответьте на два вопроса самопроверки.');
    const st=$('[data-topic-status]'); if(st) st.textContent='Прочитано';
    const comp=$('[data-topic-completion]');if(comp)comp.textContent='Задание выполнено. Осталось правильно ответить на 2 вопроса.';
    renderNav(); updateProgress();
  }
  // Кнопки «Проверить понимание» в ШАГе 2 больше нет: задание засчитывается автоматически,
  // как только состояние виджета выполняет условие (визуализация, чек-лист, выбор и т.д.).
  function autoCompleteWidget() {
    const s = widgetState[currentId] || {};
    if (s.widgetDone) return;
    if (widgetStatus().ok) markWidgetDone();
  }

  function submitCheck() {
    const t=topic(currentId), qs=questionsFor(currentId);
    const answers=[]; let correct=0;
    for(let qi=0;qi<qs.length;qi++){
      const q=qs[qi], group=$(`[data-check-q="${qi}"]`), selected=$$('.opt.sel',group).map(b=>Number(b.dataset.checkOption));
      if(!selected.length){UI.toast('warn','Ответьте на все вопросы','Выберите вариант в каждом вопросе.');return;}
      const expected=Array.isArray(q.correct)?q.correct.slice().sort((a,b)=>a-b):[q.correct];
      const actual=selected.slice().sort((a,b)=>a-b);
      const hit=expected.length===actual.length&&expected.every((v,i)=>v===actual[i]);
      if(hit)correct++;
      answers.push({hit,selected});
    }
    Store.setTheoryRead(currentId);
    Store.setTheoryCheck(currentId,correct,qs.length);
    answers.forEach((a,qi)=>{
      const q=qs[qi],group=$(`[data-check-q="${qi}"]`);
      $$('.opt',group).forEach((b,oi)=>{b.classList.add('locked');b.disabled=true;const isCorrect=Array.isArray(q.correct)?q.correct.includes(oi):q.correct===oi;if(isCorrect)b.classList.add('correct');else if(a.selected.includes(oi))b.classList.add('wrong');});
      const ex=$('[data-check-explain]',group);ex.hidden=false;ex.innerHTML=`<b>${a.hit?'Верно':'Неверно'}.</b> ${esc(q.explanation)}${q.source&&q.source.length?`<br><small>Источник: ${q.source.map(esc).join('; ')}</small>`:''}`;
    });
    const state=Store.theoryState(currentId),status=$('[data-check-status]');
    if(status)status.textContent=`Результат: ${correct} из ${qs.length}. ${state.done?'Тема успешно завершена.':'Для зачёта перечитайте материал и попробуйте снова.'}`;
    const btn=$('[data-action="check-submit"]');if(btn){btn.textContent='Пройти ещё раз';btn.dataset.action='check-retry';}
    const badge=$('[data-topic-status]');if(badge)badge.textContent=state.done?'Изучено':'Прочитано';
    const comp=$('[data-topic-completion]');if(comp)comp.textContent=state.done?'Тема зачтена. Отличная работа!':`Правильных ответов: ${correct}/${qs.length}. Повторите тему и пройдите самопроверку снова.`;
    renderNav();updateProgress();
  }
  function retryCheck(){renderTopic(currentId);}

  function onChange(e){
    const t=topic(currentId); if(!t)return;
    const el=e.target;
    if(el.matches('[data-widget-range]')){
      const key=el.dataset.widgetRange, s=widgetState[currentId];
      s[key]=key==='nm' ? Math.round(posToNm(Number(el.value))) : Number(el.value);
      updateWidgetOut();
    }
    if(el.matches('[data-widget-select]')){
      const key=el.dataset.widgetSelect,s=widgetState[currentId];
      s[key]=el.value;
      updateWidgetOut();
    }
    if(el.matches('[data-ppe]')){
      const s=widgetState[currentId];s.selected=$$('[data-ppe]:checked').map(x=>x.dataset.ppe);
      updateWidgetOut();
    }
    if(el.matches('[data-check-step]')){
      const s=widgetState[currentId];s.steps=$$('[data-check-step]:checked').map(x=>Number(x.dataset.checkStep));
      updateWidgetOut();
    }
    autoCompleteWidget();
  }

  // Синхронизация Canvas-виджетов с состоянием темы
  content.addEventListener('viz:change', (e) => {
    if (!currentId) return;
    const s = widgetState[currentId] || (widgetState[currentId] = {});
    const d = e.detail || {};
    if (d.key != null) s[d.key] = d.value;
    if (d.state) Object.keys(d.state).forEach((k) => { s[k] = d.state[k]; });
    updateWidgetOut();
    autoCompleteWidget();
  });

  // Наведение и клики по спектральной шкале
  function spectrumJump(nm) {
    const s = widgetState[currentId] || (widgetState[currentId] = {});
    s.nm = Math.max(180, Math.min(10600, Math.round(nm)));
    const slider = content.querySelector('[data-widget-range="nm"]');
    if (slider) slider.value = Math.round(nmToPos(s.nm));
    updateWidgetOut();
    autoCompleteWidget();
  }
  content.addEventListener('mousemove', (e) => {
    const bar = e.target.closest && e.target.closest('.spec-pw');
    const tip = content.querySelector('[data-spectrum-tip]');
    if (!tip) return;
    if (!bar) { tip.hidden = true; return; }
    const r = bar.getBoundingClientRect();
    if (!r.width) return;
    const pct = clamp(((e.clientX - r.left) / r.width) * 100, 0, 100);
    tip.hidden = false;
    tip.textContent = specNm(pct) + ' нм';
    tip.style.left = pct.toFixed(2) + '%';
  });
  content.addEventListener('mouseleave', () => {
    const tip = content.querySelector('[data-spectrum-tip]');
    if (tip) tip.hidden = true;
  }, true);

  function onClick(e){
    const navBtn=e.target.closest('[data-topic]');
    if(navBtn){renderTopic(navBtn.dataset.topic);return;}
    const opt=e.target.closest('[data-check-option]');
    if(opt){const q=opt.closest('[data-check-q]');if(q.dataset.locked==='1')return;const multi=opt.closest('.opts').querySelector('.opt.multi');if(!multi){$$('.opt',q).forEach(b=>{b.classList.remove('sel');b.setAttribute('aria-pressed','false');});}opt.classList.toggle('sel');opt.setAttribute('aria-pressed',String(opt.classList.contains('sel')));return;}
    const room=e.target.closest('[data-room]');if(room){widgetState[currentId].group=room.dataset.room;renderTopic(currentId);return;}
    const order=e.target.closest('[data-order-step]');if(order){const s=widgetState[currentId], i=Number(order.dataset.orderStep);s.order=s.order||[];if(!s.order.includes(i)){s.order.push(i);renderTopic(currentId);}return;}
    const jump=e.target.closest('[data-spectrum-jump],[data-widget-jump]');
    if(jump){spectrumJump(Number(jump.dataset.spectrumJump||jump.dataset.widgetJump));return;}
    const bar=e.target.closest('.spec-pw');
    if(bar && e.clientX!=null){const r=bar.getBoundingClientRect();if(r.width)spectrumJump(specNm(((e.clientX-r.left)/r.width)*100));return;}
    const action=e.target.closest('[data-action]');if(!action)return;
    if(action.dataset.action==='widget-reset'){widgetState[currentId].order=[];renderTopic(currentId);return;}
    if(action.dataset.action==='check-submit'){submitCheck();return;}
    if(action.dataset.action==='check-retry'){retryCheck();return;}
    if(action.dataset.action==='topic-prev'){const t=topic(currentId);if(t.num>1)renderTopic(NDTP.theoryTopics[t.num-2].id);return;}
    if(action.dataset.action==='topic-next'){const t=topic(currentId);renderTopic(NDTP.theoryTopics[t.num%NDTP.theoryTopics.length].id);return;}
  }

  nav.addEventListener('click',onClick);
  content.addEventListener('click',onClick);
  content.addEventListener('change',onChange);
  content.addEventListener('input',onChange);   // живое обновление при перетаскивании ползунков
  bus.on('store:change',()=>{renderNav();updateProgress();});
  bus.on('page:theory',()=>{if(!currentId)renderTopic('t01');});
  C.onReady(()=>{
    renderTopic('t01');
    const hash=location.hash.match(/topic-(t\d\d)/);if(hash&&topic(hash[1]))renderTopic(hash[1]);
  });
  NDTP.theory={open:renderTopic,updateProgress};
})();
