# Junta todas las miniaturas de portada (portada_*_160.webp) en unos pocos "paquetes"
# para que la web las descargue de una vez (Ajustes → Descargar todas las miniaturas).
#
#   python -I paquete_miniaturas.py        → crea subida/miniaturas/*.bin y los anota en subida/indice.json
#
# Formato de cada paquete: "GBP1" + longitud de la cabecera (4 bytes, little endian)
# + cabecera JSON [[ruta, inicio, tamaño], ...] + los ficheros seguidos.
# El nombre lleva un hash del contenido: si no cambian las miniaturas, no cambia nada.
# Después, subir_r2.py sube solo lo nuevo.
import os, sys, json, hashlib, struct

HERE = os.path.dirname(os.path.abspath(__file__))
SUB = os.path.join(HERE, 'subida')
TROZO = 8 * 2**20  # unos 8 MB por paquete: si se corta la conexión, se retoma por paquetes

def main():
    sys.stdout.reconfigure(encoding='utf-8')
    idx_path = os.path.join(SUB, 'indice.json')
    idx = json.load(open(idx_path, encoding='utf-8'))
    rutas = sorted({f'juegos/{id}/{r["portada_160"]}' for id, e in idx['juegos'].items()
                    for r in e['regiones'].values() if r.get('portada_160')})
    grupos, actual, tam = [], [], 0
    for p in rutas:
        n = os.path.getsize(os.path.join(SUB, p))
        if actual and tam + n > TROZO: grupos.append(actual); actual, tam = [], 0
        actual.append(p); tam += n
    if actual: grupos.append(actual)
    os.makedirs(os.path.join(SUB, 'miniaturas'), exist_ok=True)
    paquetes, nuevos = [], set()
    for g in grupos:
        datos, cab, o = [], [], 0
        for p in g:
            b = open(os.path.join(SUB, p), 'rb').read(); datos.append(b); cab.append([p, o, len(b)]); o += len(b)
        h = json.dumps(cab, separators=(',', ':')).encode()
        blob = b'GBP1' + struct.pack('<I', len(h)) + h + b''.join(datos)
        nombre = f'miniaturas/paquete_{hashlib.md5(blob).hexdigest()[:10]}.bin'
        ruta = os.path.join(SUB, nombre)
        if not os.path.exists(ruta): open(ruta, 'wb').write(blob)
        nuevos.add(os.path.basename(ruta))
        paquetes.append({'f': nombre, 'n': len(g), 'bytes': len(blob)})
    for f in os.listdir(os.path.join(SUB, 'miniaturas')):  # paquetes viejos (ya no están en el índice)
        if f not in nuevos: os.remove(os.path.join(SUB, 'miniaturas', f))
    idx['miniaturas'] = paquetes
    json.dump(idx, open(idx_path + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    os.replace(idx_path + '.tmp', idx_path)
    print(f'{len(rutas)} miniaturas en {len(paquetes)} paquetes · {sum(p["bytes"] for p in paquetes) / 2**20:.1f} MB')

if __name__ == '__main__':
    main()
