// Tu colección, guardada en el propio móvil (localStorage). Funciona sin conexión.
// Si enlazas la app con el bot de Telegram, se sincroniza con él (ver sync.js).
//
// Formato (v2):
// {
//   v: 2,
//   juegos: { "GB-0295": { t: 1733660000000, copias: [ { id, version, estado, precio, nota, fecha } ] } },
//   busco:  { "GBA-0013": { t: 1733660000000, on: true } }
// }
// "t" es la hora del último cambio de esa ficha: al juntar el móvil y el bot gana la más nueva.
// Quitar un juego deja { t, copias: [] } para que el borrado también se sincronice.

const KEY = "gb-coleccion-v1";

export const ESTADOS = [
  { v: "suelto", label: "Solo cartucho" },
  { v: "caja", label: "Con caja" },
  { v: "completo", label: "Completo (caja + manual)" },
  { v: "precintado", label: "Precintado" },
];
export const VERSIONES = ["JP", "US", "EU", "ES", "UK", "DE", "FR", "IT", "AU", "KR", "CN", "Otra"];

const today = () => new Date().toISOString().slice(0, 10);
const newId = () => Math.random().toString(36).slice(2, 9);
const now = () => Date.now();

// Convierte el formato antiguo (v1) al nuevo
export function migrate(c) {
  if (!c || typeof c !== "object") return { v: 2, juegos: {}, busco: {} };
  if (c.v === 2) return { v: 2, juegos: c.juegos || {}, busco: c.busco || {} };
  const t = c._meta?.actualizado ? Date.parse(c._meta.actualizado) || 1 : 1;
  const out = { v: 2, juegos: {}, busco: {} };
  for (const [k, v] of Object.entries(c)) {
    if (k.startsWith("_")) continue;
    if (v && Array.isArray(v.copias)) out.juegos[k] = { t, copias: v.copias };
  }
  for (const k of Object.keys(c._wish || {})) out.busco[k] = { t, on: true };
  return out;
}

export function loadCollection() {
  try {
    return migrate(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return migrate(null);
  }
}

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function save(c, silent = false) {
  const next = { v: 2, juegos: { ...c.juegos }, busco: { ...c.busco } };
  localStorage.setItem(KEY, JSON.stringify(next));
  if (!silent) for (const fn of listeners) fn(next);
  return next;
}

// Junta dos colecciones: para cada juego se queda la versión con el cambio más reciente
export function merge(a, b) {
  a = migrate(a); b = migrate(b);
  const pick = (x, y) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y || {})) if (!out[k] || (v?.t || 0) > (out[k].t || 0)) out[k] = v;
    return out;
  };
  return { v: 2, juegos: pick(a.juegos, b.juegos), busco: pick(a.busco, b.busco) };
}

export const copiesOf = (c, id) => c.juegos[id]?.copias || [];
export const has = (c, id) => copiesOf(c, id).length > 0;
export const isWish = (c, id) => !!c.busco[id]?.on && !has(c, id);
export const ownedIds = (c) => Object.keys(c.juegos).filter((id) => has(c, id));
export const wishIds = (c) => Object.keys(c.busco).filter((id) => isWish(c, id));

function setCopies(c, id, copias) {
  const next = { ...c, juegos: { ...c.juegos, [id]: { t: now(), copias } } };
  if (copias.length && next.busco[id]?.on) next.busco = { ...next.busco, [id]: { t: now(), on: false } };
  return save(next);
}

export function addCopy(c, id, copy = {}) {
  return setCopies(c, id, [...copiesOf(c, id), { id: newId(), version: "", estado: "suelto", precio: "", nota: "", fecha: today(), ...copy }]);
}
export function updateCopy(c, id, copyId, changes) {
  return setCopies(c, id, copiesOf(c, id).map((x) => (x.id === copyId ? { ...x, ...changes } : x)));
}
export function removeCopy(c, id, copyId) {
  return setCopies(c, id, copiesOf(c, id).filter((x) => x.id !== copyId));
}
export function toggleWish(c, id) {
  return save({ ...c, busco: { ...c.busco, [id]: { t: now(), on: !isWish(c, id) } } });
}

// Copia de seguridad: descarga un archivo .json
export function exportCollection(c) {
  const blob = new Blob([JSON.stringify(c, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `coleccion-gameboy-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Restaura desde un archivo exportado (también el que manda el bot con /copia). Junta, no borra nada.
export async function importCollection(c, file) {
  const data = migrate(JSON.parse(await file.text()));
  const next = { ...c, juegos: { ...c.juegos }, busco: { ...c.busco } };
  for (const [id, v] of Object.entries(data.juegos)) {
    if (!v || !Array.isArray(v.copias) || !v.copias.length) continue;
    const mine = copiesOf(next, id);
    const ids = new Set(mine.map((x) => x.id));
    const extra = v.copias.filter((x) => !ids.has(x.id));
    if (extra.length) next.juegos[id] = { t: now(), copias: [...mine, ...extra] };
  }
  for (const [id, v] of Object.entries(data.busco)) if (v?.on && !next.busco[id]?.on) next.busco[id] = { t: now(), on: true };
  return save(next);
}
