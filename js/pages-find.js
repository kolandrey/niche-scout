// Раздел «Найти нишу»: поиск ниш, конкуренты, массовый анализ, анализ ниши, ключевые слова, контент-план, база.
import { rpmFor, fmtMoney, chunk, guessLang, h, $, fmt, fmtX, fmtDur, fmtAge, fmtDate, toast, ytSuggest, translate, keywordsFromTitles, median, daysSince, uid, sum, parseRef } from './util.js';
import { store, settings, quota } from './store.js';
import * as yt from './yt.js';
import { CATEGORIES, LANGS, DEPTH, estimateUnits, runSearch, runCompetitors, runMass, videoMetrics, categorize } from './engine.js';
import { runNiche, nicheUnits, langName } from './niche.js';
import { pageHead, chipGroup, progressBox, resultsView, modal, ytV, ytC, videoGrid, channelGrid, addToLibrary } from './app.js';
import { channelGroups } from './results.js';
import { loadBase, matchBase } from './base.js';
import { TITLE_STARTS, RANDOM_NICHES, DEFAULT_TOPIC_KEYS } from './data.js';

const busy = { on: false };
async function guarded(box, fn) {
  if (busy.on) return toast('Уже идёт поиск — дождитесь окончания', 'err');
  busy.on = true;
  const p = progressBox();
  box.innerHTML = ''; box.append(p);
  try { return await fn(p.set); }
  catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'card' }, h('b', {}, 'Не получилось: '), e.message)); console.error(e); }
  finally { busy.on = false; p.remove(); }
}

// ===================== Поиск ниш =====================
export function searchPage(main) {
  const s = settings.get();
  main.append(pageHead('Поиск ниш', 'Найдём каналы и ролики, которые сейчас растут быстрее всех, — и покажем, куда заходить новичку.'));
  const q = h('textarea', { placeholder: 'Ключевые слова ниши или ссылка на ролик/канал конкурента.\nКаждая строка — отдельный запрос. Например:\nэлектромобили\nпро викингов' });
  if (sessionStorage.getItem('ns-q')) { q.value = sessionStorage.getItem('ns-q'); sessionStorage.removeItem('ns-q'); }
  const cats = new Set(JSON.parse(localStorage.getItem('ns-cats') || '["newViral","anomaly","viral","gem","fast"]'));
  const catBox = h('div', { class: 'cats' });
  const drawCats = () => {
    catBox.innerHTML = '';
    for (const c of CATEGORIES) catBox.append(h('div', { class: 'cat' + (cats.has(c.id) ? ' on' : ''), onclick: () => { cats.has(c.id) ? cats.delete(c.id) : cats.add(c.id); localStorage.setItem('ns-cats', JSON.stringify([...cats])); drawCats(); } },
      h('span', { class: 'ck' }), h('span', { class: 'ico' }, c.icon), h('b', {}, c.name), h('p', {}, c.desc)));
  };
  drawCats();
  const period = chipGroup([['any', 'Любой'], ['day', 'Сегодня'], ['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год']], 'month', { multi: false });
  const custom = h('span', { class: 'row', style: { display: 'none' } }, h('input', { type: 'number', placeholder: 'от, мин', style: { width: '90px' } }), h('input', { type: 'number', placeholder: 'до, мин', style: { width: '90px' } }));
  const dur = chipGroup([['any', 'Любая'], ['lt4', 'до 4 мин'], ['4-8', '4–8 мин'], ['8-20', '8–20 мин'], ['20-40', '20–40 мин'], ['gt20', '20+ мин'], ['gt40', '40+ мин'], ['custom', 'своя…']], 'gt20', { multi: false, onChange: (v) => { custom.style.display = v === 'custom' ? '' : 'none'; } });
  const type = chipGroup([['long', 'Длинные видео'], ['shorts', 'Shorts'], ['any', 'Всё']], 'long', { multi: false });
  const order = chipGroup([['relevance', 'По релевантности'], ['viewCount', 'По популярности'], ['date', 'Сначала новые']], 'relevance', { multi: false });
  const depth = chipGroup([['fast', 'Быстро'], ['normal', 'Обычно'], ['deep', 'Глубоко']], 'normal', { multi: false, onChange: () => upd() });
  const langs = chipGroup(LANGS, s.langs, { onChange: () => { upd(); prev.innerHTML = ''; } });
  // предпросмотр перевода: можно поправить запрос на каждом языке до поиска (как у Forge Radar)
  const prev = h('div');
  let prevSubs = null;
  async function preview() {
    if (!lines().length) return toast('Введите хотя бы одно слово', 'err');
    const ls = langs.value().length ? langs.value() : ['ru'];
    prev.innerHTML = ''; prev.append(h('p', { class: 'hint' }, 'Перевожу…'));
    const rows = [];
    for (const line of lines()) {
      if (parseRef(line)?.type && parseRef(line).type !== 'text') continue;
      const cells = [];
      for (const l of ls) cells.push({ lang: l, src: line, inp: h('input', { value: trans.checked ? await translate(line, l) : line }) });
      rows.push({ line, cells });
    }
    prev.innerHTML = '';
    const tb = h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, h('b', {}, r.line)), r.cells.map((c) => h('td', {}, c.inp)))));
    prev.append(h('div', { class: 'card', style: { marginTop: '10px' } }, h('div', { class: 'row' }, h('b', { style: { flex: 1 } }, 'Запросы по языкам — поправьте, если перевод неточный'), h('button', { class: 'btn sm ghost', onclick: () => { prev.innerHTML = ''; prevSubs = null; } }, 'Убрать')),
      h('div', { class: 'tscroll' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, h('th', {}, 'Запрос'), ls.map((l) => h('th', {}, l.toUpperCase())))), tb))));
    prevSubs = () => rows.flatMap((r) => r.cells.map((c) => ({ q: c.inp.value.trim(), lang: c.lang, src: c.src }))).filter((x) => x.q);
    prevSubs.key = lines().join('|') + '#' + ls.join(',');
  }
  const trans = h('input', { type: 'checkbox', checked: true });
  const region = h('input', { type: 'checkbox' });
  const est = h('div', { class: 'hint' });
  const results = h('div');
  const lines = () => q.value.split('\n').map((x) => x.trim()).filter(Boolean);
  function upd() {
    const n = Math.min(100, lines().length * Math.max(1, langs.value().length));
    const u = estimateUnits({ subqueries: n, depth: depth.value() });
    est.textContent = `${n} подпоисков из 100 · расход ≈ ${fmt(u)} ед. квоты (осталось ${fmt(quota.limit() - quota.used())})`;
  }
  const inBase = h('div', { class: 'hint', style: { marginTop: '6px' } });
  let ibT;
  const checkBase = () => { clearTimeout(ibT); ibT = setTimeout(async () => {
    const ls = lines().filter((l) => !parseRef(l) || parseRef(l).type === 'text');
    if (!ls.length) { inBase.innerHTML = ''; return; }
    const { vids } = await loadBase();
    inBase.innerHTML = '';
    for (const l of ls.slice(0, 5)) { const n = matchBase(vids, l).length; if (n >= 5) inBase.append(h('div', {}, `💡 В базе уже ${n} роликов по «${l}» — `, h('a', { href: '#/base', onclick: () => sessionStorage.setItem('ns-baseq', l) }, 'посмотреть бесплатно, без квоты'))); }
  }, 400); };
  q.addEventListener('input', () => { upd(); checkBase(); if (prevSubs) { prev.innerHTML = ''; prevSubs = null; } });
  const go = async () => {
    if (!lines().length) return toast('Введите хотя бы одно слово или ссылку', 'err');
    if (!cats.size) return toast('Отметьте хотя бы одну категорию', 'err');
    const cv = $$in(custom);
    const opts = { lines: lines(), categories: [...cats], period: period.value(), duration: dur.value(), type: type.value(), order: order.value(), depth: depth.value(), langs: langs.value().length ? langs.value() : ['ru'], translate: trans.checked, region: region.checked, custom: dur.value() === 'custom' ? [+cv[0].value || 0, +cv[1].value || 0] : null };
    if (prevSubs && prevSubs.key === lines().join('|') + '#' + opts.langs.join(',') && lines().every((l) => !parseRef(l) || parseRef(l).type === 'text')) opts.subqueries = prevSubs();
    const r = await guarded(results, (p) => runSearch(opts, p));
    if (r) showResult(results, r);
  };
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) go(); });

  const gen = generatorBox(q, upd);
  main.append(h('div', { class: 'card' },
    h('label', { class: 'f', style: { marginTop: 0 } }, 'Ключевые слова ниши или ссылка на ролик или канал конкурента'), q, inBase,
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn sm', onclick: () => { q.value = RANDOM_NICHES[Math.floor(Math.random() * RANDOM_NICHES.length)]; upd(); } }, '🎲 Случайная ниша'),
      h('button', { class: 'btn sm', onclick: () => gen.toggle() }, '✨ Генератор: тема + начало названия')),
    gen.el,
    h('label', { class: 'f' }, 'Категории, которые хотите найти'), catBox,
    h('p', { class: 'hint' }, 'Можно отметить несколько. В результатах будут все вкладки; первой откроется та, где есть находки.'),
    h('div', { class: 'grid2' },
      h('div', {}, h('label', { class: 'f' }, 'Период'), period, h('label', { class: 'f' }, 'Длительность'), dur, custom, h('label', { class: 'f' }, 'Тип'), type),
      h('div', {}, h('label', { class: 'f' }, 'Сортировка YouTube'), order, h('label', { class: 'f' }, 'Глубина поиска'), depth,
        h('p', { class: 'hint' }, 'Страниц выдачи на запрос: быстро — 1 (до 50 роликов), обычно — 3 (до 150), глубоко — 5 (до 250). Каналов проверяем 40 / 120 / 250.'))),
    h('label', { class: 'f' }, 'Искать на языках'), langs,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('label', {}, trans, ' Перевести запросы на каждый язык'), h('label', {}, region, ' Искать в стране языка')),
    prev,
    h('div', { class: 'row', style: { marginTop: '14px' } }, h('button', { class: 'btn', onclick: preview }, 'Перевести запросы'), h('button', { class: 'btn pri', onclick: go }, 'Искать'), h('span', { class: 'hint' }, 'Ctrl+Enter'), est)));
  upd();

  // Конкуренты
  const compIn = h('input', { placeholder: 'Ссылка на канал или видео, @имя или UC…', value: sessionStorage.getItem('ns-comp') || '' });
  sessionStorage.removeItem('ns-comp');
  const anySize = h('input', { type: 'checkbox' });
  main.append(h('div', { class: 'card', id: 'comp' },
    h('h3', {}, 'Конкуренты канала'),
    h('p', { class: 'hint' }, 'Найдём похожие каналы (по темам роликов и каналам, которые автор сам рекомендует) и проверим их каталоги. ≈ 700–900 ед. квоты.'),
    h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, compIn), h('button', { class: 'btn pri', onclick: async () => {
      if (!compIn.value.trim()) return;
      const r = await guarded(results, (p) => runCompetitors({ input: compIn.value.trim(), anySize: anySize.checked, depth: 'normal', langs: langs.value() }, p));
      if (r) showResult(results, r, 'channels');
    } }, 'Найти конкурентов')),
    h('label', { style: { display: 'block', marginTop: '8px' } }, anySize, ' Любой размер канала (иначе берём каналы с подписчиками от 0,1 до 5 раз от исходного)')));
  if (compIn.value) setTimeout(() => $('#comp')?.scrollIntoView({ behavior: 'smooth' }), 100);

  // Массовый анализ
  const massIn = h('textarea', { placeholder: 'По одной ссылке на строку, до 50' });
  const cnt = h('span', { class: 'hint' }, '0 шт.');
  massIn.addEventListener('input', () => { cnt.textContent = massIn.value.split('\n').filter((x) => x.trim()).length + ' шт.'; });
  main.append(h('div', { class: 'card' },
    h('h3', {}, 'Массовый анализ каналов'),
    h('p', { class: 'hint' }, 'Вставьте ссылки на каналы (до 50): ссылка на канал или видео, @имя или UC…. Откроем все каналы с последними роликами — дальше те же вкладки и фильтры. ≈ 3 ед. квоты на канал.'),
    massIn,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn pri', onclick: async () => {
      const inputs = massIn.value.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!inputs.length) return;
      const r = await guarded(results, (p) => runMass({ inputs }, p));
      if (r) showResult(results, r, 'channels');
    } }, 'Проанализировать'), cnt)));
  main.append(results);
}
const $$in = (el) => [...el.querySelectorAll('input')];

function showResult(box, r, tab) {
  box.innerHTML = '';
  box.append(h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, r.title), h('span', { class: 'hint' }, `${r.videos.filter((v) => !v.fromCatalog).length} роликов в выдаче · ${r.channels.length} каналов · потрачено ${fmt(r.units)} ед.` + (r.params?.savedUnits ? ` · сэкономлено ${fmt(r.params.savedUnits)} ед.` : '')), h('a', { class: 'btn sm', href: '#/result/' + r.id }, 'Открыть отдельно')),
    h('div', { style: { height: '12px' } }), resultsView(r, { initialTab: tab })));
  box.scrollIntoView({ behavior: 'smooth' });
}

function generatorBox(q, upd) {
  const s = settings.get();
  const el = h('div', { style: { display: 'none', marginTop: '10px' }, class: 'card' });
  const topicKeys = { ...DEFAULT_TOPIC_KEYS, ...s.topicKeys };
  const topics = s.topics.filter((t) => topicKeys[t]?.length);
  const tsel = h('select', {}, topics.map((t) => h('option', { value: t }, t)));
  const starts = s.titleStarts || TITLE_STARTS;
  const n = h('input', { type: 'number', value: 5, style: { width: '80px' } });
  el.append(h('p', { class: 'hint', style: { marginTop: 0 } }, 'Сочетает английские ключи темы с началами названий: «the rise of» + «roman empire». Темы и ключи — в «Ключевых словах».'),
    h('div', { class: 'row' }, tsel, n, h('button', { class: 'btn sm', onclick: () => {
      const keys = topicKeys[tsel.value] || [];
      const out = [];
      for (let i = 0; i < +n.value; i++) out.push(starts[Math.floor(Math.random() * starts.length)] + ' ' + keys[Math.floor(Math.random() * keys.length)]);
      q.value = [...new Set(out)].join('\n');
      upd();
    } }, 'Подставить запросы')));
  return { el, toggle: () => { el.style.display = el.style.display === 'none' ? '' : 'none'; } };
}

// ===================== Анализ ниши =====================
export async function nichePage(main, [id]) {
  main.append(pageHead('Анализ ниши', 'Дайте ссылку на канал из ниши — скажем, на каком языке заходить, где рынок переполнен и кто из новичков растёт.'));
  if (id) { const r = await store.get('searches', id); if (r) return main.append(nicheResult(r)); }
  const ch = h('input', { placeholder: 'Ссылка на канал, @имя или ролик', value: sessionStorage.getItem('ns-niche') || '' });
  sessionStorage.removeItem('ns-niche');
  const more = h('textarea', { placeholder: 'Ещё каналы этой ниши — по одному на строку (необязательно, но точнее)', style: { minHeight: '60px' } });
  const langs = chipGroup(LANGS.slice(0, 13), ['ru', 'en', 'es', 'pt', 'fr', 'de'], { onChange: () => upd() });
  const kw = chipGroup([['2', '2 темы'], ['3', '3 темы'], ['4', '4 темы']], '3', { multi: false, onChange: () => upd() });
  const NDEPTH = { normal: { pages: 2, chans: 50 }, deep: { pages: 3, chans: 150 } };
  const depth = chipGroup([['normal', 'Обычно — до 50 каналов на язык'], ['deep', 'Глубоко — до 150 каналов на язык']], 'normal', { multi: false, onChange: () => upd() });
  const est = h('span', { class: 'hint' });
  const upd = () => { const d = NDEPTH[depth.value()]; const u = nicheUnits(langs.value(), +kw.value(), d.pages, d.chans); const left = quota.limit() - quota.used(); est.textContent = `≈ ${fmt(u)} ед. квоты (осталось ${fmt(left)})` + (u > left ? ' — не хватит, уберите языки или темы' : ''); };
  const out = h('div');
  main.append(h('div', { class: 'card' },
    h('label', { class: 'f', style: { marginTop: 0 } }, 'Канал из ниши'), ch,
    h('label', { class: 'f' }, 'Ещё каналы этой ниши'), more,
    h('label', { class: 'f' }, 'Языки'), langs,
    h('label', { class: 'f' }, 'Сколько тем брать из названий'), kw,
    h('label', { class: 'f' }, 'Глубина'), depth,
    h('p', { class: 'hint' }, 'По каждому языку переводим темы, ищем ролики, отбираем каналы на этом языке и проверяем их каталоги. Обычно ≈ 700 ед. на язык, глубоко ≈ 1 200 ед. на язык: глубокий анализ на 5–6 языков требует 1–2 дополнительных ключей или делается за два дня.'),
    h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: async () => {
      const inputs = [ch.value, ...more.value.split('\n')].map((x) => x.trim()).filter(Boolean);
      if (!inputs.length) return toast('Дайте ссылку на канал', 'err');
      const r = await guarded(out, (p) => runNiche({ inputs, langs: langs.value(), kwCount: +kw.value(), pages: NDEPTH[depth.value()].pages, chansPerLang: NDEPTH[depth.value()].chans, depth: depth.value() }, p));
      if (r) { out.innerHTML = ''; out.append(nicheResult(r)); }
    } }, 'Начать анализ'), est)), out);
  upd();
}

const VCLS = { 'заходить первым': 'ok', 'заходить вторым': 'ok', 'шанс есть': 'warn', 'только со своей подачей': 'bad', 'слабый спрос': 'bad' };
export function nicheResult(r) {
  const root = h('div');
  root.append(h('div', { class: 'card' },
    h('div', { class: 'row' }, h('span', { class: 'pill ok' }, 'Готово'), h('span', { class: 'hint', style: { flex: 1 } }, `${r.title} · темы: ${r.keywords.join(', ')} · потрачено ${fmt(r.units)} ед. · ${fmtDate(r.at)}`)),
    h('h3', { style: { marginTop: '12px' } }, 'Вывод'), h('ul', { class: 'concl' }, r.conclusions.map((c) => h('li', {}, c))),
    aiBlock(r)));
  const tb = h('tbody');
  for (const v of r.verdicts) {
    const s = r.perLang[v.lang];
    tb.append(h('tr', {}, h('td', {}, h('b', {}, langName(v.lang))), h('td', {}, h('span', { class: 'pill ' + (VCLS[v.verdict] || '') }, v.verdict)), h('td', { class: 'score' }, v.score ?? '—'),
      h('td', {}, s.channels), h('td', {}, `${s.growing} растут / ${s.newcomers - s.growing} не растут`), h('td', {}, fmt(s.median)), h('td', {}, s.hits), h('td', {}, s.last30), h('td', {}, s.typicalDur ? fmtDur(Math.round(s.typicalDur)) : '—')));
  }
  root.append(h('div', { class: 'card' }, h('h3', {}, 'Языки'),
    h('div', { class: 'tscroll' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Язык', 'Вердикт', 'Оценка', 'Каналов в теме', 'Новички за 3 мес.', 'Медиана ролика', 'Хиты от 100 тыс.', 'Роликов за 30 дн.', 'Обычная длина'].map((x) => h('th', {}, x)))), tb))));
  const usable = r.verdicts.filter((v) => r.perLang[v.lang].channels > 0);
  if (usable.length) {
    const pickL = chipGroup(usable.map((v) => [v.lang, `${langName(v.lang)} · ${v.verdict}`]), usable.slice(0, 3).map((v) => v.lang));
    root.append(h('div', { class: 'card' }, h('h3', {}, 'Контент-план сразу на несколько языков'),
      h('p', { class: 'hint' }, 'Отметьте языки (лучше 3–4) — план составим сразу на все: на каждом языке — по роликам каналов этой ниши на этом языке, без соседних тем. ≈ 3 ед. квоты на канал.'),
      pickL, h('button', { class: 'btn pri', style: { marginTop: '10px' }, onclick: () => { if (pickL.value().length) makePlanFrom(r, pickL.value()); } }, 'Составить план на выбранные языки')));
  }
  for (const v of r.verdicts) {
    const s = r.perLang[v.lang];
    root.append(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, `Цифры: ${langName(v.lang)}`), h('span', { class: 'pill ' + (VCLS[v.verdict] || '') }, v.verdict), h('span', { class: 'score' }, v.score ?? '—'),
        h('button', { class: 'btn sm', onclick: () => makePlanFrom(r, [v.lang]) }, 'Составить контент-план')),
      h('p', { class: 'hint' }, 'Запросы: ' + s.queries.join(' · ')),
      h('div', { class: 'kpis' }, [['Каналов в теме', s.channels], ['Новичков за 3 мес.', s.newcomers], ['Растут', s.growing], ['Роликов на тему', s.videos], ['Просмотров всего', fmt(s.totalViews)], ['Медиана ролика', fmt(s.median)], ['Хиты от 100 тыс.', s.hits], ['Роликов за 30 дней', s.last30], ['Обычная длина', s.typicalDur ? fmtDur(Math.round(s.typicalDur)) : '—'], ['Доля Shorts', Math.round(s.shortsShare * 100) + '%']].map(([k, x]) => h('div', { class: 'kpi' }, h('small', {}, k), h('b', {}, x)))),
      s.examples.length ? h('div', {}, h('h4', {}, 'Примеры каналов'), h('div', { class: 'list' }, s.examples.map((c) => h('div', { class: 'it' }, h('div', { class: 'grow' }, h('a', { href: ytC(c.id), target: '_blank' }, h('b', {}, c.title)), ' · ', fmt(c.subs), ' подп.', c.best ? h('div', { class: 'hint' }, h('a', { href: ytV(c.best.id), target: '_blank' }, c.best.title), ' — лучший ролик: ', fmt(c.best.views)) : null))))) : null,
      s.growingList.length ? h('div', {}, h('h4', {}, `Растущие новички (${s.growingList.length})`), h('div', { class: 'list' }, s.growingList.map((c) => h('div', { class: 'it' }, h('div', { class: 'grow' }, h('a', { href: ytC(c.id), target: '_blank' }, h('b', {}, c.title)), ` · ${fmt(c.subs)} подп. · ${c.videoCount} роликов · на теме ${fmtAge(c.ageDays)} · свежие набирают ${fmt(c.recentMedian)}`, c.best ? h('div', { class: 'hint' }, h('a', { href: ytV(c.best.id), target: '_blank' }, c.best.title), ' — ', fmt(c.best.views)) : null))))) : null));
  }
  return root;
}

function aiBlock(r) {
  const s = settings.get();
  const box = h('div', { style: { marginTop: '10px' } });
  if (r.aiText) { box.append(h('h4', {}, 'Текст ИИ по цифрам'), h('div', { style: { whiteSpace: 'pre-wrap' } }, r.aiText)); return box; }
  if (!s.anthropicKey) { box.append(h('p', { class: 'hint' }, 'Вывод выше посчитан по формулам — бесплатно. Человеческий текст от ИИ можно включить, добавив ключ Claude API в «Настройках» (платно, ≈ 1–3 цента за анализ).')); return box; }
  box.append(h('button', { class: 'btn sm', onclick: async (e) => {
    e.target.disabled = true; e.target.textContent = 'ИИ пишет…';
    try {
      const data = r.verdicts.map((v) => ({ язык: langName(v.lang), вердикт: v.verdict, оценка: v.score, ...pick(r.perLang[v.lang]) }));
      r.aiText = await askClaude(`Ты аналитик YouTube-ниш. Тема: ${r.keywords.join(', ')}. Вот цифры по языкам (JSON):\n${JSON.stringify(data)}\n\nНапиши по-русски 4–6 коротких пунктов: на каком языке заходить первым и почему, что вторым, где рынок переполнен, как выделиться (длина, подача). Только выводы из цифр, без воды.`);
      await store.put('searches', r);
      box.innerHTML = ''; box.append(h('h4', {}, 'Текст ИИ по цифрам'), h('div', { style: { whiteSpace: 'pre-wrap' } }, r.aiText));
    } catch (err) { toast(err.message, 'err'); e.target.disabled = false; e.target.textContent = 'Написать вывод ИИ (платно)'; }
  } }, 'Написать вывод ИИ (платно, ≈ 2 цента)'));
  return box;
}
const pick = (s) => ({ каналов: s.channels, новичков: s.newcomers, растут: s.growing, роликов: s.videos, медиана: Math.round(s.median), хитов100к: s.hits, за30дней: s.last30, обычнаяДлинаСек: Math.round(s.typicalDur || 0), доляShorts: Math.round(s.shortsShare * 100) });

export async function askClaude(prompt, maxTokens = 1200) {
  const key = settings.get().anthropicKey;
  if (!key) throw new Error('Нет ключа Claude API в настройках');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: settings.get().aiModel || 'claude-sonnet-5-5', max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Claude API: ' + (j.error?.message || r.status));
  return j.content.map((c) => c.text || '').join('');
}

async function makePlanFrom(r, langs) {
  const groups = langs.map((lang) => {
    const s = r.perLang[lang];
    const ids = [...new Set([...s.growingList.map((c) => c.id), ...s.examples.map((c) => c.id)])].slice(0, 10);
    return { lang, competitors: ids.map((id) => ytC(id)), topic: s.queries };
  });
  const plan = { id: uid(), name: `${r.keywords[0]} — ${langs.map((l) => langName(l)).join(', ')}`, groups, myChannel: settings.get().myChannel, days: '90', createdAt: Date.now() };
  await store.put('plans', plan);
  sessionStorage.setItem('ns-autobuild', plan.id);
  location.hash = '#/content-plan/' + plan.id;
}

// ===================== Ключевые слова =====================
export function keywordsPage(main) {
  const s = settings.get();
  main.append(pageHead('Ключевые слова', 'Что ищут зрители, стоит ли брать фразу, ваши темы и начала названий для генератора.'));
  const q = h('input', { placeholder: 'Тема, например: древний Рим' });
  const hl = chipGroup([['ru', 'RU'], ['en', 'EN'], ['es', 'ES'], ['pt', 'PT'], ['de', 'DE'], ['fr', 'FR']], 'ru', { multi: false });
  const deep = h('input', { type: 'checkbox', checked: true });
  const out = h('div');
  const MODS = {
    ru: ['как', 'почему', 'что', 'кто', 'когда', 'где', 'зачем', 'история', 'правда', 'тайны', 'факты', 'документальный', 'для сна', 'лекция', 'все серии'],
    en: ['how', 'why', 'what', 'who', 'when', 'where', 'history of', 'the truth about', 'secrets of', 'facts about', 'documentary', 'for sleep', 'explained', 'full'],
  };
  const ALPHA = { ru: 'абвгдежзиклмнопрстуфхцчшэюя', uk: 'абвгдежзиклмнопрстуфхцчшюя' };
  const find = async () => {
    if (!q.value.trim()) return;
    out.innerHTML = ''; const p = progressBox(); out.append(p);
    const base = q.value.trim(), L = hl.value();
    const set = new Map();
    const add = (arr) => arr.forEach((x) => set.set(x, (set.get(x) || 0) + 1));
    const mods = MODS[L] || MODS.en;
    const seeds = [base, ...mods.map((m) => (/^(для сна|документальный|лекция|все серии|documentary|for sleep|explained|full)$/.test(m) ? base + ' ' + m : m + ' ' + base))];
    if (deep.checked) seeds.push(...(ALPHA[L] || 'abcdefghijklmnoprstuvwy').split('').map((l) => base + ' ' + l));
    let i = 0;
    for (const m of seeds) { i++; p.set(`Подсказки ${i} из ${seeds.length}: ${m}`); add(await ytSuggest(m, L)); }
    p.remove();
    const phrases = [...set].sort((a, b) => b[1] - a[1]);
    if (!phrases.length) return out.append(h('div', { class: 'empty' }, 'YouTube не дал подсказок — попробуйте короче.'));
    // «новое»: фразы, которых не было при прошлой проверке этой темы
    const histKey = 'ns-kwhist:' + L + ':' + base.toLowerCase();
    const hist = JSON.parse(localStorage.getItem(histKey) || 'null');
    const isNew = (ph) => hist && !hist.list.includes(ph);
    localStorage.setItem(histKey, JSON.stringify({ at: hist?.at || Date.now(), list: [...new Set([...(hist?.list || []), ...phrases.map((x) => x[0])])] }));
    const rows = phrases.map(([ph, n]) => ({ ph, n, chk: h('input', { type: 'checkbox' }), cells: [h('td'), h('td'), h('td'), h('td'), h('td')], note: h('div', { class: 'hint' }) }));
    const tb = h('tbody');
    const rpm = (ph) => fmtMoney(rpmFor(L, ph));
    async function rate(r) {
      r.cells[0].textContent = '…';
      try {
        const x = await ratePhrase(r.ph, L);
        r.cells[0].textContent = fmt(x.demand);
        r.cells[1].textContent = `${fmt(x.compSubs)} · ≥1 млн: ${x.bigShare}% (${x.withSubs} из ${x.total})`;
        r.cells[2].textContent = x.open + '%'; r.cells[3].textContent = x.exact + '%'; r.cells[4].textContent = x.fresh + '%';
        r.note.innerHTML = '';
        if (x.exact <= 10) r.note.append(h('div', {}, 'Дословно эту фразу в названиях почти не пишут — поставьте её в название как есть'));
        if (x.fresh <= 10) r.note.append(h('div', {}, 'Выдача старая: новое видео может занять место'));
        if (x.open >= 30) r.note.append(h('div', {}, 'Открыто для новичков: маленькие и молодые каналы здесь набирают'));
        if (x.bigShare >= 40) r.note.append(h('div', {}, 'В выдаче много гигантов (1 млн+) — пробиться трудно'));
        r.rated = true;
      } catch (e) { r.cells[0].textContent = e.message; }
    }
    for (const r of rows) {
      r.cells[0].append(h('button', { class: 'btn sm', onclick: () => rate(r) }, 'Оценить (≈100 ед.)'));
      tb.append(h('tr', {}, h('td', {}, r.chk), h('td', { style: { maxWidth: '380px' } }, r.ph, isNew(r.ph) ? h('span', { class: 'pill acc', style: { marginLeft: '6px' } }, 'новое') : null, r.note),
        h('td', {}, r.n), ...r.cells, h('td', {}, rpm(r.ph))));
    }
    const newN = rows.filter((r) => isNew(r.ph)).length;
    const head = ['', 'Фраза', 'Частота', 'Спрос', 'Конкуренция', 'Открытость', 'Точная фраза', 'Свежесть', 'Доход с 1000 просм. ≈'];
    const tips = ['', '', 'Сколько запросов к подсказкам вернули эту фразу: чем больше, тем чаще её набирают.',
      'Сколько обычно набирают ролики, которые YouTube показывает первыми по фразе (20 первых, медиана). Чем больше — тем больше людей смотрят тему.',
      'Типичное число подписчиков у каналов из первых 20 видео и доля каналов с 1 млн+ подписчиков; в скобках — у скольких каналов число подписчиков известно.',
      'Доля видео из первых 20, чей канал маленький (до 50 тыс.) или молодой (до 180 дней) и при этом просмотров в 3+ раза больше, чем подписчиков.',
      'Сколько роликов из 20 первых взяли эту фразу в название слово в слово. Мало — фраза свободна: ваш ролик с ней в названии заметнее.',
      'Доля вышедших за последние 90 дней среди первых 20 видео.',
      'Грубая оценка: сколько YouTube платит автору за 1000 просмотров на этом языке и в этой теме (по открытым отчётам авторов). Для России почти не монетизируется.'];
    out.append(
      h('p', { class: 'hint' }, `${rows.length} фраз без повторов · запросов: ${seeds.length}. Подсказки — бесплатно, оценка фразы — ≈100 ед. квоты.`),
      hist ? h('p', { class: 'hint' }, newN ? `С ${fmtDate(hist.at)} в подсказках появилось новых фраз: ${newN} — они помечены «новое».` : `С ${fmtDate(hist.at)} новых фраз в подсказках нет.`) : null,
      h('div', { class: 'row', style: { margin: '8px 0' } },
        h('button', { class: 'btn sm', onclick: async (e) => { const b = e.target; b.disabled = true; const list = rows.filter((r) => !r.rated).slice(0, 10); let k = 0; for (const r of list) { k++; b.textContent = `Оцениваем ${k} из ${list.length}…`; await rate(r); } b.textContent = 'Оценено'; } }, 'Оценить первые 10 (≈1 000 ед.)'),
        h('button', { class: 'btn sm', onclick: () => rows.forEach((r) => { r.chk.checked = true; }) }, 'Выбрать все'),
        h('button', { class: 'btn sm pri', onclick: () => { const sel = rows.filter((r) => r.chk.checked).map((r) => r.ph); if (!sel.length) return toast('Отметьте фразы', 'err'); sessionStorage.setItem('ns-q', sel.join('\n')); location.hash = '#/'; } }, 'Искать по выбранным'),
        h('button', { class: 'btn sm', onclick: () => { const sel = rows.filter((r) => r.chk.checked); navigator.clipboard.writeText((sel.length ? sel : rows).map((r) => r.ph).join('\n')); toast('Скопировано'); } }, 'Копировать')),
      h('div', { class: 'tscroll' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, head.map((x, j) => h('th', { title: tips[j] }, x, tips[j] ? ' ⓘ' : '')))), tb)));
  };
  q.addEventListener('keydown', (e) => e.key === 'Enter' && find());
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Что ищут зрители: подсказки YouTube'),
    h('p', { class: 'hint', style: { marginTop: 0 } }, 'Напишите тему — покажем, какие фразы по ней набирают зрители и стоит ли их брать.'),
    h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, q), hl, h('button', { class: 'btn pri', onclick: find }, 'Найти фразы')),
    h('label', { style: { display: 'block', marginTop: '8px' } }, deep, ' Глубже: добавить буквы алфавита (≈ 40 запросов к подсказкам, бесплатно)'), out));

  // темы и ключи
  const topicKeys = { ...DEFAULT_TOPIC_KEYS, ...s.topicKeys };
  const tbox = h('div', { class: 'list' });
  const drawTopics = () => {
    tbox.innerHTML = '';
    for (const t of settings.get().topics) {
      const inp = h('input', { value: (topicKeys[t] || []).join(', '), placeholder: 'английские ключи через запятую' });
      inp.addEventListener('change', () => { topicKeys[t] = inp.value.split(',').map((x) => x.trim()).filter(Boolean); settings.set({ topicKeys }); toast('Сохранено'); });
      tbox.append(h('div', { class: 'it' }, h('b', { style: { width: '180px' } }, t), h('div', { class: 'grow' }, inp), h('button', { class: 'btn sm ghost', onclick: () => { settings.set({ topics: settings.get().topics.filter((x) => x !== t) }); drawTopics(); } }, '✕')));
    }
  };
  drawTopics();
  const nt = h('input', { placeholder: 'Новая тема' });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Ваши темы и их ключи'), h('p', { class: 'hint' }, 'Ключи тем подставляются в генератор в «Поиске ниш»: начала названий сочетаются с английскими ключами.'), tbox,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('div', { style: { flex: 1 } }, nt), h('button', { class: 'btn', onclick: () => { if (nt.value.trim()) { settings.set({ topics: [...settings.get().topics, nt.value.trim()] }); nt.value = ''; drawTopics(); } } }, 'Добавить тему'))));

  const starts = h('textarea', { style: { minHeight: '200px' } });
  starts.value = (s.titleStarts || TITLE_STARTS).join('\n');
  main.append(h('div', { class: 'card' }, h('h3', {}, `Начала названий (${(s.titleStarts || TITLE_STARTS).length})`), h('p', { class: 'hint' }, 'По одному на строку. Сочетаются с английскими ключами тем: «the rise of» + «roman empire».'), starts,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => { settings.set({ titleStarts: starts.value.split('\n').map((x) => x.trim()).filter(Boolean) }); toast('Сохранено'); } }, 'Сохранить'), h('button', { class: 'btn ghost', onclick: () => { settings.set({ titleStarts: null }); starts.value = TITLE_STARTS.join('\n'); } }, 'Вернуть стандартные'))));
}

// Оценка фразы по выдаче (первые 20 видео): спрос, конкуренция, открытость, точная фраза, свежесть
export async function ratePhrase(phrase, lang) {
  const r = await yt.search({ q: phrase, lang, maxResults: 20 });
  const vids = (await yt.videos(r.ids)).slice(0, 20);
  const chans = await yt.channels(vids.map((v) => v.channelId));
  const cm = new Map(chans.map((c) => [c.id, c]));
  const total = vids.length || 1;
  const withSubs = vids.filter((v) => cm.get(v.channelId)?.subs != null);
  const pct = (n, d = total) => Math.round((n / Math.max(1, d)) * 100);
  const open = vids.filter((v) => { const c = cm.get(v.channelId); if (c?.subs == null) return false; const young = c.createdAt && daysSince(c.createdAt) <= 180; return (c.subs <= 50000 || young) && v.views >= 3 * Math.max(1, c.subs); });
  const low = phrase.toLowerCase();
  await yt.saveToBase(vids, chans);
  return {
    demand: median(vids.map((v) => v.views)) || 0,
    compSubs: median(withSubs.map((v) => cm.get(v.channelId).subs)) || 0,
    bigShare: pct(withSubs.filter((v) => cm.get(v.channelId).subs >= 1e6).length, withSubs.length), withSubs: withSubs.length, total: vids.length,
    open: pct(open.length, withSubs.length), exact: pct(vids.filter((v) => v.title.toLowerCase().includes(low)).length), fresh: pct(vids.filter((v) => daysSince(v.publishedAt) <= 90).length),
  };
}

// ===================== Контент-план =====================
// План = одна или несколько групп «язык + конкуренты». Старые планы (без групп) читаются как одна группа.
const groupsOf = (plan) => plan.groups || [{ lang: plan.lang || '', competitors: plan.competitors || [], topic: null }];

export async function planPage(main, [id]) {
  main.append(pageHead('Контент-план', 'Что снять, как назвать и что показать на обложке — по роликам, которые сейчас залетают у ваших конкурентов.'));
  const plans = (await store.all('plans')).sort((a, b) => b.createdAt - a.createdAt);
  const name = h('input', { placeholder: 'Название папки, например: Рим — EN' });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Папки планов'),
    plans.length ? h('div', { class: 'chips', style: { marginBottom: '10px' } }, plans.map((p) => h('a', { class: 'chip' + (p.id === id ? ' on' : ''), href: '#/content-plan/' + p.id }, p.name))) : h('p', { class: 'hint' }, 'Папок пока нет. Создайте или нажмите «Составить контент-план» в анализе ниши.'),
    h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, name), h('button', { class: 'btn', onclick: async () => { const p = { id: uid(), name: name.value.trim() || 'План', groups: [{ lang: '', competitors: [] }], myChannel: settings.get().myChannel, createdAt: Date.now() }; await store.put('plans', p); location.hash = '#/content-plan/' + p.id; } }, 'Создать папку'))));
  const plan = plans.find((p) => p.id === id);
  if (!plan) return;
  plan.groups = groupsOf(plan);
  const multi = plan.groups.length > 1;
  const editors = plan.groups.map((g) => {
    const ta = h('textarea', { placeholder: 'Каналы конкурентов — по одному на строку (ссылка, @имя, UC…)' });
    ta.value = g.competitors.join('\n');
    const lang = h('select', { style: { width: '220px' } }, h('option', { value: '' }, 'язык: как у роликов'), LANGS.map(([v, l]) => h('option', { value: v, selected: g.lang === v }, l)));
    return { g, ta, lang };
  });
  const my = h('input', { value: plan.myChannel || '', placeholder: 'Ваш канал (необязательно) — чтобы не предлагать уже снятые темы' });
  const days = chipGroup([['30', '30 дней'], ['90', '90 дней'], ['180', '180 дней'], ['365', 'Год']], plan.days || '90', { multi: false });
  const out = h('div');
  const build = async () => {
    editors.forEach((e) => { e.g.competitors = e.ta.value.split('\n').map((x) => x.trim()).filter(Boolean); e.g.lang = e.lang.value; });
    plan.myChannel = my.value.trim(); plan.days = days.value();
    delete plan.competitors; delete plan.lang;
    await store.put('plans', plan);
    const r = await guarded(out, (p) => buildPlan(plan, p));
    if (r) { plan.result = r; plan.aiText = {}; await store.put('plans', plan); out.innerHTML = ''; out.append(planView(plan)); }
  };
  main.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, plan.name), h('button', { class: 'btn sm danger', onclick: async () => { if (confirm('Удалить папку плана?')) { await store.del('plans', plan.id); location.hash = '#/content-plan'; } } }, 'Удалить папку')),
    ...editors.map((e) => h('div', {}, h('div', { class: 'row', style: { marginTop: '12px' } }, h('label', { class: 'f', style: { margin: 0, flex: 1 } }, multi ? 'Конкуренты: ' + (e.g.lang ? langName(e.g.lang) : 'без языка') : 'Конкуренты'), e.lang), h('div', { style: { height: '6px' } }), e.ta,
      e.g.topic?.length ? h('p', { class: 'hint' }, 'Тема ниши: ' + e.g.topic.join(' · ') + ' — идеи вне темы отсеиваем') : null)),
    h('label', { class: 'f' }, 'Мой канал'), my, h('label', { class: 'f' }, 'Смотреть ролики за'), days,
    h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn pri', onclick: build }, multi ? `Составить план на ${plan.groups.length} языка` : 'Составить план'), h('span', { class: 'hint' }, '≈ 3 ед. квоты на канал — почти бесплатно'))), out);
  if (sessionStorage.getItem('ns-autobuild') === plan.id) { sessionStorage.removeItem('ns-autobuild'); build(); }
  else if (plan.result) out.append(planView(plan));
}

async function buildPlan(plan, onProgress) {
  let mine = [];
  if (plan.myChannel) { onProgress('Мой канал'); const r = await yt.resolve(plan.myChannel).catch(() => null); if (r?.channel) mine = await yt.videos(await yt.uploads(r.channel, 50)); }
  const myWords = new Set(keywordsFromTitles(mine.map((v) => v.title), 40));
  const groups = [];
  for (const g of groupsOf(plan)) {
    if (!g.competitors.length) continue;
    const tag = g.lang ? langName(g.lang) + ': ' : '';
    groups.push({ lang: g.lang, ...(await buildGroup(g, +plan.days, myWords, (m) => onProgress(tag + m))) });
  }
  if (!groups.length) throw new Error('Добавьте хотя бы один канал конкурента');
  return { at: Date.now(), groups };
}

async function buildGroup(g, days, myWords, onProgress) {
  const chans = [];
  for (const raw of g.competitors.slice(0, 30)) {
    onProgress('канал ' + raw);
    const r = await yt.resolve(raw).catch(() => null);
    if (r?.channel) chans.push(r.channel);
  }
  if (!chans.length) return { channels: [], ideas: [], keywords: [], starts: [], patterns: {}, cadence: 0, empty: true };
  const all = [];
  for (const c of chans) {
    onProgress('ролики ' + c.title);
    const vids = await yt.videos(await yt.uploads(c, 50));
    const base = vids.filter((v) => !v.isShort);
    c.medianViews = median((base.length >= 3 ? base : vids).map((v) => v.views)) || 1;
    vids.forEach((v) => { v.m = videoMetrics(v, c); });
    all.push(...vids);
  }
  const recent = all.filter((v) => daysSince(v.publishedAt) <= days);
  let hits = recent.filter((v) => (v.m.outlier || 0) >= 1.5).sort((a, b) => b.m.outlier - a.m.outlier);
  // «без соседних тем»: оставляем ролики, где есть слово темы ниши (если таких хватает)
  let topicFiltered = false;
  if (g.topic?.length) {
    const stems = [...new Set(g.topic.flatMap((q) => q.toLowerCase().split(/[\s,.:;!?«»"()]+/)).filter((w) => w.length > 3))].map((w) => w.slice(0, Math.max(4, w.length - 2)));
    const onTopic = hits.filter((v) => { const t = v.title.toLowerCase(); return stems.some((st) => t.includes(st)); });
    if (onTopic.length >= 5) { hits = onTopic; topicFiltered = true; }
  }
  const ideas = hits.filter((v) => !keywordsFromTitles([v.title], 3).some((k) => myWords.has(k))).slice(0, 40);
  const starts = new Map();
  hits.forEach((v) => { const w = v.title.toLowerCase().split(/\s+/).slice(0, 3).join(' '); starts.set(w, (starts.get(w) || 0) + 1); });
  return {
    channels: chans.map((c) => ({ id: c.id, title: c.title, subs: c.subs, median: c.medianViews })),
    ideas: ideas.map(({ snaps, ...v }) => v), keywords: keywordsFromTitles(hits.map((v) => v.title), 15), topicFiltered,
    starts: [...starts].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 10),
    patterns: {
      question: share(hits, (t) => /\?/.test(t)), numbers: share(hits, (t) => /\d/.test(t)), caps: share(hits, (t) => /\b[A-ZА-ЯЁ]{4,}\b/.test(t)),
      colon: share(hits, (t) => /[:|—-]/.test(t)), avgLen: Math.round(median(hits.map((v) => v.title.length)) || 0),
    },
    durHits: median(hits.filter((v) => !v.isShort).map((v) => v.duration)),
    durAll: median(recent.filter((v) => !v.isShort).map((v) => v.duration)),
    cadence: recent.length / Math.max(1, chans.length) / (days / 7),
  };
}
const share = (vs, f) => (vs.length ? Math.round((vs.filter((v) => f(v.title)).length / vs.length) * 100) : 0);

function planView(plan) {
  const res = plan.result.groups ? plan.result : { groups: [{ lang: plan.lang || '', ...plan.result }] };
  if (typeof plan.aiText === 'string') plan.aiText = { [res.groups[0].lang || '']: plan.aiText };
  plan.aiText = plan.aiText || {};
  const root = h('div');
  const multi = res.groups.length > 1;
  const body = h('div');
  const drawGroup = (gr) => {
    body.innerHTML = '';
    if (gr.empty) { body.append(h('div', { class: 'card empty' }, 'Не нашёл каналов конкурентов для этого языка.')); return; }
    const p = gr.patterns;
    body.append(h('div', { class: 'card' }, h('h3', {}, 'Что работает у конкурентов' + (gr.lang ? ' — ' + langName(gr.lang) : '')),
      h('div', { class: 'kpis' }, [['Залетевших роликов', gr.ideas.length], ['Длина у залётов', gr.durHits ? fmtDur(Math.round(gr.durHits)) : '—'], ['Длина у всех', gr.durAll ? fmtDur(Math.round(gr.durAll)) : '—'], ['Роликов в неделю на канал', gr.cadence.toFixed(1)], ['Вопрос в названии', p.question + '%'], ['Цифры в названии', p.numbers + '%'], ['КАПС-слово', p.caps + '%'], ['Двоеточие/тире', p.colon + '%'], ['Длина названия', p.avgLen + ' симв.']].map(([k, x]) => h('div', { class: 'kpi' }, h('small', {}, k), h('b', {}, x)))),
      h('p', {}, h('b', {}, 'Слова залётов: '), gr.keywords.join(', ')),
      gr.starts.length ? h('p', {}, h('b', {}, 'Повторяющиеся начала названий: '), gr.starts.map(([w, n]) => `«${w}…» ×${n}`).join(', ')) : null,
      h('p', { class: 'hint' }, 'Ниже — темы, которые залетели (×1,5 и больше к обычному ролику канала) и которых ещё нет у вас' + (gr.topicFiltered ? ', только по теме ниши' : '') + '. Сделайте свою версию: тема та же, подача и название — свои. Обложку смотрите как образец композиции, не копируйте.'),
      planAi(plan, gr)));
    body.append(h('div', { class: 'card' }, h('h3', {}, 'Идеи для роликов'), gr.ideas.length ? videoGrid(gr.ideas, new Map(gr.channels.map((c) => [c.id, { ...c, medianViews: c.median }]))) : h('div', { class: 'empty' }, 'За этот период у конкурентов нет залётов — возьмите период длиннее.')));
  };
  if (multi) {
    const tabs = h('div', { class: 'tabs' });
    const btns = res.groups.map((gr, i) => h('button', { class: i ? '' : 'on', onclick: () => { btns.forEach((b) => { b.className = ''; }); btns[i].className = 'on'; drawGroup(gr); } }, (gr.lang ? langName(gr.lang) : 'Без языка'), h('span', { class: 'n' }, gr.ideas.length)));
    tabs.append(...btns);
    root.append(tabs);
  }
  root.append(body);
  drawGroup(res.groups[0]);
  return root;
}

function planAi(plan, gr) {
  const key = gr.lang || '';
  const box = h('div');
  const show = () => { box.innerHTML = ''; box.append(h('h4', {}, 'План от ИИ'), h('div', { style: { whiteSpace: 'pre-wrap' } }, plan.aiText[key])); };
  if (plan.aiText[key]) { show(); return box; }
  if (!settings.get().anthropicKey) { box.append(h('p', { class: 'hint' }, 'Готовые названия и описания обложек от ИИ — после добавления ключа Claude API в «Настройках» (платно, ≈ 2–5 центов за план на один язык).')); return box; }
  box.append(h('button', { class: 'btn sm', onclick: async (e) => {
    e.target.disabled = true; e.target.textContent = 'ИИ пишет…';
    try {
      const list = gr.ideas.slice(0, 25).map((v) => `${v.title} — ${fmt(v.views)} просм., залёт ×${v.m.outlier.toFixed(1)}`).join('\n');
      plan.aiText[key] = await askClaude(`Ты сценарист YouTube. Язык канала: ${gr.lang ? langName(gr.lang) : 'как у роликов'}. Вот ролики конкурентов, которые залетели:\n${list}\n\nСоставь контент-план на 10 роликов: для каждого — тема (своя, не копия), 2 варианта названия на языке канала, что показать на обложке (кратко), почему должно сработать (1 строка). По-русски, кроме названий.`, 2500);
      await store.put('plans', plan);
      show();
    } catch (err) { toast(err.message, 'err'); e.target.disabled = false; e.target.textContent = 'План от ИИ (платно)'; }
  } }, 'План от ИИ на этот язык (платно, ≈ 3 цента)'));
  return box;
}

// ===================== База ниш =====================
export async function basePage(main, [sub] = []) {
  main.append(pageHead('База ниш', 'Все ролики и каналы, которые приносили ваши поиски, радары и слежка. Поиск здесь не делает запросов к YouTube и не тратит квоту.'));
  const B = await loadBase({ fresh: true });
  const vids = B.vids, chans = B.chans;
  const cm = new Map(chans.map((c) => [c.id, c]));
  vids.forEach((v) => { v.m = videoMetrics(v, cm.get(v.channelId)); });
  const f = {
    q: h('input', { placeholder: 'Слова в названии: roman empire или тайны', value: sessionStorage.getItem('ns-baseq') || '' }), out: h('input', { type: 'number', placeholder: 'Залёт от ×' }), vir: h('input', { type: 'number', placeholder: 'Виральность от ×' }),
    subs: h('input', { type: 'number', placeholder: 'Подписчиков до' }), dur: h('input', { type: 'number', placeholder: 'Длиннее, мин' }),
    when: h('select', {}, [['', 'когда угодно'], ['7', 'за неделю'], ['30', 'за месяц'], ['90', 'за 3 месяца'], ['365', 'за год']].map(([v, l]) => h('option', { value: v }, l))),
    first: h('select', {}, [['', 'первое видео канала: любое'], ['30', 'не раньше 30 дней назад'], ['60', '…60 дней'], ['90', '…90 дней'], ['180', '…180 дней']].map(([v, l]) => h('option', { value: v }, l))),
    fmtS: h('select', {}, [['', 'любой формат'], ['long', 'длинные'], ['short', 'Shorts']].map(([v, l]) => h('option', { value: v }, l))),
    lang: h('select', {}, h('option', { value: '' }, 'язык: любой'), LANGS.map(([v, l]) => h('option', { value: v }, l))),
    sort: h('select', {}, [['outlier', 'сначала залёт'], ['viral', 'виральность'], ['views', 'больше просмотров'], ['new', 'новые'], ['perDay', 'в день']].map(([v, l]) => h('option', { value: v }, l))),
  };
  sessionStorage.removeItem('ns-baseq');
  let baseView = 'ch';
  const out = h('div');
  const run = () => {
    let vs = vids;
    const q = f.q.value.trim().toLowerCase();
    if (q) { const ws = q.split(/\s+/); vs = vs.filter((v) => { const t = v.title.toLowerCase(); return ws.every((w) => t.includes(w)); }); }
    if (f.out.value) vs = vs.filter((v) => (v.m.outlier || 0) >= +f.out.value);
    if (f.vir.value) vs = vs.filter((v) => (v.m.viral || 0) >= +f.vir.value);
    if (f.subs.value) vs = vs.filter((v) => (cm.get(v.channelId)?.subs ?? Infinity) <= +f.subs.value);
    if (f.dur.value) vs = vs.filter((v) => v.duration >= +f.dur.value * 60);
    if (f.when.value) vs = vs.filter((v) => daysSince(v.publishedAt) <= +f.when.value);
    if (f.first.value) vs = vs.filter((v) => { const c = cm.get(v.channelId); return c?.firstVideoAt && daysSince(c.firstVideoAt) <= +f.first.value; });
    if (f.fmtS.value) vs = vs.filter((v) => (f.fmtS.value === 'short' ? v.isShort : !v.isShort));
    if (f.lang.value) vs = vs.filter((v) => (v.lang ? v.lang.slice(0, 2) === f.lang.value : guessLangLazy(v) === f.lang.value));
    const S = { outlier: (v) => v.m.outlier || 0, viral: (v) => v.m.viral || 0, views: (v) => v.views, new: (v) => +new Date(v.publishedAt), perDay: (v) => v.m.perDay };
    vs = vs.slice().sort((a, b) => S[f.sort.value](b) - S[f.sort.value](a));
    out.innerHTML = '';
    const nCh = new Set(vs.map((v) => v.channelId)).size;
    out.append(h('div', { class: 'row' }, h('p', { class: 'hint', style: { flex: 1 } }, `Найдено: ${vs.length} роликов у ${nCh} кан. (в базе ${vids.length}).`),
      h('div', { class: 'tabs', style: { margin: 0 } }, h('button', { class: baseView === 'ch' ? 'on' : '', onclick: () => { baseView = 'ch'; run(); } }, 'Каналы'), h('button', { class: baseView === 'v' ? 'on' : '', onclick: () => { baseView = 'v'; run(); } }, 'Ролики'))),
      !vs.length ? h('div', { class: 'empty' }, 'Ничего. База пополняется с каждым поиском.') : baseView === 'ch' ? channelGroups(vs, cm) : videoGrid(vs, cm));
  };
  const allBox = h('div');
  allBox.append(h('div', { class: 'card' }, h('div', { class: 'grid3' }, ...Object.values(f)),
    h('div', { class: 'row', style: { marginTop: '10px' } }, h('button', { class: 'btn pri', onclick: run }, 'Найти'), h('button', { class: 'btn', onclick: () => { Object.values(f).forEach((x) => { x.value = x.tagName === 'SELECT' ? x.options[0].value : ''; }); run(); } }, 'Сбросить'), h('span', { class: 'hint' }, `В базе ${fmt(vids.length)} роликов и ${fmt(chans.length)} каналов` + (B.cloudV ? ` · из облака ${fmt(B.cloudV)} роликов (обновлено ${fmtDate(B.cloudAt)})` : ' · облачная база пока пуста — её копят облачные радары')))),
    imageSearchCard(vids, cm), out);
  const growBox = h('div', { style: { display: 'none' } });
  let growDrawn = false;
  const tA = h('button', { class: 'on' }, 'Все ролики базы'), tG = h('button', {}, '📈 Растущие за неделю');
  const show = (g) => {
    tA.className = g ? '' : 'on'; tG.className = g ? 'on' : '';
    allBox.style.display = g ? 'none' : ''; growBox.style.display = g ? '' : 'none';
    if (g && !growDrawn) { growDrawn = true; growBox.append(growingCard(vids, cm)); }
  };
  tA.onclick = () => show(false); tG.onclick = () => show(true);
  main.append(h('div', { class: 'tabs' }, tA, tG), allBox, growBox);
  run();
  if (sub === 'growing') show(true);
}
// «Растущие за неделю»: сколько просмотров ролики базы набрали за 7 дней по замерам
function growingCard(vids, cm) {
  const box = h('div');
  const res = h('div');
  const q = h('input', { placeholder: 'Слова в названии', style: { width: '200px' } });
  const fmtS = h('select', { style: { width: '150px' } }, [['', 'любой формат'], ['long', 'длинные'], ['short', 'Shorts']].map(([v, l]) => h('option', { value: v }, l)));
  const subs = h('input', { type: 'number', placeholder: 'Подписчиков до', style: { width: '150px' } });
  [q, fmtS, subs].forEach((x) => x.addEventListener('input', () => draw()));
  const ids = () => vids.filter((v) => Date.now() - (v.seenAt || 0) <= 45 * 864e5).map((v) => v.id).slice(0, 5000);
  function draw() {
    let rows = vids.map((v) => ({ v, g: yt.weekGain(v) })).filter((x) => x.g && x.g.gain > 0);
    const w = q.value.trim().toLowerCase();
    if (w) rows = rows.filter(({ v }) => v.title.toLowerCase().includes(w));
    if (fmtS.value) rows = rows.filter(({ v }) => (fmtS.value === 'short' ? v.isShort : !v.isShort));
    if (subs.value) rows = rows.filter(({ v }) => (cm.get(v.channelId)?.subs ?? Infinity) <= +subs.value);
    rows.sort((a, b) => b.g.perDay - a.g.perDay);
    res.innerHTML = '';
    if (!rows.length) {
      res.append(h('div', { class: 'card empty' }, 'Пока нечего показать. Рост считается по двум замерам одного ролика с разницей от суток. Нажмите «Обновить просмотры» сегодня и ещё раз завтра — или просто ищите: каждый поиск, радар и слежка делают новый замер.'));
      return;
    }
    const byC = new Map();
    rows.forEach(({ v, g }) => { const c = byC.get(v.channelId) || { id: v.channelId, title: v.channelTitle, week: 0, n: 0 }; c.week += g.perDay * 7; c.n++; byC.set(v.channelId, c); });
    const topC = [...byC.values()].sort((a, b) => b.week - a.week).slice(0, 15);
    const vs = rows.slice(0, 300).map(({ v, g }) => ({ ...v, m: { ...v.m, gain: g.gain, gainDays: g.days, perDay: g.perDay, measured: true } }));
    res.append(
      h('div', { class: 'card' }, h('h3', {}, 'Каналы, которые растут быстрее всех'), h('div', { class: 'list' }, topC.map((c) => {
        const ch = cm.get(c.id);
        return h('div', { class: 'it' }, h('div', { class: 'grow' }, h('a', { href: ytC(c.id), target: '_blank' }, h('b', {}, c.title)), h('span', { class: 'hint' }, ` · ${ch?.subs != null ? fmt(ch.subs) + ' подп. · ' : ''}по ${c.n} роликам базы`)), h('span', { class: 'b hot' }, '≈ +' + fmt(c.week) + ' за неделю'));
      }))),
      h('div', { class: 'card' }, h('h3', {}, `Ролики (${rows.length})`), videoGrid(vs, cm)));
  }
  const last = +localStorage.getItem('ns-base-refresh') || 0;
  const btn = h('button', { class: 'btn pri', onclick: async (e) => {
    const list = ids();
    if (!list.length) return toast('База пустая — сначала сделайте поиск', 'err');
    e.target.disabled = true;
    const p = progressBox(); box.insertBefore(p, res);
    try {
      let n = 0;
      for (const part of chunk(list, 500)) { n += part.length; p.set(`Обновляю просмотры: ${n} из ${list.length}`); await yt.saveToBase(await yt.videos(part, 0), []); }
      const map = new Map((await store.all('videos')).map((v) => [v.id, v]));
      vids.forEach((v) => { const x = map.get(v.id); if (x) { v.snaps = x.snaps; v.views = x.views; v.seenAt = x.seenAt; } });
      localStorage.setItem('ns-base-refresh', Date.now());
      draw(); toast('Просмотры обновлены');
    } catch (er) { toast(er.message, 'err'); } finally { p.remove(); e.target.disabled = false; }
  } }, `Обновить просмотры (≈ ${fmt(Math.ceil(ids().length / 50))} ед. квоты)`);
  box.append(h('div', { class: 'card' },
    h('p', { class: 'hint', style: { marginTop: 0 } }, 'Сколько просмотров ролики из базы набрали за последние 7 дней — по замерам, а не по средней за всю жизнь ролика. Обновление дешёвое: 1 ед. квоты на 50 роликов. Удобно нажимать раз в день.'),
    h('div', { class: 'row' }, btn, q, fmtS, subs, last ? h('span', { class: 'hint' }, 'обновлено ' + fmtDate(last)) : null)), res);
  draw();
  return box;
}

function guessLangLazy(v) { return v._lang || (v._lang = guessLang(v.title)); }

// Поиск по картинке: средний хэш 16×9 (раскладка светлых/тёмных мест)
function imageSearchCard(vids, cm) {
  const out = h('div');
  const file = h('input', { type: 'file', accept: 'image/*' });
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    out.innerHTML = ''; const p = progressBox(); out.append(p);
    const target = await hashImage(URL.createObjectURL(f));
    let done = 0;
    const scored = [];
    for (const v of vids) {
      if (!v.hash) { try { v.hash = await hashImage(`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`); store.put('videos', { ...v, m: undefined }); } catch { v.hash = null; } }
      done++; if (done % 20 === 0) p.set(`Сравниваю обложки: ${done} из ${vids.length}`);
      if (v.hash) scored.push([v, ham(target, v.hash)]);
    }
    p.remove();
    scored.sort((a, b) => a[1] - b[1]);
    const best = scored.filter(([, d]) => d <= 40).slice(0, 40).map(([v]) => v);
    out.append(best.length ? videoGrid(best, cm) : h('div', { class: 'empty' }, 'Похожих обложек в базе нет.'));
  });
  return h('div', { class: 'card' }, h('h3', {}, 'Поиск по картинке'), h('p', { class: 'hint' }, 'Загрузите обложку или скриншот обложки — найдём в базе ролики с похожей раскладкой светлых и тёмных мест (не стиль рисунка). Первый раз считает хэши всех обложек — может занять минуту.'), file, out);
}
function hashImage(src) {
  return new Promise((res, rej) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 16; c.height = 9;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, 16, 9);
        const d = x.getImageData(0, 0, 16, 9).data;
        const g = []; for (let i = 0; i < d.length; i += 4) g.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
        const m = median(g);
        res(g.map((v) => (v > m ? '1' : '0')).join(''));
      } catch (e) { rej(e); }
    };
    img.onerror = rej; img.src = src;
  });
}
const ham = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++; return d; };
