import { useState, useEffect, useRef } from "preact/hooks";
import { useIndice, useImage, regionsOf, pathOf, mountCartridge, thumbsStatus, downloadThumbs, imagesAvailable } from "../images.js";

const FLAG = { JP: "🇯🇵", US: "🇺🇸", EU: "🇪🇺", AU: "🇦🇺", ES: "🇪🇸", DE: "🇩🇪", FR: "🇫🇷", IT: "🇮🇹", UK: "🇬🇧", NL: "🇳🇱",
  SE: "🇸🇪", KR: "🇰🇷", CN: "🇨🇳", TW: "🇹🇼", HK: "🇭🇰", RU: "🇷🇺", BR: "🇧🇷", WOR: "🌐", AS: "🌏" };

// Miniatura de la portada (región principal) para la lista
export function Thumb({ id }) {
  const ix = useIndice();
  const e = ix?.juegos?.[id];
  const r = e && (e.regiones[e.principal] || Object.values(e.regiones)[0]);
  const src = useImage(r?.portada_160 ? pathOf(id, r.portada_160) : null);
  if (!ix) return null;
  return <div class="thumb">{src ? <img src={src} alt="" loading="lazy" /> : <span>🎮</span>}</div>;
}

// Portada grande + cartucho montado, con botones de región
export function GameImages({ id }) {
  const ix = useIndice();
  const e = ix?.juegos?.[id];
  const regs = regionsOf(e);
  const [reg, setReg] = useState(null);
  useEffect(() => setReg(null), [id]);
  const cur = reg && e?.regiones[reg] ? reg : regs[0];
  const r = cur ? e.regiones[cur] : null;
  const cover = useImage(r?.portada ? pathOf(id, r.portada) : null);
  const canvas = useRef();
  const [cart, setCart] = useState(false);
  useEffect(() => {
    setCart(false);
    if (!r || !canvas.current) return;
    let alive = true;
    mountCartridge(canvas.current, r.plantilla, r.etiqueta ? pathOf(id, r.etiqueta) : null)
      .then((ok) => alive && setCart(ok)).catch(() => alive && setCart(false));
    return () => { alive = false; };
  }, [id, cur]);

  if (!imagesAvailable()) return null;
  if (!ix) return <div class="gimgs loading">Cargando imágenes…</div>;
  if (!e) return null;
  return (
    <div class="gimgs">
      <div class={"gpics" + (cart ? "" : " solo")}>
        <div class="gcover">{cover ? <img src={cover} alt="Portada" /> : <div class="ph">…</div>}</div>
        <div class="gcart" style={{ display: cart ? "" : "none" }}><canvas ref={canvas} /></div>
      </div>
      {regs.length > 1 && (
        <div class="seg regs">
          {regs.map((x) => (
            <button key={x} class={x === cur ? "on" : ""} onClick={() => setReg(x)}>{FLAG[x] || ""} {x}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// Tarjeta de Ajustes: descargar todas las miniaturas para verlas sin conexión
export function ThumbsCard() {
  const [st, setSt] = useState(null);
  const [prog, setProg] = useState(null);
  const ctrl = useRef(null);
  useEffect(() => { if (imagesAvailable()) thumbsStatus().then(setSt).catch(() => setSt(null)); }, []);
  if (!imagesAvailable()) return (
    <section class="card">
      <h3>Imágenes</h3>
      <p>Las portadas y cartuchos se ven cuando la app está enlazada con tu bot (/enlazar en Telegram).</p>
    </section>
  );
  const start = async () => {
    ctrl.current = new AbortController();
    setProg({ done: st?.saved || 0, total: st?.total || 0, errors: 0 });
    const r = await downloadThumbs((done, total, errors) => setProg({ done, total, errors }), ctrl.current.signal);
    setProg(null);
    setSt({ total: r.total, saved: r.done, errors: r.errors });
  };
  return (
    <section class="card">
      <h3>Imágenes sin conexión</h3>
      <p>Las portadas y cartuchos que abres quedan guardados en el móvil. Para ver también las miniaturas de la lista sin internet, descárgalas todas (unos 31 MB).</p>
      {st && <p>{st.saved.toLocaleString("es-ES")} de {st.total.toLocaleString("es-ES")} miniaturas guardadas{st.errors ? ` · ${st.errors} fallaron` : ""}.</p>}
      {prog ? (
        <>
          <progress max={prog.total || 1} value={prog.done} style={{ width: "100%" }} />
          <p>{prog.done.toLocaleString("es-ES")} / {prog.total.toLocaleString("es-ES")}{prog.errors ? ` · ${prog.errors} fallaron` : ""}</p>
          <button onClick={() => ctrl.current?.abort()}>Parar</button>
        </>
      ) : st && st.saved < st.total ? (
        <button class="primary" onClick={start}>Descargar todas las miniaturas</button>
      ) : st ? <p>✓ Todas guardadas.</p> : null}
    </section>
  );
}
