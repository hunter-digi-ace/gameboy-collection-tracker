# Imágenes del catálogo para la web y el bot

## 1. Generar (en tu PC)
    python -I generar_subida.py                 # todo; solo hace lo que falte
    python -I generar_subida.py GB-0883         # una ficha, para probar
    python -I generar_subida.py --fondo 2b2b2b  # ficha del bot en JPG con fondo de color en vez de WebP transparente
Salida en `subida/`: `plantillas/`, `juegos/<ficha>/` (portada, portada_160, etiqueta, ficha) e `indice.json`
(por ficha: región principal y, por región, qué ficheros le tocan).

## 2. Subir a Cloudflare R2 (solo la primera vez: preparar)
1. En el panel de Cloudflare → R2, actívalo si no lo está (el plan gratis da 10 GB; puede pedir una tarjeta aunque no cobre).
2. Crea el bucket: `npx wrangler r2 bucket create gb-catalogo-img`
3. Para que la web y Telegram puedan leer las imágenes, dale acceso público al bucket
   (R2 → gb-catalogo-img → Settings → Public access: el subdominio r2.dev o un dominio tuyo).

## 3. Subir
    python -I subir_r2.py --prueba   # qué subiría
    python -I subir_r2.py            # sube solo lo nuevo o cambiado
Va de uno en uno con wrangler: la primera subida (unos 18.000 ficheros) tarda bastante; las siguientes, solo lo nuevo.
