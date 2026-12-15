import { useState, useEffect } from "preact/hooks";
import { exportCollection, importCollection, ownedIds } from "../store.js";
import { unlink } from "../sync.js";
import { forgetKey } from "../crypto.js";
import { ThumbsCard } from "./Images.jsx";

const fmtTime = (iso) => iso ? new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "nunca";

export function Settings({ catalog, coll, setColl, syncInfo, setSyncInfo, sync }) {
  const [syncing, setSyncing] = useState(false);
  const doSync = async () => { setSyncing(true); await sync(); setSyncing(false); };
  const [msg, setMsg] = useState("");
  const [installEvt, setInstallEvt] = useState(window.__installPrompt || null);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    const h = (e) => { e.preventDefault(); setInstallEvt(e); };
    addEventListener("beforeinstallprompt", h);
    return () => removeEventListener("beforeinstallprompt", h);
  }, []);

  const onImport = async (e) => {
    const f = e.currentTarget.files[0];
    if (!f) return;
    try {
      const before = ownedIds(coll).length;
      const next = await importCollection(coll, f);
      setColl(next);
      setMsg(`Copia restaurada: ${ownedIds(next).length - before} juegos nuevos añadidos.`);
    } catch (err) {
      setMsg("Ese archivo no es una copia válida de la colección.");
    }
    e.currentTarget.value = "";
  };

  return (
    <div class="page">
      <h2>Ajustes</h2>

      <section class="card">
        <h3>Usar sin conexión</h3>
        {standalone ? (
          <p>✓ La app está instalada. El catálogo completo está guardado en el móvil y funciona sin internet.</p>
        ) : installEvt ? (
          <>
            <p>Instálala en la pantalla de inicio para abrirla como una app y usarla sin internet.</p>
            <button class="primary" onClick={() => { installEvt.prompt(); setInstallEvt(null); }}>Instalar en el móvil</button>
          </>
        ) : ios ? (
          <p>En iPhone: pulsa el botón <b>Compartir</b> de Safari y luego <b>«Añadir a pantalla de inicio»</b>.</p>
        ) : (
          <p>En Android: menú ⋮ de Chrome → <b>«Instalar aplicación»</b> o «Añadir a pantalla de inicio».</p>
        )}
      </section>

      <ThumbsCard />

      <section class="card">
        <h3>Bot de Telegram</h3>
        {syncInfo ? (
          <>
            <p>✓ Enlazada con tu bot. Lo que apuntes aquí o en Telegram se junta solo cuando hay conexión.</p>
            <p class="small">Última sincronización: {fmtTime(syncInfo.ultima)}</p>
            {syncInfo.error && <p class="msg err">{syncInfo.error}</p>}
            <div class="btns">
              <button class="primary" disabled={syncing} onClick={doSync}>{syncing ? "Sincronizando…" : "Sincronizar ahora"}</button>
              <button class="secondary" onClick={() => { if (confirm("¿Desenlazar del bot? Tu colección se queda en el móvil.")) { unlink(); setSyncInfo(null); } }}>Desenlazar</button>
            </div>
          </>
        ) : (
          <p>Para tener la colección también en Telegram, escribe <b>/enlazar</b> a tu bot y abre el enlace que te mande desde este móvil.</p>
        )}
      </section>

      <section class="card">
        <h3>Copia de seguridad</h3>
        <p>Tu colección se guarda en este móvil. Descarga una copia de vez en cuando (por ejemplo, envíatela por Telegram) para no perderla si cambias de móvil.</p>
        <div class="btns">
          <button class="primary" onClick={() => exportCollection(coll)}>Descargar copia</button>
          <label class="secondary">
            Restaurar copia
            <input type="file" accept="application/json,.json" onChange={onImport} hidden />
          </label>
        </div>
        {msg && <p class="msg">{msg}</p>}
      </section>

      <section class="card">
        <h3>Catálogo</h3>
        <p>
          {catalog.juegos.length.toLocaleString("es-ES")} fichas · catálogo del {catalog.generado}.
          <br />Cuando hay conexión, la app descarga sola la versión nueva del catálogo.
        </p>
        <button class="secondary" onClick={() => { if (confirm("Se olvidará la clave del catálogo en este móvil y tendrás que ponerla otra vez.")) { forgetKey(); location.reload(); } }}>Olvidar la clave</button>
      </section>
    </div>
  );
}
