import { render } from "preact";
import { App } from "./App.jsx";
import "./styles/main.css";

// Guarda el aviso de "instalar app" de Android para mostrarlo en Ajustes
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); window.__installPrompt = e; });

// Service worker: guarda la app y el catálogo para usarlos sin conexión
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  addEventListener("load", () => navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js"));
}

render(<App />, document.getElementById("app"));
