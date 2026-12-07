/* ==========================================================================
   theory.js — навигация, интерактивные задания и самопроверка по 11 темам
   ========================================================================== */
(function () {
  'use strict';
  const NDTP = window.NDTP = window.NDTP || {};
  const C = NDTP.core;
  if (!C) return;
  const { $, $$, esc, Store, UI, bus } = C;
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
      body = `<div class="wrow"><label for="wv-${id}">Длина волны</label><input id="wv-${id}" type="range" min="180" max="10600" step="1" value="${nm}" data-widget-range="nm"><output data-out="nm">${nm} нм</output></div><div class="spectrum" aria-label="Спектральная шкала"><i class="band" style="left:0;width:18%;background:linear-gradient(90deg,#7c3aed,#ec4899)"></i><i class="band" style="left:18%;width:8%;background:linear-gradient(90deg,#7b6cff,#2979ff,#00c7d4,#22c55e,#facc15,#fb923c,#ef4444)"></i><i class="band" style="left:26%;width:74%;background:linear-gradient(90deg,#6b3c27,#170e0a)"></i><i class="mark" data-spectrum-mark style="left:${Math.min(99,Math.max(0,(Math.log10(nm)-Math.log10(180))/(Math.log10(10600)-Math.log10(180))*100))}%"></i></div><div class="spectrum-scale"><span>180 нм · УФ</span><span>400–700 нм · видимое</span><span>10600 нм · ИК</span></div><div class="wout" data-widget-out>${spectrumText(nm)}</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить понимание</button></div>`;
    } else if (t.widget === 'resonator') {
      const power = s.power || 50;
      body = `<div class="wrow"><label for="pump-${id}">Мощность накачки</label><input id="pump-${id}" type="range" min="0" max="100" value="${power}" data-widget-range="power"><output data-out="power">${power}%</output></div><div class="resonator-diagram" aria-label="Схема лазерного резонатора"><span>Источник<br>накачки</span><b>→</b><span class="active-medium">Активная<br>среда</span><b>⇄</b><span>Резонатор<br>из зеркал</span><b>→</b><span class="beam-out">Выходной<br>пучок</span></div><div class="wout" data-widget-out>${power < 35 ? '<b>Порог не достигнут</b><span>Вынужденная генерация не поддерживается; преобладает поглощение.</span>' : '<b>Генерация идёт</b><span>Накачка поддерживает инверсию населённостей; резонатор усиливает свет, часть выходит через зеркало.</span>'}</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить понимание</button></div>`;
    } else if (t.widget === 'classes') {
      body = `<div class="wrow"><label for="class-${id}">Класс лазера</label><select id="class-${id}" data-widget-select="class"><option value="1">Класс 1</option><option value="1M">Класс 1M</option><option value="2">Класс 2</option><option value="2M">Класс 2M</option><option value="3R">Класс 3R</option><option value="3B">Класс 3B</option><option value="4" selected>Класс 4</option></select></div><div class="wout" data-widget-out>${classText(s.class || '4')}</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить понимание</button></div>`;
    } else if (t.widget === 'eye') {
      const nm = s.nm || 1064;
      body = `<div class="wrow"><label for="eye-${id}">Длина волны</label><select id="eye-${id}" data-widget-select="nm"><option value="450" ${nm===450?'selected':''}>450 нм · диодный</option><option value="1064" ${nm===1064?'selected':''}>1064 нм · волоконный</option><option value="10600" ${nm===10600?'selected':''}>10600 нм · CO₂</option></select></div><div class="eye-figure"><span class="eye-ray"></span><span class="eye-lens"></span><span class="eye-label">${nm > 1400 ? 'Передние среды глаза' : 'Сетчатка глаза'}</span></div><div class="wout" data-widget-out>${eyeText(nm)}</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить понимание</button></div>`;
    } else if (t.widget === 'ppe') {
      const selected = s.selected || [];
      const choices = [['glasses','Защитные очки'],['shield','Лицевой щиток'],['gloves','Перчатки'],['coat','Специальная одежда'],['hood','Вытяжная вентиляция']];
      body = `<div class="ppe-choices">${choices.map(([v,l])=>`<label><input type="checkbox" data-ppe="${v}" ${selected.includes(v)?'checked':''}> ${l}</label>`).join('')}</div><div class="wout" data-widget-out>Отметьте все СИЗ, которые предусмотрены СанПиН (п. 122). Вытяжная вентиляция — коллективное, а не индивидуальное средство защиты.</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить понимание</button></div>`;
    } else if (t.widget === 'goggles') {
      body = `<div class="wrow"><label for="laser-${id}">Лазер</label><select id="laser-${id}" data-widget-select="laser"><option value="10600">CO₂ · 10600 нм</option><option value="1064" selected>Волоконный · 1064 нм</option><option value="450">Диодный · 450 нм</option></select></div><div class="wrow"><label for="goggles-${id}">Маркировка очков</label><select id="goggles-${id}" data-widget-select="goggles"><option value="10600">10600 нм</option><option value="1064" selected>1064 нм</option><option value="450">450 нм</option></select></div><div class="wout" data-widget-out>${goggleText(s.laser || '1064',s.goggles || '1064')}</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить подбор</button></div>`;
    } else if (t.widget === 'room') {
      const choice=s.group||'room';
      const groups={room:['Помещение','Несгораемые материалы с матовой поверхностью стен и выгородок; свободные расстояния у оборудования III–IV класса: 1,5 м / 2 м спереди и 1 м у задних и боковых сторон при наличии дверей или съёмных панелей.','СанПиН, пп. 102–105'],beam:['Зона луча','Защитный кожух, блокировки, ограничитель или поглотитель пучка; не размещайте зеркальные предметы и не выполняйте визуальную юстировку без СИЗ.','СанПиН, пп. 67–74, 88–97, 114'],people:['Персонал','Обучение, инструктаж и проверка знаний; к обслуживанию допускаются лица не моложе 18 лет, прошедшие медосмотр.','СанПиН, пп. 110–111, 128'],signs:['Знаки','Знак лазерной опасности W10 и сигнализация на двери; знак на входе относится ко всему помещению.','СанПиН, п. 109; ГОСТ 12.4.026-2015, п. 6.2.2']};
      body=`<div class="seg">${Object.entries(groups).map(([v,x])=>`<button type="button" class="${choice===v?'on':''}" data-room="${v}">${x[0]}</button>`).join('')}</div><div class="wout" data-widget-out><b>${groups[choice][0]}</b><span>${groups[choice][1]}</span><small>${groups[choice][2]}</small></div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить понимание</button></div>`;
    } else if (t.widget === 'emergency' || t.widget === 'actions') {
      const actions={eye:['Подозрение на облучение глаза','Остановите лазер, не трите глаз, немедленно обратитесь к офтальмологу и сообщите руководителю.'],smoke:['Дым или возгорание','Остановите лазер, сообщите 101/112; тушите небольшой очаг подходящим огнетушителем только если путь к выходу свободен, иначе эвакуируйтесь.'],cooling:['Отказ охлаждения','Немедленно остановите лазер. Не возобновляйте работу, пока неисправность не устранена.'],shock:['Поражение током','Не касаясь пострадавшего под напряжением, обесточьте установку; вызовите 103 и окажите обученную первую помощь.'],reflection:['Опасное отражение','Остановите лазер, устраните отражающий предмет и установите поглотитель/экран до возобновления работы.']};
      const choice=s.action||'eye';
      body=`<div class="wrow"><label for="action-${id}">Ситуация</label><select id="action-${id}" data-widget-select="action">${Object.entries(actions).map(([v,x])=>`<option value="${v}" ${choice===v?'selected':''}>${x[0]}</option>`).join('')}</select></div><div class="wout" data-widget-out><b>${actions[choice][0]}</b><span>${actions[choice][1]}</span></div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Я запомнил порядок</button></div>`;
    } else if (t.widget === 'checklist') {
      const steps=['Вытяжная вентиляция включена','Система охлаждения проверена','Заготовка входит в перечень разрешённых материалов','Защитные очки соответствуют длине волны','Крышка или экран закрыты; дверь с блокировкой закрыта'];
      body=`<div class="checklist-widget">${steps.map((x,i)=>`<label><input type="checkbox" data-check-step="${i}" ${(s.steps||[]).includes(i)?'checked':''}> ${x}</label>`).join('')}</div><div class="wout" data-widget-out>Выполнено: ${(s.steps||[]).length} из ${steps.length}. Это учебный список; при работе следуйте руководству конкретного станка.</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить чек-лист</button></div>`;
    } else if (t.widget === 'order') {
      const steps=['Завершить программу и выключить лазер','Дать трубке остыть; затем выключить чиллер','Проветрить помещение и выключить вытяжку','Убрать заготовку, СИЗ и инструмент','Сделать запись в журнале и закрыть дверь'];
      const done=s.order||[];
      body=`<p>Нажимайте пункты в правильной последовательности:</p><div class="order-widget">${steps.map((x,i)=>`<button type="button" class="${done.includes(i)?'selected':''}" data-order-step="${i}" ${done.includes(i)?'disabled':''}><span>${done.includes(i)?done.indexOf(i)+1:'·'}</span>${x}</button>`).join('')}</div><div class="wout" data-widget-out>${done.length?`Выбрано ${done.length} из ${steps.length} шагов. Напоминание: вентилятор и охлаждение выключают после лазера в соответствии с руководством.`:'Сначала остановите излучение. Порядок выключения сверяйте с руководством станка.'}</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Проверить порядок</button><button class="btn small" type="button" data-action="widget-reset">Сбросить порядок</button></div>`;
    } else {
      body=`<div class="wout">Изучите материал темы, затем подтвердите выполнение интерактивного задания.</div><div class="wrow"><button class="btn small" type="button" data-action="widget-check">Отметить задание</button></div>`;
    }
    return `<section class="widget" data-widget-topic="${id}"><h3>${esc(t.widgetTitle)}</h3><p class="wdesc">${esc(t.widgetDesc)}</p>${body}</section>`;
  }

  function spectrumText(nm) {
    let range, visible, organ;
    if (nm < 380) { range='I · ультрафиолет'; visible='Невидимое'; organ='Передние среды глаза'; }
    else if (nm <= 1400) { range='II · видимое и ближнее ИК'; visible=nm >= 400 && nm <= 700 ? 'Видимое излучение' : 'Невидимое'; organ='Сетчатка глаза'; }
    else { range='III · инфракрасное'; visible='Невидимое'; organ='Передние среды глаза'; }
    return `<span class="big">${nm} нм</span><span><b>${range}</b> · ${visible}</span><span>Основная зона поражения: ${organ}</span>`;
  }
  function classText(cl) {
    const map={'1':'Безопасен при предсказуемых условиях эксплуатации.','1M':'Безопасен для невооружённого глаза, но оптические приборы могут повысить опасность.','2':'Видимое излучение; защита связана с естественной реакцией глаза, но намеренно смотреть в пучок нельзя.','2M':'Видимое излучение; оптические приборы могут повысить опасность.','3R':'Прямой взгляд потенциально опасен; риск выше, чем у классов 1 и 2.','3B':'Прямой взгляд опасен; зеркальные отражения также могут быть опасны.','4':'Прямой и отражённый луч опасны для глаз и кожи; возможны пожар и опасные аэрозоли.'};
    return `<span class="big">Класс ${cl}</span><span>${map[cl]}</span><span>Класс указывает изготовитель. Реальный класс сверьте с паспортом оборудования.</span>`;
  }
  function eyeText(nm) { return `<span class="big">${nm} нм</span><span>${nm>1400?'Излучение поглощается передними средами глаза; основная опасность — роговица.':'Излучение проходит через оптические среды и может фокусироваться на сетчатке.'}</span><span>Невидимый луч не вызывает надёжного рефлекса моргания. Это схема, а не медицинская модель.</span>`; }
  function goggleText(laser,goggles) { const ok=String(laser)===String(goggles); return `<span class="big ${ok?'':'bad-text'}">${ok?'Подбор по длине волны совпадает':'Очки не соответствуют лазеру'}</span><span>Лазер: ${laser} нм · очки: ${goggles} нм.</span><span>${ok?'Проверьте дополнительно режим (D/I/R/M), степень защиты, исправность и маркировку.':'Очки с такой маркировкой не подтверждают защиту от выбранной длины волны.'} Для выбора используйте паспорт и маркировку по ГОСТ EN 207.</span>`; }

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
  function markWidgetDone() {
    const t=topic(currentId), s=widgetState[currentId]||{};
    let ok=false, msg='';
    switch(t.widget){
      case 'spectrum': ok=Number(s.nm)===450 || Number(s.nm)===1064 || Number(s.nm)===10600; msg='Выберите примерную длину волны одного из станков лаборатории (450, 1064 или 10600 нм).'; break;
      case 'resonator': ok=Number(s.power)>=35; msg='Увеличьте накачку выше порога, чтобы увидеть генерацию.'; break;
      case 'classes': ok=(s.class||'4')==='4'; msg='Выберите класс 4 и подтвердите, что прямой и отражённый луч опасны.'; break;
      case 'eye': ok=Number(s.nm||1064)===10600; msg='Выберите CO₂-лазер 10600 нм: он опасен для передних сред глаза.'; break;
      case 'ppe': {const selected=s.selected||[]; ok=['glasses','shield','gloves','coat'].every(x=>selected.includes(x))&&!selected.includes('hood'); msg='СИЗ по СанПиН, п. 122: очки, щиток, защита рук и специальная одежда. Вытяжка — коллективная защита.';break;}
      case 'goggles': ok=String(s.laser||'1064')===String(s.goggles||'1064'); msg='Сначала подберите очки с маркировкой по выбранной длине волны.';break;
      case 'room': ok=!!s.group; msg='Выберите и изучите одну из групп требований.';break;
      case 'emergency': case 'actions': ok=!!s.action; msg='Выберите нештатную ситуацию и ознакомьтесь с алгоритмом.';break;
      case 'checklist': ok=(s.steps||[]).length===5; msg='Отметьте все пять пунктов предпускового осмотра.';break;
      case 'order': ok=JSON.stringify(s.order||[])===JSON.stringify([0,1,2,3,4]); msg='Соблюдайте порядок: лазер → остывание и чиллер → вентиляция → уборка → журнал.';break;
      default: ok=true;
    }
    if(!ok){UI.toast('warn','Задание ещё не выполнено',msg);return;}
    s.widgetDone=true;
    Store.setTheoryRead(currentId);
    UI.toast('ok','Интерактивное задание выполнено','Теперь ответьте на два вопроса самопроверки.');
    const st=$('[data-topic-status]'); if(st) st.textContent='Прочитано';
    const comp=$('[data-topic-completion]');if(comp)comp.textContent='Задание выполнено. Осталось правильно ответить на 2 вопроса.';
    renderNav(); updateProgress();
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
      const key=el.dataset.widgetRange, s=widgetState[currentId];s[key]=Number(el.value);
      const out=$(`[data-out="${key}"]`);if(out)out.textContent=key==='nm'?`${el.value} нм`:`${el.value}%`;
      const wrap=$('[data-widget-topic]');
      if(t.widget==='spectrum'){$('[data-widget-out]',wrap).innerHTML=spectrumText(s.nm);$('[data-spectrum-mark]',wrap).style.left=`${Math.min(99,Math.max(0,(Math.log10(s.nm)-Math.log10(180))/(Math.log10(10600)-Math.log10(180))*100))}%`;}
      if(t.widget==='resonator'){$('[data-widget-out]',wrap).innerHTML=s.power<35?'<b>Порог не достигнут</b><span>Вынужденная генерация не поддерживается; преобладает поглощение.</span>':'<b>Генерация идёт</b><span>Накачка поддерживает инверсию населённостей; резонатор усиливает свет, часть выходит через зеркало.</span>';}
    }
    if(el.matches('[data-widget-select]')){
      const key=el.dataset.widgetSelect,s=widgetState[currentId];s[key]=el.value;
      const out=$('[data-widget-out]');
      if(t.widget==='classes')out.innerHTML=classText(s.class);
      if(t.widget==='eye'){out.innerHTML=eyeText(s.nm);const label=$('.eye-label');if(label)label.textContent=Number(s.nm)>1400?'Передние среды глаза':'Сетчатка глаза';}
      if(t.widget==='goggles')out.innerHTML=goggleText(s.laser||'1064',s.goggles||'1064');
      if(t.widget==='emergency'||t.widget==='actions'){
        const map={eye:['Подозрение на облучение глаза','Остановите лазер, не трите глаз, немедленно обратитесь к офтальмологу и сообщите руководителю.'],smoke:['Дым или возгорание','Остановите лазер, сообщите 101/112; тушите небольшой очаг подходящим огнетушителем только если путь к выходу свободен, иначе эвакуируйтесь.'],cooling:['Отказ охлаждения','Немедленно остановите лазер. Не возобновляйте работу, пока неисправность не устранена.'],shock:['Поражение током','Не касаясь пострадавшего под напряжением, обесточьте установку; вызовите 103 и окажите обученную первую помощь.'],reflection:['Опасное отражение','Остановите лазер, устраните отражающий предмет и установите поглотитель/экран до возобновления работы.']};const x=map[s.action];out.innerHTML=`<b>${x[0]}</b><span>${x[1]}</span>`;
      }
      if(t.widget==='checklist')out.innerHTML=`Выполнено: ${(s.steps||[]).length} из 5. Это учебный список; при работе следуйте руководству конкретного станка.`;
    }
    if(el.matches('[data-ppe]')){
      const s=widgetState[currentId];s.selected=$$('[data-ppe]:checked').map(x=>x.dataset.ppe);
      $('[data-widget-out]').textContent=`Отмечено: ${s.selected.length}. Нужны очки, щиток, защита рук и специальная одежда. Вытяжная вентиляция — коллективное средство.`;
    }
    if(el.matches('[data-check-step]')){
      const s=widgetState[currentId];s.steps=$$('[data-check-step]:checked').map(x=>Number(x.dataset.checkStep));
      $('[data-widget-out]').textContent=`Выполнено: ${s.steps.length} из 5. Это учебный список; при работе следуйте руководству конкретного станка.`;
    }
  }
  function onClick(e){
    const navBtn=e.target.closest('[data-topic]');
    if(navBtn){renderTopic(navBtn.dataset.topic);return;}
    const opt=e.target.closest('[data-check-option]');
    if(opt){const q=opt.closest('[data-check-q]');if(q.dataset.locked==='1')return;const multi=opt.closest('.opts').querySelector('.opt.multi');if(!multi){$$('.opt',q).forEach(b=>{b.classList.remove('sel');b.setAttribute('aria-pressed','false');});}opt.classList.toggle('sel');opt.setAttribute('aria-pressed',String(opt.classList.contains('sel')));return;}
    const room=e.target.closest('[data-room]');if(room){widgetState[currentId].group=room.dataset.room;renderTopic(currentId);return;}
    const order=e.target.closest('[data-order-step]');if(order){const s=widgetState[currentId], i=Number(order.dataset.orderStep);s.order=s.order||[];if(!s.order.includes(i)){s.order.push(i);renderTopic(currentId);}return;}
    const action=e.target.closest('[data-action]');if(!action)return;
    if(action.dataset.action==='widget-check'){markWidgetDone();return;}
    if(action.dataset.action==='widget-reset'){widgetState[currentId].order=[];renderTopic(currentId);return;}
    if(action.dataset.action==='check-submit'){submitCheck();return;}
    if(action.dataset.action==='check-retry'){retryCheck();return;}
    if(action.dataset.action==='topic-prev'){const t=topic(currentId);if(t.num>1)renderTopic(NDTP.theoryTopics[t.num-2].id);return;}
    if(action.dataset.action==='topic-next'){const t=topic(currentId);renderTopic(NDTP.theoryTopics[t.num%NDTP.theoryTopics.length].id);return;}
  }

  nav.addEventListener('click',onClick);
  content.addEventListener('click',onClick);
  content.addEventListener('change',onChange);
  bus.on('store:change',()=>{renderNav();updateProgress();});
  bus.on('page:theory',()=>{if(!currentId)renderTopic('t01');});
  C.onReady(()=>{
    renderTopic('t01');
    const hash=location.hash.match(/topic-(t\d\d)/);if(hash&&topic(hash[1]))renderTopic(hash[1]);
  });
  NDTP.theory={open:renderTopic,updateProgress};
})();
