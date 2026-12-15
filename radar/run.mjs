// Облачный запуск радаров и слежки (GitHub Actions). Node 20+, без зависимостей.
// Секреты: YT_API_KEY (можно несколько через запятую), TG_TOKEN, TG_CHAT.
// Режим: node radar/run.mjs radars | signals | all
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const MODE = process.argv[2] || 'all';
const KEYS = (process.env.YT_API_KEY || '').split(',').map((s) => s.trim()).filter(Boolean);
const TG_TOKEN = process.env.TG_TOKEN, TG_CHAT = process.env.TG_CHAT;
const SITE = process.env.SITE_URL || '';
if (!KEYS.length) { console.log('Нет секрета YT_API_KEY — облачный запуск не настроен, пропускаю.'); process.exit(0); }

const readJSON = async (p, d) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return d; } };
const cfg = await readJSON('radar/config.json', null);
if (!cfg) { console.log('Нет radar/config.json — скачайте его на сайте (Радары → «Скачать config.json для облака»).'); process.exit(0); }
const state = await readJSON('radar/state.json', { radars: {}, signals: {} });
const feed = await readJSON('data/feed.json', { entries: [] });
// Общая облачная база: всё, что радары и слежка увидели, + ежедневные замеры просмотров.
// v: id -> [название, id канала, название канала, дата, длительность, [[время, просмотры], …], когда видели]
// c: id -> [название, подписчики, просмотры, видео, дата создания, когда видели]
const base = await readJSON('data/base.json', { v: {}, c: {} });
const DAY = 864e5;
function toBase(v) {
  const now = Date.now();
  const old = base.v[v.id];
  const snaps = (old?.[5] || []).filter((x) => now - x[0] > 20 * 3600e3);
  snaps.push([now, v.views]);
  base.v[v.id] = [v.title, v.channelId, v.channelTitle, v.publishedAt, v.duration, snaps.slice(-30), now];
}
function chToBase(c) { base.c[c.id] = [c.title, c.subs, c.views, c.videoCount, c.createdAt, Date.now()]; }

let units = 0, k = 0;
const COST = { search: 100 };
async function api(ep, params) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
  for (let t = 0; t < KEYS.length; t++) {
    // ключ ограничен сайтом — передаём адрес сайта как Referer, тогда тот же ключ работает и в облаке
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${ep}?${qs}&key=${KEYS[k % KEYS.length]}`, { headers: { Referer: SITE || 'https://kolandrey.github.io/niche-scout/' } });
    const j = await r.json();
    if (r.ok) { units += COST[ep] || 1; return j; }
    const reason = j?.error?.errors?.[0]?.reason || '';
    if (/quota|rateLimit/i.test(reason)) { k++; continue; }
    if (r.status === 404) return { items: [] };
    throw new Error(j?.error?.message || 'HTTP ' + r.status);
  }
  throw new Error('Квота YouTube закончилась');
}
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const days = (d) => (Date.now() - new Date(d)) / 864e5;
const dur = (s) => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(s || '') || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' млн' : n >= 1e3 ? Math.round(n / 1e3) + ' тыс.' : String(n ?? '—'));

async function videos(ids) {
  const out = [];
  for (const c of chunk([...new Set(ids)], 50)) {
    const j = await api('videos', { part: 'snippet,statistics,contentDetails', id: c.join(',') });
    for (const v of j.items || []) out.push({ id: v.id, title: v.snippet.title, channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle, publishedAt: v.snippet.publishedAt, views: +v.statistics.viewCount || 0, duration: dur(v.contentDetails.duration), thumb: v.snippet.thumbnails?.medium?.url, isShort: dur(v.contentDetails.duration) <= 180 });
  }
  out.forEach(toBase);
  return out;
}
async function channels(ids) {
  const out = [];
  for (const c of chunk([...new Set(ids)], 50)) {
    const j = await api('channels', { part: 'snippet,statistics,contentDetails', id: c.join(',') });
    for (const x of j.items || []) out.push({ id: x.id, title: x.snippet.title, createdAt: x.snippet.publishedAt, subs: x.statistics.hiddenSubscriberCount ? null : +x.statistics.subscriberCount || 0, views: +x.statistics.viewCount || 0, videoCount: +x.statistics.videoCount || 0, uploads: x.contentDetails.relatedPlaylists.uploads });
  }
  out.forEach(chToBase);
  return out;
}
async function uploads(uploadsId, n = 50) {
  const j = await api('playlistItems', { part: 'contentDetails', playlistId: uploadsId, maxResults: n });
  return (j.items || []).map((i) => i.contentDetails.videoId);
}
async function translate(text, to) {
  try { const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${to}&dt=t&q=${encodeURIComponent(text)}`); const j = await r.json(); return j[0].map((p) => p[0]).join('') || text; } catch { return text; }
}
async function tg(text) {
  if (!TG_TOKEN || !TG_CHAT) return;
  await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: TG_CHAT, text: text.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }) }).catch(() => {});
}

// Условия категорий — те же, что на сайте (js/rules.js); свои условия приходят в config.json → catRules
const DEFAULT_RULES = {
  newViral: [{ firstDaysMax: 182, chVideosMax: 30, viewsMin: 20000, viralMin: 10 }, { firstDaysMax: 61, viewsMin: 10000, viralMin: 100 }],
  anomaly: [{ durMin: 20, chViewsMin: 1000000, chVideosMax: 50 }],
  viral: [{ viralMin: 3 }],
  gem: [{ outlierMin: 3, viewsMin: 10000, subsMax: 100000 }],
  fast: [{ ageDaysMax: 14, perHourMin: 50, viewsMin: 5000 }, { firstDaysMax: 365, accelMin: 3, viewsMin: 5000 }],
  evergreen: [{ ageDaysMin: 360, perDayMin: 240 }],
};
const CAT_NAME = { newViral: 'новый вирусный', anomaly: 'аномалия', viral: 'виральность', gem: 'жемчужина', fast: 'быстрый рост', evergreen: 'вечнозелёное' };
function fieldVal(k, v, c, m) {
  switch (k) {
    case 'dur': return v.duration / 60; case 'ageDays': return m.ageDays; case 'ageHours': return m.ageDays * 24; case 'views': return v.views;
    case 'perDay': return m.perDay; case 'perHour': return m.perHour; case 'viral': return m.viral; case 'outlier': return m.outlier;
    case 'subs': return c.subs; case 'chVideos': return c.videoCount; case 'chViews': return c.views; case 'firstDays': return c.firstDays;
    case 'avg': return c.videoCount ? c.views / c.videoCount : undefined; case 'accel': return c.accel;
  }
}
function matchSet(set, v, c, m) {
  for (const [k, lim] of Object.entries(set)) {
    if (lim === '' || lim == null) continue;
    const x = fieldVal(k.slice(0, -3), v, c, m);
    if (x == null || isNaN(x)) return false;
    if (k.endsWith('Min') ? x < lim : x > lim) return false;
  }
  return true;
}

async function runRadar(r) {
  const st = state.radars[r.id] || (state.radars[r.id] = { seen: [] });
  const seen = new Set(st.seen);
  const after = new Date(Date.now() - 7 * 864e5).toISOString();
  const ids = new Set();
  for (const q0 of r.queries) for (const lang of r.langs) {
    const q = lang === 'ru' && /[а-яё]/i.test(q0) ? q0 : await translate(q0, lang);
    const j = await api('search', { part: 'snippet', q, type: 'video', maxResults: 50, publishedAfter: after, relevanceLanguage: lang, order: 'relevance' });
    (j.items || []).forEach((i) => ids.add(i.id.videoId));
  }
  const vids = await videos([...ids]);
  const score = new Map(); vids.forEach((v) => score.set(v.channelId, (score.get(v.channelId) || 0) + v.views));
  const cids = [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id).filter((id) => !seen.has(id)).slice(0, 40);
  const chans = await channels(cids);
  const found = [];
  const foundV = [];
  const rules = { ...DEFAULT_RULES, ...(cfg.catRules || {}) };
  for (const c of chans) {
    const up = await videos(await uploads(c.uploads));
    const long = up.filter((v) => !v.isShort);
    const med = median((long.length >= 3 ? long : up).map((v) => v.views)) || 1;
    const complete = c.videoCount <= up.length;
    const age = complete && up.length ? days(up[up.length - 1].publishedAt) : 9999;
    const half = Math.floor(long.length / 2);
    const growth = long.length >= 6 ? (median(long.slice(0, half).map((v) => v.views)) || 0) / Math.max(1, median(long.slice(half).map((v) => v.views)) || 1) : null;
    const ch = { ...c, firstDays: age < 9000 ? age : undefined, accel: growth };
    const why = [];
    const mine = vids.filter((v) => v.channelId === c.id);
    for (const v of mine) {
      const ad = Math.max(1 / 24, days(v.publishedAt));
      const m = { outlier: v.views / Math.max(50, med), viral: c.subs ? v.views / Math.max(1, c.subs) : undefined, ageDays: ad, perDay: v.views / ad, perHour: v.views / (ad * 24) };
      let hit = false;
      for (const cat of r.categories) {
        if (rules[cat] && rules[cat].some((set) => matchSet(set, v, ch, m))) { why.push(CAT_NAME[cat] || cat); hit = true; }
      }
      if (hit) foundV.push({ ...v, m });
    }
    if (why.length) found.push({ ...c, ageDays: age, why: [...new Set(why)].join(', ') });
  }
  st.seen = [...seen, ...found.map((c) => c.id)].slice(-5000);
  st.lastRun = Date.now();
  if (found.length) {
    feed.entries.unshift({ id: 'c' + Date.now() + r.id, type: 'radar', at: Date.now(), title: `${r.name}: ${found.length} новых каналов`, channels: found, videos: foundV.slice(0, 30) });
    await tg(`📡 <b>${esc(r.name)}</b>: ${found.length} новых каналов\n` + found.slice(0, 12).map((c) => `• <a href="https://www.youtube.com/channel/${c.id}">${esc(c.title)}</a> — ${fmt(c.subs)} подп., ${c.why}`).join('\n') + (SITE ? `\n\n${SITE}#/feed` : ''));
  }
  console.log(`Радар ${r.name}: ${found.length} новых`);
}

async function runSignals(g) {
  const st = state.signals[g.id] || (state.signals[g.id] = { known: {}, median: {}, flagged: [] });
  const hits = [];
  const chans = await channels(g.channels.map((c) => c.id));
  for (const c of chans) {
    const first = !st.known[c.id];
    const need = !st.median[c.id] || Date.now() - st.median[c.id].t > 7 * 864e5;
    const vids = await videos(await uploads(c.uploads, need ? 50 : 10));
    if (need) st.median[c.id] = { t: Date.now(), v: median(vids.filter((v) => !v.isShort).map((v) => v.views)) || median(vids.map((v) => v.views)) || 1 };
    const med = st.median[c.id].v;
    const known = new Set(st.known[c.id] || []);
    for (const v of vids.slice(0, 10)) {
      const ageH = days(v.publishedAt) * 24, x = v.views / Math.max(50, med);
      const isNew = !first && !known.has(v.id);
      if ((isNew && g.rules.newVideo) || (!st.flagged.includes(v.id) && ageH <= g.rules.withinH && x >= g.rules.outlierX)) {
        hits.push({ ...v, reason: isNew ? 'новый ролик' : `залёт ×${x.toFixed(1)} за ${Math.round(ageH)} ч`, m: { outlier: x } });
        if (x >= g.rules.outlierX) st.flagged.push(v.id);
      }
      known.add(v.id);
    }
    st.known[c.id] = [...known].slice(-100);
  }
  st.flagged = st.flagged.slice(-1000);
  if (hits.length) {
    feed.entries.unshift({ id: 's' + Date.now() + g.id, type: 'signal', at: Date.now(), title: `Слежка «${g.name}»: ${hits.length}`, videos: hits, channels: chans.map((c) => ({ id: c.id, title: c.title, subs: c.subs })) });
    await tg(`👁️ <b>${esc(g.name)}</b>\n` + hits.slice(0, 15).map((v) => `• <a href="https://youtu.be/${v.id}">${esc(v.title)}</a> — ${esc(v.channelTitle)}, ${v.reason}, ${fmt(v.views)} просм.`).join('\n'));
  }
  console.log(`Слежка ${g.name}: ${hits.length}`);
}

try {
  if (MODE === 'radars' || MODE === 'all') for (const r of cfg.radars || []) await runRadar(r).catch((e) => console.error(r.name, e.message));
  if (MODE === 'signals' || MODE === 'all') for (const g of cfg.signals || []) await runSignals(g).catch((e) => console.error(g.name, e.message));
  // раз в сутки обновляем просмотры роликов базы, которые видели за последние 30 дней (1 ед. на 50 роликов)
  if ((MODE === 'radars' || MODE === 'all') && Date.now() - (base.refreshedAt || 0) > 20 * 3600e3) {
    const ids = Object.entries(base.v).filter(([, x]) => Date.now() - x[6] <= 30 * DAY).sort((a, b) => b[1][6] - a[1][6]).slice(0, 5000).map(([id]) => id);
    const before = units;
    const seen = ids.map((id) => base.v[id][6]);
    await videos(ids).catch((e) => console.error('Обновление базы:', e.message));
    ids.forEach((id, i) => { if (base.v[id]) base.v[id][6] = seen[i]; }); // «когда видели» не трогаем при обновлении
    const cids = [...new Set(ids.map((id) => base.v[id]?.[1]).filter(Boolean))];
    await channels(cids).catch(() => {});
    base.refreshedAt = Date.now();
    console.log(`База: обновлено ${ids.length} роликов за ${units - before} ед.`);
  }
} finally {
  // база: не больше 12 000 роликов и 4 000 каналов, выкидываем давно не встречавшиеся
  // правила YouTube API: без обновления данные не храним дольше 30 дней
  const cut = Date.now() - 30 * DAY;
  for (const [id, x] of Object.entries(base.v)) { x[5] = (x[5] || []).filter((p) => p[0] >= cut); if (!x[5].length) delete base.v[id]; }
  for (const [id, x] of Object.entries(base.c)) if (x[5] < cut) delete base.c[id];
  const vk = Object.entries(base.v).sort((a, b) => b[1][6] - a[1][6]).slice(0, 12000);
  base.v = Object.fromEntries(vk);
  base.c = Object.fromEntries(Object.entries(base.c).sort((a, b) => b[1][5] - a[1][5]).slice(0, 4000));
  base.updatedAt = Date.now();
  await mkdir('data', { recursive: true });
  await writeFile('data/base.json', JSON.stringify(base));
  feed.entries = feed.entries.slice(0, 200);
  feed.updatedAt = Date.now();
  await mkdir('data', { recursive: true });
  await writeFile('data/feed.json', JSON.stringify(feed));
  await writeFile('radar/state.json', JSON.stringify(state));
  console.log('Потрачено квоты:', units);
}
