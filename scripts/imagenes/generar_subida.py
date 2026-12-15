# Genera las imágenes para subir (web + bot), una carpeta por ficha del catálogo.
#
#   python -I generar_subida.py              → todo el catálogo
#   python -I generar_subida.py GB-0883 ...  → solo esas fichas (para probar)
#   python -I generar_subida.py --fondo 2b2b2b → ficha del bot en JPG con ese fondo (Telegram pasa las fotos a JPG
#                                                y pierde la transparencia); sin --fondo: WebP transparente
#
# Lee (no modifica nada de esto):
#   catalogo_imagenes/indice.csv + portada/ + etiqueta/   (imágenes únicas de Skraper)
#   ../../revision/screenscraper/<S>_catalogo_vs_screenscraper.csv   (ficha del catálogo ↔ id de ScreenScraper)
#   plantillas_cartucho/plantillas.csv + base_*.png + color_cartucho.csv
#   manual/   imágenes añadidas a mano (mandan sobre las de ScreenScraper), con nombre
#             <ficha>_<portada|etiqueta>_<REGIÓN>[_<plantilla>].<png|jpg|webp>
#             p. ej. GB-0883_portada_ES.jpg · GB-0883_etiqueta_ES.png · GBA-0012_etiqueta_JP_gba_dorado.png
#             (REGIÓN: ES, EU, UK, FR, IT, DE, JP, US, AU, KR…; plantilla: el tipo de plantillas.csv, si no la de siempre)
# Escribe en subida/:
#   plantillas/<sistema>_<tipo>.webp          plantilla del cartucho (sin pérdida, con transparencia)
#   juegos/<ficha>/portada_<h>.webp           portada, lado mayor 1000 px, calidad 82
#   juegos/<ficha>/portada_<h>_160.webp       miniatura de la portada, 160 px, calidad 70
#   juegos/<ficha>/etiqueta_<h>.webp          etiqueta a tamaño nativo, calidad 82
#   juegos/<ficha>/ficha_<h>.webp             portada + cartucho montado, fondo transparente (lo que manda el bot)
#   indice.json   por ficha: región principal y, por región, qué ficheros le tocan
#   (<h> = 8 primeras letras del md5 de la imagen; si dos regiones comparten imagen, comparten fichero)
# Si un fichero ya existe no se vuelve a hacer, así que se puede relanzar.
import os, sys, json, re, hashlib
import pandas as pd
from PIL import Image
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
CAT = os.path.join(HERE, 'catalogo_imagenes'); PL = os.path.join(HERE, 'plantillas_cartucho')
CRUCE = os.path.join(HERE, '..', '..', 'revision', 'screenscraper')
OUT = os.path.join(HERE, 'subida')
MANUAL = os.path.join(HERE, 'manual')
RECTS_WEB = os.path.join(HERE, '..', '..', 'git', 'gameboy-collection-tracker', 'src', 'plantillas.json')  # rectángulos para la web
# región de la ROM (No-Intro) → código corto; el orden de PRIORIDAD elige la portada principal
REG = {'Spain': 'ES', 'Europe': 'EU', 'Germany': 'DE', 'France': 'FR', 'Italy': 'IT', 'United Kingdom': 'UK', 'Netherlands': 'NL',
       'Sweden': 'SE', 'Scandinavia': 'SE', 'Japan': 'JP', 'World': 'WOR', 'USA': 'US', 'Australia': 'AU', 'Korea': 'KR',
       'China': 'CN', 'Taiwan': 'TW', 'Hong Kong': 'HK', 'Russia': 'RU', 'Brazil': 'BR', 'Asia': 'AS', 'Canada': 'US'}
PRIORIDAD = ['ES', 'EU', 'UK', 'FR', 'IT', 'DE', 'NL', 'SE', 'JP', 'WOR', 'AU', 'US', 'KR', 'CN', 'TW', 'HK', 'AS', 'RU', 'BR', '??']
FONDO = None  # color de fondo de la ficha (hex) o None = transparente
CART_W = 560  # ancho máximo del cartucho en la ficha (px)
DEFECTO = {'GB': 'gb_gris', 'GBA': 'gba_gris'}  # si ScreenScraper no tiene cartucho 2D de esa ROM


def regiones(r):
    cs = [REG.get(x.strip(), '??') for x in str(r).split(',')]
    return list(dict.fromkeys(cs)) or ['??']


def webp(im, path, side=None, q=82, lossless=False):
    if os.path.exists(path): return
    im = im.copy()
    if side and max(im.size) > side: im.thumbnail((side, side), Image.LANCZOS)
    tmp = path + '.tmp'; im.save(tmp, 'WEBP', quality=q, lossless=lossless, method=6 if lossless else 4); os.replace(tmp, path)


def abrir(p):
    im = Image.open(p); return im.convert('RGBA') if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB')


def montar(plantilla, rect, etiqueta):
    x0, y0, x1, y1 = rect; pl = Image.open(plantilla).convert('RGBA')
    lab = abrir(etiqueta).convert('RGBA'); bg = Image.new('RGBA', lab.size, 'white'); bg.alpha_composite(lab)
    out = Image.new('RGBA', pl.size, (0, 0, 0, 0)); out.paste(bg.resize((x1 - x0, y1 - y0), Image.LANCZOS), (x0, y0)); out.alpha_composite(pl)
    return out


def ficha_img(portada, cartucho, H=700, gap=30):
    """Portada a la izquierda y cartucho a la derecha, fondo transparente. Si falta una, sale la otra sola."""
    if portada is not None:
        portada = portada.convert('RGBA'); portada = portada.resize((round(portada.width * H / portada.height), H), Image.LANCZOS)
    if cartucho is None: return portada
    s = min(H * 0.9 / cartucho.height, CART_W / cartucho.width)   # mismo tamaño de cartucho en todas las fichas
    c = cartucho.resize((round(cartucho.width * s), round(cartucho.height * s)), Image.LANCZOS)
    if portada is None: return c
    im = Image.new('RGBA', (portada.width + gap + c.width, H), (0, 0, 0, 0))
    im.alpha_composite(portada, (0, 0)); im.alpha_composite(c, (portada.width + gap, (H - c.height) // 2)); return im


def trabajo(t):
    """Una ficha del catálogo: escribe sus ficheros y devuelve su entrada del índice."""
    global FONDO
    fid, filas, plant, FONDO = t
    d = os.path.join(OUT, 'juegos', fid); os.makedirs(d, exist_ok=True); regs = {}
    for r in filas:  # una por ROM con portada y/o etiqueta
        e = {}
        if r.get('portada'):
            h = r['portada'][:8]; src = os.path.join(CAT, 'portada', r['portada'] + '.webp')
            if not (os.path.exists(f'{d}/portada_{h}.webp') and os.path.exists(f'{d}/portada_{h}_160.webp')):
                im = abrir(src); webp(im, f'{d}/portada_{h}.webp', 1000, 82); webp(im, f'{d}/portada_{h}_160.webp', 160, 70)
            e['portada'] = f'portada_{h}.webp'; e['portada_160'] = f'portada_{h}_160.webp'
        if r.get('etiqueta'):
            h = r['etiqueta'][:8]; src = os.path.join(CAT, 'etiqueta', r['etiqueta'] + '.webp')
            webp(abrir(src), f'{d}/etiqueta_{h}.webp', None, 82); e['etiqueta'] = f'etiqueta_{h}.webp'; e['plantilla'] = r['plantilla']
        # ficha = portada + cartucho; su nombre depende de las dos imágenes y de la plantilla
        key = hashlib.md5(f"{r.get('portada')}|{r.get('etiqueta')}|{r['plantilla']}".encode()).hexdigest()[:8]
        ext = 'webp' if FONDO is None else 'jpg'; fp = f'{d}/ficha_{key}.{ext}'
        if not os.path.exists(fp):
            por = abrir(os.path.join(CAT, 'portada', r['portada'] + '.webp')) if r.get('portada') else None
            cart = None
            if r.get('etiqueta'):
                p = plant[r['plantilla']]; cart = montar(p['png'], p['rect'], os.path.join(CAT, 'etiqueta', r['etiqueta'] + '.webp'))
            img = ficha_img(por, cart)
            if img is not None:
                if FONDO is None: webp(img, fp, None, 85)
                else:
                    bg = Image.new('RGBA', img.size, '#' + FONDO); bg.alpha_composite(img); bg.convert('RGB').save(fp + '.tmp', 'JPEG', quality=85); os.replace(fp + '.tmp', fp)
        e['ficha'] = f'ficha_{key}.{ext}'
        for rg in r['regiones']:
            if rg not in regs: regs[rg] = e  # la primera ROM de cada región (las ROM ya vienen ordenadas: sin revisión antes)
    orden = sorted(regs, key=lambda x: PRIORIDAD.index(x) if x in PRIORIDAD else 99)
    return fid, {'principal': orden[0], 'regiones': {k: regs[k] for k in orden}}


def leer_manual(sistema_de):
    """Imágenes de manual/: {ficha: [fila, …]} con la imagen copiada a catalogo_imagenes/<tipo>/<md5>.webp."""
    out = {}
    if not os.path.isdir(MANUAL): return out
    for f in sorted(os.listdir(MANUAL)):
        m = re.match(r'^([A-Z]+-\d+)_(portada|etiqueta)_([A-Z?]{2,3})(?:_([\w-]+))?\.(png|jpe?g|webp)$', f, re.I)
        if not m: print(f'  manual: no entiendo el nombre "{f}" (ver cabecera del script)'); continue
        fid, tipo, rg, pl = m.group(1).upper(), m.group(2).lower(), m.group(3).upper(), m.group(4)
        src = os.path.join(MANUAL, f); h = hashlib.md5(open(src, 'rb').read()).hexdigest()
        dst = os.path.join(CAT, tipo, h + '.webp')
        if not os.path.exists(dst):
            with Image.open(src) as im:
                im = im.convert('RGBA') if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB'); im.save(dst, 'WEBP', quality=90, method=4)
        out.setdefault(fid, []).append({'tipo': tipo, 'md5': h, 'region': rg, 'plantilla': pl, 'sistema': sistema_de.get(fid, 'GB')})
    return out


def main(solo):
    os.makedirs(os.path.join(OUT, 'plantillas'), exist_ok=True)
    P = pd.read_csv(os.path.join(PL, 'plantillas.csv'), encoding='utf-8-sig'); P = P[P.estado == 'generada']
    plant = {}
    for r in P.itertuples():
        name = f'{r.sistema}_{r.tipo}'
        webp(Image.open(os.path.join(PL, r.fichero)).convert('RGBA'), os.path.join(OUT, 'plantillas', name + '.webp'), None, 100, True)
        plant[name] = {'png': os.path.join(PL, r.fichero), 'rect': (int(r.x0), int(r.y0), int(r.x1), int(r.y1)), 'webp': f'plantillas/{name}.webp'}
    color = pd.read_csv(os.path.join(PL, 'color_cartucho.csv'), encoding='utf-8-sig', dtype=str)
    color = {(r.sistema, r.rom): r.tipo_carcasa for r in color.itertuples()}
    I = pd.read_csv(os.path.join(CAT, 'indice.csv'), dtype=str)
    X = pd.concat([pd.read_csv(os.path.join(CRUCE, f'{s}_catalogo_vs_screenscraper.csv'), dtype=str) for s in ['GB', 'GBC', 'GBA']])
    sistema_de = dict(zip(X.cat_id, X.sistema)); tipo_de = {r.cat_id: ('gbc_negro' if '02a_' in r.cat_file else 'gbc_transparente') for r in X.itertuples()}
    manual = leer_manual(sistema_de)
    X = X[X.ss_ids.notna()]
    falta = [f for f in manual if f not in set(X.cat_id)]  # fichas solo con imágenes a mano
    if falta: X = pd.concat([X, pd.DataFrame({'cat_id': falta, 'ss_ids': '', 'cat_file': ''})])
    if solo: X = X[X.cat_id.isin(solo)]
    por_ss = {k: v for k, v in I.groupby('id_ss')}
    tareas = []
    for x in X.itertuples():
        # una ficha puede tener varios ids de ScreenScraper ("84411 | 571575"): se juntan todos
        partes = [por_ss[i] for i in (t.strip() for t in str(x.ss_ids).split('|')) if i in por_ss]
        if not partes and x.cat_id not in manual: continue
        sub = pd.concat(partes) if partes else I.iloc[:0]
        filas = []
        for (s, rom), g in sorted(sub.groupby(['sistema', 'rom']), key=lambda kv: ('(Rev' in kv[0][1] or '(Beta' in kv[0][1] or '(Proto' in kv[0][1], kv[0][1])):
            m = dict(zip(g.tipo, g.md5))
            tipo = color.get((s, rom)) or DEFECTO.get(s) or ('gbc_negro' if '02a_' in x.cat_file else 'gbc_transparente')
            pk = f'{s}_{tipo}' if f'{s}_{tipo}' in plant else f"{s}_{DEFECTO.get(s, 'gbc_transparente')}"
            filas.append({'portada': m.get('portada'), 'etiqueta': m.get('etiqueta'), 'plantilla': pk, 'regiones': regiones(g.region.iloc[0])})
        # imágenes a mano: por región, cambian solo lo que traen y conservan lo demás de ScreenScraper
        for m in manual.get(x.cat_id, []):
            base = next((dict(f) for f in filas if m['region'] in f['regiones']), None)
            s = m['sistema']
            if base is None: base = {'portada': None, 'etiqueta': None, 'plantilla': f"{s}_{DEFECTO.get(s) or tipo_de.get(x.cat_id, 'gbc_transparente')}"}
            base[m['tipo']] = m['md5']; base['regiones'] = [m['region']]
            if m['plantilla']:
                pk = f"{s}_{m['plantilla']}"
                if pk in plant: base['plantilla'] = pk
                else: print(f"  manual: {x.cat_id}: no hay plantilla {pk} en plantillas.csv; uso {base['plantilla']}")
            filas = [f for f in filas if f['regiones'] != [m['region']] or f is base]
            filas.insert(0, base)
        if filas: tareas.append((x.cat_id, filas, plant, FONDO))
    print(f'{len(tareas)} fichas con imágenes', flush=True)
    idx_path = os.path.join(OUT, 'indice.json')
    indice = json.load(open(idx_path, encoding='utf-8')).get('juegos', {}) if os.path.exists(idx_path) else {}
    with ProcessPoolExecutor(max_workers=max(1, (os.cpu_count() or 2) - 1)) as ex:
        for n, (fid, e) in enumerate(ex.map(trabajo, tareas, chunksize=4), 1):
            indice[fid] = e
            if n % 250 == 0: print(f'  {n}/{len(tareas)}', flush=True)
    json.dump({'plantillas': {k: v['webp'] for k, v in plant.items()}, 'juegos': dict(sorted(indice.items()))},
              open(idx_path + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    os.replace(idx_path + '.tmp', idx_path)
    if os.path.isdir(os.path.dirname(RECTS_WEB)):  # rectángulo de la etiqueta de cada plantilla, para montar el cartucho en la web
        rects = {}
        for k, v in plant.items():
            with Image.open(v['png']) as im: rects[k] = [*v['rect'], *im.size]
        with open(RECTS_WEB, 'w', encoding='utf-8') as fh: json.dump(rects, fh, separators=(',', ':'))
    import paquete_miniaturas; paquete_miniaturas.main()  # paquetes de miniaturas para la web
    tot = sum(os.path.getsize(os.path.join(a, f)) for a, _, fs in os.walk(OUT) for f in fs)
    print(f'hecho: {len(tareas)} fichas · {tot / 1024 / 1024:.0f} MB en {OUT}')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8'); args = sys.argv[1:]
    if '--fondo' in args:
        i = args.index('--fondo'); FONDO = args[i + 1].lstrip('#'); del args[i:i + 2]
    main(args)
