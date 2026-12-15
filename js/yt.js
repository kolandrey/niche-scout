// Обёртка YouTube Data API v3. Ключ — свой у пользователя (бесплатно, 10 000 единиц в день).
import { settings, quota, cacheGet, cacheSet, store } from './store.js';
import { chunk, isoDur, daysSince, uniq, parseRef } from './util.js';

const API = 'https://www.googleapis.com/youtube/v3/';
export const COST = { search: 100, videos: 1, channels: 1, playlistItems: 1, channelSections: 1 };

let keyIdx = 0;
export class QuotaError extends Error {}
export class KeyError extends Error {}

async function call(endpoint, params, { cacheH = 0 } = {}) {
  const keys = settings.get().apiKeys.filter(Boolean);
  if (!keys.length) throw new KeyError('Нет ключа YouTube API. Добавьте его в «Настройках».');
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''));
  const ck = endpoint + '?' + qs;
  if (cacheH) { const c = await cacheGet(ck, cacheH); if (c) return c; }
  for (let tries = 0; tries < keys.length; tries++) {
    const key = keys[keyIdx % keys.length];
    const r = await fetch(API + endpoint + '?' + qs + '&key=' + encodeURIComponent(key));
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      quota.add(COST[endpoint] || 1);
      if (cacheH) cacheSet(ck, j);
      return j;
    }
    const reason = j?.error?.errors?.[0]?.reason || '';
    if (/quota|rateLimit|dailyLimit/i.test(reason)) { keyIdx++; continue; }
    if (/keyInvalid|badRequest/i.test(reason) && /key/i.test(j?.error?.message || '')) throw new KeyError('Ключ YouTube API не подходит: ' + j.error.message);
    if (r.status === 404 || reason === 'playlistNotFound' || reason === 'channelNotFound') return { items: [] };
    throw new Error(j?.error?.message || 'Ошибка YouTube API ' + r.status);
  }
  throw new QuotaError('Квота YouTube API на сегодня закончилась (у всех ключей). Сброс в 10:00 по Москве / 09:00 по Берлину.');
}

// ---------- нормализация ----------
function normVideo(v) {
  const s = v.snippet || {}, st = v.statistics || {};
  const dur = isoDur(v.contentDetails?.duration);
  const th = s.thumbnails || {};
  return {
    id: v.id, title: s.title, channelId: s.channelId, channelTitle: s.channelTitle,
    publishedAt: s.publishedAt, description: (s.description || '').slice(0, 500), tags: (s.tags || []).slice(0, 20),
    lang: s.defaultAudioLanguage || s.defaultLanguage || '',
    views: +st.viewCount || 0, likes: +st.likeCount || 0, comments: +st.commentCount || 0,
    duration: dur, isShort: dur > 0 && dur <= 180,
    thumb: (th.medium || th.high || th.default || {}).url || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    live: s.liveBroadcastContent && s.liveBroadcastContent !== 'none',
  };
}
function normChannel(c) {
  const s = c.snippet || {}, st = c.statistics || {};
  return {
    id: c.id, title: s.title, handle: s.customUrl || '', createdAt: s.publishedAt, country: s.country || '',
    description: (s.description || '').slice(0, 400),
    thumb: s.thumbnails?.default?.url || '',
    subs: st.hiddenSubscriberCount ? null : +st.subscriberCount || 0,
    views: +st.viewCount || 0, videoCount: +st.videoCount || 0,
    uploads: c.contentDetails?.relatedPlaylists?.uploads || ('UU' + c.id.slice(2)),
  };
}

// ---------- запросы ----------
export async function search({ q, type = 'video', order = 'relevance', publishedAfter, videoDuration, lang, region, pageToken, maxResults = 50 }) {
  const j = await call('search', {
    part: 'snippet', q, type, order, maxResults, pageToken, publishedAfter, videoDuration: type === 'video' ? videoDuration : null,
    relevanceLanguage: lang, regionCode: region, safeSearch: 'none',
  }, { cacheH: 12 });
  return {
    next: j.nextPageToken,
    total: j.pageInfo?.totalResults || 0,
    ids: (j.items || []).map((i) => i.id?.videoId || i.id?.channelId).filter(Boolean),
    channelIds: uniq((j.items || []).map((i) => i.snippet?.channelId).filter(Boolean)),
  };
}

export async function videos(ids, cacheH = 6) {
  const out = [];
  for (const c of chunk(uniq(ids), 50)) {
    const j = await call('videos', { part: 'snippet,statistics,contentDetails', id: c.join(','), maxResults: 50 }, { cacheH });
    out.push(...(j.items || []).map(normVideo));
  }
  return out;
}

export async function channels(ids, cacheH = 12) {
  const out = [];
  for (const c of chunk(uniq(ids), 50)) {
    const j = await call('channels', { part: 'snippet,statistics,contentDetails', id: c.join(','), maxResults: 50 }, { cacheH });
    out.push(...(j.items || []).map(normChannel));
  }
  return out;
}

export async function channelByHandle(handle) {
  const j = await call('channels', { part: 'snippet,statistics,contentDetails', forHandle: handle.replace(/^@/, '') }, { cacheH: 72 });
  return j.items?.[0] ? normChannel(j.items[0]) : null;
}
async function channelByUsername(name) {
  const j = await call('channels', { part: 'snippet,statistics,contentDetails', forUsername: name }, { cacheH: 72 });
  return j.items?.[0] ? normChannel(j.items[0]) : null;
}

// Ссылка/@имя/UC…/ролик -> канал (+ ролик, если давали ролик)
export async function resolve(input) {
  const r = parseRef(input);
  if (!r) return null;
  if (r.type === 'channel') return { channel: (await channels([r.id]))[0] || null };
  if (r.type === 'handle') return { channel: await channelByHandle(r.id) };
  if (r.type === 'legacy') return { channel: (await channelByUsername(r.id)) || (await channelByHandle(r.id)) };
  if (r.type === 'video') {
    const v = (await videos([r.id]))[0];
    if (!v) return null;
    return { video: v, channel: (await channels([v.channelId]))[0] || null };
  }
  return null;
}

// Последние ролики канала (по 50 за единицу квоты)
export async function uploads(channel, maxItems = 50, cacheH = 6) {
  const ids = [];
  let token;
  do {
    const j = await call('playlistItems', { part: 'contentDetails', playlistId: channel.uploads, maxResults: 50, pageToken: token }, { cacheH });
    ids.push(...(j.items || []).map((i) => i.contentDetails.videoId));
    token = j.nextPageToken;
  } while (token && ids.length < maxItems);
  return ids.slice(0, maxItems);
}

// Каналы, которые автор сам рекомендует (раздел «Каналы» на странице)
export async function featuredChannels(channelId) {
  const j = await call('channelSections', { part: 'contentDetails', channelId }, { cacheH: 72 }).catch(() => ({ items: [] }));
  return uniq((j.items || []).flatMap((s) => s.contentDetails?.channels || [])).filter((id) => id !== channelId);
}

// ---------- снимки в общую (локальную) базу ----------
// Каждый раз, когда видим ролик, сохраняем точку (дата, просмотры) — так позже считаем скорость набора.
export async function saveToBase(vids, chans) {
  const now = Date.now();
  const oldV = new Map((await Promise.all(vids.map((v) => store.get('videos', v.id).catch(() => null)))).filter(Boolean).map((v) => [v.id, v]));
  const recs = vids.map((v) => {
    const prev = oldV.get(v.id);
    // не чаще одного замера на 6 часов: свежий заменяет замеры последних 6 часов, старые остаются
    const snaps = (prev?.snaps || []).filter((s) => now - s.t > 6 * 3600e3);
    snaps.push({ t: now, v: v.views });
    return { ...prev, ...v, snaps: snaps.slice(-60), seenAt: now };
  });
  await store.putMany('videos', recs);
  if (chans?.length) await store.putMany('channels', chans.map((c) => ({ ...c, seenAt: now })));
}

// Скорость набора за последние дни по снимкам; если снимков мало — средняя за всю жизнь ролика
export function velocity(v) {
  const s = v.snaps || [];
  if (s.length >= 2) {
    const a = s[0], b = s[s.length - 1];
    const days = (b.t - a.t) / 864e5;
    if (days >= 0.5) return { perDay: (b.v - a.v) / days, measured: true };
  }
  return { perDay: v.views / Math.max(1, daysSince(v.publishedAt)), measured: false };
}

// Прирост за последние 7 дней по замерам (null — замеров мало или они устарели)
export function weekGain(v) {
  const s = (v.snaps || []).slice().sort((a, b) => a.t - b.t);
  if (s.length < 2) return null;
  const last = s[s.length - 1];
  if (Date.now() - last.t > 3 * 864e5) return null;
  const cut = last.t - 7 * 864e5;
  const first = s.filter((x) => x.t <= cut).pop() || s[0];
  const days = (last.t - first.t) / 864e5;
  if (days < 0.9) return null;
  return { gain: last.v - first.v, days, perDay: (last.v - first.v) / days, pct: first.v ? (last.v - first.v) / first.v : null };
}
