// Движок: поиск, обогащение каналов, категории находок, конкуренты, массовый анализ.
import * as yt from './yt.js';
import { quota, settings, store } from './store.js';
import { daysSince, median, quantile, uniq, translate, keywordsFromTitles, parseRef, uid, sum } from './util.js';

export const LANGS = [
  ['ru', 'Русский'], ['en', 'English'], ['es', 'Español'], ['pt', 'Português (BR)'], ['fr', 'Français'], ['de', 'Deutsch'],
  ['it', 'Italiano'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['uk', 'Українська'], ['ja', '日本語'], ['ko', '한국어'], ['ar', 'العربية'],
  ['hi', 'हिन्दी'], ['tr', 'Türkçe'], ['id', 'Bahasa Indonesia'], ['vi', 'Tiếng Việt'], ['th', 'ไทย'], ['zh', '中文'],
];
export const REGION = { en: 'US', ru: 'RU', es: 'MX', pt: 'BR', fr: 'FR', de: 'DE', it: 'IT', nl: 'NL', pl: 'PL', uk: 'UA', ja: 'JP', ko: 'KR', ar: 'SA', hi: 'IN', tr: 'TR', id: 'ID', vi: 'VN', th: 'TH', zh: 'TW' };

export const CATEGORIES = [
  { id: 'newViral', name: 'Новые вирусные каналы', icon: '🚀', level: 'channel',
    desc: 'Канал начал выкладывать ролики недавно (до полугода от первого ролика), а просмотров уже в десятки раз больше, чем подписчиков.' },
  { id: 'anomaly', name: 'Аномалии', icon: '⚡', level: 'channel',
    desc: 'У канала мало роликов, но уже много просмотров: тема «выстрелила» без долгой истории канала.' },
  { id: 'viral', name: 'Виральность', icon: '📡', level: 'video',
    desc: 'Ролик набрал намного больше, чем у канала подписчиков: YouTube показывает его далеко за пределами своей аудитории.' },
  { id: 'gem', name: 'Скрытые жемчужины', icon: '💎', level: 'video',
    desc: 'Небольшой канал, у которого ролик набрал во много раз больше, чем обычно набирают его ролики.' },
  { id: 'fast', name: 'Быстрый рост', icon: '📈', level: 'both',
    desc: 'Свежие ролики, которые набирают просмотры прямо сейчас, и молодые каналы, у которых новые ролики набирают в разы больше прежних.' },
  { id: 'evergreen', name: 'Вечнозелёные', icon: '🌲', level: 'video',
    desc: 'Старые ролики (от года), которые до сих пор стабильно набирают каждый день. Лучше искать с периодом «Любой».' },
];

export const DEPTH = { fast: { pages: 1, chans: 40, up: 50 }, normal: { pages: 2, chans: 120, up: 50 }, deep: { pages: 4, chans: 250, up: 100 } };
export const PERIOD = { any: null, day: 1, week: 7, month: 30, year: 365 };
export const DURATION = { any: [0, Infinity], lt4: [0, 240], '4-8': [240, 480], '8-20': [480, 1200], '20-40': [1200, 2400], gt20: [1200, Infinity], gt40: [2400, Infinity] };
const API_DUR = { lt4: 'short', '4-8': 'medium', '8-20': 'medium', '20-40': 'long', gt20: 'long', gt40: 'long' };

// Оценка расхода квоты до запуска
export function estimateUnits({ subqueries, depth, extraChannels = 0 }) {
  const d = DEPTH[depth];
  return subqueries * d.pages * 100 + Math.ceil((subqueries * d.pages * 50) / 50) + d.chans * (1 + Math.ceil(d.up / 50)) + extraChannels * 3;
}

// Обогащение каналов: последние ролики, медианы, дата первого ролика, рост
export async function enrichChannels(chans, { up = 50, onProgress } = {}) {
  let i = 0;
  const allVids = [];
  for (const c of chans) {
    i++;
    onProgress?.(`Каталоги каналов: ${i} из ${chans.length}`);
    try {
      const ids = await yt.uploads(c, up);
      const vids = await yt.videos(ids);
      allVids.push(...vids);
      vids.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
      const long = vids.filter((v) => !v.isShort);
      const base = long.length >= 3 ? long : vids;
      const views = base.map((v) => v.views);
      c.recentIds = vids.slice(0, 12).map((v) => v.id);
      c.medianViews = median(views);
      c.recentMedian = median(base.slice(0, 5).map((v) => v.views));
      c.olderMedian = base.length >= 8 ? median(base.slice(5).map((v) => v.views)) : null;
      c.growth = c.olderMedian ? c.recentMedian / Math.max(1, c.olderMedian) : null;
      c.shortsShare = vids.length ? vids.filter((v) => v.isShort).length / vids.length : 0;
      c.typicalDur = median(long.map((v) => v.duration));
      c.lastUploadAt = vids[0]?.publishedAt || null;
      c.best = vids.reduce((b, v) => (!b || v.views > b.views ? v : b), null);
      const complete = c.videoCount <= ids.length;
      c.firstVideoAt = complete && vids.length ? vids[vids.length - 1].publishedAt : null;
      c.ageDays = c.firstVideoAt ? daysSince(c.firstVideoAt) : (c.videoCount > ids.length ? 9999 : daysSince(c.createdAt));
      c.uploadsPerWeek = vids.length >= 2 ? vids.length / Math.max(1, (daysSince(vids[vids.length - 1].publishedAt)) / 7) : 0;
      c.enriched = true;
    } catch (e) {
      if (e instanceof yt.QuotaError || e instanceof yt.KeyError) throw e;
      c.enriched = false;
    }
  }
  return allVids;
}

// Метрики ролика относительно канала
export function videoMetrics(v, c) {
  const age = daysSince(v.publishedAt);
  const vel = yt.velocity(v);
  return {
    age,
    perDay: vel.perDay,
    measured: vel.measured,
    viral: c?.subs ? v.views / Math.max(100, c.subs) : null,
    outlier: c?.medianViews ? v.views / Math.max(50, c.medianViews) : null,
    subs: c?.subs ?? null,
  };
}

// Распределение по категориям
export function categorize(videos, chanMap, { tierMax } = {}) {
  const gemSubs = tierMax || Math.max(...(settings.get().tiers || [50000]));
  const out = Object.fromEntries(CATEGORIES.map((c) => [c.id, { videos: [], channels: [] }]));
  const pdAll = videos.map((v) => v.m.perDay);
  const fastCut = Math.max(300, quantile(pdAll, 0.75) || 0);

  for (const v of videos) {
    const m = v.m, c = chanMap.get(v.channelId);
    if (m.viral != null && m.viral >= 5 && v.views >= 10000) out.viral.videos.push(v);
    if (c && c.subs != null && c.subs <= gemSubs && m.outlier != null && m.outlier >= 5 && v.views >= 5000) out.gem.videos.push(v);
    if (m.age <= 30 && m.perDay >= fastCut && v.views >= 3000) out.fast.videos.push(v);
    if (m.age >= 365 && m.perDay >= 200) out.evergreen.videos.push(v);
  }
  for (const c of chanMap.values()) {
    if (!c.enriched) continue;
    const vps = c.subs ? c.views / Math.max(100, c.subs) : null;
    if (c.ageDays <= 190 && c.views >= 20000 && ((vps != null && vps >= 20) || (c.best && c.subs && c.best.views / Math.max(100, c.subs) >= 30))) out.newViral.channels.push(c);
    if (c.videoCount > 0 && c.videoCount <= 20 && (c.views >= 200000 || c.views / c.videoCount >= 25000)) out.anomaly.channels.push(c);
    if (c.ageDays <= 365 && c.growth != null && c.growth >= 3 && c.recentMedian >= 2000) out.fast.channels.push(c);
  }
  // ролики-представители для «канальных» категорий
  const byChan = new Map();
  for (const v of videos) { if (!byChan.has(v.channelId)) byChan.set(v.channelId, []); byChan.get(v.channelId).push(v); }
  for (const id of ['newViral', 'anomaly']) {
    out[id].videos = out[id].channels.flatMap((c) => (byChan.get(c.id) || []).sort((a, b) => b.views - a.views).slice(0, 3));
  }
  for (const k of Object.keys(out)) {
    out[k].channels.sort((a, b) => (b.views / Math.max(100, b.subs || 100)) - (a.views / Math.max(100, a.subs || 100)));
    out[k].videos.sort((a, b) => (k === 'gem' ? b.m.outlier - a.m.outlier : k === 'viral' ? b.m.viral - a.m.viral : b.m.perDay - a.m.perDay));
  }
  return out;
}

// Собираем подзапросы: строки × языки (с переводом)
export async function buildSubqueries(lines, langs, doTranslate, onProgress) {
  const subs = [];
  for (const line of lines) {
    for (const lang of langs) {
      let q = line;
      if (doTranslate) { onProgress?.(`Перевод «${line}» → ${lang}`); q = await translate(line, lang); }
      subs.push({ q, lang, src: line });
    }
  }
  const seen = new Set();
  return subs.filter((s) => { const k = s.q.toLowerCase() + '|' + s.lang; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 100);
}

// Главный поиск ниш
export async function runSearch(opts, onProgress = () => {}) {
  const t0 = quota.used();
  const d = DEPTH[opts.depth || 'normal'];
  const hidden = new Set(settings.get().hidden);
  const lines = [], seedChannels = [];

  // ссылки в запросе -> ключевые слова из каналов
  for (const raw of opts.lines) {
    const r = parseRef(raw);
    if (r && r.type !== 'text') {
      onProgress('Разбираю ссылку ' + raw);
      const res = await yt.resolve(raw);
      if (res?.channel) {
        seedChannels.push(res.channel);
        const ids = await yt.uploads(res.channel, 50);
        const vids = await yt.videos(ids);
        const kws = keywordsFromTitles(vids.map((v) => v.title).concat(res.video ? [res.video.title] : []), 3);
        lines.push(...kws);
      }
    } else if (raw.trim()) lines.push(raw.trim());
  }
  const subs = await buildSubqueries(uniq(lines), opts.langs, opts.translate, onProgress);
  const after = PERIOD[opts.period] ? new Date(Date.now() - PERIOD[opts.period] * 864e5).toISOString() : null;
  const [dmin, dmax] = opts.custom ? [opts.custom[0] * 60, opts.custom[1] * 60 || Infinity] : DURATION[opts.duration || 'any'];

  const vidIds = new Set();
  const hits = new Map();
  let n = 0;
  for (const s of subs) {
    let token;
    for (let p = 0; p < d.pages; p++) {
      n++;
      onProgress(`Поиск ${n} из ${subs.length * d.pages}: «${s.q}» (${s.lang})`);
      const q = opts.type === 'shorts' ? s.q + ' #shorts' : s.q;
      const r = await yt.search({
        q, order: opts.order || 'relevance', publishedAfter: after, lang: s.lang, region: opts.region ? REGION[s.lang] : null, pageToken: token,
        videoDuration: opts.type === 'shorts' ? 'short' : (opts.custom ? null : API_DUR[opts.duration]),
      });
      r.ids.forEach((id) => { vidIds.add(id); hits.set(id, s); });
      token = r.next;
      if (!token) break;
    }
  }
  onProgress(`Загружаю данные ${vidIds.size} роликов`);
  let vids = await yt.videos([...vidIds]);
  vids = vids.filter((v) => !v.live && !hidden.has(v.channelId));
  if (opts.type === 'shorts') vids = vids.filter((v) => v.isShort);
  else if (opts.type === 'long') vids = vids.filter((v) => !v.isShort);
  vids = vids.filter((v) => v.duration >= dmin && v.duration <= dmax);
  vids.forEach((v) => { v.q = hits.get(v.id)?.src; v.qLang = hits.get(v.id)?.lang; });

  return finishResult({ kind: 'search', title: opts.lines.join(', ').slice(0, 80), params: opts, vids, seedChannels, d, t0, onProgress, subsCount: subs.length });
}

async function finishResult({ kind, title, params, vids, seedChannels = [], extraChannelIds = [], d, t0, onProgress, subsCount = 0, catalogVids = true }) {
  const hidden = new Set(settings.get().hidden);
  // каналы: по сумме просмотров найденных роликов
  const score = new Map();
  vids.forEach((v) => score.set(v.channelId, (score.get(v.channelId) || 0) + v.views));
  const chanIds = uniq([...seedChannels.map((c) => c.id), ...extraChannelIds, ...[...score].sort((a, b) => b[1] - a[1]).map(([id]) => id)]).filter((id) => !hidden.has(id));
  onProgress(`Загружаю ${chanIds.length} каналов`);
  const chans = await yt.channels(chanIds);
  const toEnrich = chans.slice(0, Math.max(d.chans, seedChannels.length + extraChannelIds.length));
  const catalog = await enrichChannels(toEnrich, { up: d.up, onProgress });
  const chanMap = new Map(chans.map((c) => [c.id, c]));
  // ролики из каталогов тоже участвуют (там часто прячутся «залёты»)
  if (catalogVids) {
    const have = new Set(vids.map((v) => v.id));
    for (const v of catalog) if (!have.has(v.id)) { v.fromCatalog = true; vids.push(v); have.add(v.id); }
  }
  await yt.saveToBase(vids, chans);
  const fresh = new Map((await Promise.all(vids.map((v) => store.get('videos', v.id)))).filter(Boolean).map((v) => [v.id, v]));
  vids = vids.map((v) => ({ ...v, snaps: fresh.get(v.id)?.snaps }));
  vids.forEach((v) => { v.m = videoMetrics(v, chanMap.get(v.channelId)); });
  const cats = categorize(vids, chanMap);
  const result = {
    id: uid(), kind, title, at: Date.now(), params, status: 'done',
    units: quota.used() - t0, subsCount,
    videos: vids.map(({ snaps, ...v }) => v),
    channels: chans,
    cats: Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, { videos: v.videos.map((x) => x.id), channels: v.channels.map((x) => x.id) }])),
  };
  await store.put('searches', result);
  return result;
}

// Конкуренты канала: ключевые слова канала + рекомендованные им каналы -> похожие каналы
export async function runCompetitors({ input, anySize = true, depth = 'normal', langs }, onProgress = () => {}) {
  const t0 = quota.used();
  const d = DEPTH[depth];
  onProgress('Определяю канал');
  const res = await yt.resolve(input);
  if (!res?.channel) throw new Error('Не нашёл канал по ссылке');
  const me = res.channel;
  const myVids = await yt.videos(await yt.uploads(me, 50));
  const kws = keywordsFromTitles(myVids.map((v) => v.title), 6);
  const lang = langs?.[0] || null;
  onProgress('Ключевые слова: ' + kws.join(', '));
  const vidIds = new Set();
  for (const k of kws) {
    onProgress('Ищу по «' + k + '»');
    const r = await yt.search({ q: k, lang, order: 'relevance' });
    r.ids.forEach((id) => vidIds.add(id));
  }
  const featured = await yt.featuredChannels(me.id);
  let vids = (await yt.videos([...vidIds])).filter((v) => v.channelId !== me.id);
  // похожесть: доля общих слов в заголовках
  const myWords = new Set(keywordsFromTitles(myVids.map((v) => v.title), 30).flatMap((w) => w.split(' ')));
  const sim = new Map();
  vids.forEach((v) => {
    const words = v.title.toLowerCase().split(/\W+/u);
    const s = words.filter((w) => myWords.has(w)).length;
    sim.set(v.channelId, (sim.get(v.channelId) || 0) + s);
  });
  const ranked = [...sim].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const result = await finishResult({
    kind: 'competitors', title: 'Конкуренты: ' + me.title, params: { input, anySize, depth, langs, keywords: kws, seed: me.id },
    vids, seedChannels: [me], extraChannelIds: uniq([...featured, ...ranked]).slice(0, d.chans), d, t0, onProgress,
  });
  if (!anySize && me.subs) {
    const lim = me.subs * 10;
    result.channels = result.channels.filter((c) => c.id === me.id || (c.subs ?? 0) <= lim);
  }
  result.channels.forEach((c) => { c.similarity = sim.get(c.id) || 0; c.featured = featured.includes(c.id); });
  await store.put('searches', result);
  return result;
}

// Массовый анализ: до 50 каналов
export async function runMass({ inputs, depth = 'normal' }, onProgress = () => {}) {
  const t0 = quota.used();
  const ids = [];
  let i = 0;
  for (const raw of inputs.slice(0, 50)) {
    i++; onProgress(`Определяю каналы: ${i} из ${Math.min(50, inputs.length)}`);
    const r = parseRef(raw);
    if (r?.type === 'channel') ids.push(r.id);
    else { const res = await yt.resolve(raw).catch(() => null); if (res?.channel) ids.push(res.channel.id); }
  }
  return finishResult({ kind: 'mass', title: `Массовый анализ: ${ids.length} каналов`, params: { inputs, depth }, vids: [], extraChannelIds: uniq(ids), d: { ...DEPTH[depth], chans: ids.length }, t0, onProgress });
}

// Пересчёт категорий для открытого из истории результата (без запросов)
export function hydrate(result) {
  const chanMap = new Map(result.channels.map((c) => [c.id, c]));
  const vmap = new Map(result.videos.map((v) => [v.id, v]));
  return { chanMap, vmap, cats: result.cats };
}

export const totals = (vids) => ({ views: sum(vids.map((v) => v.views)), median: median(vids.map((v) => v.views)) });
