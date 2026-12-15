// Раздел «Следить»: лента находок, радары, слежка за каналами (+ Telegram, + облачный запуск через GitHub Actions).
import { h, fmt, fmtX, fmtDate, fmtDateTime, fmtAge, toast, uid, median, daysSince, download, esc } from './util.js';
import { store, settings } from './store.js';
import * as yt from './yt.js';
import { CATEGORIES, LANGS, runSearch, estimateUnits } from './engine.js';
import { pageHead, chipGroup, progressBox, modal, ytV, ytC, videoGrid } from './app.js';

// ---------- Telegram ----------
export async function tgSend(text) {
  const { tgToken, tgChat } = settings.get();
  if (!tgToken || !tgChat) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: tgChat, text: text.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }) });
    return r.ok;
  } catch { return false; }
}

// ---------- Лента ----------
export async function feedPage(main) {
  main.append(pageHead('Лента находок', 'Сюда радары кладут новые каналы и ролики, а слежка — уведомления о конкурентах. Откройте запись — находки будут карточками.'));
  const local = (await store.all('feed')).sort((a, b) => b.at - a.at);
  let cloud = [];
  try { const r = await fetch('data/feed.json', { cache: 'no-store' }); if (r.ok) cloud = (await r.json()).entries || []; } catch {}
  main.append(h('div', { class: 'row', style: { marginBottom: '12px' } }, h('a', { class: 'btn pri', href: '#/radars' }, '+ Новый радар'), h('a', { class: 'btn', href: '#/signals' }, 'Слежка за каналами'),
    local.length ? h('button', { class: 'btn ghost', onclick: async () => { if (confirm('Очистить ленту (только записи браузера)?')) { await store.clear('feed'); location.reload(); } } }, 'Очистить') : null));
  const all = [...local.map((e) => ({ ...e, src: 'browser' })), ...cloud.map((e) => ({ ...e, src: 'cloud' }))].sort((a, b) => b.at - a.at);
  if (!all.length) return main.append(h('div', { class: 'card empty' }, 'Пока пусто. Создайте радар и запустите его — или включите облачный запуск, чтобы радары работали каждый день без вас.'));
  for (const e of all.slice(0, 100)) main.append(feedEntry(e));
}

function feedEntry(e) {
  const body = h('div', { style: { display: 'none', marginTop: '12px' } });
  const head = h('div', { class: 'row', style: { cursor: 'pointer' }, onclick: () => { body.style.display = body.style.display === 'none' ? '' : 'none'; } },
    h('span', {}, e.type === 'signal' ? '👁️' : '📡'), h('b', { style: { flex: 1 } }, e.title),
    h('span', { class: 'pill' + (e.src === 'cloud' ? ' ok' : '') }, e.src === 'cloud' ? 'облако' : 'браузер'), h('span', { class: 'hint' }, fmtDateTime(e.at)));
  if (e.videos?.length) body.append(videoGrid(e.videos, new Map((e.channels || []).map((c) => [c.id, c]))));
  if (e.channels?.length && e.type !== 'signal') body.append(h('div', { class: 'list' }, e.channels.slice(0, 50).map((c) => h('div', { class: 'it' }, h('div', { class: 'grow' }, h('a', { href: ytC(c.id), target: '_blank' }, h('b', {}, c.title)), ` · ${fmt(c.subs)} подп. · ${c.videoCount} роликов`, c.ageDays != null && c.ageDays < 9000 ? ` · на теме ${fmtAge(c.ageDays)}` : '', c.why ? h('span', { class: 'pill acc', style: { marginLeft: '6px' } }, c.why) : null)))));
  if (e.resultId) body.append(h('a', { class: 'btn sm', href: '#/result/' + e.resultId, style: { marginTop: '8px' } }, 'Открыть полный результат'));
  return h('div', { class: 'card' }, head, body);
}

// ---------- Радары ----------
export async function radarsPage(main) {
  main.append(pageHead('Радары', 'Радар сам ищет новые каналы и ролики по вашим темам и кладёт находки в ленту. В браузере — по кнопке; в облаке (GitHub Actions) — каждый день, даже когда компьютер выключен.'));
  const radars = await store.all('radars');
  main.append(h('div', { class: 'row', style: { marginBottom: '12px' } }, h('button', { class: 'btn pri', onclick: () => editRadar() }, '+ Новый радар'), h('button', { class: 'btn', onclick: () => cloudHelp() }, '☁️ Облачный запуск'), h('button', { class: 'btn', onclick: exportCloudConfig }, 'Скачать config.json для облака')));
  if (!radars.length) main.append(h('div', { class: 'card' }, h('h3', {}, 'Как работает радар'), h('ol', {},
    h('li', {}, 'Вы задаёте темы (по строке), языки и категории находок.'),
    h('li', {}, 'Радар ищет ролики за последнюю неделю и проверяет каналы.'),
    h('li', {}, 'В ленту попадают только новые каналы — те, что этот радар ещё не показывал.'),
    h('li', {}, 'Если подключён Telegram — короткий список приходит туда.'))));
  for (const r of radars) {
    const status = h('span', { class: 'hint' }, r.lastRun ? 'последний запуск ' + fmtDateTime(r.lastRun) + ` · новых: ${r.lastNew ?? 0}` : 'ещё не запускался');
    main.append(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, '📡 ' + r.name), status),
      h('p', { class: 'hint' }, `Темы: ${r.queries.join(' · ')} · языки: ${r.langs.join(', ')} · ${r.categories.map((c) => CATEGORIES.find((x) => x.id === c)?.name).join(', ')} · ≈ ${fmt(estimateUnits({ subqueries: r.queries.length * r.langs.length, depth: 'fast' }))} ед. за запуск`),
      h('div', { class: 'row' },
        h('button', { class: 'btn pri sm', onclick: async (ev) => { ev.target.disabled = true; const p = progressBox(); ev.target.closest('.card').append(p); try { const n = await runRadar(r, p.set); toast(`Радар «${r.name}»: новых каналов ${n}`); location.hash = '#/feed'; } catch (e) { toast(e.message, 'err'); } finally { p.remove(); ev.target.disabled = false; } } }, 'Запустить сейчас'),
        h('button', { class: 'btn sm', onclick: () => editRadar(r) }, 'Изменить'),
        h('button', { class: 'btn sm danger', onclick: async () => { if (confirm('Удалить радар?')) { await store.del('radars', r.id); location.reload(); } } }, 'Удалить'))));
  }
}

function editRadar(r) {
  r = r || { id: uid(), name: '', queries: [], langs: settings.get().langs, categories: ['newViral', 'anomaly', 'gem', 'fast'], seen: [], createdAt: Date.now() };
  const name = h('input', { value: r.name, placeholder: 'Название, например: Библия EN' });
  const qs = h('textarea', { placeholder: 'Темы — по одной на строку' }); qs.value = r.queries.join('\n');
  const langs = chipGroup(LANGS.slice(0, 13), r.langs);
  const cats = chipGroup(CATEGORIES.map((c) => [c.id, c.icon + ' ' + c.name]), r.categories);
  modal(r.name ? 'Радар: ' + r.name : 'Новый радар', h('div', {}, h('label', { class: 'f' }, 'Название'), name, h('label', { class: 'f' }, 'Темы'), qs, h('label', { class: 'f' }, 'Языки'), langs, h('label', { class: 'f' }, 'Что искать'), cats),
    [['Сохранить', async () => {
      r.name = name.value.trim() || 'Радар'; r.queries = qs.value.split('\n').map((x) => x.trim()).filter(Boolean); r.langs = langs.value(); r.categories = cats.value();
      if (!r.queries.length) { toast('Добавьте хотя бы одну тему', 'err'); return false; }
      await store.put('radars', r); location.reload();
    }, 'pri']]);
}

export async function runRadar(r, onProgress) {
  const res = await runSearch({ lines: r.queries, categories: r.categories, period: 'week', duration: 'any', type: 'any', order: 'relevance', depth: 'fast', langs: r.langs, translate: true }, onProgress);
  res.title = 'Радар: ' + r.name; res.kind = 'radar';
  await store.put('searches', res);
  const seen = new Set(r.seen || []);
  const chanMap = new Map(res.channels.map((c) => [c.id, c]));
  const vmap = new Map(res.videos.map((v) => [v.id, v]));
  const foundCh = new Set(), foundV = [];
  for (const c of r.categories) {
    (res.cats[c]?.channels || []).forEach((id) => foundCh.add(id));
    (res.cats[c]?.videos || []).forEach((id) => { const v = vmap.get(id); if (v) { foundV.push(v); foundCh.add(v.channelId); } });
  }
  const fresh = [...foundCh].filter((id) => !seen.has(id));
  const freshV = foundV.filter((v) => fresh.includes(v.channelId)).filter((v, i, a) => a.findIndex((x) => x.id === v.id) === i).slice(0, 30);
  r.seen = [...seen, ...fresh].slice(-5000); r.lastRun = Date.now(); r.lastNew = fresh.length;
  await store.put('radars', r);
  if (fresh.length) {
    const entry = { id: uid(), type: 'radar', radarId: r.id, at: Date.now(), title: `${r.name}: ${fresh.length} новых каналов`, resultId: res.id, channels: fresh.map((id) => chanMap.get(id)).filter(Boolean), videos: freshV };
    await store.put('feed', entry);
    await tgSend(`📡 <b>${esc(r.name)}</b>: ${fresh.length} новых каналов\n` + entry.channels.slice(0, 10).map((c) => `• <a href="${ytC(c.id)}">${esc(c.title)}</a> — ${fmt(c.subs)} подп.`).join('\n'));
  }
  return fresh.length;
}

// ---------- Слежка за каналами ----------
export async function signalsPage(main) {
  main.append(pageHead('Слежка за каналами', 'Узнавайте первым, когда у конкурента выходит ролик или он начинает залетать, — пока тема свежая. Проверка почти бесплатна: ≈ 2 ед. квоты на канал.'));
  const groups = await store.all('signals');
  const out = h('div');
  main.append(h('div', { class: 'row', style: { marginBottom: '12px' } },
    h('button', { class: 'btn pri', onclick: () => editGroup() }, '+ Создать группу'),
    groups.length ? h('button', { class: 'btn', onclick: async (e) => { e.target.disabled = true; const p = progressBox(); out.prepend(p); try { const n = await checkAll(p.set); toast('Проверено. Новых уведомлений: ' + n); location.reload(); } catch (er) { toast(er.message, 'err'); } finally { p.remove(); e.target.disabled = false; } } }, 'Проверить все сейчас') : null,
    h('label', { class: 'hint' }, h('input', { type: 'checkbox', checked: localStorage.getItem('ns-autocheck') === '1', onchange: (e) => { localStorage.setItem('ns-autocheck', e.target.checked ? '1' : '0'); setupAutocheck(); } }), ' проверять каждые 30 минут, пока сайт открыт')));
  main.append(h('div', { class: 'card' }, h('h3', {}, 'Как это работает'), h('p', { class: 'hint', style: { margin: 0 } }, 'Добавьте каналы в группу и выберите правила: «вышел новый ролик» и/или «ролик залетает» (за первые N часов набрал в X раз больше обычного для канала). Уведомления появятся ниже, в ленте и в Telegram. Для проверки без компьютера — облачный запуск в «Радарах».')));
  for (const g of groups) {
    main.append(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: { margin: 0, flex: 1 } }, '👁️ ' + g.name), h('span', { class: 'hint' }, g.lastChecked ? 'проверено ' + fmtDateTime(g.lastChecked) : 'ещё не проверялась')),
      h('p', { class: 'hint' }, `${g.channels.length} каналов · правила: ${g.rules.newVideo ? 'новый ролик; ' : ''}залёт от ×${g.rules.outlierX} за ${g.rules.withinH} ч`),
      h('div', { class: 'chips' }, g.channels.map((c) => h('a', { class: 'chip', href: ytC(c.id), target: '_blank' }, c.title))),
      h('div', { class: 'row', style: { marginTop: '10px' } }, h('button', { class: 'btn sm', onclick: () => editGroup(g) }, 'Изменить'), h('button', { class: 'btn sm danger', onclick: async () => { if (confirm('Удалить группу?')) { await store.del('signals', g.id); location.reload(); } } }, 'Удалить'))));
  }
  const notes = (await store.all('feed')).filter((e) => e.type === 'signal').sort((a, b) => b.at - a.at);
  main.append(out, h('div', { class: 'card' }, h('h3', {}, 'Уведомления'), notes.length ? h('div', {}, notes.slice(0, 30).map((n) => h('div', { style: { marginBottom: '12px' } }, h('div', { class: 'hint' }, fmtDateTime(n.at) + ' · ' + n.title), videoGrid(n.videos, new Map((n.channels || []).map((c) => [c.id, c])))))) : h('div', { class: 'empty' }, 'Пока ничего. Как только сработает правило, ролик появится здесь.')));
}

function editGroup(g) {
  g = g || { id: uid(), name: '', channels: [], rules: { newVideo: true, outlierX: 3, withinH: 48 }, known: {}, createdAt: Date.now() };
  const name = h('input', { value: g.name, placeholder: 'Название группы' });
  const list = h('textarea', { placeholder: 'Каналы — по одному на строку: ссылка, @имя или UC…' }); list.value = g.channels.map((c) => ytC(c.id)).join('\n');
  const nv = h('input', { type: 'checkbox', checked: g.rules.newVideo });
  const ox = h('input', { type: 'number', value: g.rules.outlierX, style: { width: '80px' } });
  const wh = h('input', { type: 'number', value: g.rules.withinH, style: { width: '80px' } });
  modal(g.name ? 'Группа: ' + g.name : 'Новая группа', h('div', {}, h('label', { class: 'f' }, 'Название'), name, h('label', { class: 'f' }, 'Каналы'), list,
    h('label', { class: 'f' }, 'Правила'), h('label', {}, nv, ' Сообщать о каждом новом ролике'), h('div', { class: 'row', style: { marginTop: '8px' } }, 'Ролик залетает: от ×', ox, 'к обычному за первые', wh, 'часов')),
    [['Сохранить', async () => {
      g.name = name.value.trim() || 'Группа';
      g.rules = { newVideo: nv.checked, outlierX: +ox.value || 3, withinH: +wh.value || 48 };
      const chans = [];
      for (const raw of list.value.split('\n').map((x) => x.trim()).filter(Boolean)) {
        const r = await yt.resolve(raw).catch(() => null);
        if (r?.channel) chans.push({ id: r.channel.id, title: r.channel.title, uploads: r.channel.uploads, subs: r.channel.subs });
        else toast('Не нашёл канал: ' + raw, 'err');
      }
      g.channels = chans;
      await store.put('signals', g); location.reload();
    }, 'pri']]);
}

export async function checkAll(onProgress = () => {}) {
  const groups = await store.all('signals');
  let total = 0;
  for (const g of groups) {
    const hitsV = [], hitsC = [];
    for (const c of g.channels) {
      onProgress(`${g.name}: ${c.title}`);
      const ids = await yt.uploads(c, c.median ? 10 : 50, 0);
      const vids = await yt.videos(ids, 0);
      if (!c.median || Date.now() - (c.medianAt || 0) > 7 * 864e5) { c.median = median(vids.filter((v) => !v.isShort).map((v) => v.views)) || median(vids.map((v) => v.views)) || 1; c.medianAt = Date.now(); }
      const known = new Set(g.known[c.id] || []);
      const first = !g.known[c.id];
      for (const v of vids.slice(0, 10)) {
        const ageH = daysSince(v.publishedAt) * 24;
        const x = v.views / Math.max(50, c.median);
        v.m = { outlier: x, age: ageH / 24, perDay: v.views / Math.max(1 / 24, ageH / 24) };
        const isNew = !known.has(v.id) && !first;
        const flagged = (g.flagged || []).includes(v.id);
        if ((isNew && g.rules.newVideo) || (!flagged && ageH <= g.rules.withinH && x >= g.rules.outlierX)) {
          v.reason = isNew ? 'новый ролик' : `залёт ×${x.toFixed(1)} за ${Math.round(ageH)} ч`;
          hitsV.push(v); if (!hitsC.find((y) => y.id === c.id)) hitsC.push({ id: c.id, title: c.title, subs: c.subs, medianViews: c.median });
          if (!isNew || x >= g.rules.outlierX) g.flagged = [...(g.flagged || []), v.id].slice(-500);
        }
        known.add(v.id);
      }
      g.known[c.id] = [...known].slice(-100);
      await yt.saveToBase(vids, []);
    }
    g.lastChecked = Date.now();
    await store.put('signals', g);
    if (hitsV.length) {
      total += hitsV.length;
      await store.put('feed', { id: uid(), type: 'signal', at: Date.now(), title: `Слежка «${g.name}»: ${hitsV.length}`, videos: hitsV, channels: hitsC });
      await tgSend(`👁️ <b>${esc(g.name)}</b>\n` + hitsV.slice(0, 15).map((v) => `• <a href="${ytV(v.id)}">${esc(v.title)}</a> — ${esc(v.channelTitle)}, ${v.reason}, ${fmt(v.views)} просм.`).join('\n'));
    }
  }
  return total;
}

let timer;
export function setupAutocheck() {
  clearInterval(timer);
  if (localStorage.getItem('ns-autocheck') === '1') timer = setInterval(() => checkAll().catch(() => {}), 30 * 60e3);
}
setupAutocheck();

// ---------- облако ----------
async function exportCloudConfig() {
  const radars = await store.all('radars');
  const groups = await store.all('signals');
  const cfg = {
    note: 'Конфигурация для облачного запуска (GitHub Actions). Положите файл в папку radar/ репозитория.',
    radars: radars.map((r) => ({ id: r.id, name: r.name, queries: r.queries, langs: r.langs, categories: r.categories })),
    signals: groups.map((g) => ({ id: g.id, name: g.name, rules: g.rules, channels: g.channels.map((c) => ({ id: c.id, title: c.title })) })),
    tiers: settings.get().tiers,
    catRules: settings.get().catRules || {},
  };
  download('config.json', JSON.stringify(cfg, null, 2), 'application/json');
  const repo = settings.get().ghRepo;
  if (repo) setTimeout(() => window.open(`https://github.com/${repo}/upload/main/radar`, '_blank'), 400);
}

function cloudHelp() {
  const repo = settings.get().ghRepo || 'ВАШ_ЛОГИН/niche-scout';
  modal('Облачный запуск: радары и слежка каждый день', h('div', {}, h('ol', {},
    h('li', {}, 'В репозитории ', h('b', {}, repo), ' откройте Settings → Secrets and variables → Actions и добавьте секреты: ', h('code', {}, 'YT_API_KEY'), ' (ключ YouTube), ', h('code', {}, 'TG_TOKEN'), ' и ', h('code', {}, 'TG_CHAT'), ' (по желанию — для Telegram).'),
    h('li', {}, 'Нажмите здесь «Скачать config.json для облака» и загрузите файл в папку ', h('code', {}, 'radar/'), ' репозитория (откроется страница загрузки, если в Настройках указан репозиторий).'),
    h('li', {}, 'Всё. Каждый день в 06:00 UTC GitHub запускает радары, а слежку — каждые 3 часа. Находки — в «Ленте» (пометка «облако») и в Telegram.'),
    h('li', {}, 'Запустить вручную: вкладка Actions → «Радары и слежка» → Run workflow.')),
    h('p', { class: 'hint' }, 'Бесплатно: GitHub Actions для публичного репозитория не ограничен по минутам. Квота YouTube тратится с ключа из секрета.')));
}
