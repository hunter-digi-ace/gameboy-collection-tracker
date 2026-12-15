// Filtros rápidos en forma de "chips" que se deslizan en horizontal.
const GROUPS = [
  { key: "own", opts: [["all", "Todos"], ["tengo", "✓ Tengo"], ["falta", "Me falta"], ["busco", "★ Busco"]] },
  { key: "platform", opts: [["all", "Todas"], ["GB", "GB"], ["GBC", "GBC"], ["GBA", "GBA"]] },
  { key: "cart", opts: [["all", "Color"], ["gris", "Gris"], ["negro", "Negro"], ["transparente", "Transparente"]], only: (f) => f.platform !== "GBA" },
  { key: "region", opts: [["all", "Región"], ["JP", "Japón"], ["NA", "EE. UU."], ["EU", "Europa"], ["AU", "Australia"]] },
  { key: "kind", opts: [["ob", "Sin homebrew"], ["o", "Oficiales"], ["b", "Bootlegs"], ["h", "Homebrew"], ["all", "Todo"]] },
  { key: "sort", opts: [["az", "A-Z"], ["year", "Año"]] },
];

export function Filters({ filters, setFilters, reset }) {
  const set = (k, v) => setFilters({ ...filters, [k]: v, ...(k === "platform" && v === "GBA" ? { cart: "all" } : {}) });
  const changed = Object.entries(filters).some(([k, v]) => !(v === "all" || (k === "kind" && v === "ob") || (k === "sort" && v === "az")));
  return (
    <div class="filters">
      {GROUPS.filter((g) => !g.only || g.only(filters)).map((g) => (
        <div class="chipgroup" key={g.key}>
          {g.opts.map(([v, label]) => (
            <button key={v} class={"chip" + (filters[g.key] === v ? " on" : "")} onClick={() => set(g.key, v)}>
              {label}
            </button>
          ))}
        </div>
      ))}
      {changed && <button class="chip reset" onClick={reset}>Quitar filtros</button>}
    </div>
  );
}
