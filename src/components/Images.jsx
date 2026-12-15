import { useState, useEffect, useRef } from "preact/hooks";
import { useIndice, useImage, regionsOf, pathOf, mountCartridge, thumbsStatus, imagesAvailable, startThumbs, thumbsJob, onThumbsProgress } from "../images.js";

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

// Tarjeta de Ajustes: estado de las miniaturas (se descargan solas al abrir la app; aquí se ve el progreso)
export function ThumbsCard() {
  const [st, setSt] = useState(null);
  const [prog, setProg] = useState(() => { const j = thumbsJob(); return j ? { ...j } : null; });
  useEffect(() => {
    if (!imagesAvailable()) return;
    thumbsStatus().then(setSt).catch(() => setSt(null));
    return onThumbsProgress((p) => {
      if (p.finished) { setProg(null); thumbsStatus().then(setSt).catch(() => {}); }
      else setProg(p);
    });
  }, []);
  if (!imagesAvailable()) return (
    <section class="card">
      <h3>Imágenes</h3>
      <p>Las portadas y cartuchos se ven cuando la app está enlazada con tu bot (/enlazar en Telegram).</p>
    </section>
  );
  return (
    <section class="card">
      <h3>Imágenes sin conexión</h3>
      <p>Las miniaturas de la lista se descargan solas de una vez (unos 33 MB) al abrir la app con conexión, salvo con el ahorro de datos activado. Las portadas y cartuchos que abres también quedan guardados.</p>
      {st && !prog && <p>{st.saved.toLocaleString("es-ES")} de {st.total.toLocaleString("es-ES")} miniaturas guardadas{st.errors ? ` · ${st.errors} fallaron` : ""}.</p>}
      {prog ? (
        <>
          <progress max={prog.total || 1} value={prog.done} style={{ width: "100%" }} />
          <p>Descargando miniaturas: {prog.done.toLocaleString("es-ES")} / {prog.total.toLocaleString("es-ES")}{prog.errors ? ` · ${prog.errors} fallaron` : ""}</p>
          <button onClick={() => prog.ctrl?.abort()}>Parar</button>
        </>
      ) : st && st.saved < st.total ? (
        <button class="primary" onClick={() => { const j = startThumbs(); if (j) setProg({ ...j }); }}>Descargar las que faltan</button>
      ) : st ? <p>✓ Todas guardadas.</p> : null}
    </section>
  );
}
