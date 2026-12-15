-- Base de datos D1 del bot. Se crea una vez:
--   npx wrangler d1 execute gb-catalogo --remote --file=schema.sql
-- El catálogo se carga (y se recarga cuando cambie) con:
--   npx wrangler d1 execute gb-catalogo --remote --file=catalogo.sql

-- Catálogo (copia del de la app, solo para que el bot pueda buscar). No es público.
CREATE TABLE IF NOT EXISTS juegos (
  id    TEXT PRIMARY KEY,   -- GB-0001, GBA-0013…
  k     TEXT,               -- o = oficial, h = homebrew, b = bootleg
  p     TEXT,               -- GB / GBC / GBA
  c     TEXT,               -- gris / negro / transparente
  t     TEXT,               -- título
  y     TEXT,               -- año
  rg    TEXT,               -- regiones
  busq  TEXT,               -- texto normalizado para buscar
  codes TEXT,               -- códigos de cartucho normalizados
  datos TEXT                -- la ficha completa en JSON
);

-- Tu colección (la misma que en la app; se juntan al sincronizar)
CREATE TABLE IF NOT EXISTS usuarios (
  tg_id       INTEGER PRIMARY KEY,  -- tu id de Telegram
  token       TEXT UNIQUE,          -- código de enlace con la app (/enlazar)
  coleccion   TEXT NOT NULL DEFAULT '{"v":2,"juegos":{},"busco":{}}',
  actualizado INTEGER
);

-- Fotos ya subidas a Telegram: se guarda su file_id para no volver a mandarlas desde R2
CREATE TABLE IF NOT EXISTS fotos (
  clave   TEXT PRIMARY KEY,   -- ruta en R2 (juegos/GB-0883/ficha_xxxx.jpg)
  file_id TEXT NOT NULL
);
