// База ниш = ваша локальная база (поиски в браузере) + облачная (data/base.json, её копят радары в GitHub Actions).
// Поиск по базе не тратит квоту.
import { store } from './store.js';
import { median } from './util.js';

let cache = null;
export async function loadBase({ fresh = false } = {}) {
  if (cache && !fresh) return cache;
  const [lv, lc] = await Promise.all([store.all('videos'), store.all('channels')]);
  let cloud = null;
  try { const r = await fetch('data/base.json', { cache: 'no-store' }); if (r.ok) cloud = await r.json(); } catch {}
  const vm = new Map(lv.map((v) => [v.id, v]));
  const cm = new Map(lc.map((c) => [c.id, c]));
  let cloudV = 0, cloudC = 0;
  if (cloud) {
    for (const [id, x] of Object.entries(cloud.c || {})) {
      cloudC++;
      if (!cm.has(id)) cm.set(id, { id, title: x[0], subs: x[1], views: x[2], videoCount: x[3], createdAt: x[4], cloud: true });
    }
    for (const [id, x] of Object.entries(cloud.v || {})) {
      cloudV++;
      const snaps = (x[5] || []).map(([t, v]) => ({ t, v }));
      const last = snaps[snaps.length - 1];
      const loc = vm.get(id);
      if (loc) {
        const all = [...(loc.snaps || []), ...snaps].sort((a, b) => a.t - b.t);
        loc.snaps = all.filter((s, i) => i === 0 || s.t - all[i - 1].t > 3600e3).slice(-60);
        if (last && last.t > (loc.seenAt || 0)) { loc.views = last.v; loc.seenAt = last.t; }
        continue;
      }
      vm.set(id, {
        id, title: x[0], channelId: x[1], channelTitle: x[2], publishedAt: x[3], duration: x[4], isShort: x[4] > 0 && x[4] <= 180,
        views: last?.v || 0, snaps, seenAt: x[6], thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, cloud: true,
      });
    }
  }
  // медиана канала по роликам базы, если своей нет (нужна для «залёта»)
  const byCh = new Map();
  for (const v of vm.values()) { if (!v.isShort) { if (!byCh.has(v.channelId)) byCh.set(v.channelId, []); byCh.get(v.channelId).push(v.views); } }
  for (const c of cm.values()) if (!c.medianViews) { const a = byCh.get(c.id); if (a && a.length >= 5) c.medianViews = median(a); }
  cache = { vids: [...vm.values()], chans: [...cm.values()], cloudV, cloudC, cloudAt: cloud?.updatedAt || null };
  return cache;
}

// Сколько роликов базы подходят под слова (все слова в названии)
export function matchBase(vids, text) {
  const ws = text.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!ws.length) return [];
  return vids.filter((v) => { const t = (v.title || '').toLowerCase(); return ws.every((w) => t.includes(w)); });
}
