// Carga del catálogo (va dentro de la app y queda guardado para usarlo sin conexión) y búsqueda.

export const PLATFORM_LABEL = { GB: "Game Boy", GBC: "Game Boy Color", GBA: "Game Boy Advance" };
export const KIND_LABEL = { o: "Oficial", h: "Homebrew / reedición", b: "Bootleg / sin licencia" };
export const REGION_LABEL = { JP: "Japón", NA: "EE. UU.", EU: "Europa", AU: "Australia", KR: "Corea", CN: "China", TW: "Taiwán", HK: "Hong Kong", AS: "Asia", ES: "España" };

// Texto normalizado para buscar: minúsculas, sin acentos ni macrones, katakana → hiragana,
// y sin signos. "Pokémon" = "pokemon", "Jikū" = "jiku", "ポケモン" = "ぽけもん".
export function norm(s) {
  if (!s) return "";
  let t = s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  t = t.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  t = t.replace(/[^0-9a-z぀-ヿ一-鿿]+/g, " ");
  return t.trim();
}
// Igual que norm pero también junta vocales largas (ou → o, uu → u) para el romaji
const loose = (s) => norm(s).replace(/ou/g, "o").replace(/uu/g, "u").replace(/oo/g, "o");

import { loadKey, decryptCatalog } from "./crypto.js";
import { has, isWish } from "./store.js";

let cache = null;

// Error especial: falta la clave (o no vale) → la app enseña la pantalla para ponerla
export class NeedKey extends Error {}

async function fetchEnc() {
  const url = import.meta.env.BASE_URL + "catalog.enc";
  const res = await fetch(url, { cache: "no-cache" }).catch(() => null);
  if (res && res.ok) return res.arrayBuffer();
  // Sin conexión: el service worker devuelve la copia guardada
  const r2 = await fetch(url);
  if (!r2.ok) throw new Error("No hay catálogo guardado en el móvil todavía. Ábrela una vez con conexión.");
  return r2.arrayBuffer();
}

// key: clave recién puesta; si no se pasa, se usa la guardada en el móvil
export async function loadCatalog(key) {
  if (cache) return cache;
  key = key || (await loadKey());
  if (!key) throw new NeedKey("sin clave");
  const buf = await fetchEnc();
  let data;
  try {
    data = await decryptCatalog(buf, key);
  } catch {
    throw new NeedKey("clave incorrecta");
  }
  for (const g of data.juegos) {
    const codes = (g.s || "").split("/").map((x) => x.trim()).filter(Boolean);
    // Códigos cortos de la etiqueta: "DMG-AW2P-EUR" → "aw2p", "aw2"
    const short = codes.flatMap((c) => {
      const m = c.match(/^(?:DMG|CGB|AGB)-([A-Z0-9]{2,4})/);
      return m ? [m[1], m[1].length === 4 ? m[1].slice(0, 3) : m[1]] : [];
    });
    g._h = loose([g.t, g.en, g.o, g.ro, g.n, g.bg, g.f].filter(Boolean).join(" ")) + " ";
    g._codes = " " + norm([g.id, ...codes, ...short].join(" ")) + " ";
    g._t = loose(g.t);
    g._year = parseInt(g.y) || 9999;
  }
  cache = data;
  return data;
}

// Puntúa una ficha para una búsqueda. 0 = no coincide.
export function score(g, q) {
  if (!q) return 1;
  const words = q.split(" ").filter(Boolean);
  let s = 0;
  for (const w of words) {
    const lw = loose(w);
    const inCode = g._codes.includes(" " + norm(w)) || g._codes.includes(norm(w) + " ");
    if (inCode && w.length >= 2) { s += 50; continue; }
    if (!g._h.includes(lw)) return 0;
    s += g._t.startsWith(lw) ? 20 : g._t.includes(lw) ? 10 : 3;
  }
  if (g._t === loose(q)) s += 100;
  return s;
}

export function search(games, query, f, coll) {
  const q = query.trim();
  let out = [];
  for (const g of games) {
    if (f.kind === "ob" && g.k === "h") continue;
    if (f.kind === "o" && g.k !== "o") continue;
    if (f.kind === "h" && g.k !== "h") continue;
    if (f.kind === "b" && g.k !== "b") continue;
    if (f.platform !== "all" && g.p !== f.platform) continue;
    if (f.cart !== "all" && g.c !== f.cart) continue;
    if (f.region !== "all" && !(g.rg || "").split(",").includes(f.region)) continue;
    const own = has(coll, g.id);
    if (f.own === "tengo" && !own) continue;
    if (f.own === "falta" && own) continue;
    if (f.own === "busco" && !isWish(coll, g.id)) continue;
    const s = score(g, q);
    if (!s) continue;
    out.push([s, g]);
  }
  if (q) out.sort((a, b) => b[0] - a[0] || a[1].t.localeCompare(b[1].t));
  else if (f.sort === "year") out.sort((a, b) => a[1]._year - b[1]._year || a[1].t.localeCompare(b[1].t));
  else out.sort((a, b) => a[1].t.localeCompare(b[1].t));
  return out.map((x) => x[1]);
}

// Nombre principal (el mismo que el bot): el europeo, si no el americano, si no el japonés en romaji
export function displayName(g) {
  const reg = {};
  for (const part of (g.n || "").split("|")) {
    const m = part.match(/^\s*([A-Z/]+)\s*:\s*(.+?)\s*$/);
    if (!m) continue;
    for (const r of m[1].split("/")) if (!reg[r]) reg[r] = m[2];
  }
  const latin = (x) => x && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(x);
  if (latin(reg.EU)) return reg.EU;
  if (latin(reg.US)) return reg.US;
  if (reg.JP) { const r = reg.JP.match(/\(([^()]+)\)\s*$/); if (r) return r[1]; if (latin(reg.JP)) return reg.JP; }
  return g.ro || g.t;
}

// Indicador de lo que no es un cartucho original (los originales no llevan nada)
const TIPO_BOOT = {
  "Sprite Swap": "🔧 Hack (cambio de sprites)", "Modified": "🔧 Hack", "Enhanced": "🔧 Hack mejorado",
  "Translation Hack": "🔧 Traducción no oficial", "Port": "🏴‍☠️ Port pirata", "Multicart": "🏴‍☠️ Multicart pirata",
  "Re-release": "📋 Copia / reedición pirata", "Original": "🏴‍☠️ Juego sin licencia", "Sin clasificar": "🏴‍☠️ Bootleg",
};
export const indicator = (g) => g.k === "h" ? "🧪 Homebrew" : g.k === "b" ? (TIPO_BOOT[g.ty] || "🏴‍☠️ Bootleg") : "";

// "JP: ポケモン (Pocket Monsters) | US/EU: Pokémon Red" → [{reg:"JP", name:"ポケモン", rom:"Pocket Monsters"}, ...]
export function regionalNames(g) {
  if (!g.n) return [];
  return g.n.split(" | ").map((part) => {
    const m = part.match(/^([A-Za-z/]+|Mundo):\s*(.*)$/);
    const reg = m ? m[1] : "";
    let name = m ? m[2] : part;
    let rom = "";
    const r = name.match(/^(.*\S)\s+\(([^()]*)\)$/);
    if (r && /[぀-ヿ一-鿿]/.test(r[1])) { name = r[1]; rom = r[2]; }
    return { reg, name, rom };
  });
}
