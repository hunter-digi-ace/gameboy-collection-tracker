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
  // Las miniaturas llegan en paquetes: si se están bajando, se espera a que acabe en vez de pedirlas una a una
  const wait = job && /_160\.webp$/.test(path) ? job.promise.catch(() => {}) : Promise.resolve();
  if (!pending.has(path))
    pending.set(path, wait.then(() => fetchCached(path)).then((r) => r.blob()).then((b) => {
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
// Descarga: si el índice trae paquetes (varias miniaturas en un fichero de ~8 MB), uno por petición;
// si se corta, se retoma por el paquete que faltaba. Si no hay paquetes, una a una.
export async function downloadThumbs(onProgress, signal) {
  const ix = await loadIndice();
  const list = await thumbsList(), b = base();
  const cache = await caches.open(CACHE);
  const keys = new Set((await cache.keys()).map((r) => r.url));
  let done = list.filter((p) => keys.has(b.url + p)).length, errors = 0;
  onProgress(done, list.length, errors);
  if (ix?.miniaturas?.length) {
    for (const pk of ix.miniaturas) {
      if (signal?.aborted) break;
      try {
        const res = await fetch(b.url + pk.f, { headers: { Authorization: "Bearer " + b.token }, signal });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const buf = new Uint8Array(await res.arrayBuffer());
        if (String.fromCharCode(...buf.slice(0, 4)) !== "GBP1") throw new Error("paquete no válido");
        const hl = new DataView(buf.buffer).getUint32(4, true);
        const head = JSON.parse(new TextDecoder().decode(buf.slice(8, 8 + hl)));
        const start = 8 + hl;
        for (const [p, o, n] of head) {
          if (keys.has(b.url + p)) continue;
          await cache.put(b.url + p, new Response(buf.slice(start + o, start + o + n), { headers: { "Content-Type": "image/webp" } }));
          keys.add(b.url + p);
          done++;
        }
      } catch (e) {
        if (signal?.aborted) break;
        errors += pk.n;
      }
      onProgress(done, list.length, errors);
    }
    return { done, total: list.length, errors };
  }
  const todo = list.filter((p) => !keys.has(b.url + p));
  let i = 0;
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

// Descarga automática de las miniaturas al abrir la app (en paquetes de ~8 MB, unos 33 MB en total).
// Solo con conexión y si el móvil no tiene activado el ahorro de datos. Ajustes enseña el progreso.
let job = null;
const listeners = new Set();
export const thumbsJob = () => job;
export function onThumbsProgress(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function startThumbs() {
  if (job || !imagesAvailable() || !navigator.onLine) return job;
  const ctrl = new AbortController();
  job = { ctrl, done: 0, total: 0, errors: 0, promise: null };
  job.promise = downloadThumbs((done, total, errors) => {
    Object.assign(job, { done, total, errors });
    listeners.forEach((f) => f({ ...job }));
  }, ctrl.signal).finally(() => { const j = job; job = null; listeners.forEach((f) => f({ ...j, finished: true })); });
  return job;
}
export async function autoThumbs() {
  if (!imagesAvailable() || !navigator.onLine || navigator.connection?.saveData) return;
  const st = await thumbsStatus().catch(() => null);
  if (st && st.total && st.saved < st.total) startThumbs();
}
