// Категории находок как наборы условий (как у Forge Radar: «Условия: … Изменить условия»).
// Каждая категория — список вариантов (подходит любой); вариант — набор порогов «от/до» по полям ниже.
import { settings } from './store.js';
import { daysSince, fmt } from './util.js';

// Поля для условий и расширенных фильтров
export const FIELDS = [
  // ролик
  { key: 'dur', group: 'Видео', label: 'Длительность, мин', unit: 'мин', get: (v) => v.duration / 60 },
  { key: 'ageDays', group: 'Видео', label: 'Возраст видео, дней', get: (v) => v.m?.age },
  { key: 'ageHours', group: 'Видео', label: 'Возраст видео, часов', get: (v) => (v.m?.age ?? 0) * 24 },
  { key: 'views', group: 'Видео', label: 'Просмотры', get: (v) => v.views },
  { key: 'perDay', group: 'Видео', label: 'Просмотров в день', get: (v) => v.m?.perDay },
  { key: 'perHour', group: 'Видео', label: 'Просмотров в час', get: (v) => v.m?.perHour },
  { key: 'viral', group: 'Видео', label: 'Виральность, ×', get: (v) => v.m?.viral },
  { key: 'outlier', group: 'Видео', label: 'Залёт ролика, ×', get: (v) => v.m?.outlier },
  // канал
  { key: 'subs', group: 'Канал', label: 'Подписчики', get: (v, c) => c?.subs },
  { key: 'chVideos', group: 'Канал', label: 'Видео на канале', get: (v, c) => c?.videoCount },
  { key: 'chViews', group: 'Канал', label: 'Просмотры канала', get: (v, c) => c?.views },
  { key: 'firstDays', group: 'Канал', label: 'Первое видео канала, дней назад', get: (v, c) => (c?.firstVideoAt ? daysSince(c.firstVideoAt) : (c?.ageDays != null && c.ageDays < 9000 ? c.ageDays : undefined)) },
  { key: 'avg', group: 'Канал', label: 'Средние на видео', get: (v, c) => (c?.videoCount ? c.views / c.videoCount : undefined) },
  { key: 'accel', group: 'Канал', label: 'Ускорение канала, ×', get: (v, c) => c?.growth },
];
const F = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

// Условия по умолчанию — как у Forge Radar (сняты с их сайта 15.12.2026); «Быстрый рост» — наши.
export const DEFAULT_RULES = {
  newViral: [
    { firstDaysMax: 182, chVideosMax: 30, viewsMin: 20000, viralMin: 10 },
    { firstDaysMax: 61, viewsMin: 10000, viralMin: 100 },
  ],
  anomaly: [{ durMin: 20, chViewsMin: 1000000, chVideosMax: 50 }],
  viral: [{ viralMin: 3 }],
  gem: [{ outlierMin: 3, viewsMin: 10000, subsMax: 100000 }],
  fast: [
    { ageDaysMax: 14, perHourMin: 50, viewsMin: 5000 },
    { firstDaysMax: 365, accelMin: 3, viewsMin: 5000 },
  ],
  evergreen: [{ ageDaysMin: 360, perDayMin: 240 }],
};

export function getRules() {
  const o = settings.get().catRules || {};
  return Object.fromEntries(Object.keys(DEFAULT_RULES).map((k) => [k, o[k] || DEFAULT_RULES[k]]));
}
export function setRule(cat, variants) {
  const o = { ...(settings.get().catRules || {}) };
  if (variants) o[cat] = variants; else delete o[cat];
  settings.set({ catRules: o });
}

// Проверка одного набора порогов. Нет данных по полю — условие не выполнено.
export function matchSet(set, v, c) {
  for (const [k, lim] of Object.entries(set)) {
    if (lim === '' || lim == null || isNaN(lim)) continue;
    const isMin = k.endsWith('Min');
    const f = F[k.slice(0, -3)];
    if (!f) continue;
    const x = f.get(v, c);
    if (x == null || isNaN(x)) return false;
    if (isMin ? x < +lim : x > +lim) return false;
  }
  return true;
}
export const matchAny = (variants, v, c) => variants.some((s) => matchSet(s, v, c));

// Текст условий для «Как это читать»
const n = (x) => (x >= 1000 ? fmt(x) : String(+(+x).toFixed(2)));
export function ruleText(variants) {
  return variants.map((s) => Object.entries(s).filter(([, x]) => x !== '' && x != null).map(([k, x]) => {
    const f = F[k.slice(0, -3)];
    const lab = f ? f.label.toLowerCase() : k, x2 = lab.endsWith(', ×') ? n(x) + '×' : n(x);
    return `${lab.replace(/, (×|мин)$/, '')} ${k.endsWith('Min') ? 'от' : 'до'} ${x2}${lab.endsWith(', мин') ? ' мин' : ''}`;
  }).join(', ')).join(' — или ');
}

// Раскладка по категориям: ролик попадает в категорию, если подходит его пара «ролик + канал»
// По умолчанию — только выдача поиска (как у Forge Radar); ролики из каталогов каналов — по желанию.
export function computeCats(videos, chanMap, rules = getRules(), { withCatalog = false } = {}) {
  if (!withCatalog) videos = videos.filter((v) => !v.fromCatalog);
  const out = {};
  for (const [cat, variants] of Object.entries(rules)) {
    const vs = videos.filter((v) => matchAny(variants, v, chanMap.get(v.channelId)));
    out[cat] = { videos: vs.map((v) => v.id), channels: [...new Set(vs.map((v) => v.channelId))] };
  }
  return out;
}
