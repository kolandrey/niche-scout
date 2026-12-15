// Хранилище в браузере: IndexedDB для данных, localStorage для настроек.
const DB_NAME = 'niche-scout';
const STORES = ['searches', 'videos', 'channels', 'library', 'collections', 'radars', 'signals', 'feed', 'cache', 'ideas', 'plans'];
let dbp;

function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 2);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}

export const store = {
  get: (s, id) => tx(s, 'readonly', (o) => o.get(id)),
  all: (s) => tx(s, 'readonly', (o) => o.getAll()),
  put: (s, v) => tx(s, 'readwrite', (o) => o.put(v)),
  putMany: (s, arr) => tx(s, 'readwrite', (o) => { arr.forEach((v) => o.put(v)); }),
  del: (s, id) => tx(s, 'readwrite', (o) => o.delete(id)),
  clear: (s) => tx(s, 'readwrite', (o) => o.clear()),
  STORES,
};

// Кэш ответов YouTube (чтобы повторные открытия не тратили квоту)
export async function cacheGet(key, maxAgeH) {
  const v = await store.get('cache', key).catch(() => null);
  if (v && Date.now() - v.t < maxAgeH * 3600e3) return v.data;
  return null;
}
export const cacheSet = (key, data) => store.put('cache', { id: key, t: Date.now(), data }).catch(() => {});

// Настройки
const DEFAULTS = {
  apiKeys: [],
  theme: 'light',
  langs: ['ru', 'en'],
  topics: ['История', 'Тру-крайм', 'Библейские истории', 'Мистика', 'Психология', 'Наука', 'Геополитика', 'AI-анимация'],
  tiers: [1000, 5000, 10000, 50000],
  myChannel: '',
  hidden: [],
  tgToken: '',
  tgChat: '',
  anthropicKey: '',
  ghRepo: location.hostname.endsWith('github.io') ? location.hostname.split('.')[0] + '/' + (location.pathname.split('/')[1] || '') : '',
  titleStarts: null,
  topicKeys: {},
};
export const settings = {
  get() { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('ns-settings') || '{}') }; } catch { return { ...DEFAULTS }; } },
  set(patch) { const v = { ...settings.get(), ...patch }; localStorage.setItem('ns-settings', JSON.stringify(v)); return v; },
};

// Счётчик квоты YouTube за сутки (сброс в полночь по тихоокеанскому времени, как у Google)
function quotaDay() { return new Date(Date.now() - 8 * 3600e3).toISOString().slice(0, 10); }
export const quota = {
  used() { const q = JSON.parse(localStorage.getItem('ns-quota') || '{}'); return q.day === quotaDay() ? q.used : 0; },
  add(n) { localStorage.setItem('ns-quota', JSON.stringify({ day: quotaDay(), used: quota.used() + n })); document.dispatchEvent(new CustomEvent('quota')); },
  limit() { return 10000 * Math.max(1, settings.get().apiKeys.filter(Boolean).length); },
};

export async function exportAll() {
  const out = { app: 'niche-scout', v: 1, at: new Date().toISOString(), settings: { ...settings.get(), apiKeys: [], tgToken: '', anthropicKey: '' } };
  for (const s of STORES) if (s !== 'cache') out[s] = await store.all(s);
  return out;
}
export async function importAll(data, only) {
  for (const s of STORES) {
    if (s === 'cache' || !Array.isArray(data[s])) continue;
    if (only && !only.includes(s)) continue;
    await store.putMany(s, data[s]);
  }
}

// Правила YouTube API: данные YouTube храним не дольше 30 дней без обновления. Чистим при запуске сайта (раз в сутки).
export async function purgeOld() {
  if (Date.now() - (+localStorage.getItem('ns-purged') || 0) < 864e5) return;
  const cut = Date.now() - 30 * 864e5;
  for (const s of ['videos', 'channels']) {
    const all = await store.all(s).catch(() => []);
    for (const x of all) {
      if ((x.seenAt || 0) < cut) await store.del(s, x.id).catch(() => {});
      else if (x.snaps?.some((p) => p.t < cut)) await store.put(s, { ...x, snaps: x.snaps.filter((p) => p.t >= cut) }).catch(() => {});
    }
  }
  const cache = await store.all('cache').catch(() => []);
  for (const x of cache) if (x.t < cut) await store.del('cache', x.id).catch(() => {});
  localStorage.setItem('ns-purged', Date.now());
}
