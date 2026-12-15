import { regionalNames, displayName, indicator, PLATFORM_LABEL, REGION_LABEL } from "../catalog.js";
import { addCopy, updateCopy, removeCopy, toggleWish, copiesOf, isWish, ESTADOS, VERSIONES } from "../store.js";
import { Badge } from "./GameList.jsx";
import { GameImages } from "./Images.jsx";

const fmtDate = (d) => {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return [day && +day, m && months[+m - 1], y].filter(Boolean).join(" ");
};

function Row({ label, children }) {
  if (!children || (Array.isArray(children) && !children.filter(Boolean).length)) return null;
  return (
    <div class="drow">
      <div class="dlabel">{label}</div>
      <div class="dval">{children}</div>
    </div>
  );
}

// Versiones que sugerimos según las regiones en que salió el juego
function suggestedVersions(g) {
  const rg = (g.rg || "").split(",");
  const out = [];
  if (rg.includes("JP")) out.push("JP");
  if (rg.includes("NA")) out.push("US");
  if (rg.includes("EU")) out.push("EU", "ES");
  if (rg.includes("AU")) out.push("AU");
  return out.length ? out : VERSIONES;
}

export function GameDetail({ game: g, coll, setColl, onClose }) {
  const copias = copiesOf(coll, g.id);
  const wish = isWish(coll, g.id);
  const names = regionalNames(g);
  const versions = suggestedVersions(g);
  const dates = [["🇯🇵", "Japón", g.jp], ["🇺🇸", "EE. UU.", g.na], ["🇪🇺", "Europa", g.eu], ["🇦🇺", "Australia", g.au]].filter((x) => x[2]);
  const name = displayName(g);
  const ind = indicator(g);
  const cap = (x) => x ? x.charAt(0).toUpperCase() + x.slice(1) : "";
  // Igual que el bot: el subgénero ya trae la ruta completa ("action > platformer")
  const genre = g.sg ? g.sg.split(">").map((x) => cap(x.trim())).join(" › ") : g.g;
  const copyName = () => navigator.clipboard?.writeText(name).then(() => { const t = document.getElementById("copied"); if (t) { t.hidden = false; setTimeout(() => (t.hidden = true), 1200); } });

  return (
    <div class="sheet" role="dialog">
      <div class="sheethead">
        <button class="back" onClick={onClose}><span class="m">‹ Volver</span><span class="d">✕ Cerrar</span></button>
        <span class="sid">{g.id}</span>
      </div>
      <div class="sheetbody">
        <h2 class="copyname" title="Tocar para copiar" onClick={copyName}>{name} <span id="copied" class="copied" hidden>copiado</span></h2>
        {g.t !== name && <div class="alt">{g.t}</div>}
        {g.o && <div class="jp">{g.o}</div>}
        {g.ro && g.ro !== g.t && g.ro !== name && <div class="alt">{g.ro}</div>}
        <div class="meta big">
          <Badge g={g} />
          {g.c && g.p !== "GBA" && <span>Cartucho {g.c}</span>}
        </div>
        <GameImages id={g.id} />
        {ind && <div class="indicator">{ind}{g.bg ? <> de <b>{g.bg}</b></> : ""}</div>}

        {/* ── Mis copias ── */}
        <section class="mine">
          <div class="minehead">
            <h3>{copias.length ? `Lo tengo (${copias.length})` : "No lo tengo"}</h3>
            {!copias.length && (
              <button class={"wishbtn" + (wish ? " on" : "")} onClick={() => setColl(toggleWish(coll, g.id))}>
                {wish ? "★ En mi lista de busco" : "☆ Lo busco"}
              </button>
            )}
          </div>
          {copias.map((c) => (
            <div class="copy" key={c.id}>
              <div class="copyrow">
                <label>Versión</label>
                <div class="seg">
                  {versions.map((v) => (
                    <button key={v} class={c.version === v ? "on" : ""} onClick={() => setColl(updateCopy(coll, g.id, c.id, { version: c.version === v ? "" : v }))}>{v}</button>
                  ))}
                  {!versions.includes(c.version) && c.version && <button class="on">{c.version}</button>}
                </div>
              </div>
              <div class="copyrow">
                <label>Estado</label>
                <select value={c.estado} onChange={(e) => setColl(updateCopy(coll, g.id, c.id, { estado: e.currentTarget.value }))}>
                  {ESTADOS.map((s) => <option value={s.v}>{s.label}</option>)}
                </select>
              </div>
              <div class="copyrow">
                <label>Precio €</label>
                <input type="number" inputmode="decimal" min="0" step="0.5" value={c.precio}
                  onChange={(e) => setColl(updateCopy(coll, g.id, c.id, { precio: e.currentTarget.value }))} />
              </div>
              <div class="copyrow">
                <label>Nota</label>
                <input type="text" value={c.nota} placeholder="Dónde lo compré, detalles…"
                  onChange={(e) => setColl(updateCopy(coll, g.id, c.id, { nota: e.currentTarget.value }))} />
              </div>
              <div class="copyfoot">
                <span>Añadido el {fmtDate(c.fecha)}</span>
                <button class="del" onClick={() => confirm("¿Quitar esta copia de tu colección?") && setColl(removeCopy(coll, g.id, c.id))}>Quitar</button>
              </div>
            </div>
          ))}
          <button class="addcopy" onClick={() => setColl(addCopy(coll, g.id))}>
            {copias.length ? "+ Añadir otra copia" : "✓ Lo tengo"}
          </button>
        </section>

        {g.sy && (
          <section class="synopsis">
            <h3>Sinopsis</h3>
            <p>{g.sy}</p>
          </section>
        )}

        {/* ── Datos del juego ── */}
        <section class="data">
          {names.length > 0 && (
            <Row label="Nombres">
              <ul class="names">
                {names.map((n) => (
                  <li><b>{n.reg}</b> {n.name}{n.rom && <span class="rom"> · {n.rom}</span>}</li>
                ))}
              </ul>
            </Row>
          )}
          <Row label="Consola">{PLATFORM_LABEL[g.p] || g.p}</Row>
          <Row label="Salida">
            {dates.length ? dates.map(([f, r, d]) => <div title={r}>{f} {fmtDate(d)}</div>) : g.y}
          </Row>
          <Row label="Regiones">{(g.rg || "").split(",").filter(Boolean).map((r) => REGION_LABEL[r] || r).join(", ")}</Row>
          <Row label="Género">{genre}</Row>
          <Row label="Jugadores">{g.pl}</Row>
          <Row label="Precio en Japón">{g.pr}</Row>
          <Row label="Desarrolla">{g.dev}</Row>
          <Row label="Edita">{g.pub}</Row>
          <Row label="Idiomas">{g.la}</Row>
          <Row label="Saga">{g.f}</Row>
          <Row label="Código">{g.s && g.s.split(" / ").map((s) => <div class="mono">{s}</div>)}</Row>
          <Row label="País">{g.or}</Row>
          <Row label="Tipo">{g.ty}</Row>
          <Row label="Notas">{g.no}</Row>
        </section>
      </div>
    </div>
  );
}
