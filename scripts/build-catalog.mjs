// Genera el catálogo CIFRADO de la app y el SQL del bot a partir de los CSV.
//
//   npm run catalogo
//
// - Lee los CSV de la carpeta del catálogo (por defecto ../.. desde el repositorio,
//   o la que indiques en la variable CATALOGO_DIR). Los CSV NO se suben a GitHub.
// - Pide la clave (o la toma de la variable CATALOGO_CLAVE) y escribe:
//     public/catalog.enc             → catálogo cifrado (este SÍ se sube; sin la clave no se puede leer)
//     cloudflare-worker/catalogo.sql → datos para la base de datos del bot (NO se sube)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.resolve(ROOT, process.env.CATALOGO_DIR || "../..");
const FILES = {
  oficial: [
    "01_gameboy_dmg_COMPLETE.csv",
    "02a_gameboy_color_BLACK_cartridge.csv",
    "02b_gameboy_color_CLEAR_cartridge.csv",
    "03_gameboy_advance_COMPLETE.csv",
  ],
  homebrew: ["06_homebrew_aftermarket.csv"],
  bootleg: ["05_bootleg_unlicensed_catalog.csv"],
};
// Opcional: sinopsis en español sacada de ScreenScraper (id, sinopsis). Si no está, no pasa nada.
const SINOPSIS = "07_sinopsis_screenscraper.csv";
// Misma derivación que en la app (src/crypto.js). Cambiarla obliga a volver a meter la clave.
const KDF = { salt: "gb-catalogo-v1", iterations: 310000 };

// ── Lector CSV (comillas, comas y saltos de línea dentro de campos) ──
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

function read(f) {
  const p = path.join(DIR, f);
  if (!existsSync(p)) throw new Error(`No encuentro ${p}. Indica la carpeta con CATALOGO_DIR.`);
  return parseCSV(readFileSync(p, "utf8"));
}
const unescape = (s) => (s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v != null));
const year = (y) => (/^\d{4}$/.test(y || "") ? y : "");

function official(r, kind) {
  const cart = r.cartridge_type || "";
  const t = unescape(r.titulo || r.title_en);
  return compact({
    id: r.id, k: kind, t,
    en: unescape(r.title_en) !== t ? unescape(r.title_en) : "",
    o: r.title_original, ro: r.title_romanji, n: unescape(r.nombres_regionales),
    p: r.platform,
    c: /black/i.test(cart) ? "negro" : /clear/i.test(cart) ? "transparente" : r.platform === "GBA" ? "" : /gray|grey/i.test(cart) ? "gris" : "",
    y: year(r.release_year),
    jp: r.release_jp, na: r.release_na, eu: r.release_eu, au: r.release_au,
    rg: r.regions, dev: r.developer, pub: r.publisher,
    g: r.genre, sg: r.subgenero, pl: r.jugadores, pr: r.precio_jp,
    la: r.languages, no: r.notes, s: r.serial, f: r.franchise,
  });
}
function bootleg(r) {
  return compact({
    id: r.id, k: "b", t: unescape(r.title_en), o: r.title_original, ro: r.title_romanji,
    p: r.platform, y: year(r.release_year), dev: r.developer, pub: r.publisher,
    or: r.origin_country, ty: r.type, bg: r.base_game || r.original_game, g: r.genre, no: r.notes,
  });
}

// ── Normalización para buscar (igual que en la app y en el bot) ──
function norm(s) {
  if (!s) return "";
  let t = s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  t = t.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  return t.replace(/[^0-9a-z぀-ヿ一-鿿]+/g, " ").trim();
}
const loose = (s) => norm(s).replace(/ou/g, "o").replace(/uu/g, "u").replace(/oo/g, "o");
function codes(g) {
  const cs = (g.s || "").split("/").map((x) => x.trim()).filter(Boolean);
  const short = cs.flatMap((c) => {
    const m = c.match(/^(?:DMG|CGB|AGB)-([A-Z0-9]{2,4})/);
    return m ? [m[1], m[1].length === 4 ? m[1].slice(0, 3) : m[1]] : [];
  });
  return " " + norm([g.id, ...cs, ...short].join(" ")) + " ";
}

async function getPassword() {
  if (process.env.CATALOGO_CLAVE) return process.env.CATALOGO_CLAVE;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question("Clave del catálogo (la misma que pondrás en la app): ");
  const b = await rl.question("Repite la clave: ");
  rl.close();
  if (a !== b) throw new Error("Las claves no coinciden.");
  if (a.length < 8) throw new Error("Usa una clave de 8 caracteres o más.");
  return a;
}

async function encrypt(bytes, password) {
  const { subtle } = globalThis.crypto;
  const base = await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(KDF.salt), iterations: KDF.iterations },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]
  );
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
  const out = new Uint8Array(16 + ct.length);
  out.set(new TextEncoder().encode("GBC1"), 0);
  out.set(iv, 4);
  out.set(ct, 16);
  return out;
}

const sq = (v) => (v == null || v === "" ? "NULL" : "'" + String(v).replace(/'/g, "''") + "'");

async function main() {
  const games = [
    ...FILES.oficial.flatMap(read).map((r) => official(r, "o")),
    ...FILES.homebrew.flatMap(read).map((r) => official(r, "h")),
    ...FILES.bootleg.flatMap(read).map(bootleg),
  ].filter((g) => g.id && g.t);
  if (existsSync(path.join(DIR, SINOPSIS))) {
    const sy = new Map(read(SINOPSIS).map((r) => [r.id, r.sinopsis]));
    for (const g of games) if (sy.get(g.id)) g.sy = sy.get(g.id);
  }
  const seen = new Set();
  for (const g of games) { if (seen.has(g.id)) throw new Error("ID repetido: " + g.id); seen.add(g.id); }

  const generado = new Date().toISOString().slice(0, 10);
  const json = JSON.stringify({ generado, juegos: games });
  const password = await getPassword();
  const enc = await encrypt(gzipSync(Buffer.from(json)), password);
  writeFileSync(path.join(ROOT, "public/catalog.enc"), enc);

  // SQL para la base de datos D1 del bot
  const lines = ["DELETE FROM juegos;"];
  for (const g of games) {
    const busq = loose([g.t, g.en, g.o, g.ro, g.n, g.bg, g.f].filter(Boolean).join(" "));
    const vals = [g.id, g.k, g.p, g.c, g.t, g.y, g.rg, " " + busq + " ", codes(g), JSON.stringify(g)];
    lines.push(`INSERT INTO juegos (id,k,p,c,t,y,rg,busq,codes,datos) VALUES (${vals.map(sq).join(",")});`);
  }
  writeFileSync(path.join(ROOT, "cloudflare-worker/catalogo.sql"), lines.join("\n") + "\n");

  console.log(`✓ ${games.length} fichas`);
  console.log(`✓ public/catalog.enc (${(enc.length / 1024).toFixed(0)} KB, cifrado)`);
  console.log(`✓ cloudflare-worker/catalogo.sql (para el bot, no se sube a GitHub)`);
}

main().catch((e) => { console.error("✗ " + e.message); process.exit(1); });
