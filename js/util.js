// Общие помощники: формат чисел, разбор ссылок, статистика, экспорт.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(n) {
  if (n == null || isNaN(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(1).replace('.0', '') + ' млрд';
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace('.0', '') + ' млн';
  if (a >= 1e4) return Math.round(n / 1e3) + ' тыс.';
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace('.0', '') + ' тыс.';
  return String(Math.round(n));
}
export const fmtX = (x) => (x == null || !isFinite(x) ? '—' : '×' + (x >= 10 ? Math.round(x) : x.toFixed(1)));
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => new Date(d).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function fmtAge(days) {
  if (days == null) return '—';
  if (days < 1) return 'сегодня';
  if (days < 14) return Math.round(days) + ' дн.';
  if (days < 70) return Math.round(days / 7) + ' нед.';
  if (days < 730) return Math.round(days / 30) + ' мес.';
  return (days / 365).toFixed(1).replace('.0', '') + ' г.';
}
export function fmtDur(sec) {
  if (!sec && sec !== 0) return '—';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}

// ISO 8601 PT1H2M3S -> секунды
export function isoDur(s) {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(s || '');
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

export const daysSince = (d) => (Date.now() - new Date(d).getTime()) / 864e5;

export function median(arr) {
  const a = arr.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export function quantile(arr, q) {
  const a = arr.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
}
export const sum = (arr) => arr.reduce((s, x) => s + (x || 0), 0);
export const uniq = (arr) => [...new Set(arr)];
export const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Разбор того, что вставил пользователь: ссылка на видео / канал / @имя / UC… / просто текст
export function parseRef(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  let m;
  if ((m = /(?:youtu\.be\/|v=|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/.exec(s))) return { type: 'video', id: m[1] };
  if ((m = /\/channel\/(UC[\w-]{22})/.exec(s)) || (m = /^(UC[\w-]{22})$/.exec(s))) return { type: 'channel', id: m[1] };
  if ((m = /youtube\.com\/(@[\w.\-%]+)/.exec(s)) || (m = /^(@[\w.\-]+)$/.exec(s))) return { type: 'handle', id: decodeURIComponent(m[1]) };
  if ((m = /youtube\.com\/(?:c|user)\/([\w.\-%]+)/.exec(s))) return { type: 'legacy', id: decodeURIComponent(m[1]) };
  if (/^https?:\/\//.test(s)) return { type: 'unknown', id: s };
  return { type: 'text', id: s };
}

// Подсказки поиска YouTube (JSONP, без ключа)
export function ytSuggest(q, hl = 'ru') {
  return new Promise((resolve) => {
    const cb = 'sg_' + uid();
    const s = document.createElement('script');
    const done = (v) => { delete window[cb]; s.remove(); resolve(v); };
    window[cb] = (data) => done((data?.[1] || []).map((x) => (Array.isArray(x) ? x[0] : x)));
    s.onerror = () => done([]);
    s.src = `https://suggestqueries.google.com/complete/search?client=youtube&ds=yt&hl=${hl}&q=${encodeURIComponent(q)}&callback=${cb}`;
    document.head.append(s);
    setTimeout(() => window[cb] && done([]), 8000);
  });
}

// Бесплатный перевод (неофициальная точка Google). Если не сработал — вернём исходный текст.
export async function translate(text, to, from = 'auto') {
  if (!text.trim()) return text;
  try {
    const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(text)}`);
    const j = await r.json();
    return j[0].map((p) => p[0]).join('') || text;
  } catch { return text; }
}

export function download(name, content, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([content], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function toCSV(rows, cols) {
  const q = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [cols.map((c) => q(c.label)).join(','), ...rows.map((r) => cols.map((c) => q(c.get(r))).join(','))].join('\n');
}

export function toHTMLTable(title, rows, cols) {
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f3f4f6;position:sticky;top:0}img{width:120px;border-radius:6px}</style>
<h1>${esc(title)}</h1><p>${new Date().toLocaleString('ru-RU')}</p><table><tr>${cols.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr>
${rows.map((r) => `<tr>${cols.map((c) => `<td>${c.html ? c.html(r) : esc(c.get(r))}</td>`).join('')}</tr>`).join('\n')}</table>`;
}

export function toast(msg, kind = '') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  box.append(t);
  setTimeout(() => t.remove(), 4500);
}

const STOP = new Set(('the a an and or of to in on for with is are was were be by at from this that it its as how why what who when your you i my we our me not no but so if into vs about over after before do does did can will just more most new video full part official ' +
  'и в во на с со по к ко у о об от до из за для не ни но а же ли что как это все всё так его её их он она они мы вы я ты мой твой наш ваш этот эта эти тот та те кто где когда почему зачем какой какая какие весь вся очень уже ещё еще бы был была были быть есть будет можно нужно надо даже только тоже лишь или либо при про через над под между без раз два три часть серия выпуск видео шортс shorts').split(/\s+/));

// Ключевые слова из заголовков: частые слова и пары слов
export function keywordsFromTitles(titles, max = 8) {
  // n-граммы только из соседних слов: стоп-слово разрывает фразу (иначе «truth about roman» давало «truth roman»)
  const grams = [new Map(), new Map(), new Map()];
  for (const t of titles) {
    const raw = String(t).toLowerCase().replace(/[#|()\[\]{}"«»“”!?.,:;…\-–—/\\]+/g, ' | ').split(/\s+/).filter(Boolean);
    const toks = raw.map((w) => (w === '|' || w.length <= 2 || STOP.has(w) || /^\d+$/.test(w) ? null : w));
    const seen = new Set();
    for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= toks.length; i++) {
      const g = toks.slice(i, i + n);
      if (g.some((w) => !w)) continue;
      const k = g.join(' ');
      if (seen.has(k)) continue;
      seen.add(k); grams[n - 1].set(k, (grams[n - 1].get(k) || 0) + 1);
    }
  }
  const minC = Math.max(2, Math.round(titles.length * 0.03));
  const cand = [];
  for (let n = 3; n >= 1; n--) for (const [k, c] of grams[n - 1]) if (c >= (n === 1 ? 2 : minC)) cand.push({ k, c, n });
  // длинная фраза вытесняет свои части, если встречается почти так же часто
  const out = [];
  const score = (x) => x.c * (x.n === 1 ? 1 : x.n === 2 ? 1.6 : 2);
  for (const x of cand.sort((a, b) => score(b) - score(a))) {
    if (out.length >= max) break;
    const parts = x.k.split(' ');
    const covered = out.some((o) => { const op = o.k.split(' '); return (o.n > x.n && (' ' + o.k + ' ').includes(' ' + x.k + ' ') && o.c >= x.c * 0.6) || (o.n < x.n && parts.includes(o.k) && x.c < o.c * 0.6 && false); });
    if (covered) continue;
    // короткую фразу, уже вошедшую в выбранную длинную, заменяем длинной только если та частая
    for (let i = out.length - 1; i >= 0; i--) { const o = out[i]; if (o.n < x.n && (' ' + x.k + ' ').includes(' ' + o.k + ' ') && x.c >= o.c * 0.6) out.splice(i, 1); }
    out.push(x);
  }
  return out.map((x) => x.k);
}

// Грубое определение языка заголовка по алфавиту и частым словам
export function guessLang(t) {
  const s = String(t || '');
  if (/[Ѐ-ӿ]/.test(s)) return /[іїєґ]/i.test(s) ? 'uk' : 'ru';
  if (/[぀-ヿ]/.test(s)) return 'ja';
  if (/[가-힯]/.test(s)) return 'ko';
  if (/[一-鿿]/.test(s)) return 'zh';
  if (/[؀-ۿ]/.test(s)) return 'ar';
  if (/[ऀ-ॿ]/.test(s)) return 'hi';
  if (/[฀-๿]/.test(s)) return 'th';
  const l = ' ' + s.toLowerCase() + ' ';
  const score = (ws) => ws.reduce((n, w) => n + (l.includes(' ' + w + ' ') ? 1 : 0), 0);
  const cands = {
    en: ['the', 'and', 'of', 'to', 'is', 'why', 'how', 'what', 'was', 'you'],
    es: ['el', 'la', 'los', 'las', 'de', 'que', 'y', 'por', 'una', 'del', 'cómo'],
    pt: ['o', 'a', 'os', 'de', 'que', 'e', 'do', 'da', 'não', 'uma', 'por', 'você'],
    fr: ['le', 'la', 'les', 'de', 'et', 'des', 'du', 'est', 'une', 'qui', 'pourquoi'],
    de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'warum', 'wie'],
    it: ['il', 'la', 'di', 'che', 'e', 'un', 'una', 'perché', 'come', 'della'],
    nl: ['de', 'het', 'een', 'van', 'en', 'is', 'waarom', 'hoe', 'niet'],
    pl: ['i', 'w', 'na', 'jak', 'się', 'nie', 'dlaczego', 'czy', 'jest'],
    tr: ['ve', 'bir', 'bu', 'için', 'neden', 'nasıl'],
    id: ['dan', 'yang', 'di', 'ini', 'itu', 'kenapa', 'bagaimana'],
  };
  if (/[ąęłńśźż]/i.test(s)) return 'pl';
  if (/[ğış]/i.test(s)) return 'tr';
  if (/[ãõç]/i.test(s) && !/ñ/i.test(s)) return 'pt';
  if (/[ñ¿¡]/i.test(s)) return 'es';
  if (/[äöüß]/i.test(s)) return 'de';
  let best = 'en', bs = 0;
  for (const [k, ws] of Object.entries(cands)) { const sc = score(ws); if (sc > bs) { bs = sc; best = k; } }
  return best;
}

// Примерный RPM ($ с 1000 просмотров) по языку и теме
import { RPM_LANG, RPM_TOPIC } from './data.js';
export function rpmFor(lang, text = '') {
  const base = RPM_LANG[lang] ?? 2;
  const mul = (RPM_TOPIC.find(([re]) => re.test(text)) || [null, 1])[1];
  return Math.round(base * mul * 100) / 100;
}
export const fmtMoney = (x) => (x == null ? '—' : '$' + x.toFixed(2).replace('.', ','));
