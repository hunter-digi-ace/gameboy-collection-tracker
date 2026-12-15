# Sube a Cloudflare R2 lo que hay en subida/ que sea nuevo o haya cambiado desde la última subida.
#
#   python -I subir_r2.py                 → sube al bucket gb-catalogo-img
#   python -I subir_r2.py --bucket OTRO   → a otro bucket
#   python -I subir_r2.py --prueba        → solo dice qué subiría
#   python -I subir_r2.py --suave         → 3 a la vez y con prioridad baja (deja CPU libre para otras cosas)
#
# Usa wrangler (r2 object put, varios a la vez), con la sesión de Cloudflare que ya tienes iniciada.
# Recuerda en subida/.subido.json qué ha subido (ruta → md5), así la siguiente vez solo sube lo nuevo.
# Rutas en el bucket: las mismas que en subida/ (plantillas/…, juegos/<ficha>/…, indice.json).
import os, sys, json, hashlib, subprocess, threading
sys.stdout.reconfigure(encoding='utf-8')
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'subida'); EST = os.path.join(OUT, '.subido.json')
TIPOS = {'.webp': 'image/webp', '.jpg': 'image/jpeg', '.json': 'application/json', '.bin': 'application/octet-stream'}
args = sys.argv[1:]; bucket = args[args.index('--bucket') + 1] if '--bucket' in args else 'gb-catalogo-img'; prueba = '--prueba' in args
suave = '--suave' in args
if suave and os.name == 'nt':  # prioridad baja; los procesos de wrangler la heredan
    import ctypes; ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)
hecho = json.load(open(EST, encoding='utf-8')) if os.path.exists(EST) else {}
pend = []
for a, _, fs in os.walk(OUT):
    for f in fs:
        if f.startswith('.') or f.endswith('.tmp'): continue
        p = os.path.join(a, f); rel = os.path.relpath(p, OUT).replace('\\', '/')
        h = hashlib.md5(open(p, 'rb').read()).hexdigest()
        if hecho.get(rel) != h: pend.append((rel, p, h))
pend.sort(key=lambda x: x[0] == 'indice.json')  # el índice el último, cuando ya están sus imágenes
print(f'{len(pend)} ficheros nuevos o cambiados ({sum(os.path.getsize(p) for _, p, _ in pend) / 2**20:.0f} MB) → {bucket}')
if prueba: sys.exit()
# wrangler del proyecto del bot (más rápido que npx); si no está, npx
WR = os.path.join(HERE, '..', '..', 'git', 'gameboy-collection-tracker', 'cloudflare-worker', 'node_modules', 'wrangler', 'bin', 'wrangler.js')
CMD = ['node', WR] if os.path.exists(WR) else ['npx', 'wrangler']
lock = threading.Lock(); errores = []; n = 0
def subir(x):
    global n
    rel, p, h = x
    for intento in range(3):
        r = subprocess.run(CMD + ['r2', 'object', 'put', f'{bucket}/{rel}', '--file', p, '--remote',
                            '--content-type', TIPOS.get(os.path.splitext(p)[1], 'application/octet-stream')],
                           capture_output=True, text=True, encoding='utf-8', errors='replace', shell=(CMD[0] == 'npx' and os.name == 'nt'))
        if r.returncode == 0: break
    with lock:
        n += 1
        if r.returncode: errores.append((rel, (r.stderr or r.stdout).strip()[-300:]))
        else: hecho[rel] = h
        if n % 200 == 0 or n == len(pend):
            json.dump(hecho, open(EST, 'w', encoding='utf-8')); print(f'  {n}/{len(pend)} · errores {len(errores)}', flush=True)
fotos = [x for x in pend if x[0] != 'indice.json']; indice = [x for x in pend if x[0] == 'indice.json']
with ThreadPoolExecutor(3 if suave else 8) as ex: list(ex.map(subir, fotos))
for x in indice: subir(x)   # el índice el último
json.dump(hecho, open(EST, 'w', encoding='utf-8'))
for rel, e in errores[:20]: print('✗', rel, e)
print(f'hecho: {len(pend) - len(errores)} subidos, {len(errores)} errores')
