// Раздел «Найти нишу»: поиск ниш, конкуренты, массовый анализ, анализ ниши, ключевые слова, контент-план, база.
import { guessLang, h, $, fmt, fmtX, fmtDur, fmtAge, fmtDate, toast, ytSuggest, translate, keywordsFromTitles, median, daysSince, uid, sum, parseRef } from './util.js';
import { store, settings, quota } from './store.js';
import * as yt from './yt.js';
import { CATEGORIES, LANGS, DEPTH, estimateUnits, runSearch, runCompetitors, runMass, videoMetrics, categorize } from './engine.js';
import { runNiche, nicheUnits, langName } from './niche.js';
import { pageHead, chipGroup, progressBox, resultsView, modal, ytV, ytC, videoGrid, channelGrid, addToLibrary } from './app.js';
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
  const cats = new Set(JSON.parse(localStorage.getItem('ns-cats') || '["newViral","anomaly","viral","gem","fast"]'));
  const catBox = h('div', { class: 'cats' });
  const drawCats = () => {
    catBox.innerHTML = '';
    for (const c of CATEGORIES) catBox.append(h('div', { class: 'cat' + (cats.has(c.id) ? ' on' : ''), onclick: () => { cats.has(c.id) ? cats.delete(c.id) : cats.add(c.id); localStorage.setItem('ns-cats', JSON.stringify([...cats])); drawCats(); } },
      h('span', { class: 'ck' }), h('span', { class: 'ico' }, c.icon), h('b', {}, c.name), h('p', {}, c.desc)));
  };
  drawCats();
  const period = chipGroup([['any', 'Любой'], ['day', 'Сегодня'], ['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год']], 'any', { multi: false });
  const custom = h('span', { class: 'row', style: { display: 'none' } }, h('input', { type: 'number', placeholder: 'от, мин', style: { width: '90px' } }), h('input', { type: 'number', placeholder: 'до, мин', style: { width: '90px' } }));
  const dur = chipGroup([['any', 'Любая'], ['lt4', 'до 4 мин'], ['4-8', '4–8 мин'], ['8-20', '8–20 мин'], ['20-40', '20–40 мин'], ['gt20', '20+ мин'], ['gt40', '40+ мин'], ['custom', 'своя…']], 'any', { multi: false, onChange: (v) => { custom.style.display = v === 'custom' ? '' : 'none'; } });
  const type = chipGroup([['long', 'Длинные видео'], ['shorts', 'Shorts'], ['any', 'Всё']], 'long', { multi: false });
  const order = chipGroup([['relevance', 'По релевантности'], ['viewCount', 'По популярности'], ['date', 'Сначала новые']], 'relevance', { multi: false });
  const depth = chipGroup([['fast', 'Быстро'], ['normal', 'Обычно'], ['deep', 'Глубоко']], 'normal', { multi: false, onChange: () => upd() });
  const langs = chipGroup(LANGS, s.langs, { onChange: () => upd() });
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
  q.addEventListener('input', upd);
  const go = async () => {
    if (!lines().length) return toast('Введите хотя бы одно слово или ссылку', 'err');
    if (!cats.size) return toast('Отметьте хотя бы одну категорию', 'err');
    const cv = $$in(custom);
    const opts = { lines: lines(), categories: [...cats], period: period.value(), duration: dur.value(), type: type.value(), order: order.value(), depth: depth.value(), langs: langs.value().length ? langs.value() : ['ru'], translate: trans.checked, region: region.checked, custom: dur.value() === 'custom' ? [+cv[0].value || 0, +cv[1].value || 0] : null };
    const r = await guarded(results, (p) => runSearch(opts, p));
    if (r) showResult(results, r);
  };
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) go(); });

  const gen = generatorBox(q, upd);
  main.append(h('div', { class: 'card' },
    h('label', { class: 'f', style: { marginTop: 0 } }, 'Ключевые слова ниши или ссылка на ролик или канал конкурента'), q,
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn sm', onclick: () => { q.value = RANDOM_NICHES[Math.floor(Math.random() * RANDOM_NICHES.length)]; upd(); } }, '🎲 Случайная ниша'),
      h('button', { class: 'btn sm', onclick: () => gen.toggle() }, '✨ Генератор: тема + начало названия')),
    gen.el,
    h('label', { class: 'f' }, 'Категории, которые хотите найти'), catBox,
    h('p', { class: 'hint' }, 'Можно отметить несколько. В результатах будут все вкладки; первой откроется та, где есть находки.'),
    h('div', { class: 'grid2' },
      h('div', {}, h('label', { class: 'f' }, 'Период'), period, h('label', { class: 'f' }, 'Длительность'), dur, custom, h('label', { class: 'f' }, 'Тип'), type),
      h('div', {}, h('label', { class: 'f' }, 'Сортировка YouTube'), order, h('label', { class: 'f' }, 'Глубина поиска'), depth,
        h('p', { class: 'hint' }, 'Быстро — 50 роликов на запрос и 40 каналов; обычно — 100 и 120; глубоко — 200 и 250.'))),
    h('label', { class: 'f' }, 'Искать на языках'), langs,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('label', {}, trans, ' Перевести запросы на каждый язык'), h('label', {}, region, ' Искать в стране языка')),
    h('div', { class: 'row', style: { marginTop: '14px' } }, h('button', { class: 'btn pri', onclick: go }, 'Найти ниши'), h('span', { class: 'hint' }, 'Ctrl+Enter'), est)));
  upd();

  // Конкуренты
  const compIn = h('input', { placeholder: 'Ссылка на канал или видео, @имя или UC…', value: sessionStorage.getItem('ns-comp') || '' });
  sessionStorage.removeItem('ns-comp');
  const anySize = h('input', { type: 'checkbox', checked: true });
  main.append(h('div', { class: 'card', id: 'comp' },
    h('h3', {}, 'Конкуренты канала'),
    h('p', { class: 'hint' }, 'Найдём похожие каналы (по темам роликов и каналам, которые автор сам рекомендует) и проверим их каталоги. ≈ 700–900 ед. квоты.'),
    h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, compIn), h('button', { class: 'btn pri', onclick: async () => {
      if (!compIn.value.trim()) return;
      const r = await guarded(results, (p) => runCompetitors({ input: compIn.value.trim(), anySize: anySize.checked, depth: 'normal', langs: langs.value() }, p));
      if (r) showResult(results, r, 'channels');
    } }, 'Найти конкурентов')),
    h('label', { style: { display: 'block', marginTop: '8px' } }, anySize, ' Любой размер (не ограничивать по подписчикам)')));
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
    h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, r.title), h('span', { class: 'hint' }, `${r.videos.length} роликов · ${r.channels.length} каналов · потрачено ${fmt(r.units)} ед.`), h('a', { class: 'btn sm', href: '#/result/' + r.id }, 'Открыть отдельно')),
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
  const ch = h('input', { placeholder: 'Ссылка на канал, @имя или ролик' });
  const more = h('textarea', { placeholder: 'Ещё каналы этой ниши — по одному на строку (необязательно, но точнее)', style: { minHeight: '60px' } });
  const langs = chipGroup(LANGS.slice(0, 13), ['ru', 'en', 'es', 'pt', 'fr', 'de'], { onChange: () => upd() });
  const kw = chipGroup([['2', '2 темы'], ['3', '3 темы'], ['4', '4 темы']], '3', { multi: false, onChange: () => upd() });
  const est = h('span', { class: 'hint' });
  const upd = () => { est.textContent = `≈ ${fmt(nicheUnits(langs.value(), +kw.value()))} ед. квоты (осталось ${fmt(quota.limit() - quota.used())})`; };
  const out = h('div');
  main.append(h('div', { class: 'card' },
    h('label', { class: 'f', style: { marginTop: 0 } }, 'Канал из ниши'), ch,
    h('label', { class: 'f' }, 'Ещё каналы этой ниши'), more,
    h('label', { class: 'f' }, 'Языки'), langs,
    h('label', { class: 'f' }, 'Сколько тем брать из названий'), kw,
    h('p', { class: 'hint' }, 'По каждому языку переводим темы, ищем ролики, отбираем каналы на этом языке и проверяем их каталоги. Один язык ≈ 700 ед. квоты; 5–6 языков почти съедают дневной лимит одного ключа.'),
    h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: async () => {
      const inputs = [ch.value, ...more.value.split('\n')].map((x) => x.trim()).filter(Boolean);
      if (!inputs.length) return toast('Дайте ссылку на канал', 'err');
      const r = await guarded(out, (p) => runNiche({ inputs, langs: langs.value(), kwCount: +kw.value() }, p));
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
  for (const v of r.verdicts) {
    const s = r.perLang[v.lang];
    root.append(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, `Цифры: ${langName(v.lang)}`), h('span', { class: 'pill ' + (VCLS[v.verdict] || '') }, v.verdict), h('span', { class: 'score' }, v.score ?? '—'),
        h('button', { class: 'btn sm', onclick: () => makePlanFrom(r, v.lang) }, 'Составить контент-план')),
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

async function makePlanFrom(r, lang) {
  const s = r.perLang[lang];
  const ids = [...s.growingList.map((c) => c.id), ...s.examples.map((c) => c.id)].slice(0, 10);
  const plan = { id: uid(), name: `${r.keywords[0]} — ${langName(lang)}`, lang, competitors: ids.map((id) => ytC(id)), myChannel: settings.get().myChannel, createdAt: Date.now() };
  await store.put('plans', plan);
  location.hash = '#/content-plan/' + plan.id;
}

// ===================== Ключевые слова =====================
export function keywordsPage(main) {
  const s = settings.get();
  main.append(pageHead('Ключевые слова', 'Что ищут зрители, стоит ли брать фразу, ваши темы и начала названий для генератора.'));
  const q = h('input', { placeholder: 'Тема, например: древний Рим' });
  const hl = chipGroup([['ru', 'RU'], ['en', 'EN'], ['es', 'ES'], ['pt', 'PT'], ['de', 'DE'], ['fr', 'FR']], 'ru', { multi: false });
  const deep = h('input', { type: 'checkbox' });
  const out = h('div');
  const find = async () => {
    if (!q.value.trim()) return;
    out.innerHTML = ''; const p = progressBox(); out.append(p);
    const base = q.value.trim();
    const set = new Map();
    const add = (arr) => arr.forEach((x) => set.set(x, (set.get(x) || 0) + 1));
    add(await ytSuggest(base, hl.value()));
    const extra = deep.checked ? 'абвгдежзиклмнопрстуфхцчшэюя'.split('') : [];
    if (hl.value() !== 'ru' && deep.checked) extra.splice(0, extra.length, ...'abcdefghijklmnoprstuvwy'.split(''));
    const mods = ['как', 'почему', 'что', 'история', 'правда'].map((m) => (hl.value() === 'ru' ? m : null)).filter(Boolean);
    for (const m of [...mods.map((m) => m + ' ' + base), ...extra.map((l) => base + ' ' + l)]) { p.set('Подсказки: ' + m); add(await ytSuggest(m, hl.value())); }
    p.remove();
    const phrases = [...set.keys()];
    if (!phrases.length) return out.append(h('div', { class: 'empty' }, 'YouTube не дал подсказок — попробуйте короче.'));
    const tb = h('tbody');
    for (const ph of phrases) {
      const cell = h('td', {}, h('button', { class: 'btn sm', onclick: async () => { cell.textContent = '…'; try { cell.innerHTML = ''; cell.append(rateView(await ratePhrase(ph, hl.value()))); } catch (e) { cell.textContent = e.message; } } }, 'Оценить (100 ед.)'));
      tb.append(h('tr', {}, h('td', {}, ph), cell, h('td', {}, h('button', { class: 'btn sm', onclick: () => { sessionStorage.setItem('ns-q', ph); location.hash = '#/'; setTimeout(() => { const t = document.querySelector('textarea'); if (t) { t.value = ph; t.dispatchEvent(new Event('input')); } }, 50); } }, 'В поиск ниш'))));
    }
    out.append(h('p', { class: 'hint' }, `${phrases.length} фраз. Подсказки — бесплатно. «Оценить» ищет фразу на YouTube и смотрит, кто в выдаче: есть ли свежие ролики маленьких каналов с хорошими просмотрами.`),
      h('div', { class: 'tscroll' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, h('th', {}, 'Фраза'), h('th', {}, 'Стоит ли брать'), h('th', {}, ''))), tb)));
  };
  q.addEventListener('keydown', (e) => e.key === 'Enter' && find());
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Что ищут зрители: подсказки YouTube'),
    h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, q), hl, h('button', { class: 'btn pri', onclick: find }, 'Найти фразы')),
    h('label', { style: { display: 'block', marginTop: '8px' } }, deep, ' Глубже: добавить буквы алфавита (дольше, всё равно бесплатно)'), out));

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

// Оценка фразы по выдаче: спрос, свежесть, место для маленьких каналов
export async function ratePhrase(phrase, lang) {
  const r = await yt.search({ q: phrase, lang, maxResults: 25 });
  const vids = await yt.videos(r.ids);
  const chans = await yt.channels(vids.map((v) => v.channelId));
  const cm = new Map(chans.map((c) => [c.id, c]));
  const med = median(vids.map((v) => v.views)) || 0;
  const fresh = vids.filter((v) => daysSince(v.publishedAt) <= 180);
  const small = vids.filter((v) => (cm.get(v.channelId)?.subs ?? 1e9) <= 20000 && v.views >= 5000);
  const demand = Math.min(1, Math.log10(Math.max(1, med)) / 5);
  const score = Math.round(100 * (0.45 * demand + 0.25 * Math.min(1, fresh.length / 8) + 0.3 * Math.min(1, small.length / 5)));
  await yt.saveToBase(vids, chans);
  return { score, med, fresh: fresh.length, small: small.length, total: vids.length };
}
function rateView(x) {
  const cls = x.score >= 60 ? 'kw-ok' : x.score >= 40 ? 'kw-mid' : 'kw-bad';
  const word = x.score >= 60 ? 'брать' : x.score >= 40 ? 'можно попробовать' : 'слабо';
  return h('span', {}, h('span', { class: cls }, `${x.score} — ${word}`), h('span', { class: 'hint' }, ` · медиана ${fmt(x.med)} · свежих ${x.fresh}/${x.total} · малые каналы с 5 тыс.+: ${x.small}`));
}

// ===================== Контент-план =====================
export async function planPage(main, [id]) {
  main.append(pageHead('Контент-план', 'Что снять, как назвать и что показать на обложке — по роликам, которые сейчас залетают у ваших конкурентов.'));
  const plans = (await store.all('plans')).sort((a, b) => b.createdAt - a.createdAt);
  const name = h('input', { placeholder: 'Название папки, например: Рим — EN' });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Папки планов'),
    plans.length ? h('div', { class: 'chips', style: { marginBottom: '10px' } }, plans.map((p) => h('a', { class: 'chip' + (p.id === id ? ' on' : ''), href: '#/content-plan/' + p.id }, p.name))) : h('p', { class: 'hint' }, 'Папок пока нет. Создайте или нажмите «Составить контент-план» в анализе ниши.'),
    h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, name), h('button', { class: 'btn', onclick: async () => { const p = { id: uid(), name: name.value.trim() || 'План', competitors: [], myChannel: settings.get().myChannel, createdAt: Date.now() }; await store.put('plans', p); location.hash = '#/content-plan/' + p.id; } }, 'Создать папку'))));
  const plan = plans.find((p) => p.id === id);
  if (!plan) return;
  const comp = h('textarea', { placeholder: 'Каналы конкурентов — по одному на строку (ссылка, @имя, UC…)' });
  comp.value = plan.competitors.join('\n');
  const my = h('input', { value: plan.myChannel || '', placeholder: 'Ваш канал (необязательно) — чтобы не предлагать уже снятые темы' });
  const days = chipGroup([['30', '30 дней'], ['90', '90 дней'], ['180', '180 дней'], ['365', 'Год']], plan.days || '90', { multi: false });
  const out = h('div');
  main.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, plan.name), h('button', { class: 'btn sm danger', onclick: async () => { if (confirm('Удалить папку плана?')) { await store.del('plans', plan.id); location.hash = '#/content-plan'; } } }, 'Удалить папку')),
    h('label', { class: 'f' }, 'Конкуренты'), comp, h('label', { class: 'f' }, 'Мой канал'), my, h('label', { class: 'f' }, 'Смотреть ролики за'), days,
    h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn pri', onclick: async () => {
      plan.competitors = comp.value.split('\n').map((x) => x.trim()).filter(Boolean); plan.myChannel = my.value.trim(); plan.days = days.value();
      await store.put('plans', plan);
      const r = await guarded(out, (p) => buildPlan(plan, p));
      if (r) { plan.result = r; await store.put('plans', plan); out.innerHTML = ''; out.append(planView(plan)); }
    } }, 'Составить план'), h('span', { class: 'hint' }, '≈ 3 ед. квоты на канал — почти бесплатно'))), out);
  if (plan.result) out.append(planView(plan));
}

async function buildPlan(plan, onProgress) {
  const chans = [];
  for (const raw of plan.competitors.slice(0, 30)) {
    onProgress('Канал ' + raw);
    const r = await yt.resolve(raw).catch(() => null);
    if (r?.channel) chans.push(r.channel);
  }
  if (!chans.length) throw new Error('Не нашёл ни одного канала конкурента');
  const all = [];
  for (const c of chans) {
    onProgress('Ролики: ' + c.title);
    const vids = await yt.videos(await yt.uploads(c, 50));
    const base = vids.filter((v) => !v.isShort);
    const med = median((base.length >= 3 ? base : vids).map((v) => v.views)) || 1;
    c.medianViews = med;
    vids.forEach((v) => { v.m = videoMetrics(v, c); });
    all.push(...vids);
  }
  let mine = [];
  if (plan.myChannel) { const r = await yt.resolve(plan.myChannel).catch(() => null); if (r?.channel) mine = await yt.videos(await yt.uploads(r.channel, 50)); }
  const myWords = new Set(keywordsFromTitles(mine.map((v) => v.title), 40));
  const recent = all.filter((v) => daysSince(v.publishedAt) <= +plan.days);
  const hits = recent.filter((v) => (v.m.outlier || 0) >= 1.5).sort((a, b) => b.m.outlier - a.m.outlier);
  const ideas = hits.filter((v) => !keywordsFromTitles([v.title], 3).some((k) => myWords.has(k))).slice(0, 40);
  // приёмы в названиях
  const starts = new Map();
  hits.forEach((v) => { const w = v.title.toLowerCase().split(/\s+/).slice(0, 3).join(' '); starts.set(w, (starts.get(w) || 0) + 1); });
  const patterns = {
    question: share(hits, (t) => /\?/.test(t)), numbers: share(hits, (t) => /\d/.test(t)), caps: share(hits, (t) => /\b[A-ZА-ЯЁ]{4,}\b/.test(t)),
    colon: share(hits, (t) => /[:|—-]/.test(t)), avgLen: Math.round(median(hits.map((v) => v.title.length)) || 0),
  };
  const durHits = median(hits.filter((v) => !v.isShort).map((v) => v.duration));
  const durAll = median(recent.filter((v) => !v.isShort).map((v) => v.duration));
  return {
    at: Date.now(), channels: chans.map((c) => ({ id: c.id, title: c.title, subs: c.subs, median: c.medianViews })),
    ideas: ideas.map(({ snaps, ...v }) => v), keywords: keywordsFromTitles(hits.map((v) => v.title), 15),
    starts: [...starts].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 10), patterns, durHits, durAll,
    cadence: recent.length / Math.max(1, chans.length) / (+plan.days / 7),
  };
}
const share = (vs, f) => (vs.length ? Math.round((vs.filter((v) => f(v.title)).length / vs.length) * 100) : 0);

function planView(plan) {
  const r = plan.result;
  const root = h('div');
  root.append(h('div', { class: 'card' }, h('h3', {}, 'Что работает у конкурентов'),
    h('div', { class: 'kpis' }, [['Залетевших роликов', r.ideas.length], ['Длина у залётов', r.durHits ? fmtDur(Math.round(r.durHits)) : '—'], ['Длина у всех', r.durAll ? fmtDur(Math.round(r.durAll)) : '—'], ['Роликов в неделю на канал', r.cadence.toFixed(1)], ['Вопрос в названии', r.patterns.question + '%'], ['Цифры в названии', r.patterns.numbers + '%'], ['КАПС-слово', r.patterns.caps + '%'], ['Двоеточие/тире', r.patterns.colon + '%'], ['Длина названия', r.patterns.avgLen + ' симв.']].map(([k, x]) => h('div', { class: 'kpi' }, h('small', {}, k), h('b', {}, x)))),
    h('p', {}, h('b', {}, 'Слова залётов: '), r.keywords.join(', ')),
    r.starts.length ? h('p', {}, h('b', {}, 'Повторяющиеся начала названий: '), r.starts.map(([w, n]) => `«${w}…» ×${n}`).join(', ')) : null,
    h('p', { class: 'hint' }, 'Ниже — темы, которые залетели (×1,5 и больше к обычному ролику канала) и которых ещё нет у вас. Сделайте свою версию: тема та же, подача и название — свои. Обложку смотрите как образец композиции, не копируйте.'),
    planAi(plan)));
  root.append(h('div', { class: 'card' }, h('h3', {}, 'Идеи для роликов'), r.ideas.length ? videoGrid(r.ideas, new Map(r.channels.map((c) => [c.id, { ...c, medianViews: c.median }]))) : h('div', { class: 'empty' }, 'За этот период у конкурентов нет залётов — возьмите период длиннее.')));
  return root;
}

function planAi(plan) {
  const box = h('div');
  if (plan.aiText) { box.append(h('h4', {}, 'План от ИИ'), h('div', { style: { whiteSpace: 'pre-wrap' } }, plan.aiText)); return box; }
  if (!settings.get().anthropicKey) { box.append(h('p', { class: 'hint' }, 'Готовые названия и описания обложек от ИИ — после добавления ключа Claude API в «Настройках» (платно, ≈ 2–5 центов за план).')); return box; }
  box.append(h('button', { class: 'btn sm', onclick: async (e) => {
    e.target.disabled = true; e.target.textContent = 'ИИ пишет…';
    try {
      const list = plan.result.ideas.slice(0, 25).map((v) => `${v.title} — ${fmt(v.views)} просм., залёт ×${v.m.outlier.toFixed(1)}`).join('\n');
      plan.aiText = await askClaude(`Ты сценарист YouTube. Язык канала: ${plan.lang ? langName(plan.lang) : 'как у роликов'}. Вот ролики конкурентов, которые залетели:\n${list}\n\nСоставь контент-план на 10 роликов: для каждого — тема (своя, не копия), 2 варианта названия на языке канала, что показать на обложке (кратко), почему должно сработать (1 строка). По-русски, кроме названий.`, 2500);
      await store.put('plans', plan);
      box.innerHTML = ''; box.append(h('h4', {}, 'План от ИИ'), h('div', { style: { whiteSpace: 'pre-wrap' } }, plan.aiText));
    } catch (err) { toast(err.message, 'err'); e.target.disabled = false; e.target.textContent = 'План от ИИ (платно)'; }
  } }, 'План от ИИ (платно, ≈ 3 цента)'));
  return box;
}

// ===================== База ниш =====================
export async function basePage(main) {
  main.append(pageHead('База ниш', 'Все ролики и каналы, которые приносили ваши поиски, радары и слежка. Поиск здесь не делает запросов к YouTube и не тратит квоту.'));
  const [vids, chans] = await Promise.all([store.all('videos'), store.all('channels')]);
  const cm = new Map(chans.map((c) => [c.id, c]));
  vids.forEach((v) => { v.m = videoMetrics(v, cm.get(v.channelId)); });
  const f = {
    q: h('input', { placeholder: 'Слова в названии' }), out: h('input', { type: 'number', placeholder: 'Залёт от ×' }), vir: h('input', { type: 'number', placeholder: 'Виральность от ×' }),
    subs: h('input', { type: 'number', placeholder: 'Подписчиков до' }), dur: h('input', { type: 'number', placeholder: 'Длиннее, мин' }),
    when: h('select', {}, [['', 'когда угодно'], ['7', 'за неделю'], ['30', 'за месяц'], ['90', 'за 3 месяца'], ['365', 'за год']].map(([v, l]) => h('option', { value: v }, l))),
    first: h('select', {}, [['', 'первое видео канала: любое'], ['30', 'не раньше 30 дней назад'], ['60', '…60 дней'], ['90', '…90 дней'], ['180', '…180 дней']].map(([v, l]) => h('option', { value: v }, l))),
    fmtS: h('select', {}, [['', 'любой формат'], ['long', 'длинные'], ['short', 'Shorts']].map(([v, l]) => h('option', { value: v }, l))),
    lang: h('select', {}, h('option', { value: '' }, 'язык: любой'), LANGS.map(([v, l]) => h('option', { value: v }, l))),
    sort: h('select', {}, [['outlier', 'сначала залёт'], ['viral', 'виральность'], ['views', 'больше просмотров'], ['new', 'новые'], ['perDay', 'в день']].map(([v, l]) => h('option', { value: v }, l))),
  };
  const out = h('div');
  const run = () => {
    let vs = vids;
    const q = f.q.value.trim().toLowerCase();
    if (q) vs = vs.filter((v) => v.title.toLowerCase().includes(q));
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
    out.append(h('p', { class: 'hint' }, `Найдено ${vs.length} из ${vids.length} роликов в базе.`), vs.length ? videoGrid(vs, cm) : h('div', { class: 'empty' }, 'Ничего. База пополняется с каждым поиском.'));
  };
  main.append(h('div', { class: 'card' }, h('div', { class: 'grid3' }, ...Object.values(f)),
    h('div', { class: 'row', style: { marginTop: '10px' } }, h('button', { class: 'btn pri', onclick: run }, 'Найти'), h('button', { class: 'btn', onclick: () => { Object.values(f).forEach((x) => { x.value = x.tagName === 'SELECT' ? x.options[0].value : ''; }); run(); } }, 'Сбросить'), h('span', { class: 'hint' }, `В базе ${vids.length} роликов и ${chans.length} каналов`))));
  main.append(imageSearchCard(vids, cm));
  main.append(out);
  run();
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
