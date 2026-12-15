// Imágenes del catálogo (portadas, etiquetas y plantillas de cartucho).
// Están en un almacén privado y las sirve el bot: solo funcionan con la app enlazada (/enlazar).
// Se piden con el código en la cabecera (no en la dirección) y se guardan en una caché propia
// del navegador ("gb-img-v1"), que el service worker no borra al actualizar la app,
// así que las que ya has visto (o las que descargas en Ajustes) sirven sin conexión.
import { useState, useEffect } from "preact/hooks";
import { getLink } from "./sync.js";
import RECTS from "./plantillas.json";

const CACHE = "gb-img-v1";
const urls = new Map(); // ruta → objectURL ya cargado
const pending = new Map();
let indice = null, indicePromise = null;

const base = () => { const l = getLink(); return l ? { url: l.url + "/img/", token: l.token } : null; };
export const imagesAvailable = () => !!base() && "caches" in self;

async function fetchCached(path, { fresh = false } = {}) {
  const b = base();
  if (!b) throw new Error("sin enlace");
  const cache = await caches.open(CACHE);
  const key = b.url + path;
  if (!fresh) { const hit = await cache.match(key); if (hit) return hit; }
  try {
    const res = await fetch(key, { headers: { Authorization: "Bearer " + b.token } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    await cache.put(key, res.clone());
    return res;
  } catch (e) {
    const hit = fresh && (await cache.match(key));
    if (hit) return hit;
    throw e;
  }
}

// Índice: qué imágenes tiene cada ficha y en qué regiones. Se pide de nuevo al abrir la app.
export function loadIndice() {
  if (indice) return Promise.resolve(indice);
  if (!imagesAvailable()) return Promise.resolve(null);
  if (!indicePromise)
    indicePromise = fetchCached("indice.json", { fresh: navigator.onLine })
      .then((r) => r.json()).then((d) => (indice = d))
      .catch(() => { indicePromise = null; return null; });
  return indicePromise;
}

export function imageURL(path) {
  if (urls.has(path)) return Promise.resolve(urls.get(path));
  if (!pending.has(path))
    pending.set(path, fetchCached(path).then((r) => r.blob()).then((b) => {
      const u = URL.createObjectURL(b);
      urls.set(path, u);
      return u;
    }).finally(() => pending.delete(path)));
  return pending.get(path);
}

export function useIndice() {
  const [ix, setIx] = useState(indice);
  useEffect(() => { if (!ix) loadIndice().then(setIx); }, []);
  return ix;
}

// Hook: objectURL de una imagen (null mientras carga o si no hay)
export function useImage(path) {
  const [u, setU] = useState(() => (path && urls.get(path)) || null);
  useEffect(() => {
    if (!path) { setU(null); return; }
    let alive = true;
    setU(urls.get(path) || null);
    imageURL(path).then((x) => alive && setU(x)).catch(() => alive && setU(null));
    return () => { alive = false; };
  }, [path]);
  return u;
}

// Regiones con imagen de una ficha, la principal primero
export function regionsOf(entry) {
  if (!entry) return [];
  const r = Object.keys(entry.regiones || {});
  return r.sort((a, b) => (b === entry.principal) - (a === entry.principal));
}
export const pathOf = (id, file) => `juegos/${id}/${file}`;

// Monta el cartucho: etiqueta estirada a su hueco (sobre blanco) y la plantilla encima
export async function mountCartridge(canvas, plantilla, etiquetaPath) {
  const rect = RECTS[plantilla];
  if (!rect || !indice?.plantillas?.[plantilla]) return false;
  const [x0, y0, x1, y1, w, h] = rect;
  const load = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
  const [tpl, lab] = await Promise.all([
    imageURL(indice.plantillas[plantilla]).then(load),
    etiquetaPath ? imageURL(etiquetaPath).then(load).catch(() => null) : null,
  ]);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);
  if (lab) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(lab, x0, y0, x1 - x0, y1 - y0);
  }
  ctx.drawImage(tpl, 0, 0, w, h);
  return true;
}

// Ajustes: cuántas miniaturas hay ya guardadas y descarga de las que falten
export async function thumbsList() {
  const ix = await loadIndice();
  if (!ix) return [];
  const set = new Set();
  for (const [id, e] of Object.entries(ix.juegos || {}))
    for (const r of Object.values(e.regiones || {})) if (r.portada_160) set.add(pathOf(id, r.portada_160));
  return [...set];
}
export async function thumbsStatus() {
  const list = await thumbsList(), b = base();
  if (!list.length || !b) return { total: 0, saved: 0 };
  const cache = await caches.open(CACHE);
  const keys = new Set((await cache.keys()).map((r) => r.url));
  return { total: list.length, saved: list.filter((p) => keys.has(b.url + p)).length };
}
export async function downloadThumbs(onProgress, signal) {
  const list = await thumbsList(), b = base();
  const cache = await caches.open(CACHE);
  const keys = new Set((await cache.keys()).map((r) => r.url));
  const todo = list.filter((p) => !keys.has(b.url + p));
  let done = list.length - todo.length, errors = 0, i = 0;
  onProgress(done, list.length, errors);
  const worker = async () => {
    while (i < todo.length && !signal?.aborted) {
      const p = todo[i++];
      try { await fetchCached(p); done++; } catch { errors++; }
      onProgress(done, list.length, errors);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { done, total: list.length, errors };
}
