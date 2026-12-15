// Каркас: меню, маршруты, общие компоненты (результаты, модальные окна, библиотека).
import { h, $, $$, fmt, fmtX, fmtAge, fmtDur, fmtDate, toast, download, toCSV, toHTMLTable, esc, uid } from './util.js';
import { store, settings, quota, purgeOld } from './store.js';
import { CATEGORIES } from './engine.js';
import { faceOf, FACE_LABEL } from './face.js';
import * as find from './pages-find.js';
import * as watch from './pages-watch.js';
import * as mine from './pages-mine.js';

const NAV = [
  ['Найти нишу', [['', '🔎', 'Поиск ниш', find.searchPage], ['niche', '🧭', 'Анализ ниши', find.nichePage], ['keywords', '🔑', 'Ключевые слова', find.keywordsPage], ['content-plan', '🗂️', 'Контент-план', find.planPage], ['base', '🗄️', 'База ниш', find.basePage]]],
  ['Следить', [['feed', '📰', 'Лента находок', watch.feedPage], ['radars', '📡', 'Радары', watch.radarsPage], ['signals', '👁️', 'Слежка за каналами', watch.signalsPage]]],
  ['Моё', [['findings', '⭐', 'Все находки', mine.findingsPage], ['history', '🕘', 'История поисков', mine.historyPage], ['collections', '📚', 'Подборки', mine.collectionsPage], ['library', '🔖', 'Библиотека', mine.libraryPage]]],
  ['Аккаунт', [['usage', '📊', 'Квота и лимиты', mine.usagePage], ['settings', '⚙️', 'Настройки', mine.settingsPage]]],
];
const ROUTES = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([p, , , fn]) => [p, fn])));
ROUTES['result'] = mine.resultPage;

function renderNav() {
  const cur = location.hash.replace(/^#\/?/, '').split('/')[0];
  const side = $('#side');
  side.innerHTML = '';
  side.append(h('div', { class: 'brand' }, h('span', { class: 'logo' }, '◎'), 'Niche Scout'));
  for (const [title, items] of NAV) {
    side.append(h('h6', {}, title));
    for (const [p, ico, name] of items) side.append(h('a', { href: '#/' + p, class: cur === p ? 'on' : '', onclick: () => side.classList.remove('open') }, h('span', {}, ico), name));
  }
  const used = quota.used(), lim = quota.limit();
  side.append(h('div', { class: 'quota' }, `Квота YouTube сегодня: ${fmt(used)} из ${fmt(lim)}`, h('div', { class: 'bar' }, h('i', { style: { width: Math.min(100, (used / lim) * 100) + '%' } }))));
  side.append(h('a', { href: 'privacy.html', class: 'hint', style: { fontSize: '11.5px', padding: '4px 12px' } }, 'Данные и конфиденциальность'));
}

export async function route() {
  document.documentElement.dataset.theme = settings.get().theme;
  renderNav();
  const [p, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  const main = $('#main');
  main.innerHTML = '';
  main.append(h('button', { class: 'btn menu-btn', onclick: () => $('#side').classList.toggle('open') }, '☰ Меню'));
  const fn = ROUTES[p] || find.searchPage;
  if (!settings.get().apiKeys.filter(Boolean).length && p !== 'settings') main.append(keyBanner());
  try { await fn(main, rest); } catch (e) { console.error(e); main.append(h('div', { class: 'card' }, 'Ошибка: ' + e.message)); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
document.addEventListener('quota', () => { const q = $('.quota'); if (q) renderNav(); });

function keyBanner() {
  return h('div', { class: 'banner' }, h('b', {}, 'Нужен ключ YouTube Data API. '), 'Он бесплатный (10 000 единиц квоты в день). Как получить — 2 минуты: ', h('a', { href: '#/settings' }, 'Настройки → Ключи'), '.');
}

// ---------- общие компоненты ----------
export function pageHead(title, text) { return h('div', { class: 'head' }, h('h1', {}, title), text ? h('p', {}, text) : null); }

export function chipGroup(options, selected, { multi = true, onChange } = {}) {
  const sel = new Set(Array.isArray(selected) ? selected : [selected]);
  const box = h('div', { class: 'chips' });
  const draw = () => {
    box.innerHTML = '';
    for (const [val, label] of options) box.append(h('span', { class: 'chip' + (sel.has(val) ? ' on' : ''), onclick: () => {
      if (multi) { sel.has(val) ? sel.delete(val) : sel.add(val); } else { sel.clear(); sel.add(val); }
      draw(); onChange?.(multi ? [...sel] : val);
    } }, label));
  };
  draw();
  box.value = () => (multi ? [...sel] : [...sel][0]);
  return box;
}

export function progressBox() {
  const el = h('div', { class: 'progress' }, h('span', { class: 'spin' }), h('span', { class: 'msg' }, 'Запускаю…'));
  el.set = (m) => { $('.msg', el).textContent = m; };
  return el;
}

export function modal(title, body, actions = []) {
  const bg = h('div', { class: 'modal-bg', onclick: (e) => { if (e.target === bg) bg.remove(); } });
  const close = () => bg.remove();
  bg.append(h('div', { class: 'modal' }, h('h3', { style: { marginTop: 0 } }, title), body, h('div', { class: 'row', style: { justifyContent: 'flex-end', marginTop: '14px' } }, ...actions.map(([label, fn, cls]) => h('button', { class: 'btn ' + (cls || ''), onclick: async () => { if ((await fn?.()) !== false) close(); } }, label)), h('button', { class: 'btn', onclick: close }, 'Закрыть'))));
  document.body.append(bg);
  return close;
}

export const ytV = (id) => 'https://www.youtube.com/watch?v=' + id;
export const ytC = (id) => 'https://www.youtube.com/channel/' + id;

// В библиотеку (канал или видео) с заметкой и папкой
export async function addToLibrary(item) {
  const folders = [...new Set((await store.all('library')).map((x) => x.folder).filter(Boolean))];
  const note = h('textarea', { placeholder: 'Заметка (необязательно)' });
  const folder = h('input', { placeholder: 'Папка (необязательно)', list: 'lib-folders' });
  const dl = h('datalist', { id: 'lib-folders' }, folders.map((f) => h('option', { value: f })));
  modal('В библиотеку: ' + item.title, h('div', {}, folder, dl, h('div', { style: { height: '8px' } }), note), [['Сохранить', async () => {
    await store.put('library', { ...item, id: item.kind + ':' + item.refId, note: note.value, folder: folder.value.trim(), savedAt: Date.now() });
    toast('Сохранено в библиотеку');
  }, 'pri']]);
}

export async function hideChannel(id, title) {
  const s = settings.get();
  settings.set({ hidden: [...new Set([...s.hidden, id])], hiddenNames: { ...(s.hiddenNames || {}), [id]: title } });
  toast('Канал скрыт во всех поисках: ' + title);
}

// ---------- вид результатов — в results.js ----------
export { resultsView } from './results.js';

export function videoBadges(v, c) {
  const m = v.m || {};
  const out = [];
  if (m.gain != null) out.push(h('span', { class: 'b hot', title: 'Прирост просмотров по замерам' }, `+${fmt(m.gain)} за ${Math.max(1, Math.round(m.gainDays))} дн.`));
  if (m.outlier != null) out.push(h('span', { class: 'b ' + (m.outlier >= 10 ? 'hot' : m.outlier >= 3 ? 'warm' : ''), title: 'Залёт: во сколько раз больше обычного ролика канала' }, 'залёт ' + fmtX(m.outlier)));
  if (m.viral != null) out.push(h('span', { class: 'b ' + (m.viral >= 10 ? 'hot' : m.viral >= 3 ? 'warm' : ''), title: 'Виральность: просмотры ÷ подписчики' }, 'вир. ' + fmtX(m.viral)));
  if (m.perDay != null) out.push(h('span', { class: 'b', title: m.measured ? 'Измерено по снимкам' : 'Среднее за жизнь ролика' }, fmt(m.perDay) + '/день' + (m.measured ? ' ✓' : '')));
  out.push(h('span', { class: 'b' }, fmtAge(m.age ?? (Date.now() - new Date(v.publishedAt)) / 864e5)));
  if (c?.subs != null) out.push(h('span', { class: 'b' }, fmt(c.subs) + ' подп.'));
  if (c?.ageDays != null && c.ageDays < 400) out.push(h('span', { class: 'b acc' }, 'канал ' + fmtAge(c.ageDays)));
  const f = faceOf(v.channelId);
  if (f) out.push(h('span', { class: 'b' + (f.face === 'none' ? ' acc' : ''), title: 'По кадрам из середины роликов канала' }, FACE_LABEL[f.face]));
  if (v.fromCatalog) out.push(h('span', { class: 'b', title: 'Ролик не из выдачи поиска, а из каталога найденного канала' }, 'из каталога'));
  return out;
}

export function videoGrid(vs, chanMap) {
  const g = h('div', { class: 'vgrid' });
  const MAX = 300;
  for (const v of vs.slice(0, MAX)) {
    const c = chanMap?.get(v.channelId);
    g.append(h('div', { class: 'vcard' },
      h('a', { class: 'th', href: ytV(v.id), target: '_blank' }, h('img', { src: v.thumb, loading: 'lazy' }), h('span', { class: 'dur' }, v.isShort ? 'Shorts' : fmtDur(v.duration))),
      h('div', { class: 'bd' },
        h('a', { class: 't', href: ytV(v.id), target: '_blank', title: v.title }, v.title),
        h('div', { class: 'ch' }, h('a', { href: ytC(v.channelId), target: '_blank' }, v.channelTitle), ' · ', fmt(v.views), ' просм.'),
        h('div', { class: 'badges' }, videoBadges(v, c)),
        h('div', { class: 'act' },
          h('button', { class: 'btn sm', onclick: () => addToLibrary({ kind: 'video', refId: v.id, title: v.title, thumb: v.thumb, channelTitle: v.channelTitle, channelId: v.channelId, views: v.views, publishedAt: v.publishedAt }) }, '🔖'),
          h('button', { class: 'btn sm', title: 'Найти конкурентов этого канала', onclick: () => { sessionStorage.setItem('ns-comp', ytC(v.channelId)); location.hash = '#/?comp=1'; } }, 'Конкуренты'),
          h('button', { class: 'btn sm', title: 'Идея в доску', onclick: () => addIdea(v) }, '💡'),
          h('button', { class: 'btn sm ghost', title: 'Скрыть канал', onclick: () => hideChannel(v.channelId, v.channelTitle) }, '🚫'),
        ))));
  }
  if (vs.length > MAX) g.append(h('div', { class: 'empty' }, `Показаны первые ${MAX} из ${vs.length}. Сузьте фильтр или выгрузите CSV.`));
  return g;
}

export function videoTable(vs, chanMap) {
  const tb = h('tbody');
  for (const v of vs.slice(0, 1000)) {
    const c = chanMap?.get(v.channelId), m = v.m || {};
    tb.append(h('tr', {},
      h('td', {}, h('a', { href: ytV(v.id), target: '_blank' }, h('img', { class: 'mini', src: v.thumb, loading: 'lazy' }))),
      h('td', { style: { maxWidth: '360px' } }, h('a', { href: ytV(v.id), target: '_blank' }, v.title)),
      h('td', {}, h('a', { href: ytC(v.channelId), target: '_blank' }, v.channelTitle)),
      h('td', {}, fmt(v.views)), h('td', {}, fmtX(m.outlier)), h('td', {}, fmtX(m.viral)), h('td', {}, fmt(m.perDay)),
      h('td', {}, c?.subs != null ? fmt(c.subs) : '—'), h('td', {}, v.isShort ? 'Shorts' : fmtDur(v.duration)), h('td', {}, fmtDate(v.publishedAt)),
      h('td', {}, h('button', { class: 'btn sm', onclick: () => addToLibrary({ kind: 'video', refId: v.id, title: v.title, thumb: v.thumb, channelTitle: v.channelTitle, channelId: v.channelId, views: v.views }) }, '🔖'))));
  }
  return h('div', { class: 'tscroll' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['', 'Название', 'Канал', 'Просмотры', 'Залёт', 'Вир.', 'В день', 'Подп.', 'Длина', 'Вышло', ''].map((x) => h('th', {}, x)))), tb));
}

export function channelGrid(cs) {
  const g = h('div', { class: 'vgrid' });
  for (const c of cs.slice(0, 200)) {
    g.append(h('div', { class: 'ccard' },
      h('div', { class: 'top' }, c.thumb ? h('img', { src: c.thumb, loading: 'lazy' }) : null, h('div', {}, h('a', { href: ytC(c.id), target: '_blank' }, h('b', {}, c.title)), h('div', { class: 'hint' }, (c.handle || '') + (c.featured ? ' · рекомендован автором' : '')))),
      h('div', { class: 'stats' },
        h('div', {}, h('small', {}, 'Подписчики'), c.subs != null ? fmt(c.subs) : 'скрыто'),
        h('div', {}, h('small', {}, 'Роликов'), fmt(c.videoCount)),
        h('div', {}, h('small', {}, 'На теме'), c.ageDays != null && c.ageDays < 9000 ? fmtAge(c.ageDays) : 'давно'),
        h('div', {}, h('small', {}, 'Свежие набирают'), fmt(c.recentMedian))),
      h('div', { class: 'badges' },
        c.subs ? h('span', { class: 'b ' + (c.views / c.subs >= 50 ? 'hot' : '') }, 'просм./подп. ' + fmtX(c.views / Math.max(100, c.subs))) : null,
        c.growth ? h('span', { class: 'b ' + (c.growth >= 3 ? 'hot' : c.growth >= 1.5 ? 'warm' : '') }, 'рост ' + fmtX(c.growth)) : null,
        c.uploadsPerWeek ? h('span', { class: 'b' }, c.uploadsPerWeek.toFixed(1) + ' в нед.') : null,
        c.shortsShare > 0.5 ? h('span', { class: 'b' }, 'в основном Shorts') : null,
        c.typicalDur ? h('span', { class: 'b' }, 'обычно ' + fmtDur(Math.round(c.typicalDur))) : null),
      c.best ? h('div', { class: 'hint' }, 'Лучший ролик: ', h('a', { href: ytV(c.best.id), target: '_blank' }, c.best.title), ' — ', fmt(c.best.views)) : null,
      h('div', { class: 'act row' },
        h('button', { class: 'btn sm', onclick: () => addToLibrary({ kind: 'channel', refId: c.id, title: c.title, thumb: c.thumb, subs: c.subs }) }, '🔖 В библиотеку'),
        h('button', { class: 'btn sm', onclick: () => { sessionStorage.setItem('ns-comp', ytC(c.id)); location.hash = '#/?comp=1'; } }, 'Конкуренты'),
        h('button', { class: 'btn sm ghost', onclick: () => hideChannel(c.id, c.title) }, '🚫'))));
  }
  return g;
}

const COLS = [
  { label: 'Название', get: (v) => v.title, html: (v) => `<a href="${ytV(v.id)}">${esc(v.title)}</a>` },
  { label: 'Обложка', get: (v) => v.thumb, html: (v) => `<img src="${v.thumb}">` },
  { label: 'Канал', get: (v) => v.channelTitle },
  { label: 'Ссылка', get: (v) => ytV(v.id) },
  { label: 'Просмотры', get: (v) => v.views },
  { label: 'Залёт ×', get: (v) => v.m?.outlier?.toFixed(1) ?? '' },
  { label: 'Виральность ×', get: (v) => v.m?.viral?.toFixed(1) ?? '' },
  { label: 'В день', get: (v) => Math.round(v.m?.perDay || 0) },
  { label: 'Длительность, с', get: (v) => v.duration },
  { label: 'Shorts', get: (v) => (v.isShort ? 'да' : '') },
  { label: 'Вышло', get: (v) => v.publishedAt?.slice(0, 10) },
];
const CCOLS = [
  { label: 'Канал', get: (c) => c.title, html: (c) => `<a href="${ytC(c.id)}">${esc(c.title)}</a>` },
  { label: 'Ссылка', get: (c) => ytC(c.id) },
  { label: 'Подписчики', get: (c) => c.subs ?? '' },
  { label: 'Роликов', get: (c) => c.videoCount },
  { label: 'Просмотры всего', get: (c) => c.views },
  { label: 'Первый ролик', get: (c) => c.firstVideoAt?.slice(0, 10) || '' },
  { label: 'Медиана просмотров', get: (c) => Math.round(c.medianViews || 0) },
  { label: 'Свежие (медиана 5)', get: (c) => Math.round(c.recentMedian || 0) },
  { label: 'Рост ×', get: (c) => c.growth?.toFixed(1) ?? '' },
  { label: 'Роликов в неделю', get: (c) => c.uploadsPerWeek?.toFixed(1) ?? '' },
];
export function exportResult(result, kind) {
  const name = (result.title || 'результат').replace(/[^\wа-яё\- ]+/gi, '').slice(0, 50);
  if (kind === 'csv') {
    download(name + ' — ролики.csv', toCSV(result.videos, COLS), 'text/csv');
    if (result.channels.length) download(name + ' — каналы.csv', toCSV(result.channels, CCOLS), 'text/csv');
  } else {
    const html = toHTMLTable(result.title, result.videos.slice().sort((a, b) => (b.m?.outlier || 0) - (a.m?.outlier || 0)), COLS.filter((c) => c.label !== 'Ссылка'));
    download(name + '.html', html, 'text/html');
  }
}

export async function toCollection(result) {
  const cols = await store.all('collections');
  const sel = h('select', {}, h('option', { value: '' }, '+ Новая подборка'), cols.map((c) => h('option', { value: c.id }, c.name)));
  const name = h('input', { placeholder: 'Название новой подборки' });
  modal('Добавить в подборку', h('div', {}, sel, h('div', { style: { height: '8px' } }), name), [['Добавить', async () => {
    let c = cols.find((x) => x.id === sel.value);
    if (!c) c = { id: uid(), name: name.value.trim() || 'Подборка', items: [], createdAt: Date.now() };
    if (!c.items.includes(result.id)) c.items.push(result.id);
    await store.put('collections', c);
    toast('Добавлено в подборку «' + c.name + '»');
  }, 'pri']]);
}

export async function addIdea(v) {
  await store.put('ideas', { id: uid(), title: v.title, refId: v.id, thumb: v.thumb, channelTitle: v.channelTitle, status: 'idea', note: '', createdAt: Date.now() });
  toast('Идея добавлена на доску (Библиотека → Доска идей)');
}

// старт — в самом конце, когда все экспорты модуля уже определены
route();
setTimeout(() => purgeOld().catch(() => {}), 3000);
