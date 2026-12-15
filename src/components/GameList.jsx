import { useState, useEffect, useRef } from "preact/hooks";
import { addCopy, toggleWish, copiesOf, isWish } from "../store.js";
import { Thumb } from "./Images.jsx";

const PAGE = 60;

export function Badge({ g }) {
  const cls = g.k === "b" ? "bootleg" : g.p === "GBC" ? (g.c === "negro" ? "gbc-negro" : "gbc") : (g.p || "").toLowerCase();
  const label = g.k === "b" ? "Bootleg " + (g.p || "") : g.p === "GBC" ? (g.c === "negro" ? "GBC negro" : "GBC") : g.p;
  return <span class={"badge " + cls}>{label}{g.k === "h" ? " · homebrew" : ""}</span>;
}

export function GameList({ games, coll, setColl, onOpen, resetKey, selectedId }) {
  const [shown, setShown] = useState(PAGE);
  const sentinel = useRef();

  useEffect(() => { setShown(PAGE); window.scrollTo(0, 0); }, [resetKey]);

  // Carga más filas al llegar al final de la lista
  useEffect(() => {
    if (!sentinel.current) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && setShown((s) => s + PAGE), { rootMargin: "600px" });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [games]);

  if (!games.length) return <div class="empty">No hay juegos con esa búsqueda o filtros.</div>;

  return (
    <ul class="list">
      {games.slice(0, shown).map((g) => {
        const copias = copiesOf(coll, g.id);
        const wish = isWish(coll, g.id);
        const alt = g.en || (g.ro && g.ro !== g.t ? g.ro : "") || g.o || "";
        return (
          <li key={g.id} class={"row" + (copias.length ? " owned" : "") + (g.id === selectedId ? " sel" : "")}>
            <Thumb id={g.id} />
            <button class="rowmain" onClick={() => onOpen(g)}>
              <div class="title">{g.t}</div>
              {alt && <div class="alt">{alt}</div>}
              <div class="meta">
                <Badge g={g} />
                {g.y && <span>{g.y}</span>}
                {g.rg && <span>{g.rg.replace(/,/g, " · ")}</span>}
                {copias.length > 1 && <span class="ncopies">×{copias.length}</span>}
              </div>
            </button>
            <div class="rowact">
              {!copias.length && (
                <button class={"wish" + (wish ? " on" : "")} title="Lo busco" onClick={() => setColl(toggleWish(coll, g.id))}>★</button>
              )}
              <button
                class={"own" + (copias.length ? " on" : "")}
                title={copias.length ? "Ver mis copias" : "Lo tengo"}
                onClick={() => (copias.length ? onOpen(g) : setColl(addCopy(coll, g.id)))}
              >
                ✓
              </button>
            </div>
          </li>
        );
      })}
      {shown < games.length && <li ref={sentinel} class="more">Cargando más…</li>}
    </ul>
  );
}
