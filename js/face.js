// «Без лица»: бесплатно, прямо в браузере. Берём кадры из середины роликов канала (YouTube сам делает
// кадры на 25/50/75 % ролика: hq1/hq2/hq3.jpg) и ищем лица моделью MediaPipe (работает локально).
// Обложки не смотрим: на обложках «безликих» каналов часто нарисованы лица.
import { cacheGet, cacheSet } from './store.js';

const VER = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const mem = new Map(); // channelId -> { face: 'none'|'some'|'face', share, n }

let detP = null;
function detector() {
  if (!detP) detP = (async () => {
    const { FaceDetector, FilesetResolver } = await import(`${CDN}/vision_bundle.mjs`);
    const fs = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    return FaceDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL }, runningMode: 'IMAGE', minDetectionConfidence: 0.6 });
  })();
  return detP;
}
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

export function faceOf(channelId) { return mem.get(channelId) || null; }
export const FACE_LABEL = { none: 'без лица', some: 'лицо иногда', face: 'с лицом автора', unknown: 'лица: нет кадров' };

// Проверка канала по 4 роликам × 3 кадра. Результат хранится 30 дней.
export async function checkChannel(channelId, videoIds) {
  if (mem.has(channelId)) return mem.get(channelId);
  const cached = await cacheGet('face:' + channelId, 24 * 30);
  if (cached) { mem.set(channelId, cached); return cached; }
  const det = await detector();
  let n = 0, hit = 0;
  for (const id of videoIds.slice(0, 4)) {
    for (const k of [1, 2, 3]) {
      const img = await loadImg(`https://i.ytimg.com/vi/${id}/hq${k}.jpg`);
      if (!img || img.naturalWidth < 200) continue;
      n++;
      try { if (det.detect(img).detections.some((d) => (d.categories?.[0]?.score ?? 1) >= 0.6)) hit++; } catch {}
    }
  }
  if (!n) { const u = { face: 'unknown', share: 0, n: 0 }; mem.set(channelId, u); return u; }
  const share = hit / n;
  const res = { face: share <= 0.1 ? 'none' : share >= 0.35 ? 'face' : 'some', share, n };
  mem.set(channelId, res);
  cacheSet('face:' + channelId, res);
  return res;
}

// Проверить много каналов; videosByChannel: Map(channelId -> [videoId…])
export async function checkChannels(videosByChannel, onProgress = () => {}) {
  let i = 0;
  const list = [...videosByChannel];
  for (const [cid, ids] of list) {
    i++;
    onProgress(i, list.length);
    try { await checkChannel(cid, ids); } catch (e) { console.warn('face', e); if (i === 1) throw e; }
  }
}

// Подтянуть уже известные результаты из кэша (без проверки)
export async function preload(channelIds) {
  await Promise.all(channelIds.filter((id) => !mem.has(id)).map(async (id) => { const c = await cacheGet('face:' + id, 24 * 30); if (c) mem.set(id, c); }));
}
