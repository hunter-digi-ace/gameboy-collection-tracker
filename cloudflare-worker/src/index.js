// Bot de Telegram del catálogo Game Boy (Cloudflare Worker + base de datos D1).
//
// - POST /telegram        → mensajes del bot (Telegram los manda aquí; se comprueba WEBHOOK_SECRET)
// - POST /api/coleccion   → la app manda su colección, se junta con la del bot y se devuelve la juntada
//
// La colección tiene el mismo formato que en la app (src/store.js):
//   { v: 2, juegos: { id: { t, copias: [...] } }, busco: { id: { t, on } } }
// y al juntar gana, para cada juego, el cambio más reciente.

const PLAT = { GB: "Game Boy", GBC: "Game Boy Color", GBA: "Game Boy Advance" };
const VERSIONES = ["JP", "US", "EU", "ES", "UK", "DE", "FR", "IT", "AU"];

export default {
  async fetch(req, env0) {
    const url = new URL(req.url);
    const env = { ...env0, ORIGIN: url.origin }; // dirección de este Worker (para /enlazar)
    try {
      if (url.pathname === "/api/coleccion") return await api(req, env);
      if (url.pathname === "/telegram" && req.method === "POST") {
        if (!env.WEBHOOK_SECRET || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET)
          return new Response("forbidden", { status: 403 });
        const update = await req.json();
        await onUpdate(update, env).catch((e) => console.error("update", e.stack || e));
        return new Response("ok");
      }
      return new Response("Bot del catálogo Game Boy", { status: 200 });
    } catch (e) {
      console.error(e.stack || e);
      return new Response("error", { status: 500 });
    }
  },
};

// ───────────────────────── Colección ─────────────────────────

const empty = () => ({ v: 2, juegos: {}, busco: {} });
function clean(c) {
  if (!c || typeof c !== "object" || c.v !== 2) return empty();
  return { v: 2, juegos: c.juegos || {}, busco: c.busco || {} };
}
export function merge(a, b) {
  a = clean(a); b = clean(b);
  const pick = (x, y) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y || {})) if (!out[k] || (v?.t || 0) > (out[k].t || 0)) out[k] = v;
    return out;
  };
  return { v: 2, juegos: pick(a.juegos, b.juegos), busco: pick(a.busco, b.busco) };
}
const copiesOf = (c, id) => c.juegos[id]?.copias || [];
const has = (c, id) => copiesOf(c, id).length > 0;
const isWish = (c, id) => !!c.busco[id]?.on && !has(c, id);

async function getUser(env, tgId) {
  const row = await env.DB.prepare("SELECT * FROM usuarios WHERE tg_id = ?").bind(tgId).first();
  return row ? { ...row, coll: clean(JSON.parse(row.coleccion)) } : { tg_id: tgId, token: null, coll: empty() };
}
async function saveColl(env, tgId, coll) {
  await env.DB.prepare(
    "INSERT INTO usuarios (tg_id, coleccion, actualizado) VALUES (?1, ?2, ?3) " +
    "ON CONFLICT(tg_id) DO UPDATE SET coleccion = ?2, actualizado = ?3"
  ).bind(tgId, JSON.stringify(coll), Date.now()).run();
}

// ───────────────────────── API para la app ─────────────────────────

async function api(req, env) {
  const cors = {
    "Access-Control-Allow-Origin": env.APP_URL ? new URL(env.APP_URL).origin : "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return new Response("método", { status: 405, headers: cors });
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/, "");
  if (!token || token.length < 20) return new Response("no autorizado", { status: 401, headers: cors });
  const row = await env.DB.prepare("SELECT tg_id, coleccion FROM usuarios WHERE token = ?").bind(token).first();
  if (!row || !allowed(env, row.tg_id)) return new Response("no autorizado", { status: 401, headers: cors });
  const body = await req.text();
  if (body.length > 2_000_000) return new Response("demasiado grande", { status: 413, headers: cors });
  const merged = merge(JSON.parse(row.coleccion), JSON.parse(body));
  await saveColl(env, row.tg_id, merged);
  return new Response(JSON.stringify(merged), { headers: { ...cors, "Content-Type": "application/json" } });
}

// ───────────────────────── Telegram ─────────────────────────

function allowed(env, id) {
  const list = (env.AUTHORIZED_USERS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes(String(id)); // lista vacía = nadie
}

async function tg(env, method, body) {
  const isForm = body instanceof FormData;
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: isForm ? {} : { "Content-Type": "application/json" },
    body: isForm ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) console.error(method, JSON.stringify(data));
  return data.result;
}
const send = (env, chat, text, extra = {}) =>
  tg(env, "sendMessage", { chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true, ...extra });

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function onUpdate(u, env) {
  const from = u.message?.from || u.callback_query?.from;
  if (!from) return;
  if (!allowed(env, from.id)) {
    if (u.message) await send(env, u.message.chat.id, `Este bot es privado. Tu id de Telegram es <code>${from.id}</code>.`);
    if (u.callback_query) await tg(env, "answerCallbackQuery", { callback_query_id: u.callback_query.id });
    return;
  }
  if (u.callback_query) return onButton(u.callback_query, env);
  const msg = u.message;
  const text = (msg.text || "").trim();
  if (!text) return;
  const chat = msg.chat.id;
  const [cmd, ...rest] = text.split(/\s+/);
  const arg = rest.join(" ");
  switch (cmd.toLowerCase().replace(/@.*$/, "")) {
    case "/start":
    case "/ayuda":
    case "/help": return send(env, chat, AYUDA);
    case "/tengo": return listCmd(env, chat, from.id, "tengo", arg);
    case "/busco": return listCmd(env, chat, from.id, "busco", arg);
    case "/stats": return statsCmd(env, chat, from.id);
    case "/copia": return backupCmd(env, chat, from.id);
    case "/enlazar": return linkCmd(env, chat, from.id);
    case "/buscar": return searchCmd(env, chat, from.id, arg);
    default:
      if (cmd.startsWith("/")) return send(env, chat, "No conozco esa orden. Mira /ayuda.");
      return searchCmd(env, chat, from.id, text);
  }
}

const AYUDA = `<b>Catálogo Game Boy</b>

Escríbeme el nombre de un juego (en español, inglés, japonés o romaji) o el código del cartucho (p. ej. <code>AW2</code>) y te enseño la ficha con botones para apuntarlo.

/tengo — lo que tienes (puedes filtrar: <code>/tengo gba</code>)
/busco — lo que buscas
/stats — resumen de tu colección
/enlazar — enlaza la app del móvil con el bot
/copia — te mando una copia de seguridad de tu colección`;

// ── Búsqueda (misma normalización que la app) ──
function norm(s) {
  if (!s) return "";
  let t = s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  t = t.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  return t.replace(/[^0-9a-z぀-ヿ一-鿿]+/g, " ").trim();
}
const loose = (s) => norm(s).replace(/ou/g, "o").replace(/uu/g, "u").replace(/oo/g, "o");

export function score(g, q) {
  const words = q.split(" ").filter(Boolean);
  const lt = loose(g.t);
  let s = 0;
  for (const w of words) {
    const nw = norm(w), lw = loose(w);
    if (nw.length >= 2 && (g.codes.includes(" " + nw + " "))) { s += 50; continue; }
    if (!g.busq.includes(lw)) return 0;
    s += lt.startsWith(lw) ? 20 : lt.includes(lw) ? 10 : 3;
  }
  if (lt === loose(q)) s += 100;
  if (g.k === "o") s += 1;
  return s;
}

async function findGames(env, q) {
  const words = norm(q).split(" ").filter(Boolean).slice(0, 6);
  if (!words.length) return [];
  // Cada palabra tiene que estar en el texto o ser un código de cartucho
  const where = words.map((_, i) => `(busq LIKE ?${2 * i + 1} OR codes LIKE ?${2 * i + 2})`).join(" AND ");
  const binds = words.flatMap((w) => [`%${loose(w)}%`, `% ${w} %`]);
  const { results } = await env.DB.prepare(`SELECT id, k, p, c, t, y, rg, busq, codes FROM juegos WHERE ${where} LIMIT 300`)
    .bind(...binds).all();
  return results.map((g) => [score(g, words.join(" ")), g]).filter((x) => x[0] > 0)
    .sort((a, b) => b[0] - a[0] || a[1].t.localeCompare(b[1].t)).map((x) => x[1]);
}

const tag = (g) => g.k === "b" ? `Bootleg ${g.p || ""}` : g.p === "GBC" && g.c === "negro" ? "GBC negro" : g.p;

async function searchCmd(env, chat, tgId, q) {
  if (!q) return send(env, chat, "Escribe el nombre o el código del juego.");
  const found = await findGames(env, q);
  if (!found.length) return send(env, chat, `No encuentro nada con «${esc(q)}».`);
  if (found.length === 1) return showGame(env, chat, tgId, found[0].id);
  const { coll } = await getUser(env, tgId);
  const top = found.slice(0, 10);
  const kb = top.map((g) => [{
    text: `${has(coll, g.id) ? "✅ " : isWish(coll, g.id) ? "⭐ " : ""}${g.t} · ${tag(g)}${g.y ? " · " + g.y : ""}`.slice(0, 64),
    callback_data: "g:" + g.id,
  }]);
  const more = found.length > 10 ? `\n(Enseño 10 de ${found.length}; afina la búsqueda para ver más.)` : "";
  return send(env, chat, `${found.length} resultado${found.length > 1 ? "s" : ""} para «${esc(q)}»:${more}`, { reply_markup: { inline_keyboard: kb } });
}

async function getGame(env, id) {
  const row = await env.DB.prepare("SELECT datos FROM juegos WHERE id = ?").bind(id).first();
  return row ? JSON.parse(row.datos) : null;
}

function gameText(g, coll) {
  const L = [`<b>${esc(g.t)}</b>`];
  if (g.o) L.push(esc(g.o) + (g.ro && g.ro !== g.t ? ` <i>(${esc(g.ro)})</i>` : ""));
  else if (g.en && g.en !== g.t) L.push(`<i>${esc(g.en)}</i>`);
  L.push("");
  L.push(`🎮 ${esc(PLAT[g.p] || g.p)}${g.c && g.p !== "GBA" ? ` · cartucho ${esc(g.c)}` : ""}${g.k === "h" ? " · homebrew" : g.k === "b" ? " · bootleg" : ""}`);
  const dates = [["JP", g.jp], ["US", g.na], ["EU", g.eu]].filter((x) => x[1]).map((x) => `${x[0]} ${x[1]}`);
  if (dates.length) L.push(`📅 ${esc(dates.join(" · "))}`);
  else if (g.y) L.push(`📅 ${esc(g.y)}`);
  if (g.rg) L.push(`🌍 ${esc(g.rg.replace(/,/g, " · "))}`);
  if (g.g) L.push(`🏷 ${esc(g.g)}${g.pl ? ` · ${esc(g.pl)} jug.` : ""}`);
  if (g.s) L.push(`🔖 <code>${esc(g.s)}</code>`);
  if (g.pr) L.push(`💴 ${esc(g.pr)}`);
  L.push("");
  const cs = copiesOf(coll, g.id);
  if (cs.length) {
    L.push(`✅ <b>Lo tienes</b> (${cs.length} ${cs.length > 1 ? "copias" : "copia"})`);
    for (const c of cs) L.push(`   • ${esc([c.version || "versión sin poner", c.estado, c.precio && c.precio + " €", c.nota].filter(Boolean).join(" · "))}`);
  } else if (isWish(coll, g.id)) L.push("⭐ En tu lista de busco");
  else L.push("No lo tienes");
  return L.join("\n");
}

function gameButtons(g, coll) {
  const id = g.id, cs = copiesOf(coll, id);
  const rows = [[{ text: cs.length ? "➕ Otra copia" : "✅ Lo tengo", callback_data: "a:" + id }]];
  if (cs.length) rows[0].push({ text: "➖ Quitar una", callback_data: "r:" + id });
  else rows[0].push({ text: isWish(coll, id) ? "☆ Ya no lo busco" : "⭐ Lo busco", callback_data: "w:" + id });
  // Versión de la última copia, según las regiones en que salió
  if (cs.length) {
    const rg = (g.rg || "").split(",");
    const opts = VERSIONES.filter((v) => (v === "JP" && rg.includes("JP")) || (v === "US" && rg.includes("NA")) ||
      (["EU", "ES", "UK", "DE", "FR", "IT"].includes(v) && rg.includes("EU")) || (v === "AU" && rg.includes("AU"))).slice(0, 6);
    const last = cs[cs.length - 1];
    if (opts.length) rows.push(opts.map((v) => ({ text: (last.version === v ? "● " : "") + v, callback_data: `v:${id}:${v}` })));
  }
  return rows;
}

async function showGame(env, chat, tgId, id, editMsg) {
  const g = await getGame(env, id);
  if (!g) return send(env, chat, "Esa ficha ya no existe.");
  const { coll } = await getUser(env, tgId);
  const body = { text: gameText(g, coll), parse_mode: "HTML", reply_markup: { inline_keyboard: gameButtons(g, coll) } };
  if (editMsg) return tg(env, "editMessageText", { chat_id: chat, message_id: editMsg, ...body });
  return tg(env, "sendMessage", { chat_id: chat, ...body });
}

const newCopyId = () => Math.random().toString(36).slice(2, 9);

async function onButton(cb, env) {
  const tgId = cb.from.id, chat = cb.message.chat.id, mid = cb.message.message_id;
  const [op, id, extra] = (cb.data || "").split(":");
  let toast = "";
  if (op === "g") {
    await tg(env, "answerCallbackQuery", { callback_query_id: cb.id });
    return showGame(env, chat, tgId, id);
  }
  const user = await getUser(env, tgId);
  const c = user.coll, now = Date.now(), cs = copiesOf(c, id);
  if (op === "a") {
    c.juegos[id] = { t: now, copias: [...cs, { id: newCopyId(), version: "", estado: "suelto", precio: "", nota: "", fecha: new Date().toISOString().slice(0, 10) }] };
    if (c.busco[id]?.on) c.busco[id] = { t: now, on: false };
    toast = "Apuntado ✅";
  } else if (op === "r" && cs.length) {
    c.juegos[id] = { t: now, copias: cs.slice(0, -1) };
    toast = "Quitada una copia";
  } else if (op === "w") {
    const on = !isWish(c, id);
    c.busco[id] = { t: now, on };
    toast = on ? "Añadido a busco ⭐" : "Quitado de busco";
  } else if (op === "v" && cs.length) {
    const last = cs[cs.length - 1];
    c.juegos[id] = { t: now, copias: [...cs.slice(0, -1), { ...last, version: last.version === extra ? "" : extra }] };
  }
  await saveColl(env, tgId, c);
  await tg(env, "answerCallbackQuery", { callback_query_id: cb.id, text: toast });
  return showGame(env, chat, tgId, id, mid);
}

// ── Listas y resumen ──
async function gamesByIds(env, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT id, k, p, c, t, y FROM juegos WHERE id IN (${part.map(() => "?").join(",")})`)
      .bind(...part).all();
    out.push(...results);
  }
  return out;
}

async function listCmd(env, chat, tgId, kind, filter) {
  const { coll } = await getUser(env, tgId);
  const ids = kind === "tengo" ? Object.keys(coll.juegos).filter((id) => has(coll, id)) : Object.keys(coll.busco).filter((id) => isWish(coll, id));
  let games = await gamesByIds(env, ids);
  const f = (filter || "").toUpperCase();
  if (["GB", "GBC", "GBA"].includes(f)) games = games.filter((g) => g.p === f);
  if (!games.length) return send(env, chat, kind === "tengo" ? "Todavía no tienes nada apuntado." : "No tienes nada en la lista de busco.");
  games.sort((a, b) => (a.p || "").localeCompare(b.p || "") || a.t.localeCompare(b.t));
  const head = kind === "tengo" ? `✅ <b>Tienes ${games.length} juegos</b>` : `⭐ <b>Buscas ${games.length} juegos</b>`;
  const lines = games.map((g) => {
    const n = copiesOf(coll, g.id).length;
    return `• ${esc(g.t)} <i>(${esc(tag(g))})</i>${n > 1 ? ` ×${n}` : ""}`;
  });
  // Telegram admite hasta 4096 caracteres por mensaje
  let buf = head;
  for (const l of lines) {
    if (buf.length + l.length > 3900) { await send(env, chat, buf); buf = ""; }
    buf += "\n" + l;
  }
  return send(env, chat, buf);
}

async function statsCmd(env, chat, tgId) {
  const { coll } = await getUser(env, tgId);
  const { results: tot } = await env.DB.prepare(
    "SELECT CASE WHEN k='b' THEN 'Bootlegs' WHEN k='h' THEN 'Homebrew' WHEN p='GBC' AND c='negro' THEN 'GBC negro' WHEN p='GBC' THEN 'GBC transparente' ELSE p END AS grupo, COUNT(*) AS n FROM juegos GROUP BY grupo"
  ).all();
  const owned = await gamesByIds(env, Object.keys(coll.juegos).filter((id) => has(coll, id)));
  const grp = (g) => g.k === "b" ? "Bootlegs" : g.k === "h" ? "Homebrew" : g.p === "GBC" ? (g.c === "negro" ? "GBC negro" : "GBC transparente") : g.p;
  const have = {};
  for (const g of owned) have[grp(g)] = (have[grp(g)] || 0) + 1;
  let copies = 0, spent = 0;
  for (const id of Object.keys(coll.juegos)) for (const c of copiesOf(coll, id)) { copies++; spent += parseFloat(c.precio) || 0; }
  const order = ["GB", "GBC negro", "GBC transparente", "GBA", "Bootlegs", "Homebrew"];
  const L = [`📊 <b>Tu colección</b>`, `${owned.length} juegos · ${copies} cartuchos · ${Math.round(spent)} € · ${Object.keys(coll.busco).filter((id) => isWish(coll, id)).length} en busca`, ""];
  for (const k of order) {
    const t = tot.find((x) => x.grupo === k)?.n || 0;
    if (!t) continue;
    const h = have[k] || 0;
    L.push(`${k}: ${h} / ${t} (${((100 * h) / t).toFixed(1)} %)`);
  }
  return send(env, chat, L.join("\n"));
}

async function backupCmd(env, chat, tgId) {
  const { coll } = await getUser(env, tgId);
  const fd = new FormData();
  fd.append("chat_id", String(chat));
  fd.append("caption", "Copia de tu colección. Se restaura en la app: Ajustes → Restaurar copia.");
  fd.append("document", new Blob([JSON.stringify(coll, null, 1)], { type: "application/json" }), `coleccion-gameboy-${new Date().toISOString().slice(0, 10)}.json`);
  return tg(env, "sendDocument", fd);
}

// ── Enlace con la app ──
function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function linkCmd(env, chat, tgId) {
  if (!env.APP_URL) return send(env, chat, "Falta APP_URL en la configuración del bot.");
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare(
    "INSERT INTO usuarios (tg_id, token, actualizado) VALUES (?1, ?2, ?3) ON CONFLICT(tg_id) DO UPDATE SET token = ?2"
  ).bind(tgId, token, Date.now()).run();
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ u: env.ORIGIN, k: token })));
  const link = env.APP_URL.replace(/#.*$/, "") + "#enlazar=" + payload;
  return send(env, chat,
    "Abre este enlace <b>en el móvil donde tienes la app</b> para enlazarla con el bot. " +
    "Desde ese momento lo que apuntes en un sitio aparecerá en el otro.\n\n" +
    "⚠️ No lo compartas: quien lo tenga puede ver y cambiar tu colección. Si pides otro, el anterior deja de valer.",
    { reply_markup: { inline_keyboard: [[{ text: "📱 Enlazar la app", url: link }]] } });
}
