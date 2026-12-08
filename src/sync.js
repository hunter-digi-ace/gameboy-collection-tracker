// Sincronización con el bot de Telegram (Cloudflare Worker).
// El enlace se hace desde Telegram con /enlazar: el bot manda un enlace a la app
// con la dirección del bot y un código personal. La app lo guarda en este móvil.
import { merge, save } from "./store.js";

const KEY = "gb-sync-v1";

export function getLink() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}
export function unlink() { localStorage.removeItem(KEY); }

// Lee el enlace "#enlazar=..." que manda el bot y lo guarda
export function captureLinkFromUrl() {
  const m = location.hash.match(/^#enlazar=([A-Za-z0-9_\-]+)/);
  if (!m) return false;
  try {
    const s = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    const { u, k } = JSON.parse(s);
    if (!/^https:\/\//.test(u) || !k) throw new Error();
    localStorage.setItem(KEY, JSON.stringify({ url: u.replace(/\/$/, ""), token: k, ultima: null }));
  } catch {
    alert("El enlace del bot no es válido. Pide otro con /enlazar.");
  }
  history.replaceState(null, "", location.pathname + location.search);
  return true;
}

let running = null;

// Manda tu colección al bot y recibe la versión juntada. Devuelve la colección nueva.
export async function syncNow(coll) {
  const link = getLink();
  if (!link || !navigator.onLine) return null;
  if (running) return running;
  running = (async () => {
    try {
      const res = await fetch(link.url + "/api/coleccion", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + link.token },
        body: JSON.stringify(coll),
      });
      if (res.status === 401) throw new Error("El código de enlace ya no vale. Pide otro con /enlazar en el bot.");
      if (!res.ok) throw new Error("El bot respondió con un error (" + res.status + ").");
      const merged = merge(coll, await res.json());
      localStorage.setItem(KEY, JSON.stringify({ ...link, ultima: new Date().toISOString(), error: null }));
      return save(merged, true); // sin avisar: no es un cambio tuyo
    } catch (e) {
      localStorage.setItem(KEY, JSON.stringify({ ...link, error: e.message || "Sin conexión" }));
      return null;
    } finally {
      running = null;
    }
  })();
  return running;
}
