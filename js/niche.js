// Анализ ниши: по каналу-образцу оцениваем каждый язык — плотность рынка, спрос, успех новичков.
import * as yt from './yt.js';
import { quota, store } from './store.js';
import { keywordsFromTitles, translate, guessLang, median, sum, daysSince, uniq, uid, fmt, fmtDur } from './util.js';
import { enrichChannels, LANGS, REGION } from './engine.js';

const LNAME = Object.fromEntries(LANGS);
const RU_NAME = { ru: 'Русский', en: 'Английский', es: 'Испанский', pt: 'Португальский', fr: 'Французский', de: 'Немецкий', it: 'Итальянский', nl: 'Нидерландский', pl: 'Польский', uk: 'Украинский', ja: 'Японский', ko: 'Корейский', ar: 'Арабский', hi: 'Хинди', tr: 'Турецкий', id: 'Индонезийский', vi: 'Вьетнамский', th: 'Тайский', zh: 'Китайский' };
export const langName = (l) => RU_NAME[l] || LNAME[l] || l;

export function nicheUnits(langs, kwCount = 3, pages = 2, chansPerLang = 50) {
  return langs.length * (kwCount * pages * 100 + 4 + chansPerLang * 2) + 20;
}

export async function runNiche({ inputs, langs, kwCount = 3, pages = 2, chansPerLang = 50 }, onProgress = () => {}) {
  const t0 = quota.used();
  const seeds = [];
  for (const raw of inputs) {
    onProgress('Определяю канал ' + raw);
    const r = await yt.resolve(raw).catch(() => null);
    if (r?.channel) seeds.push(r.channel);
  }
  if (!seeds.length) throw new Error('Не нашёл ни одного канала по ссылкам');
  const seedVids = [];
  for (const s of seeds) seedVids.push(...(await yt.videos(await yt.uploads(s, 50))));
  const titles = seedVids.map((v) => v.title);
  const srcLang = guessMain(titles);
  const kws = keywordsFromTitles(titles, kwCount);
  onProgress('Тема: ' + kws.join(', '));

  const perLang = {};
  const allChans = [];
  for (const lang of langs) {
    const qs = [];
    for (const k of kws) qs.push(lang === srcLang ? k : await translate(k, lang, srcLang));
    const ids = new Set();
    for (const q of uniq(qs)) {
      let token;
      for (let p = 0; p < pages; p++) {
        onProgress(`${langName(lang)}: ищу «${q}»`);
        const r = await yt.search({ q, lang, region: REGION[lang], pageToken: token });
        r.ids.forEach((id) => ids.add(id));
        token = r.next; if (!token) break;
      }
    }
    let vids = await yt.videos([...ids]);
    // только ролики на этом языке
    vids = vids.filter((v) => (v.lang ? v.lang.slice(0, 2) === lang : guessLang(v.title) === lang));
    const byChan = new Map();
    vids.forEach((v) => { if (!byChan.has(v.channelId)) byChan.set(v.channelId, []); byChan.get(v.channelId).push(v); });
    const chanIds = [...byChan].sort((a, b) => sum(b[1].map((v) => v.views)) - sum(a[1].map((v) => v.views))).map(([id]) => id).slice(0, chansPerLang);
    const chans = await yt.channels(chanIds);
    onProgress(`${langName(lang)}: каталоги ${chans.length} каналов`);
    await enrichChannels(chans, { up: 50, onProgress: (m) => onProgress(langName(lang) + ': ' + m) });
    await yt.saveToBase(vids, chans);
    perLang[lang] = summarize(lang, vids, chans, byChan, qs);
    allChans.push(...chans);
  }
  const verdicts = rank(perLang);
  const result = {
    id: uid(), kind: 'niche', title: 'Анализ ниши: ' + seeds.map((s) => s.title).join(', ').slice(0, 60), at: Date.now(), status: 'done',
    params: { inputs, langs, kwCount, pages }, keywords: kws, srcLang, seeds: seeds.map((s) => s.id),
    perLang, verdicts, conclusions: conclusions(perLang, verdicts), units: quota.used() - t0,
    channels: allChans, videos: [],
  };
  await store.put('searches', result);
  return result;
}

function guessMain(titles) {
  const c = {};
  titles.forEach((t) => { const l = guessLang(t); c[l] = (c[l] || 0) + 1; });
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || 'en';
}

function summarize(lang, vids, chans, byChan, queries) {
  const topic = chans.filter((c) => byChan.has(c.id));
  const newcomers = topic.filter((c) => c.enriched && c.ageDays <= 92);
  const growing = newcomers.filter((c) => (c.recentMedian || 0) >= 1000 || (c.best && c.subs != null && c.best.views >= 10 * Math.max(100, c.subs)) || (c.growth || 0) >= 1.5);
  const views = vids.map((v) => v.views);
  const longs = vids.filter((v) => !v.isShort);
  return {
    lang, queries,
    channels: topic.length,
    newcomers: newcomers.length,
    growing: growing.length,
    videos: vids.length,
    totalViews: sum(views),
    median: median(views) || 0,
    hits: vids.filter((v) => v.views >= 100000).length,
    last30: vids.filter((v) => daysSince(v.publishedAt) <= 30).length,
    typicalDur: median(longs.map((v) => v.duration)),
    durRange: [quantileDur(longs, 0.25), quantileDur(longs, 0.75)],
    shortsShare: vids.length ? vids.filter((v) => v.isShort).length / vids.length : 0,
    examples: topic.slice().sort((a, b) => (b.subs || 0) - (a.subs || 0)).slice(0, 6).map((c) => ({ id: c.id, title: c.title, subs: c.subs, best: bestOf(byChan.get(c.id)) })),
    growingList: growing.map((c) => ({ id: c.id, title: c.title, subs: c.subs, videoCount: c.videoCount, ageDays: c.ageDays, recentMedian: c.recentMedian, best: c.best ? { id: c.best.id, title: c.best.title, views: c.best.views } : null })),
  };
}
const bestOf = (vs) => { const b = (vs || []).reduce((m, v) => (!m || v.views > m.views ? v : m), null); return b ? { id: b.id, title: b.title, views: b.views } : null; };
function quantileDur(vs, q) { const a = vs.map((v) => v.duration).sort((x, y) => x - y); return a.length ? a[Math.floor(q * (a.length - 1))] : null; }

export function scoreOf(s) {
  if (!s.videos) return null;
  const demand = Math.min(1, Math.log10(Math.max(1, s.median)) / 5);
  const comp = 1 - Math.min(1, s.channels / 40);
  const newc = s.newcomers ? s.growing / s.newcomers : 0.35;
  const hit = Math.min(1, s.hits / 20);
  return Math.round(100 * (0.35 * demand + 0.3 * comp + 0.2 * newc + 0.15 * hit));
}

function rank(perLang) {
  const rows = Object.values(perLang).map((s) => ({ lang: s.lang, score: scoreOf(s), s }));
  const sorted = rows.filter((r) => r.score != null).sort((a, b) => b.score - a.score);
  return rows.map((r) => {
    let verdict;
    const pos = sorted.indexOf(r);
    if (r.score == null || r.s.channels === 0) verdict = 'пусто — спрос не проверен';
    else if (pos === 0 && r.score >= 55) verdict = 'заходить первым';
    else if (pos === 1 && r.score >= 50) verdict = 'заходить вторым';
    else if (r.s.channels >= 30 && r.s.newcomers > 0 && r.s.growing / r.s.newcomers < 0.34) verdict = 'только со своей подачей';
    else if (r.score >= 40) verdict = 'шанс есть';
    else verdict = 'слабый спрос';
    return { lang: r.lang, score: r.score, verdict };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}

function conclusions(perLang, verdicts) {
  const out = [];
  const best = verdicts[0];
  if (best?.score != null) {
    const s = perLang[best.lang];
    out.push(`Лучший вход — ${langName(best.lang).toLowerCase()}: оценка ${best.score} из 100. Каналов в теме ${s.channels}, новичков за 3 месяца ${s.newcomers}, из них растут ${s.growing}. Медиана ролика — ${fmt(s.median)} просмотров${s.hits ? `, роликов от 100 тыс. — ${s.hits}` : ''}.`);
  }
  for (const v of verdicts.slice(1)) {
    const s = perLang[v.lang];
    if (v.verdict === 'только со своей подачей') out.push(`${langName(v.lang)}: рынок плотный (${s.channels} каналов), а новички почти не растут — заходить только со своей подачей, копия лидеров не взлетит.`);
    else if (v.verdict === 'заходить вторым') out.push(`${langName(v.lang)} — следующий кандидат: каналов ${s.channels}, медиана ${fmt(s.median)}. Проверьте формат на нескольких выпусках, прежде чем вкладываться.`);
    else if (v.verdict.startsWith('пусто')) out.push(`${langName(v.lang)}: по теме почти ничего не нашлось — либо нет спроса, либо это пустое место. Нужна проверка 3–5 пробными роликами.`);
  }
  // пустой рынок рядом с растущим
  const growingLang = verdicts.find((v) => perLang[v.lang].growing > 0);
  const emptyLang = verdicts.find((v) => perLang[v.lang].channels <= 2);
  if (growingLang && emptyLang && growingLang.lang !== emptyLang.lang) out.push(`На ${langName(emptyLang.lang).toLowerCase()} конкурентов почти нет, а на ${langName(growingLang.lang).toLowerCase()} тема растёт — можно зайти одним из первых, переупаковав лучшие темы под местного зрителя.`);
  const durs = Object.values(perLang).filter((s) => s.durRange[0]);
  if (durs.length) {
    const lo = median(durs.map((s) => s.durRange[0])), hi = median(durs.map((s) => s.durRange[1]));
    out.push(`Типичная длина роликов в теме — от ${fmtDur(Math.round(lo))} до ${fmtDur(Math.round(hi))}. Чтобы выделиться, попробуйте другую длину или подачу и сравните первые выпуски.`);
  }
  return out;
}
