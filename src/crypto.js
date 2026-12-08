// Descifra el catálogo (public/catalog.enc) con la clave que pones una vez en la app.
// La clave derivada se guarda solo en este móvil.
const KDF = { salt: "gb-catalogo-v1", iterations: 310000 }; // igual que scripts/build-catalog.mjs
const KEY = "gb-clave-v1";

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function deriveKey(password) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(KDF.salt), iterations: KDF.iterations },
    base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]
  );
}

export async function saveKey(key) {
  localStorage.setItem(KEY, b64(new Uint8Array(await crypto.subtle.exportKey("raw", key))));
}
export async function loadKey() {
  const s = localStorage.getItem(KEY);
  if (!s) return null;
  return crypto.subtle.importKey("raw", unb64(s), "AES-GCM", false, ["decrypt"]);
}
export function forgetKey() { localStorage.removeItem(KEY); }

export async function decryptCatalog(buf, key) {
  const u8 = new Uint8Array(buf);
  if (new TextDecoder().decode(u8.slice(0, 4)) !== "GBC1") throw new Error("formato");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.slice(4, 16) }, key, u8.slice(16));
  const stream = new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}
