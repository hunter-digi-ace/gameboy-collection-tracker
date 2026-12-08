import { useMemo } from "preact/hooks";
import { ownedIds, wishIds, copiesOf } from "../store.js";

const GROUPS = [
  { label: "Game Boy", test: (g) => g.k === "o" && g.p === "GB", color: "var(--gb)" },
  { label: "GBC cartucho negro", test: (g) => g.k === "o" && g.p === "GBC" && g.c === "negro", color: "var(--gbc-negro)" },
  { label: "GBC transparente", test: (g) => g.k === "o" && g.p === "GBC" && g.c !== "negro", color: "var(--gbc)" },
  { label: "Game Boy Advance", test: (g) => g.k === "o" && g.p === "GBA", color: "var(--gba)" },
  { label: "Bootlegs", test: (g) => g.k === "b", color: "var(--bootleg)" },
  { label: "Homebrew / reediciones", test: (g) => g.k === "h", color: "var(--accent)" },
];

export function Stats({ games, coll }) {
  const s = useMemo(() => {
    const owned = new Set(ownedIds(coll));
    const groups = GROUPS.map((gr) => {
      const all = games.filter(gr.test);
      return { ...gr, total: all.length, have: all.filter((g) => owned.has(g.id)).length };
    });
    let copies = 0, spent = 0;
    for (const id of owned) for (const c of copiesOf(coll, id)) { copies++; spent += parseFloat(c.precio) || 0; }
    return { groups, copies, spent, games: owned.size, wish: wishIds(coll).length };
  }, [games, coll]);

  return (
    <div class="page">
      <h2>Mi colección</h2>
      <div class="kpis">
        <div><b>{s.games}</b><span>juegos</span></div>
        <div><b>{s.copies}</b><span>cartuchos</span></div>
        <div><b>{s.spent.toLocaleString("es-ES", { maximumFractionDigits: 0 })} €</b><span>gastado</span></div>
        <div><b>{s.wish}</b><span>en busca</span></div>
      </div>
      {s.groups.map((g) => (
        <div class="bar" key={g.label}>
          <div class="barhead">
            <span>{g.label}</span>
            <span>{g.have} / {g.total.toLocaleString("es-ES")}</span>
          </div>
          <div class="track"><div class="fill" style={{ width: `${g.total ? (100 * g.have) / g.total : 0}%`, background: g.color }} /></div>
        </div>
      ))}
      <p class="hint">Para ver la lista de lo que tienes o lo que buscas, usa los filtros «✓ Tengo», «Me falta» y «★ Busco» en el catálogo.</p>
    </div>
  );
}
