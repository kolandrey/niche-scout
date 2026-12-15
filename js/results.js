// Экран результатов поиска (по образцу Forge Radar): вкладки категорий с условиями, фильтры, сортировки, 6 видов.
import { h, $, fmt, fmtX, fmtDur, fmtAge, fmtDate, toast, median, sum, translate, guessLang, keywordsFromTitles, rpmFor, fmtMoney, daysSince } from './util.js';
import { settings } from './store.js';
import { CATEGORIES, LANGS, DURATION } from './engine.js';
import { FIELDS, getRules, setRule, DEFAULT_RULES, ruleText, computeCats, matchSet } from './rules.js';
import { faceOf, FACE_LABEL, checkChannels, preload } from './face.js';
import { videoGrid, videoTable, addToLibrary, hideChannel, exportResult, toCollection, modal, ytV, ytC } from './app.js';

const LN = Object.fromEntries(LANGS);
const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c; };
const SORTS = [
  ['rank', 'Релевантность', (v) => -(v.rank ?? 1e9)], ['views', 'Просмотры', (v) => v.views], ['date', 'Дата', (v) => +new Date(v.publishedAt)],
  ['dur', 'Длительность', (v) => v.duration], ['viral', 'Виральность', (v) => v.m?.viral ?? -1], ['perDay', 'Просмотров в день', (v) => v.m?.perDay ?? 0],
  ['perHour', 'Просмотров в час', (v) => v.m?.perHour ?? 0], ['outlier', 'Залёт ролика', (v) => v.m?.outlier ?? -1],
  ['subs', 'Подписчики', (v, c) => c?.subs ?? -1], ['chViews', 'Просмотры канала', (v, c) => c?.views ?? -1], ['chVideos', 'Видео на канале', (v, c) => c?.videoCount ?? -1],
  ['chAge', 'Возраст канала', (v, c) => (c?.createdAt ? daysSince(c.createdAt) : -1)], ['first', 'Первое видео', (v, c) => (c?.firstVideoAt ? daysSince(c.firstVideoAt) : 1e9)],
];
const VIEWS = [['video', 'Видео'], ['table', 'Таблица'], ['channels', 'Каналы'], ['niches', 'Ниши'], ['analytics', 'Аналитика'], ['thumbs', 'Обложки']];
const CJK = /[぀-ヿ一-鿿가-힯]/;

// дополняем старые результаты новыми метриками
function prep(result) {
  for (const v of result.videos) {
    v.m = v.m || {};
    if (v.m.perHour == null) v.m.perHour = v.views / Math.max(1, (v.m.age ?? daysSince(v.publishedAt)) * 24);
    if (v.m.age == null) v.m.age = daysSince(v.publishedAt);
  }
}

export function resultsView(result, { initialTab } = {}) {
  prep(result);
  const chanMap = new Map(result.channels.map((c) => [c.id, c]));
  const sel = result.params?.categories?.length ? result.params.categories : CATEGORIES.map((c) => c.id);
  const st = {
    tab: initialTab && initialTab !== 'channels' ? initialTab : null, view: initialTab === 'channels' || result.kind === 'mass' ? 'channels' : 'video',
    quick: { subsMax: '', firstDaysMax: '', viralMin: '', durMin: '' }, adv: {}, plus: '', minus: '', countries: '', hideCJK: false,
    onlyQLang: false, q: null, withCatalog: false, face: '', sort: 'rank', dir: -1, showHidden: false, advOpen: false,
  };
  const root = h('div');
  let cats;
  let preloaded = false;
  preload([...new Set(result.videos.map((v) => v.channelId))]).then(() => { preloaded = true; if (root.isConnected) draw(); });

  const hidden = () => new Set(st.showHidden ? [] : settings.get().hidden);
  // все фильтры, кроме вкладки
  function baseFilter(vs) {
    const hid = hidden();
    const set = { ...st.adv, ...Object.fromEntries(Object.entries(st.quick).filter(([, x]) => x !== '')) };
    const plus = st.plus.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const minus = st.minus.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const cc = st.countries.split(/[,\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
    return vs.filter((v) => {
      const c = chanMap.get(v.channelId);
      if (hid.has(v.channelId)) return false;
      if (Object.keys(set).length && !matchSet(set, v, c)) return false;
      const t = v.title.toLowerCase();
      if (plus.length && !plus.some((w) => t.includes(w))) return false;
      if (minus.some((w) => t.includes(w))) return false;
      if (cc.length && c?.country && cc.includes(c.country)) return false;
      if (st.hideCJK && CJK.test(v.title)) return false;
      if (st.onlyQLang && v.qLang && guessLang(v.title) !== v.qLang) return false;
      if (st.face) { const f = faceOf(v.channelId)?.face; if (st.face === 'none' ? f !== 'none' : !(f === 'face' || f === 'some')) return false; }
      return true;
    });
  }
  function tabVideos() {
    if (!st.tab) return result.videos.filter((v) => !v.fromCatalog || result.kind !== 'search');
    const ids = new Set(cats[st.tab]?.videos || []);
    return result.videos.filter((v) => ids.has(v.id));
  }
  function visible() {
    let vs = baseFilter(tabVideos());
    if (st.q) vs = vs.filter((v) => v.q === st.q.q && v.qLang === st.q.lang);
    const s = SORTS.find((x) => x[0] === st.sort);
    const key = (v) => s[2](v, chanMap.get(v.channelId));
    return vs.slice().sort((a, b) => (st.dir === -1 ? key(b) - key(a) : key(a) - key(b)));
  }

  function draw() {
    // ролики из каталогов — только той же длины, что и в поиске
    const P = result.params || {};
    const durOk = (v) => { if (!v.fromCatalog) return true; if (P.type === 'long' && v.isShort) return false; if (P.type === 'shorts' && !v.isShort) return false; const [a, b] = P.custom ? [P.custom[0] * 60, P.custom[1] * 60 || Infinity] : (DURATION[P.duration || 'any'] || [0, Infinity]); return v.duration >= a && v.duration <= b; };
    cats = computeCats(result.videos.filter(durOk), chanMap, getRules(), { withCatalog: st.withCatalog || result.kind !== 'search' });
    if (st.tab === null) {
      const first = sel.find((id) => cats[id]?.videos.length);
      st.tab = result.kind === 'mass' ? '' : (first || '');
    }
    root.innerHTML = '';
    // 1) вкладки-карточки
    const tabs = h('div', { class: 'tcards' });
    const card = (id, name, short, vs) => {
      const chans = new Set(baseFilter(vs).map((v) => v.channelId));
      const n = baseFilter(vs).length;
      tabs.append(h('div', { class: 'tcard' + (st.tab === id ? ' on' : '') + (n ? '' : ' zero'), onclick: () => { st.tab = id; st.q = null; draw(); } },
        h('b', {}, name), h('small', {}, short), h('small', { class: 'cnt' }, `${chans.size} кан. · ${n} видео`)));
    };
    card('', 'Все', result.kind === 'search' ? 'вся выдача поиска без отбора' : 'все ролики без отбора', result.kind === 'search' ? result.videos.filter((v) => !v.fromCatalog) : result.videos);
    for (const c of CATEGORIES) if (sel.includes(c.id) || cats[c.id]?.videos.length) card(c.id, c.icon + ' ' + c.name, c.short, result.videos.filter((v) => cats[c.id].videos.includes(v.id)));
    root.append(tabs);

    // 2) как это читать + условия
    const catDef = CATEGORIES.find((c) => c.id === st.tab);
    const rules = getRules();
    root.append(h('p', { class: 'read' }, h('b', {}, 'Как это читать: '),
      catDef ? catDef.desc : 'Все — вся выдача поиска без отбора.',
      catDef && result.kind === 'search' && st.withCatalog ? ' Сейчас учтены и ролики из каталогов найденных каналов (помечены «из каталога»).' : '',
      h('span', { class: 'hint' }, ' Условия: ', catDef ? ruleText(rules[catDef.id]) : 'вся выдача без фильтров', '. '),
      catDef ? h('a', { href: 'javascript:void 0', onclick: () => editRule(catDef) }, 'Изменить условия') : null,
      catDef && settings.get().catRules?.[catDef.id] ? h('span', { class: 'pill warn', style: { marginLeft: '6px' } }, 'свои условия') : null));

    // 3) быстрые фильтры
    const qf = (k, ph) => { const i = h('input', { type: 'number', placeholder: ph, value: st.quick[k] }); i.addEventListener('change', () => { st.quick[k] = i.value; draw(); }); return h('label', { class: 'qf' }, h('small', {}, ph), i); };
    const adv = h('div', { class: 'adv', style: { display: st.advOpen ? '' : 'none' } });
    root.append(h('div', { class: 'card filt' },
      h('div', { class: 'grid4' }, qf('subsMax', 'Подписчиков до'), qf('firstDaysMax', 'Первое видео, дней назад, не больше'), qf('viralMin', 'Виральность от'), qf('durMin', 'Длиннее, мин')),
      h('div', { class: 'row', style: { marginTop: '8px' } },
        h('label', {}, h('input', { type: 'checkbox', checked: st.onlyQLang, onchange: (e) => { st.onlyQLang = e.target.checked; draw(); } }), ' Только язык запроса'),
        h('label', {}, h('input', { type: 'checkbox', checked: st.hideCJK, onchange: (e) => { st.hideCJK = e.target.checked; draw(); } }), ' Скрыть иероглифы'),
        result.kind === 'search' && result.videos.some((v) => v.fromCatalog) ? h('label', { title: 'Кроме выдачи поиска, искать находки среди последних роликов найденных каналов (той же длины). Там часто прячутся залёты, но бывают ролики не по теме.' }, h('input', { type: 'checkbox', checked: st.withCatalog, onchange: (e) => { st.withCatalog = e.target.checked; draw(); } }), ' + каталоги найденных каналов') : null,
        h('select', { style: { width: 'auto' }, onchange: (e) => { st.face = e.target.value; draw(); } },
          [['', 'Лицо в кадре: все'], ['none', 'Только без лица'], ['face', 'Только с лицом автора']].map(([v, l]) => h('option', { value: v, selected: st.face === v }, l))),
        faceButton(),
        h('button', { class: 'btn sm ghost', onclick: () => { st.advOpen = !st.advOpen; adv.style.display = st.advOpen ? '' : 'none'; } }, 'Ещё фильтры (для опытных) ▾'),
        Object.keys(st.adv).length || st.plus || st.minus || st.countries || Object.values(st.quick).some(Boolean) ? h('button', { class: 'btn sm', onclick: () => { st.adv = {}; st.plus = st.minus = st.countries = ''; st.quick = { subsMax: '', firstDaysMax: '', viralMin: '', durMin: '' }; draw(); } }, 'Сбросить фильтры') : null),
      adv));
    for (const g of ['Видео', 'Канал']) {
      adv.append(h('h4', {}, g));
      const grid = h('div', { class: 'grid4' });
      for (const f of FIELDS.filter((x) => x.group === g)) for (const side of ['Min', 'Max']) {
        const k = f.key + side;
        const i = h('input', { type: 'number', value: st.adv[k] ?? '' });
        i.addEventListener('change', () => { if (i.value === '') delete st.adv[k]; else st.adv[k] = +i.value; draw(); });
        grid.append(h('label', { class: 'qf' }, h('small', {}, `${f.label}, ${side === 'Min' ? 'от' : 'до'}`), i));
      }
      adv.append(grid);
    }
    const txt = (k, ph) => { const i = h('input', { value: st[k], placeholder: ph }); i.addEventListener('change', () => { st[k] = i.value; draw(); }); return i; };
    adv.append(h('h4', {}, 'Слова и страны'), h('p', { class: 'hint' }, 'Плюс-слова — оставить только ролики, в названии которых есть хотя бы одно из слов. Минус-слова — убрать ролики с этими словами (например: minecraft, реакция). Страны — скрыть каналы из этих стран по коду в профиле канала (US, IN).'),
      h('div', { class: 'grid3' }, txt('plus', 'Плюс-слова (через запятую)'), txt('minus', 'Минус-слова (через запятую)'), txt('countries', 'Скрыть страны: US, IN')));

    // 4) языки рядом и запросы
    const subs = result.params?.subqueries || [];
    if (subs.length) {
      const inTab = baseFilter(tabVideos());
      const langs = [...new Set(subs.map((s) => s.lang))];
      const word = (n) => (n === 0 ? 'почти пусто' : n < 5 ? 'мало' : n < 20 ? 'есть' : 'много');
      root.append(h('div', { class: 'row', style: { margin: '6px 0' } }, h('small', { class: 'hint' }, 'Языки рядом:'),
        ...langs.map((l) => { const n = inTab.filter((v) => v.qLang === l).length; return h('span', { class: 'qchip' }, h('b', {}, l.toUpperCase()), ' ' + (subs.find((s) => s.lang === l)?.q || ''), h('small', {}, ` ${n} · ${word(n)}`)); })));
      root.append(h('div', { class: 'row', style: { margin: '6px 0 10px' } }, h('small', { class: 'hint' }, 'Запросы:'),
        h('span', { class: 'qchip click' + (st.q ? '' : ' on'), onclick: () => { st.q = null; draw(); } }, 'Все запросы'),
        ...subs.map((s) => { const n = inTab.filter((v) => v.q === s.q && v.qLang === s.lang).length; return h('span', { class: 'qchip click' + (st.q && st.q.q === s.q && st.q.lang === s.lang ? ' on' : ''), onclick: () => { st.q = s; draw(); } }, h('b', {}, s.lang.toUpperCase()), ' ' + s.q, h('small', {}, ` · подходит ${n}`)); })));
    }

    // 5) панель действий, сортировки, виды
    const vs = visible();
    root.append(h('div', { class: 'row', style: { margin: '8px 0' } },
      h('b', {}, `Подходит ${vs.length} из ${tabVideos().length} видео`),
      h('label', { class: 'hint' }, h('input', { type: 'checkbox', checked: st.showHidden, onchange: (e) => { st.showHidden = e.target.checked; draw(); } }), ' Показать скрытые'),
      h('span', { style: { flex: 1 } }),
      h('button', { class: 'btn sm', onclick: (e) => translateAll(vs, e.target) }, 'Перевести все'),
      h('button', { class: 'btn sm', onclick: () => copyPrompt(result, vs, chanMap, catDef) }, 'Скопировать задание для нейросети'),
      h('button', { class: 'btn sm', onclick: () => exportResult({ ...result, videos: vs }, 'csv') }, 'CSV'),
      h('button', { class: 'btn sm', onclick: () => exportResult({ ...result, videos: vs }, 'html') }, 'HTML'),
      h('button', { class: 'btn sm', onclick: () => toCollection(result) }, 'В подборку')));
    root.append(h('div', { class: 'row sorts' }, ...SORTS.map(([k, l]) => h('span', { class: 'chip sm' + (st.sort === k ? ' on' : ''), onclick: () => { st.sort = k; draw(); } }, l)),
      h('span', { class: 'chip sm', title: 'Направление', onclick: () => { st.dir *= -1; draw(); } }, st.dir === -1 ? '↓' : '↑')));
    root.append(h('div', { class: 'tabs', style: { marginTop: '8px' } }, ...VIEWS.map(([k, l]) => h('button', { class: st.view === k ? 'on' : '', onclick: () => { st.view = k; draw(); } }, l))));

    // 6) содержимое
    const body = h('div');
    if (!vs.length && st.face && baseFilterNoFace(tabVideos()).some((v) => !faceOf(v.channelId))) body.append(h('div', { class: 'empty' }, 'Фильтр по лицу работает после проверки: нажмите «Проверить лица» выше (бесплатно, квоту не тратит).'));
    else if (!vs.length) body.append(h('div', { class: 'empty' }, 'Пока ничего не подходит. Ослабьте фильтры, измените условия категории или ищите с периодом «Любой» и глубиной «Глубоко».'));
    else if (st.view === 'video') body.append(videoGrid(vs, chanMap));
    else if (st.view === 'table') body.append(videoTable(vs, chanMap));
    else if (st.view === 'channels') body.append(channelGroups(vs, chanMap));
    else if (st.view === 'niches') body.append(nichesView(vs, chanMap));
    else if (st.view === 'analytics') body.append(analyticsView(vs, chanMap));
    else body.append(thumbsView(vs));
    root.append(body);
  }

  // проверка лиц: каналы текущей вкладки, у которых ещё нет ответа
  function faceButton() {
    const vs = baseFilterNoFace(tabVideos());
    const by = new Map();
    for (const v of vs) { if (v.isShort || faceOf(v.channelId)) continue; if (!by.has(v.channelId)) by.set(v.channelId, []); by.get(v.channelId).push(v.id); }
    for (const [cid, ids] of by) { const c = chanMap.get(cid); (c?.recentIds || []).forEach((id) => { if (!ids.includes(id)) ids.push(id); }); }
    if (!by.size) return h('span', { class: 'hint', title: 'Проверено по кадрам из середины роликов, без трат квоты' }, '✓ лица проверены');
    const list = new Map([...by].slice(0, 150));
    return h('button', { class: 'btn sm', title: 'Бесплатно, в браузере: ищем лица на кадрах из середины 4 роликов канала (обложки не смотрим). Квоту не тратит. Около 1–2 секунд на канал.', onclick: async (e) => {
      const b = e.target; b.disabled = true;
      try { await checkChannels(list, (i, n) => { b.textContent = `Проверяю лица: ${i} из ${n}`; }); toast('Лица проверены'); }
      catch (err) { toast('Не удалось загрузить распознавание лиц: ' + err.message, 'err'); }
      draw();
    } }, `Проверить лица (${list.size} кан.)`);
  }
  function baseFilterNoFace(vs) { const f = st.face; st.face = ''; const r = baseFilter(vs); st.face = f; return r; }

  function editRule(catDef) {
    const variants = JSON.parse(JSON.stringify(getRules()[catDef.id]));
    const box = h('div');
    const drawEd = () => {
      box.innerHTML = '';
      variants.forEach((set, i) => {
        const grid = h('div', { class: 'grid3' });
        for (const f of FIELDS) for (const side of ['Min', 'Max']) {
          const k = f.key + side;
          const inp = h('input', { type: 'number', value: set[k] ?? '' });
          inp.addEventListener('change', () => { if (inp.value === '') delete set[k]; else set[k] = +inp.value; });
          grid.append(h('label', { class: 'qf' }, h('small', {}, `${f.label}, ${side === 'Min' ? 'от' : 'до'}`), inp));
        }
        box.append(h('div', { class: 'row' }, h('h4', { style: { flex: 1 } }, variants.length > 1 ? `Вариант ${i + 1}` : 'Условия'), variants.length > 1 ? h('button', { class: 'btn sm ghost', onclick: () => { variants.splice(i, 1); drawEd(); } }, 'Убрать вариант') : null), grid);
      });
      box.append(h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: () => { variants.push({}); drawEd(); } }, '+ Вариант «или»'));
    };
    drawEd();
    modal('Условия: ' + catDef.name, h('div', {}, h('p', { class: 'hint' }, 'Ролик попадает во вкладку, если подходит хотя бы один вариант. Пустое поле — без ограничения. Условия сохраняются и действуют во всех поисках, радарах и находках.'), box),
      [['Сохранить', () => { setRule(catDef.id, variants.filter((x) => Object.keys(x).length)); draw(); }, 'pri'], ['Вернуть стандартные', () => { setRule(catDef.id, null); draw(); }]]);
  }

  draw();
  return root;
}

async function translateAll(vs, btn) {
  btn.disabled = true;
  const list = vs.slice(0, 60).filter((v) => !v.tr && guessLang(v.title) !== 'ru');
  let i = 0;
  for (const v of list) { i++; btn.textContent = `Перевожу ${i}/${list.length}`; v.tr = await translate(v.title, 'ru'); }
  btn.textContent = 'Переведено'; toast('Переведены первые ' + list.length + ' названий — под каждым названием');
  document.querySelectorAll('.vcard').forEach((card) => { const a = card.querySelector('a.t'); const v = vs.find((x) => a && a.href.endsWith(x.id)); if (v?.tr && !card.querySelector('.tr')) a.after(h('div', { class: 'tr hint' }, v.tr)); });
}

function copyPrompt(result, vs, chanMap, catDef) {
  const lines = vs.slice(0, 60).map((v, i) => { const c = chanMap.get(v.channelId); return `${i + 1}. «${v.title}» — ${v.channelTitle} (${c?.subs != null ? fmt(c.subs) + ' подп.' : 'подп. скрыты'}), ${fmt(v.views)} просм., вышло ${fmtDate(v.publishedAt)}, длина ${fmtDur(v.duration)}, залёт ${fmtX(v.m?.outlier)}, виральность ${fmtX(v.m?.viral)}`; });
  const text = `Ты аналитик YouTube-ниш. Я искал «${result.title}»${catDef ? `, вкладка «${catDef.name}»` : ''}. Ниже ${lines.length} роликов, которые подошли (просмотры, подписчики канала, «залёт» — во сколько раз ролик набрал больше обычного для канала, «виральность» — просмотры ÷ подписчики).

${lines.join('\n')}

Задание:
1. Найди 3–5 повторяющихся тем или форматов, которые сейчас работают.
2. Для каждой — почему, по-твоему, она заходит, и какой канал делает это лучше всех.
3. Предложи 10 идей роликов для нового канала в этой нише: тема, рабочее название, что на обложке.
4. Чего избегать (переполненные темы, перезаливы).`;
  navigator.clipboard.writeText(text).then(() => toast('Задание скопировано — вставьте его в чат с нейросетью'), () => modal('Задание для нейросети', h('textarea', { style: { minHeight: '300px' } }, text)));
}

// ---------- вид «Каналы»: ролики сгруппированы по каналу ----------
export function channelGroups(vs, chanMap) {
  const by = new Map();
  vs.forEach((v) => { if (!by.has(v.channelId)) by.set(v.channelId, []); by.get(v.channelId).push(v); });
  const g = h('div', { class: 'vgrid wide' });
  const list = [...by].map(([id, arr]) => ({ id, arr: arr.sort((a, b) => b.views - a.views), c: chanMap.get(id) })).sort((a, b) => sum(b.arr.map((v) => v.views)) - sum(a.arr.map((v) => v.views)));
  for (const { id, arr, c } of list.slice(0, 200)) {
    const lang = guessLang(arr.map((v) => v.title).join(' ')) || arr[0].qLang;
    const maxOut = Math.max(...arr.map((v) => v.m?.outlier || 0));
    const maxVir = Math.max(...arr.map((v) => v.m?.viral || 0));
    g.append(h('div', { class: 'ccard' },
      h('div', { class: 'top' }, c?.thumb ? h('img', { src: c.thumb, loading: 'lazy' }) : null,
        h('div', { style: { flex: 1 } }, h('a', { href: ytC(id), target: '_blank' }, h('b', {}, c?.title || arr[0].channelTitle)), h('div', { class: 'hint' }, `${arr.length} ${plural(arr.length, 'ролик', 'ролика', 'роликов')} в выдаче`)),
        h('span', { class: 'pill' }, (LN[lang] || lang)), faceOf(id) ? h('span', { class: 'pill ' + (faceOf(id).face === 'none' ? 'ok' : ''), title: `Лица на ${Math.round(faceOf(id).share * 100)}% кадров из ${faceOf(id).n}` }, FACE_LABEL[faceOf(id).face]) : null),
      h('div', { class: 'thumbs3' }, arr.slice(0, 3).map((v) => h('a', { href: ytV(v.id), target: '_blank', title: v.title }, h('img', { src: v.thumb, loading: 'lazy' }), h('small', {}, v.title), h('small', { class: 'hint' }, fmt(v.views) + ' просм.')))),
      h('div', { class: 'stats' },
        h('div', {}, h('small', {}, 'Подписчики'), c?.subs != null ? fmt(c.subs) : 'скрыты'),
        h('div', {}, h('small', {}, 'RPM ≈'), fmtMoney(rpmFor(lang, arr.map((v) => v.title).join(' ')))),
        h('div', {}, h('small', {}, 'Залёт ролика'), maxOut ? fmtX(maxOut) : '—'),
        h('div', {}, h('small', {}, 'Виральность'), maxVir ? fmtX(maxVir) : '—')),
      h('div', { class: 'stats' },
        h('div', {}, h('small', {}, 'Видео на канале'), c ? fmt(c.videoCount) : '—'),
        h('div', {}, h('small', {}, 'Просмотры канала'), c ? fmt(c.views) : '—'),
        h('div', {}, h('small', {}, 'Первое видео'), c?.firstVideoAt ? fmtAge(daysSince(c.firstVideoAt)) + ' назад' : c?.ageDays >= 9000 ? 'давно' : '—'),
        h('div', {}, h('small', {}, 'Ускорение'), c?.growth ? fmtX(c.growth) : '—')),
      h('div', { class: 'act row' },
        h('button', { class: 'btn sm', onclick: () => { sessionStorage.setItem('ns-niche', ytC(id)); location.hash = '#/niche'; } }, 'Анализ ниши'),
        h('button', { class: 'btn sm', onclick: () => { sessionStorage.setItem('ns-comp', ytC(id)); location.hash = '#/?comp=1'; } }, 'Конкуренты'),
        h('button', { class: 'btn sm', onclick: () => { sessionStorage.setItem('ns-baseq', keywordsFromTitles(arr.map((v) => v.title), 1)[0] || ''); location.hash = '#/base'; } }, 'Похожие названия'),
        h('button', { class: 'btn sm', onclick: () => addToLibrary({ kind: 'channel', refId: id, title: c?.title || arr[0].channelTitle, thumb: c?.thumb, subs: c?.subs }) }, '🔖'),
        h('button', { class: 'btn sm ghost', onclick: () => hideChannel(id, c?.title || arr[0].channelTitle) }, '🚫'))));
  }
  return g;
}

// ---------- вид «Ниши»: группы по частым словам названий ----------
function nichesView(vs, chanMap) {
  const terms = keywordsFromTitles(vs.map((v) => v.title), 24);
  const rows = terms.map((t) => {
    const parts = t.split(' ');
    const arr = vs.filter((v) => { const s = v.title.toLowerCase(); return parts.every((p) => s.includes(p)); });
    return { t, arr, chans: new Set(arr.map((v) => v.channelId)).size, med: median(arr.map((v) => v.views)) || 0, out: Math.max(0, ...arr.map((v) => v.m?.outlier || 0)), small: arr.filter((v) => (chanMap.get(v.channelId)?.subs ?? 1e9) <= 50000).length };
  }).filter((r) => r.arr.length >= 2).sort((a, b) => b.med * Math.sqrt(b.arr.length) - a.med * Math.sqrt(a.arr.length));
  if (!rows.length) return h('div', { class: 'empty' }, 'Мало роликов, чтобы выделить ниши.');
  return h('div', {}, h('p', { class: 'hint' }, 'Группы роликов по частым словам и парам слов в названиях. «Малых каналов» — ролики каналов до 50 тыс. подписчиков: если их много, в нише есть место новичку.'),
    h('div', { class: 'vgrid wide' }, rows.map((r) => h('div', { class: 'ccard' },
      h('div', { class: 'row' }, h('b', { style: { flex: 1, fontSize: '15px' } }, r.t), h('button', { class: 'btn sm', onclick: () => { sessionStorage.setItem('ns-q', r.t); location.hash = '#/'; } }, 'Искать нишу')),
      h('div', { class: 'thumbs3' }, r.arr.sort((a, b) => b.views - a.views).slice(0, 3).map((v) => h('a', { href: ytV(v.id), target: '_blank', title: v.title }, h('img', { src: v.thumb, loading: 'lazy' }), h('small', { class: 'hint' }, fmt(v.views))))),
      h('div', { class: 'stats' }, h('div', {}, h('small', {}, 'Роликов'), r.arr.length), h('div', {}, h('small', {}, 'Каналов'), r.chans), h('div', {}, h('small', {}, 'Медиана'), fmt(r.med)), h('div', {}, h('small', {}, 'Малых каналов'), r.small)),
      r.out ? h('div', { class: 'hint' }, 'Лучший залёт: ' + fmtX(r.out)) : null))));
}

// ---------- вид «Аналитика» ----------
function analyticsView(vs, chanMap) {
  const kpi = (k, x) => h('div', { class: 'kpi' }, h('small', {}, k), h('b', {}, x));
  const longs = vs.filter((v) => !v.isShort);
  const table = (title, head, rows) => h('div', { class: 'card' }, h('h3', {}, title), h('table', { class: 't' }, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x)))))));
  const bucket = (name, arr) => [name, arr.length, fmt(median(arr.map((v) => v.views)) || 0), arr.length ? Math.round((arr.filter((v) => (v.m?.outlier || 0) >= 3).length / arr.length) * 100) + '%' : '—'];
  const age = [['до 7 дней', 0, 7], ['7–30 дней', 7, 30], ['1–3 мес.', 30, 90], ['3–12 мес.', 90, 365], ['больше года', 365, 1e9]].map(([n, a, b]) => bucket(n, vs.filter((v) => v.m.age >= a && v.m.age < b)));
  const dur = [['Shorts', 0, 181], ['3–8 мин', 181, 480], ['8–20 мин', 480, 1200], ['20–40 мин', 1200, 2400], ['40+ мин', 2400, 1e9]].map(([n, a, b]) => bucket(n, vs.filter((v) => v.duration >= a && v.duration < b)));
  const size = [['до 1 тыс.', 0, 1e3], ['1–10 тыс.', 1e3, 1e4], ['10–100 тыс.', 1e4, 1e5], ['100 тыс.–1 млн', 1e5, 1e6], ['1 млн+', 1e6, 1e12]].map(([n, a, b]) => bucket(n, vs.filter((v) => { const s = chanMap.get(v.channelId)?.subs; return s != null && s >= a && s < b; })));
  const langC = {};
  vs.forEach((v) => { const l = guessLang(v.title) || v.qLang; (langC[l] = langC[l] || []).push(v); });
  const lang = Object.entries(langC).sort((a, b) => b[1].length - a[1].length).map(([l, arr]) => [LN[l] || l, ...bucket('', arr).slice(1), fmtMoney(rpmFor(l, arr.map((v) => v.title).join(' ')))]);
  const by = new Map(); vs.forEach((v) => by.set(v.channelId, (by.get(v.channelId) || 0) + v.views));
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, x]) => { const c = chanMap.get(id); return [h('a', { href: ytC(id), target: '_blank' }, c?.title || id), fmt(x), c?.subs != null ? fmt(c.subs) : '—', c ? fmt(c.videoCount) : '—']; });
  return h('div', {},
    h('div', { class: 'kpis', style: { marginBottom: '14px' } }, kpi('Роликов', vs.length), kpi('Каналов', by.size), kpi('Медиана просмотров', fmt(median(vs.map((v) => v.views)) || 0)), kpi('Медиана в день', fmt(median(vs.map((v) => v.m.perDay)) || 0)),
      kpi('Обычная длина', longs.length ? fmtDur(Math.round(median(longs.map((v) => v.duration)))) : '—'), kpi('Доля Shorts', Math.round(((vs.length - longs.length) / vs.length) * 100) + '%'),
      kpi('Свежих (до 30 дн.)', Math.round((vs.filter((v) => v.m.age <= 30).length / vs.length) * 100) + '%'), kpi('Залёт ×3+', Math.round((vs.filter((v) => (v.m.outlier || 0) >= 3).length / vs.length) * 100) + '%')),
    h('div', { class: 'grid2' },
      table('По возрасту роликов', ['Возраст', 'Роликов', 'Медиана', 'Залёт ×3+'], age),
      table('По длине', ['Длина', 'Роликов', 'Медиана', 'Залёт ×3+'], dur),
      table('По размеру канала', ['Подписчики', 'Роликов', 'Медиана', 'Залёт ×3+'], size),
      table('По языку', ['Язык', 'Роликов', 'Медиана', 'Залёт ×3+', 'RPM ≈'], lang)),
    table('Каналы с наибольшими просмотрами в выдаче', ['Канал', 'Просмотры в выдаче', 'Подписчики', 'Видео'], top));
}

// ---------- вид «Обложки» ----------
function thumbsView(vs) {
  return h('div', { class: 'thumbwall' }, vs.slice(0, 400).map((v) => h('a', { href: ytV(v.id), target: '_blank', title: `${v.title} — ${fmt(v.views)} просм.` }, h('img', { src: v.thumb, loading: 'lazy' }), h('span', {}, fmt(v.views) + (v.m?.outlier >= 3 ? ' · ' + fmtX(v.m.outlier) : '')))));
}
