# Catálogo Game Boy

Catálogo completo de **Game Boy, Game Boy Color y Game Boy Advance** (oficiales, bootlegs y homebrew) con tu colección.
Pensado para el móvil y para usarlo **sin conexión**, por ejemplo en un mercadillo.

Cómo está hecho por dentro (web, bot, imágenes, seguridad y despliegue): [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).

## Cómo se usa

- Abre la web en el móvil e instálala: en Android, menú ⋮ → «Instalar aplicación»; en iPhone, Compartir → «Añadir a pantalla de inicio».
- Después funciona sin internet: el catálogo entero queda guardado en el móvil.
- **Buscar:** por nombre en español, inglés, japonés o romaji, o por el código de la etiqueta del cartucho (por ejemplo `AW2` → Wario Land II).
- **Filtros:** Tengo / Me falta / Busco, consola, cartucho gris, negro o transparente, región, oficiales, bootlegs o homebrew.
- **✓ Lo tengo:** un toque y queda guardado. En la ficha apuntas la versión (JP, US, EU, ES…), el estado (solo cartucho, con caja, completo) y el precio. Puedes tener varias copias del mismo juego.
- **★ Lo busco:** tu lista de compra.
- **Copia de seguridad:** en Ajustes → «Descargar copia». Guárdala (por ejemplo, envíatela por Telegram). Con «Restaurar copia» la recuperas en otro móvil.

La colección se guarda en el propio móvil y, si la enlazas con el bot de Telegram, también en tu bot (se juntan solas cuando hay conexión).

## El catálogo va cifrado

Los datos no están en el repositorio. La web solo lleva `public/catalog.enc`, el catálogo cifrado (AES-256) con una clave que eliges tú. La primera vez que abres la app en un móvil te pide la clave y queda guardada en ese móvil. Sin la clave, el archivo no sirve para nada.

Para crear o actualizar el catálogo (los CSV se leen de la carpeta del catálogo, dos niveles por encima del repositorio):

```
npm install
npm run catalogo   # pide la clave dos veces
git add public/catalog.enc
git commit -m "Actualizar catálogo"
git push
```

Esto genera también `cloudflare-worker/catalogo.sql`, los datos para el bot (no se sube a GitHub). Si cambias la clave, cada móvil te la volverá a pedir.

## Bot de Telegram

Está en `cloudflare-worker/` (Cloudflare Workers + base de datos D1, gratis y no se borra por no usarla).

- Escríbele un nombre o un código y te enseña la ficha con foto (portada + cartucho), botones de región, 📖 Sinopsis, ✅ Lo tengo, ⭐ Lo busco y versión (JP, US, EU…). Si hay muchos resultados, primero eliges categoría y luego pasas páginas con flechas.
- `/tengo`, `/busco`, `/stats`, `/copia` (te manda una copia de seguridad) y `/enlazar`.
- `/enlazar` te manda un enlace: ábrelo en el móvil donde tienes la app y quedan conectados.

Puesta en marcha (una vez), desde `cloudflare-worker/`:

```
npm install
npx wrangler login
npx wrangler d1 create gb-catalogo        # copia el database_id en wrangler.toml
npm run esquema                           # crea las tablas
npm run catalogo                          # sube el catálogo (antes: npm run catalogo en la raíz)
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET     # una cadena larga al azar
npx wrangler secret put AUTHORIZED_USERS   # tu id de Telegram
npm run deploy
```

Y dile a Telegram dónde está el bot (en el navegador, cambiando TOKEN, la dirección del Worker y el secreto):

```
https://api.telegram.org/botTOKEN/setWebhook?url=https://gb-collection-bot.TU-CUENTA.workers.dev/telegram&secret_token=SECRETO
```

Si escribes al bot desde una cuenta que no está en `AUTHORIZED_USERS`, te contesta con tu id para que lo añadas.

## Desarrollo

```
npm install
npm run dev      # abre la web en local
npm run build    # versión final en dist/
```

- `scripts/build-catalog.mjs`: convierte los CSV en `public/catalog.enc` (cifrado) y en el SQL del bot.
- `src/crypto.js`: descifra el catálogo con tu clave.
- `src/store.js`: la colección (en el móvil, `localStorage`), con la hora de cada cambio para juntarla con la del bot.
- `src/sync.js`: sincronización con el bot.
- `public/sw.js`: guarda la app y el catálogo para usarlos sin conexión.
