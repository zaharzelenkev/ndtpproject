/* ==========================================================================
   app.js — инициализация приложения, главная страница, навигация и прогресс
   ========================================================================== */
(function(){'use strict';const NDTP=window.NDTP=window.NDTP||{},C=NDTP.core;if(!C)return;const{$,$$,esc,Store,bus,Router,UI}=C;
const EQUIPMENT=['CO₂-лазерный станок — резка и гравировка неметаллических материалов','Волоконный лазерный маркировщик — маркировка металлов','Диодный лазерный гравёр — обработка древесины и других разрешённых материалов','Система вытяжной вентиляции и фильтрации','Система водяного охлаждения CO₂-лазера','Защитные очки, экран, аварийная кнопка, огнетушитель и блокировки'];
function scenarioList(){return NDTP.scenarioCatalog||NDTP.labScenarios||[
{id:'co2-prep',title:'Подготовка CO₂-станка',description:'Предпусковая проверка, СИЗ, охлаждение и вентиляция.'},{id:'co2-cut',title:'Безопасная резка',description:'Работа с заготовкой и наблюдение за обработкой.'},{id:'co2-smoke',title:'Дым и вентиляция',description:'Действия при недостаточной вытяжке.'},{id:'co2-cooling',title:'Отказ охлаждения',description:'Безопасная остановка при перегреве.'},{id:'fiber-mark',title:'Маркировка волоконным лазером',description:'Работа с невидимым излучением 1064 нм.'},{id:'fiber-align',title:'Проверка рабочей зоны',description:'Защитный экран, очки и удаление отражателей.'},{id:'diode-start',title:'Запуск диодного гравёра',description:'Защита глаз от синего излучения 450 нм.'},{id:'emergency-fire',title:'Дым или возгорание',description:'Остановка станка, оповещение, эвакуация.'},{id:'emergency-reflection',title:'Опасное отражение',description:'Устранение отражающих предметов в зоне луча.'},{id:'shutdown',title:'Завершение работы',description:'Охлаждение, проветривание, уборка и журнал.'}];}
function renderHome(){
 const topicEl=$('#homeTopics');if(topicEl)topicEl.innerHTML=NDTP.theoryTopics.map(t=>`<button class="chip" type="button" data-open-topic="${t.id}">${String(t.num).padStart(2,'0')} · ${esc(t.title)}</button>`).join('');
 const equipment=$('#homeEquipment');if(equipment)equipment.innerHTML=EQUIPMENT.map(x=>`<li>${esc(x)}</li>`).join('');
 const scEl=$('#homeScenarios');if(scEl)scEl.innerHTML=scenarioList().map((s,i)=>`<button type="button" class="card sc-mini" data-open-scenario="${esc(s.id)}"><span class="badge">Сценарий ${String(i+1).padStart(2,'0')}</span><b>${esc(s.title)}</b><small>${esc(s.description||s.summary||'Практическое задание в виртуальной лаборатории.')}</small><span class="st">Открыть в лаборатории →</span></button>`).join('');
 renderPractice();
 updateProgress();
}
let practiceMode='learning';
function renderPractice(){
 const list=$('#practiceList'),banner=$('#practiceExamBanner');if(!list)return;
 const modes=NDTP.labModes||[{id:'learning',label:'Обучение',description:'С подсказками'},{id:'training',label:'Тренировка',description:'Подсказка по запросу'},{id:'exam',label:'Экзамен',description:'Без подсказок'}];
 const p=Store.get().practice||{},catalog=scenarioList();
 const done=catalog.filter(s=>p[s.id]?.best?.passed).length;
 const progress=$('#practiceProgressText'),bar=$('#practiceProgressBar'),note=$('#practiceProgressNote');if(progress)progress.textContent=`${done} из ${catalog.length}`;if(bar)bar.style.width=`${catalog.length?done/catalog.length*100:0}%`;if(note)note.textContent=`${catalog.filter(s=>p[s.id]).length} сценариев начато; выбирайте любой для повторения.`;
 if(banner)banner.innerHTML=`<div><span class="kicker">Режим практики</span><h2>Выберите сценарий виртуальной лаборатории</h2><p>Текущий режим: <b>${esc((modes.find(m=>m.id===practiceMode)||modes[0]).label)}</b>. Результаты обучения сохраняются локально; режимы тренировки и экзамена оценивают штрафы.</p></div><div class="mode-select">${modes.map(m=>`<button type="button" class="mode-opt ${m.id===practiceMode?'on':''}" data-practice-mode="${m.id}"><b>${esc(m.label)}</b><small>${esc(m.description)}</small></button>`).join('')}</div>`;
 list.innerHTML=catalog.map((s,i)=>{const best=p[s.id]?.best;return`<article class="card practice-scenario"><header><span class="badge">Сценарий ${String(i+1).padStart(2,'0')}</span><h2>${esc(s.title)}</h2><p>${esc(s.description||s.brief||'Практическое задание в виртуальной 3D-лаборатории.')}</p></header><div class="scenario-status"><span>${best?`Лучший результат: ${best.score}% · ${best.passed?'зачтено':'не зачтено'}`:'Ещё не пройден'}</span><small>Попыток: ${p[s.id]?.attempts||0}</small></div><button type="button" class="btn primary" data-start-practice="${esc(s.id)}">Начать в режиме «${esc((modes.find(m=>m.id===practiceMode)||modes[0]).label)}»</button></article>`;}).join('');
}
function updateProgress(){
 const topics=NDTP.theoryTopics.map(t=>t.id),scs=scenarioList().map(s=>s.id),s=C.Scoring.overall(topics,scs),state=Store.get();
 const ring=$('#homeRing'),ringVal=$('#homeRingVal');if(ring)ring.style.strokeDashoffset=String(314.16-(314.16*s.score/100));if(ringVal)ringVal.textContent=s.score+'%';
 const put=(id,text)=>{const e=$('#'+id);if(e)e.textContent=text;};
 put('homeTheory',`${s.theory.done} из ${s.theory.total} тем`);put('homePractice',`${s.practice.passed} из ${s.practice.total} сценариев`);put('homeQuiz',state.quiz.best?`лучший результат ${state.quiz.best.score}%`:'нет попыток');
 const setbar=(id,p)=>{const e=$('#'+id);if(e)e.style.width=p+'%';};setbar('homeTheoryBar',s.theory.pct);setbar('homePracticeBar',s.practice.pct);setbar('homeQuizBar',s.quiz.pct);
 const next=$('#homeNext');if(next){const open=NDTP.theoryTopics.find(t=>!Store.theoryState(t.id).done);next.textContent=open?`Следующий шаг: ${open.num}. ${open.title}.`:`Курс теории завершён. Продолжайте практику и проверку знаний.`;}
 put('progressPct',s.score+'%');setbar('progressBar',s.score);
}
function fallbackThree(){if(window.THREE||window.__threeFallbackStarted)return;window.__threeFallbackStarted=true;const sources=['https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.min.js','https://unpkg.com/three@0.170.0/build/three.min.js','https://cdnjs.cloudflare.com/ajax/libs/three.js/0.170.0/three.min.js'];let i=0;function load(){if(i>=sources.length){UI.toast('warn','3D-библиотека недоступна','Браузер не загрузил локальную копию Three.js и внешние резервные адреса. Проверьте подключение или откройте курс без 3D-режима.');return;}const s=document.createElement('script');s.src=sources[i++];s.onload=()=>{window.__threeFallbackLoaded=true;bus.emit('three:ready');};s.onerror=load;document.head.appendChild(s);}load();}
C.onReady(()=>{
 renderHome();
 document.addEventListener('click',e=>{const mode=e.target.closest('[data-practice-mode]');if(mode){practiceMode=mode.dataset.practiceMode;renderPractice();return;}const start=e.target.closest('[data-start-practice]');if(start){Router.go('lab');if(NDTP.lab&&NDTP.lab.openScenario)NDTP.lab.openScenario(start.dataset.startPractice);if(window.__ndtp?.setMode)window.__ndtp.setMode(practiceMode);return;}const openTopic=e.target.closest('[data-open-topic]');if(openTopic){Router.go('theory');NDTP.theory.open(openTopic.dataset.openTopic);return;}const openScenario=e.target.closest('[data-open-scenario]');if(openScenario){Router.go('lab');if(NDTP.lab&&NDTP.lab.openScenario)NDTP.lab.openScenario(openScenario.dataset.openScenario);}});
 Router.start();if(!window.THREE)fallbackThree();
 const debug=()=>{if(location.search.includes('debug=1'))console.info('[NDTP] ready',NDTP.theoryTopics.length,'topics,',NDTP.quizQuestions.length,'questions');};debug();
});
bus.on('store:change',()=>{updateProgress();renderPractice();});bus.on('store:reset',()=>{renderHome();if(NDTP.results)NDTP.results.render();});
NDTP.app={renderHome,updateProgress,scenarioList};})();
