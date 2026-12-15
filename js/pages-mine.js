// Раздел «Моё» и «Аккаунт»: находки, история, подборки, библиотека, квота, настройки, страница результата.
import { h, fmt, fmtDate, fmtDateTime, toast, uid, download, median } from './util.js';
import { store, settings, quota, exportAll, importAll } from './store.js';
import { CATEGORIES, LANGS } from './engine.js';
import { pageHead, chipGroup, resultsView, modal, ytV, ytC, videoGrid, channelGrid, exportResult } from './app.js';
import { nicheResult } from './pages-find.js';

const KIND = { search: 'Поиск', competitors: 'Конкуренты', mass: 'Массовый анализ', niche: 'Анализ ниши', radar: 'Радар' };

// ---------- страница одного результата ----------
export async function resultPage(main, [id]) {
  const r = await store.get('searches', id);
  if (!r) return main.append(h('div', { class: 'card empty' }, 'Результат не найден.'));
  main.append(pageHead(r.title, `${KIND[r.kind] || ''} · ${fmtDateTime(r.at)} · ${r.videos.length} роликов, ${r.channels.length} каналов · потрачено ${fmt(r.units)} ед. квоты. Открытие из истории квоту не тратит.`));
  if (r.kind === 'niche') return main.append(nicheResult(r));
  main.append(h('div', { class: 'card' }, resultsView(r, { initialTab: r.kind === 'mass' || r.kind === 'competitors' ? 'channels' : undefined })));
}

// ---------- все находки ----------
export async function findingsPage(main) {
  main.append(pageHead('Все находки', 'Находки из всех ваших поисков сразу, по категориям. Без новых запросов к YouTube.'));
  const all = (await store.all('searches')).filter((s) => s.cats);
  if (!all.length) return main.append(h('div', { class: 'card empty' }, 'Здесь пока пусто — запустите поиск в «Поиске ниш».'));
  main.append(h('div', { class: 'card' }, resultsView(merge(all, 'Все находки'))));
}

function merge(list, title) {
  const vids = new Map(), chans = new Map();
  const cats = Object.fromEntries(CATEGORIES.map((c) => [c.id, { videos: new Set(), channels: new Set() }]));
  for (const r of list) {
    r.videos.forEach((v) => { if (!vids.has(v.id) || vids.get(v.id).views < v.views) vids.set(v.id, v); });
    r.channels.forEach((c) => { if (!chans.has(c.id) || (c.enriched && !chans.get(c.id).enriched)) chans.set(c.id, c); });
    for (const [k, v] of Object.entries(r.cats || {})) { v.videos.forEach((x) => cats[k]?.videos.add(x)); v.channels.forEach((x) => cats[k]?.channels.add(x)); }
  }
  const inCats = new Set(Object.values(cats).flatMap((c) => [...c.videos]));
  return {
    id: 'merged', kind: 'search', title, at: Date.now(), units: 0, params: {},
    videos: [...vids.values()].filter((v) => inCats.has(v.id) || list.length === 1),
    channels: [...chans.values()],
    cats: Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, { videos: [...v.videos], channels: [...v.channels] }])),
  };
}

// ---------- история ----------
export async function historyPage(main) {
  main.append(pageHead('История поисков', 'Все ваши поиски ниш, конкурентов, массовые проверки и анализы ниш. Откройте любой — результаты без новых запросов к YouTube.'));
  const all = (await store.all('searches')).sort((a, b) => b.at - a.at);
  const cols = await store.all('collections');
  let kind = 'all';
  const tabs = chipGroup([['all', 'Все'], ['search', 'Поиски'], ['competitors', 'Конкуренты'], ['mass', 'Массовый анализ'], ['niche', 'Анализ ниши'], ['radar', 'Радары']], 'all', { multi: false, onChange: (v) => { kind = v; draw(); } });
  const list = h('div', { class: 'list' });
  function draw() {
    list.innerHTML = '';
    const items = all.filter((r) => kind === 'all' || r.kind === kind);
    if (!items.length) return list.append(h('div', { class: 'empty' }, 'Пусто.'));
    for (const r of items) {
      const sel = h('select', { style: { width: '170px' }, onchange: async () => {
        let c = cols.find((x) => x.id === sel.value);
        if (sel.value === 'new') { const n = prompt('Название подборки'); if (!n) return; c = { id: uid(), name: n, items: [], createdAt: Date.now() }; cols.push(c); }
        if (!c) return;
        if (!c.items.includes(r.id)) c.items.push(r.id);
        await store.put('collections', c); toast('Добавлено в «' + c.name + '»'); sel.value = '';
      } }, h('option', { value: '' }, 'В подборку…'), cols.map((c) => h('option', { value: c.id }, c.name)), h('option', { value: 'new' }, '+ Новая подборка'));
      list.append(h('div', { class: 'it' },
        h('div', { class: 'grow' }, h('a', { href: r.kind === 'niche' ? '#/niche/' + r.id : '#/result/' + r.id }, h('b', {}, r.title)),
          h('div', { class: 'hint' }, `${KIND[r.kind] || r.kind} · ${fmtDateTime(r.at)} · ${r.kind === 'niche' ? Object.keys(r.perLang).length + ' языков' : r.videos.length + ' видео, ' + r.channels.length + ' каналов'} · ${fmt(r.units)} ед.`)),
        h('span', { class: 'pill ok' }, 'Готово'), sel,
        h('button', { class: 'btn sm', onclick: () => repeat(r) }, 'Повторить'),
        h('button', { class: 'btn sm ghost', title: 'Удалить', onclick: async () => { if (confirm('Удалить из истории?')) { await store.del('searches', r.id); all.splice(all.indexOf(r), 1); draw(); } } }, '🗑')));
    }
  }
  main.append(h('div', { class: 'card' }, tabs, h('div', { style: { height: '10px' } }), list));
  draw();
}
function repeat(r) {
  if (r.kind === 'niche') { location.hash = '#/niche'; setTimeout(() => { const i = document.querySelector('main input'); if (i) i.value = r.params.inputs[0]; }, 60); return; }
  if (r.kind === 'competitors') { sessionStorage.setItem('ns-comp', r.params.input); location.hash = '#/'; return; }
  location.hash = '#/';
  setTimeout(() => {
    const t = document.querySelector('main textarea');
    if (t && r.params?.lines) { t.value = r.params.lines.join('\n'); t.dispatchEvent(new Event('input')); }
    if (r.kind === 'mass') { const ts = document.querySelectorAll('main textarea'); const m = ts[ts.length - 1]; m.value = r.params.inputs.join('\n'); m.dispatchEvent(new Event('input')); m.scrollIntoView(); }
  }, 60);
}

// ---------- подборки ----------
export async function collectionsPage(main, [id]) {
  main.append(pageHead('Подборки', 'Соберите несколько поисков в одну подборку — сводка и общие находки по всем сразу.'));
  const cols = (await store.all('collections')).sort((a, b) => b.createdAt - a.createdAt);
  const name = h('input', { placeholder: 'Название подборки' });
  main.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, name), h('button', { class: 'btn pri', onclick: async () => { const c = { id: uid(), name: name.value.trim() || 'Подборка', items: [], createdAt: Date.now() }; await store.put('collections', c); location.hash = '#/collections/' + c.id; } }, 'Создать')),
    cols.length ? h('div', { class: 'chips', style: { marginTop: '12px' } }, cols.map((c) => h('a', { class: 'chip' + (c.id === id ? ' on' : ''), href: '#/collections/' + c.id }, `${c.name} (${c.items.length})`))) : h('p', { class: 'hint' }, 'Подборок пока нет. Создайте здесь или добавьте поиск из «Истории».')));
  const c = cols.find((x) => x.id === id);
  if (!c) return;
  const items = (await Promise.all(c.items.map((i) => store.get('searches', i)))).filter(Boolean);
  const withCats = items.filter((r) => r.cats);
  const m = withCats.length ? merge(withCats, c.name) : null;
  main.append(h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, c.name),
      m ? h('button', { class: 'btn sm', onclick: () => exportResult(m, 'csv') }, 'CSV') : null,
      h('button', { class: 'btn sm danger', onclick: async () => { if (confirm('Удалить подборку? Сами поиски останутся в истории.')) { await store.del('collections', c.id); location.hash = '#/collections'; } } }, 'Удалить')),
    h('div', { class: 'list' }, items.map((r) => h('div', { class: 'it' }, h('div', { class: 'grow' }, h('a', { href: '#/result/' + r.id }, r.title), h('span', { class: 'hint' }, ' · ' + fmtDate(r.at))),
      h('button', { class: 'btn sm ghost', onclick: async () => { c.items = c.items.filter((x) => x !== r.id); await store.put('collections', c); location.reload(); } }, 'Убрать')))),
    m ? h('div', { class: 'kpis', style: { marginTop: '12px' } }, [['Поисков', items.length], ['Роликов', m.videos.length], ['Каналов', m.channels.length], ...CATEGORIES.map((k) => [k.name, (k.level === 'channel' ? m.cats[k.id].channels : m.cats[k.id].videos).length])].map(([k, x]) => h('div', { class: 'kpi' }, h('small', {}, k), h('b', {}, x)))) : null));
  if (m) main.append(h('div', { class: 'card' }, h('h3', {}, 'Общие находки'), resultsView(m)));
}

// ---------- библиотека + доска идей ----------
export async function libraryPage(main, [sub]) {
  main.append(pageHead('Библиотека', 'Каналы и видео, которые вы сохранили кнопкой 🔖, с заметками и папками. И доска идей для будущих роликов.'));
  main.append(h('div', { class: 'tabs' }, h('button', { class: sub !== 'ideas' ? 'on' : '', onclick: () => { location.hash = '#/library'; } }, 'Каналы и видео'), h('button', { class: sub === 'ideas' ? 'on' : '', onclick: () => { location.hash = '#/library/ideas'; } }, 'Доска идей')));
  if (sub === 'ideas') return ideasBoard(main);
  const items = (await store.all('library')).sort((a, b) => b.savedAt - a.savedAt);
  const folders = [...new Set(items.map((x) => x.folder).filter(Boolean))];
  let cur = '*';
  const box = h('div');
  const fchips = h('div', { class: 'chips' });
  const imp = h('input', { type: 'file', accept: '.json', style: { display: 'none' }, onchange: async () => { const d = JSON.parse(await imp.files[0].text()); await importAll(d, ['library', 'ideas']); toast('Импортировано'); location.reload(); } });
  function draw() {
    fchips.innerHTML = '';
    [['*', `Все · ${items.length}`], ['', `Без папки · ${items.filter((x) => !x.folder).length}`], ...folders.map((f) => [f, `${f} · ${items.filter((x) => x.folder === f).length}`])].forEach(([v, l]) => fchips.append(h('span', { class: 'chip' + (cur === v ? ' on' : ''), onclick: () => { cur = v; draw(); } }, l)));
    box.innerHTML = '';
    const list = items.filter((x) => cur === '*' || (x.folder || '') === cur);
    if (!list.length) return box.append(h('div', { class: 'empty' }, 'Пока пусто. Сохраняйте каналы и видео кнопкой 🔖 в результатах.'));
    box.append(h('div', { class: 'list' }, list.map((x) => {
      const note = h('input', { value: x.note || '', placeholder: 'заметка' });
      note.addEventListener('change', async () => { x.note = note.value; await store.put('library', x); toast('Заметка сохранена'); });
      const fold = h('input', { value: x.folder || '', placeholder: 'папка', style: { width: '140px' } });
      fold.addEventListener('change', async () => { x.folder = fold.value.trim(); await store.put('library', x); });
      return h('div', { class: 'it' },
        x.thumb ? h('img', { src: x.thumb, style: { width: x.kind === 'video' ? '120px' : '48px', borderRadius: x.kind === 'video' ? '6px' : '50%' } }) : null,
        h('div', { class: 'grow' }, h('a', { href: x.kind === 'video' ? ytV(x.refId) : ytC(x.refId), target: '_blank' }, h('b', {}, x.title)),
          h('div', { class: 'hint' }, (x.kind === 'video' ? `видео · ${x.channelTitle || ''} · ${fmt(x.views)} просм.` : `канал · ${fmt(x.subs)} подп.`) + ' · сохранено ' + fmtDate(x.savedAt)), note),
        fold, h('button', { class: 'btn sm ghost', onclick: async () => { await store.del('library', x.id); items.splice(items.indexOf(x), 1); draw(); } }, '🗑'));
    })));
  }
  main.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, fchips),
    h('button', { class: 'btn sm', onclick: async () => download('библиотека.json', JSON.stringify({ library: await store.all('library'), ideas: await store.all('ideas') }, null, 1), 'application/json') }, 'Экспорт'),
    h('button', { class: 'btn sm', onclick: () => imp.click() }, 'Импорт'), imp), h('div', { style: { height: '10px' } }), box));
  draw();
}

const COLS = [['idea', '💡 Идеи'], ['script', '✍️ Сценарий'], ['production', '🎬 В работе'], ['done', '✅ Вышло']];
async function ideasBoard(main) {
  const ideas = await store.all('ideas');
  const board = h('div', { class: 'board' });
  const t = h('input', { placeholder: 'Новая идея: тема или рабочее название' });
  main.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, t), h('button', { class: 'btn pri', onclick: async () => { if (!t.value.trim()) return; await store.put('ideas', { id: uid(), title: t.value.trim(), status: 'idea', note: '', createdAt: Date.now() }); location.reload(); } }, 'Добавить')),
    h('p', { class: 'hint' }, 'Перетаскивайте карточки между колонками. Идеи можно добавлять кнопкой 💡 на любом ролике в результатах.'), board));
  for (const [st, name] of COLS) {
    const col = h('div', { class: 'col', ondragover: (e) => e.preventDefault(), ondrop: async (e) => { const it = ideas.find((x) => x.id === e.dataTransfer.getData('text')); if (it) { it.status = st; await store.put('ideas', it); location.reload(); } } }, h('h4', {}, name));
    for (const it of ideas.filter((x) => x.status === st).sort((a, b) => b.createdAt - a.createdAt)) {
      col.append(h('div', { class: 'idea', draggable: 'true', ondragstart: (e) => e.dataTransfer.setData('text', it.id) },
        it.thumb ? h('img', { src: it.thumb, style: { width: '100%', borderRadius: '6px' } }) : null,
        h('div', {}, it.refId ? h('a', { href: ytV(it.refId), target: '_blank' }, it.title) : it.title),
        it.channelTitle ? h('div', { class: 'hint' }, 'образец: ' + it.channelTitle) : null,
        h('div', { class: 'row', style: { marginTop: '4px' } }, h('button', { class: 'btn sm ghost', onclick: async () => { const n = prompt('Заметка', it.note || ''); if (n != null) { it.note = n; await store.put('ideas', it); location.reload(); } } }, '✎'), h('button', { class: 'btn sm ghost', onclick: async () => { await store.del('ideas', it.id); location.reload(); } }, '🗑')),
        it.note ? h('div', { class: 'hint' }, it.note) : null));
    }
    board.append(col);
  }
}

// ---------- квота ----------
export async function usagePage(main) {
  main.append(pageHead('Квота и лимиты', 'Сервис бесплатный: тратится только бесплатная квота YouTube Data API ваших ключей. Сброс — в полночь по тихоокеанскому времени (10:00 Мск, 09:00 Берлин).'));
  const used = quota.used(), lim = quota.limit();
  const left = lim - used;
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Сегодня'),
    h('div', { class: 'kpis' }, [['Потрачено', fmt(used)], ['Лимит', fmt(lim)], ['Осталось', fmt(left)], ['Ключей', settings.get().apiKeys.filter(Boolean).length]].map(([k, x]) => h('div', { class: 'kpi' }, h('small', {}, k), h('b', {}, x)))),
    h('div', { class: 'bar', style: { marginTop: '12px', height: '10px' } }, h('i', { style: { width: Math.min(100, (used / lim) * 100) + '%' } })),
    h('p', { class: 'hint' }, 'Счётчик считает запросы этого браузера. Точная цифра — в Google Cloud Console → APIs → YouTube Data API v3 → Quotas.')));
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Сколько стоит что'), h('table', { class: 't' }, h('tbody', {},
    [['Поиск ниш, быстро, 1 запрос × 1 язык', '≈ 180 ед.'], ['Поиск ниш, обычно, 1 запрос × 1 язык', '≈ 560 ед.'], ['Поиск ниш, глубоко, 1 запрос × 1 язык', '≈ 1 300 ед.'], ['Конкуренты канала', '≈ 700–900 ед.'], ['Массовый анализ', '≈ 3 ед. на канал'], ['Анализ ниши: обычно / глубоко', '≈ 700 / 1 200 ед. на язык'], ['Обновить просмотры базы («Растущие за неделю»)', '1 ед. на 50 роликов'], ['Оценка фразы в «Ключевых словах»', '≈ 102 ед.'], ['Подсказки YouTube, перевод', 'бесплатно'], ['Контент-план', '≈ 3 ед. на канал'], ['Слежка: проверка канала', '≈ 2 ед.'], ['Радар (быстрый поиск за неделю)', '≈ 180 ед. на тему × язык'], ['База ниш, история, подборки, находки', 'бесплатно']].map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, h('b', {}, b))))))));
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Нужно больше?'), h('p', {}, 'Создайте ещё 1–2 ключа в других проектах Google Cloud и добавьте их в «Настройках» — сервис переключается на следующий ключ, когда кончается квота предыдущего. Каждый ключ — ещё 10 000 ед. в день.')));
  const hist = (await store.all('searches')).sort((a, b) => b.at - a.at).slice(0, 15);
  if (hist.length) main.append(h('div', { class: 'card' }, h('h3', {}, 'Последние запуски'), h('div', { class: 'list' }, hist.map((r) => h('div', { class: 'it' }, h('div', { class: 'grow' }, r.title), h('span', { class: 'hint' }, fmtDateTime(r.at)), h('b', {}, fmt(r.units) + ' ед.'))))));
}

// ---------- настройки ----------
export async function settingsPage(main) {
  const s = settings.get();
  main.append(pageHead('Настройки', 'Всё хранится только в этом браузере. Ключи никуда не отправляются, кроме самих Google / Telegram / Anthropic.'));
  // ключи
  const keys = h('textarea', { placeholder: 'AIza… — по одному ключу на строку', style: { minHeight: '70px' } }); keys.value = s.apiKeys.join('\n');
  const test = h('span', { class: 'hint' });
  main.append(h('div', { class: 'card' }, h('h3', {}, '🔑 Ключи YouTube Data API'), keys,
    h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn pri', onclick: async () => {
      settings.set({ apiKeys: keys.value.split('\n').map((x) => x.trim()).filter(Boolean) });
      test.textContent = 'Проверяю…';
      try { const yt = await import('./yt.js'); const c = await yt.channelByHandle('@YouTube'); test.textContent = c ? '✅ Ключ работает' : '⚠️ Ответ пустой'; } catch (e) { test.textContent = '❌ ' + e.message; }
    } }, 'Сохранить и проверить'), test),
    h('details', { style: { marginTop: '10px' } }, h('summary', {}, 'Как получить ключ (бесплатно, 2 минуты)'), h('ol', {},
      h('li', {}, 'Откройте ', h('a', { href: 'https://console.cloud.google.com/projectcreate', target: '_blank' }, 'console.cloud.google.com'), ' и создайте проект (или выберите существующий).'),
      h('li', {}, 'Включите ', h('a', { href: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', target: '_blank' }, 'YouTube Data API v3'), ' → Enable.'),
      h('li', {}, h('a', { href: 'https://console.cloud.google.com/apis/credentials', target: '_blank' }, 'Credentials'), ' → Create credentials → API key.'),
      h('li', {}, 'Рекомендуется: Edit API key → Application restrictions → Websites → добавьте адрес этого сайта; API restrictions → YouTube Data API v3. Тогда ключ бесполезен для чужих сайтов.'),
      h('li', {}, 'Вставьте ключ сюда. Лимит — 10 000 единиц в день на проект, бесплатно.')))));
  // оформление
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Оформление'), chipGroup([['light', 'Светлая'], ['dark', 'Тёмная']], s.theme, { multi: false, onChange: (v) => { settings.set({ theme: v }); document.documentElement.dataset.theme = v; } })));
  // языки, уровни
  const langs = chipGroup(LANGS, s.langs, { onChange: (v) => settings.set({ langs: v }) });
  const tiers = h('input', { value: s.tiers.join(', ') });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Языки поиска по умолчанию'), langs,
    h('h3', { style: { marginTop: '16px' } }, 'Уровни подписчиков'), h('p', { class: 'hint' }, 'Для фильтра «Подписчиков до» и для «Скрытых жемчужин» (берётся самый большой уровень).'), tiers,
    h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => { settings.set({ tiers: tiers.value.split(/[,; ]+/).map(Number).filter((x) => x > 0).sort((a, b) => a - b) }); toast('Сохранено'); } }, 'Сохранить')));
  // мой канал
  const my = h('input', { value: s.myChannel, placeholder: 'Ссылка на ваш канал, @имя или ролик' });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Мой канал'), h('p', { class: 'hint' }, 'Подставится в новые папки «Контент-плана», чтобы не предлагать темы, которые у вас уже есть.'), my,
    h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => { settings.set({ myChannel: my.value.trim() }); toast('Сохранено'); } }, 'Сохранить')));
  // telegram
  const tgT = h('input', { type: 'password', value: s.tgToken, placeholder: 'токен бота от @BotFather' });
  const tgC = h('input', { value: s.tgChat, placeholder: 'chat_id' });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Telegram'), h('p', { class: 'hint' }, 'Находки радаров и слежки — коротким списком со ссылками. Можно взять любого своего бота. chat_id: напишите боту /start и нажмите «Найти chat_id».'),
    h('div', { class: 'grid2' }, tgT, tgC),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn', onclick: async () => { try { const r = await fetch(`https://api.telegram.org/bot${tgT.value.trim()}/getUpdates`); const j = await r.json(); const id = j.result?.reverse().find((u) => u.message)?.message.chat.id; if (id) { tgC.value = id; toast('chat_id найден'); } else toast('Напишите боту /start и повторите', 'err'); } catch { toast('Не получилось', 'err'); } } }, 'Найти chat_id'),
      h('button', { class: 'btn pri', onclick: async () => { settings.set({ tgToken: tgT.value.trim(), tgChat: tgC.value.trim() }); const { tgSend } = await import('./pages-watch.js'); const ok = await tgSend('✅ Niche Scout подключён'); toast(ok ? 'Тестовое сообщение отправлено' : 'Не отправилось — проверьте токен и chat_id', ok ? '' : 'err'); } }, 'Сохранить и проверить'))));
  // ИИ
  const ak = h('input', { type: 'password', value: s.anthropicKey, placeholder: 'sk-ant-… (необязательно)' });
  const model = h('select', {}, [['claude-sonnet-5-5', 'Claude Sonnet 5.5 — баланс'], ['claude-haiku-5-5', 'Claude Haiku 5.5 — дешевле'], ['claude-opus-5-5', 'Claude Opus 5.5 — умнее, дороже']].map(([v, l]) => h('option', { value: v, selected: (s.aiModel || 'claude-sonnet-5-5') === v }, l)));
  main.append(h('div', { class: 'card' }, h('h3', {}, 'ИИ-тексты (необязательно, платно)'), h('p', { class: 'hint' }, 'Все цифры и выводы считаются бесплатно. Ключ Claude API нужен только для кнопок «Вывод ИИ» и «План от ИИ» — каждая показывает примерную цену.'),
    h('div', { class: 'grid2' }, ak, model), h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => { settings.set({ anthropicKey: ak.value.trim(), aiModel: model.value }); toast('Сохранено'); } }, 'Сохранить')));
  // GitHub
  const gh = h('input', { value: s.ghRepo, placeholder: 'логин/репозиторий, например kolandrey/niche-scout' });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Облачный запуск (GitHub)'), h('p', { class: 'hint' }, 'Репозиторий этого сайта — чтобы кнопка «Скачать config.json для облака» сразу открывала страницу загрузки.'), gh,
    h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => { settings.set({ ghRepo: gh.value.trim() }); toast('Сохранено'); } }, 'Сохранить')));
  // скрытые
  const hidden = s.hidden || [];
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Скрытые каналы'), h('p', { class: 'hint' }, 'Эти каналы не показываются ни в одном поиске и не предлагаются как конкуренты.'),
    hidden.length ? h('div', { class: 'list' }, hidden.map((id) => h('div', { class: 'it' }, h('a', { class: 'grow', href: ytC(id), target: '_blank' }, s.hiddenNames?.[id] || id), h('button', { class: 'btn sm', onclick: () => { settings.set({ hidden: settings.get().hidden.filter((x) => x !== id) }); location.reload(); } }, 'Вернуть')))) : h('p', {}, 'Скрытых каналов нет.')));
  // данные
  const imp = h('input', { type: 'file', accept: '.json', style: { display: 'none' }, onchange: async () => { await importAll(JSON.parse(await imp.files[0].text())); toast('Данные загружены'); location.reload(); } });
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Данные'), h('p', { class: 'hint' }, 'Перенос на другой компьютер или браузер: экспорт здесь → импорт там. Ключи в файл не попадают.'),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => download('niche-scout-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(await exportAll()), 'application/json') }, 'Экспорт моих данных (JSON)'), h('button', { class: 'btn', onclick: () => imp.click() }, 'Импорт'), imp,
      h('button', { class: 'btn danger', onclick: async () => { if (confirm('Очистить кэш запросов YouTube? Данные и история останутся.')) { const { store: st } = await import('./store.js'); await st.clear('cache'); toast('Кэш очищен'); } } }, 'Очистить кэш')),
    h('p', { class: 'hint', style: { marginTop: '12px' } }, 'Niche Scout · источник данных: YouTube Data API v3 · не связан с YouTube/Google.')));
}
