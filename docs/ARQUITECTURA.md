# Arquitectura y funcionamiento

Cómo está hecho el catálogo Game Boy: la web, el bot de Telegram, dónde se guarda cada cosa, cómo se protege y cómo se publica.
Los datos del catálogo y las imágenes **no** están en este repositorio (ver [Qué no va en git](#qué-no-va-en-git)).

## Piezas

```mermaid
flowchart LR
  subgraph PC["Tu PC (fuera de git)"]
    CSV["CSV del catálogo<br/>+ 07_sinopsis"]
    IMG["sources/fotos/subida/<br/>(imágenes generadas)"]
  end
  subgraph GH["GitHub Pages"]
    WEB["Web (PWA)<br/>catalog.enc cifrado"]
  end
  subgraph CF["Cloudflare (plan gratis)"]
    W["Worker gb-collection-bot"]
    D1[("D1 gb-catalogo<br/>juegos · usuarios · fotos")]
    R2[("R2 gb-catalogo-img<br/>privado")]
  end
  TG["Telegram"]

  CSV -- "npm run catalogo" --> WEB
  CSV -- "catalogo.sql" --> D1
  IMG -- "subir_r2.py" --> R2
  TG -- "webhook /telegram" --> W
  W --> D1
  W --> R2
  WEB -- "/api/coleccion · /img/… (con código de enlace)" --> W
```

| Pieza | Dónde | Qué hace |
|---|---|---|
| Web | GitHub Pages (`dist/` generado por la acción `.github/workflows/deploy.yml` en cada push a `main`) | Catálogo, búsqueda, filtros, ficha, tu colección. Funciona sin conexión. |
| Bot | Cloudflare Worker `gb-collection-bot` (`cloudflare-worker/src/index.js`) | Bot de Telegram, sincronización de la colección con la web y entrega de imágenes a la web. |
| D1 | Base de datos `gb-catalogo` | `juegos` (copia del catálogo para buscar desde el bot), `usuarios` (tu colección y tu código de enlace), `fotos` (file_id de Telegram de cada foto ya enviada). Esquema en `cloudflare-worker/schema.sql`. |
| R2 | Bucket `gb-catalogo-img`, **privado** | Portadas, etiquetas, plantillas de cartucho, fichas del bot, paquetes de miniaturas e `indice.json`. Solo lo lee el Worker. |

## La web

Preact + Vite. Código en `src/`:

| Fichero | Qué hace |
|---|---|
| `App.jsx` | Pantallas (Catálogo, Mi colección, Ajustes), carga del catálogo, sincronización, descarga automática de miniaturas. |
| `catalog.js` | Descifra y prepara el catálogo, búsqueda (nombre ES/EN/japonés/romaji o código de cartucho) y filtros. `displayName()` e `indicator()` (mismo criterio que el bot). |
| `crypto.js` | Clave del catálogo (PBKDF2) y descifrado (AES-GCM). |
| `store.js` | Tu colección en `localStorage` (copias con versión, estado, precio, nota; lista de "busco"). Cada cambio lleva la hora. |
| `sync.js` | Enlace con el bot (`#enlazar=…`) y sincronización. |
| `images.js` | Imágenes desde el bot: caché propia, índice, montaje del cartucho, paquetes de miniaturas. |
| `components/` | `GameList` (lista con miniatura), `GameDetail` (ficha), `Images` (portada + cartucho + regiones, tarjeta de Ajustes), `Filters`, `Stats`, `Settings`. |
| `plantillas.json` | Rectángulo de la etiqueta de cada plantilla de cartucho (sale de `plantillas.csv`, fuera de git). |
| `public/sw.js` | Service worker: guarda la app y el catálogo para usarla sin conexión. |

### Catálogo cifrado

- `npm run catalogo` (`scripts/build-catalog.mjs`) lee los CSV de la carpeta del catálogo (dos niveles por encima del repo) y `07_sinopsis_screenscraper.csv`, y genera:
  - `public/catalog.enc`: el catálogo en JSON, comprimido con gzip y cifrado con AES-256-GCM. La clave se deriva de tu contraseña con PBKDF2-SHA256 (310.000 iteraciones). Este fichero **sí** va en git.
  - `cloudflare-worker/catalogo.sql`: los mismos datos para la D1 del bot. **No** va en git.
- La contraseña la pide el script (o `CATALOGO_CLAVE` en el entorno) y la web la pide una vez en cada móvil. No se guarda en ningún sitio del repo.
- Sin la contraseña, `catalog.enc` no se puede leer. Si la cambias, cada móvil la vuelve a pedir.

### Ficha

Nombre principal copiable (europeo → americano → japonés en romaji), nombres por región, fechas con bandera, género › subgénero, jugadores, precio en Japón, desarrolla, edita, idiomas, saga, códigos de cartucho, indicador de bootleg/hack/homebrew en español, sinopsis completa y tus copias. Si la app está enlazada, portada grande, cartucho montado y botones de región.

Filtros por defecto: oficiales y bootlegs; los homebrew quedan ocultos (chip "Sin homebrew").

En PC (≥ 900 px): sin ficha abierta, barra lateral completa. Con ficha abierta, la barra se reduce a iconos (se despliega por encima al pasar el ratón) y el espacio queda lista 1/3 y ficha 2/3.

### Sin conexión

- `sw.js` guarda la página, los ficheros de la app y `catalog.enc` (caché `gb-catalogo-vN`; al cambiar de versión borra solo sus cachés viejas).
- Las imágenes van en otra caché, `gb-img-v1`, que el service worker **no** borra al actualizar la app.

## Enlace web ↔ bot y sincronización

1. En Telegram, `/enlazar`: el bot crea un código aleatorio (32 bytes), lo guarda en `usuarios.token` (sustituye al anterior) y manda un botón con `APP_URL#enlazar=<dirección del bot + código>`.
2. La web lee el `#enlazar=…`, lo guarda en `localStorage` (`gb-sync-v1`) y lo borra de la barra de direcciones.
3. Sincronización: `POST /api/coleccion` con `Authorization: Bearer <código>` y tu colección. El bot junta las dos (por cada juego gana el cambio más reciente, campo `t`), la guarda y devuelve la juntada. La web sincroniza al abrir, al volver a la app, al recuperar conexión y unos segundos después de cada cambio.

El código de enlace es la llave de tu colección y de las imágenes: no se comparte. Pedir otro con `/enlazar` invalida el anterior.

## Rutas del Worker

| Ruta | Quién la usa | Protección |
|---|---|---|
| `POST /telegram` | Telegram (webhook) | Cabecera `X-Telegram-Bot-Api-Secret-Token` = secreto `WEBHOOK_SECRET`. Además, solo responde a los ids de `AUTHORIZED_USERS` (a los demás les dice su id y nada más). |
| `POST /api/coleccion` | La web | Código de enlace válido y de un usuario autorizado. CORS solo para el origen de `APP_URL`. Máx. 2 MB. |
| `GET /img/<ruta>` | La web | Código de enlace válido (cabecera, nunca en la dirección). Solo rutas `indice.json`, `plantillas/…`, `miniaturas/…`, `juegos/<id>/…`; nunca lista el bucket. CORS solo para el origen de `APP_URL` (localhost solo si `PRUEBAS_LOCALHOST = "1"`, que **no** está puesto en producción). |
| `GET /` | — | Solo responde "Bot del catálogo Game Boy". |

Configuración (`cloudflare-worker/wrangler.toml`): binding `DB` (D1), binding `IMG` (R2), variable `APP_URL`.
Secretos (con `npx wrangler secret put NOMBRE`, nunca en el repo): `TELEGRAM_BOT_TOKEN`, `WEBHOOK_SECRET`, `AUTHORIZED_USERS`.

## El bot

- Escribe un nombre (español, inglés, japonés, romaji) o un código de cartucho (`AW2`).
  - 1 resultado: abre la ficha.
  - Hasta 10: lista de botones.
  - Más de 10 y de varias categorías (GB, GBC, GBA, Bootleg, Homebrew): primero elige categoría (con recuento) o "Ver todos"; dentro, páginas de 10 con ◀️ / ▶️ y "↩️ Categorías". La búsqueda se recupera del propio mensaje («…»), así que los botones no guardan estado.
- Ficha: foto (portada + cartucho sobre fondo oscuro) de la región principal con el texto debajo; botones de región (solo las que tienen imagen; la actual marcada con •) que cambian la foto en el mismo mensaje; botón "📖 Sinopsis" que manda la sinopsis completa en un mensaje aparte; "✅ Lo tengo", "⭐ Lo busco", "➕ Otra copia", "➖ Quitar una" y versión de la copia (JP, US, EU…). Si no hay imagen, la ficha va solo en texto.
- Fotos: la primera vez que se manda una foto, el bot la lee de R2 y la sube a Telegram (multipart); guarda el `file_id` que devuelve Telegram en la tabla `fotos` (clave = ruta en R2) y desde entonces manda ese `file_id` sin leer R2. Una imagen regenerada tiene otro nombre (hash), así que se vuelve a subir sola.
- Órdenes: `/tengo [gb|gbc|gba]`, `/busco`, `/stats`, `/copia` (copia de seguridad de tu colección), `/enlazar`, `/ayuda`.

## Imágenes

Se generan en el PC (ver la guía de fuentes y mantenimiento, fuera de git) y se suben al bucket con `scripts/imagenes/subir_r2.py`. Estructura en R2:

```
indice.json                       qué imágenes tiene cada ficha y en qué regiones
plantillas/<SIS>_<tipo>.webp      plantilla de cartucho (sin pérdida, con transparencia)
juegos/<id>/portada_<h>.webp      portada (≈1000 px)
juegos/<id>/portada_<h>_160.webp  miniatura de la portada
juegos/<id>/etiqueta_<h>.webp     etiqueta (pegatina) del cartucho
juegos/<id>/ficha_<h>.jpg         ficha del bot: portada + cartucho, fondo #2b2b2b
miniaturas/paquete_<h>.bin        todas las miniaturas en paquetes de ~8 MB
```

`<h>` es un hash del contenido: un fichero nunca cambia, solo aparecen nuevos. Por eso el Worker los sirve con caché larga (`immutable`) salvo `indice.json`.

`indice.json`:

```json
{
  "plantillas": { "GB_gb_gris": "plantillas/GB_gb_gris.webp", "…": "…" },
  "juegos": {
    "GB-0883": { "principal": "EU",
      "regiones": { "EU": { "portada": "…", "portada_160": "…", "etiqueta": "…", "plantilla": "GB_gb_gris", "ficha": "…" },
                    "JP": { "…": "…" } } }
  },
  "miniaturas": [ { "f": "miniaturas/paquete_….bin", "n": 1000, "bytes": 7000000 } ]
}
```

En la web:
- Lista: miniatura de la región principal.
- Ficha: portada grande y el cartucho montado en el navegador (canvas): la etiqueta se estira al rectángulo de `plantillas.json` sobre fondo blanco y la plantilla se pinta encima (tiene la ventana transparente). Botones de región.
- Paquetes de miniaturas: al abrir la app con conexión (y sin ahorro de datos), si faltan miniaturas, baja los paquetes en segundo plano, los separa y guarda cada miniatura en `gb-img-v1`. Mientras tanto la lista espera a los paquetes en vez de pedir miniaturas sueltas. Formato de un paquete: `"GBP1"` + longitud de la cabecera (uint32 LE) + cabecera JSON `[[ruta, inicio, tamaño], …]` + los ficheros seguidos.
- Sin enlace con el bot, la web funciona igual pero sin imágenes.

## Despliegue

- **Web**: push a `main` → la acción de GitHub construye (`npm ci && npm run build`) y publica en Pages.
- **Bot**: desde `cloudflare-worker/`, `npx wrangler deploy`. Cambios del esquema: `npm run esquema` (la tabla `fotos` también la crea el bot si no existe).
- **Catálogo**: `npm run catalogo` en la raíz del repo (genera `catalog.enc` y `catalogo.sql`), luego `npm run catalogo` en `cloudflare-worker/` para cargarlo en D1, y commit + push de `catalog.enc`.
- **Imágenes**: `python -I generar_subida.py --fondo 2b2b2b` y `python -I subir_r2.py` (sube solo lo nuevo, el índice al final).
- **Puesta en marcha desde cero**: ver el README (crear D1, secretos, `setWebhook`).

## Seguridad y costes

- El bucket R2 es privado: sin URL pública `r2.dev` ni dominio propio. Solo el Worker lo lee, y solo después de validar el código de enlace; una petición sin código o con uno falso recibe 401 sin tocar R2.
- El catálogo va cifrado en GitHub; el del bot está en D1, al que solo llega el Worker.
- Plan gratis de Workers: al pasar de 100.000 peticiones al día deja de responder, sin cobrar. R2 gratis: 10 GB, 10 millones de lecturas y 1 millón de escrituras al mes; las imágenes ocupan ~1,4 GB y cada imagen se lee una vez por dispositivo (web) o una vez en total (bot). Hay un aviso de facturación en Cloudflare a partir de 0,01 $.
- CORS no es la protección (solo afecta a navegadores): la protección es el código de enlace y la lista `AUTHORIZED_USERS`.

## Qué no va en git

- CSV del catálogo, `07_sinopsis_screenscraper.csv`, `catalogo.sql`, `public/catalog.json` (en claro).
- Imágenes de juegos (portadas, etiquetas, plantillas, fichas, paquetes): solo en el PC y en R2. En git solo están los iconos de la app.
- `.env`, `.dev.vars`, `.wrangler/`, secretos del Worker y la contraseña del catálogo.

`.gitignore` ya lo excluye. Los scripts de imágenes (`scripts/imagenes/`) son copias de los del PC: funcionan desde la carpeta `sources/fotos` del catálogo.

## Restos antiguos

`BUILD.md` y `supabase/` son de la versión anterior (Supabase), que ya no se usa.
