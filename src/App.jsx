import { useState, useEffect, useMemo, useRef } from "preact/hooks";
import { loadCatalog, search, NeedKey } from "./catalog.js";
import { loadCollection, onChange } from "./store.js";
import { deriveKey, saveKey } from "./crypto.js";
import { captureLinkFromUrl, getLink, syncNow } from "./sync.js";
import { Filters } from "./components/Filters.jsx";
import { GameList } from "./components/GameList.jsx";
import { GameDetail } from "./components/GameDetail.jsx";
import { Stats } from "./components/Stats.jsx";
import { Settings } from "./components/Settings.jsx";
import { autoThumbs } from "./images.js";

const DEFAULT_FILTERS = { kind: "ob", platform: "all", cart: "all", region: "all", own: "all", sort: "az" };

function useStored(key, initial) {
  const [v, setV] = useState(() => {
    try { return { ...initial, ...JSON.parse(localStorage.getItem(key)) }; } catch { return initial; }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(v)), [v]);
  return [v, setV];
}

// Pantalla para poner la clave del catálogo (solo la primera vez en cada móvil)
function Unlock({ reason, onKey }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(reason === "clave incorrecta" ? "La clave guardada ya no vale (¿cambiaste la clave del catálogo?). Pon la nueva." : "");
  const submit = async (e) => {
    e.preventDefault();
    if (!pw) return;
    setBusy(true); setErr("");
    try {
      const key = await deriveKey(pw);
      await onKey(key);
    } catch (x) {
      setErr(x instanceof NeedKey ? "Clave incorrecta." : String(x.message || x));
    }
    setBusy(false);
  };
  return (
    <form class="unlock" onSubmit={submit}>
      <div class="logo">🎮</div>
      <h2>Catálogo Game Boy</h2>
      <p>El catálogo va cifrado. Pon tu clave una vez y quedará guardada en este móvil.</p>
      <input type="password" autocomplete="current-password" placeholder="Clave del catálogo" value={pw}
        onInput={(e) => setPw(e.currentTarget.value)} autofocus />
      <button class="primary" disabled={busy}>{busy ? "Abriendo…" : "Abrir"}</button>
      {err && <p class="msg err">{err}</p>}
    </form>
  );
}

export function App() {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState(null);
  const [locked, setLocked] = useState(null);
  const [syncInfo, setSyncInfo] = useState(getLink);
  const [coll, setColl] = useState(loadCollection);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useStored("gb-filtros-v2", DEFAULT_FILTERS);
  const [tab, setTab] = useState("buscar");
  const [selected, setSelected] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const inputRef = useRef();

  const load = (key) =>
    loadCatalog(key).then((c) => { setCatalog(c); setLocked(null); return c; });

  // Sincroniza con el bot (si está enlazado) y refresca la colección con lo que venga
  const sync = async () => {
    const next = await syncNow(loadCollection());
    if (next) setColl(next);
    setSyncInfo(getLink());
  };

  useEffect(() => {
    const checkLink = () => { if (captureLinkFromUrl()) { setSyncInfo(getLink()); setTab("ajustes"); sync(); } };
    checkLink();
    addEventListener("hashchange", checkLink);
    load().catch((e) => (e instanceof NeedKey ? setLocked(e.message) : setError(String(e.message || e))));
    autoThumbs();
    sync();
    const on = () => { setOnline(true); sync(); }, off = () => setOnline(false);
    addEventListener("online", on); addEventListener("offline", off);
    // Al volver a la app (p. ej. después de usar el bot) trae los cambios
    const vis = () => document.visibilityState === "visible" && sync();
    document.addEventListener("visibilitychange", vis);
    // Tras cada cambio en la colección, sincroniza unos segundos después
    let timer;
    const off2 = onChange(() => { clearTimeout(timer); timer = setTimeout(sync, 3000); });
    return () => {
      removeEventListener("online", on); removeEventListener("offline", off);
      document.removeEventListener("visibilitychange", vis); off2(); clearTimeout(timer);
      removeEventListener("hashchange", checkLink);
    };
  }, []);

  // El botón "atrás" del móvil cierra la ficha en vez de salir de la app
  useEffect(() => {
    const onPop = () => setSelected(null);
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  // En el PC la ficha sale al lado de la lista: abrir otra la sustituye
  const open = (g) => {
    if (history.state?.ficha) history.replaceState({ ficha: g.id }, "");
    else history.pushState({ ficha: g.id }, "");
    setSelected(g);
  };
  const close = () => { if (history.state?.ficha) history.back(); else setSelected(null); };

  const results = useMemo(
    () => (catalog ? search(catalog.juegos, query, filters, coll) : []),
    [catalog, query, filters, coll]
  );

  if (locked) return <Unlock reason={locked} onKey={async (key) => { await load(key); await saveKey(key); }} />;
  if (error) return <div class="center">No se pudo cargar el catálogo.<br /><small>{error}</small></div>;
  if (!catalog) return <div class="center">Cargando catálogo…</div>;

  return (
    <div class={"app" + (selected ? " with-detail" : "")}>
      {tab === "buscar" && (
        <>
          <header class="top">
            <div class="searchbox">
              <span class="icon">🔍</span>
              <input
                ref={inputRef}
                type="search"
                placeholder="Nombre, japonés, romaji o código (AW2)…"
                value={query}
                onInput={(e) => setQuery(e.currentTarget.value)}
                autocomplete="off"
                autocapitalize="off"
                enterkeyhint="search"
              />
              {query && <button class="clear" onClick={() => { setQuery(""); inputRef.current?.focus(); }}>✕</button>}
            </div>
            <Filters filters={filters} setFilters={setFilters} reset={() => setFilters(DEFAULT_FILTERS)} />
            <div class="count">
              {results.length.toLocaleString("es-ES")} {results.length === 1 ? "juego" : "juegos"}
              {!online && <span class="offline"> · sin conexión</span>}
            </div>
          </header>
          <GameList games={results} coll={coll} setColl={setColl} onOpen={open} selectedId={selected?.id} resetKey={query + JSON.stringify(filters)} />
        </>
      )}
      {tab === "stats" && <Stats games={catalog.juegos} coll={coll} />}
      {tab === "ajustes" && <Settings catalog={catalog} coll={coll} setColl={setColl} syncInfo={syncInfo} setSyncInfo={setSyncInfo} sync={sync} />}

      {selected && <GameDetail game={selected} coll={coll} setColl={setColl} onClose={close} />}

      <nav class="bottom">
        <button class={tab === "buscar" ? "on" : ""} onClick={() => setTab("buscar")} title="Catálogo"><span>🎮</span>Catálogo</button>
        <button class={tab === "stats" ? "on" : ""} onClick={() => setTab("stats")} title="Mi colección"><span>📊</span>Mi colección</button>
        <button class={tab === "ajustes" ? "on" : ""} onClick={() => setTab("ajustes")} title="Ajustes"><span>⚙️</span>Ajustes</button>
      </nav>
    </div>
  );
}
