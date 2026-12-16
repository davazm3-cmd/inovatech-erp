// Navegador en local (David, 2026-12-15: los PR a dev ya no corren navegador en GitHub y antes de cada PR a main se corre en
// local la verificación completa). Una suite tras otra en el arnés aislado: cada una con su base, su API y su web, que se
// borran al terminar. Corre todas aunque alguna falle, imprime el resumen y guarda el registro de cada fallida.
//   · Sin --suites: lo mismo que las 4 partes de «Recorridos de navegador» y las suites de instalación de
//     .github/workflows/ci.yml (todas las tests/erp-*.e2e.mjs, instalacion, instalacion-navegacion, instalacion-aprobacion e
//     instalacion-avisos).
//   · --suites "a b c": esas suites, con las reglas del job «Suites de navegador del módulo tocado» de ci.yml. Sirve para
//     correr el plan de dev/erp/suites-por-cambio.mjs de un cambio (git diff --name-only origin/dev... | node
//     dev/erp/suites-por-cambio.mjs) cuando pasa del tope de verificador-navegador.
//   · --solo <texto>: de la lista anterior, solo las suites cuyo nombre lo contiene.
// Uso, desde production-board-v2 con Node 22 y la pila local arriba (npm run erp:up):
//   npm run build && APP_ENV=desarrollo npm run test:navegador-completo -- [--suites "a b"] [--solo x] [--registros <dir>] [--web 3022] [--api 3122]
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = (nombre, defecto) => {const i = process.argv.indexOf(nombre); const v = process.argv[i + 1] ?? ''; return i > 0 ? (v.startsWith('--') ? '' : v) : defecto;};
const registros = arg('--registros', '') || mkdtempSync(join(tmpdir(), 'erp-navegador-'));
const web = arg('--web', '3022'), api = arg('--api', '3122'), solo = arg('--solo', ''), pedidas = arg('--suites', '');
// erp-cabeceras prueba la web compilada, como en ci.yml (npm run build antes de las suites).
// --suites sin lista (un plan vacío) no corre todo: el navegador completo se pide sin --suites.
if (process.argv.includes('--suites') && !pedidas.trim()) {console.log('--suites sin suites: nada que correr.'); process.exit(0);}
if (!existsSync(join(root, 'dist/apps/web/index.html'))) {console.error('Falta la web compilada: corre npm run build antes.'); process.exit(2);}

const node = process.execPath;
const existe = f => existsSync(join(root, f));
// Mismas reglas que ci.yml: laboratorio recién instalado, instalación sin servidores y la frescura real de LIS-30.
const opciones = suite => {
  if (['instalacion-aprobacion', 'instalacion-avisos', 'instalacion-usuario-sistema', 'instalacion-terminaciones'].includes(suite)) return ['--sin-servidores', '--instalar'];
  const o = ['--web', web, '--api', api];
  if (['erp-invitacion', 'erp-instalacion-datos-laboratorio', 'instalacion'].includes(suite) || suite.startsWith('instalacion-')) o.push('--instalar');
  if (suite === 'erp-lis30-listas') o.push('--frescura-listas', '30');
  return o;
};
// Recorridos *.e2e.mjs con node --test; los *-browser.mjs y configuracion-browser/run.mjs son guiones de node. Logística:
// «acciones» continúa en la misma base el envío del primer recorrido (ERP-LOCAL-MAC §5).
const comandos = suite => {
  if (existe(`tests/${suite}.e2e.mjs`)) return [[node, '--test', '--test-concurrency=1', `tests/${suite}.e2e.mjs`]];
  if (suite === 'configuracion-browser') return [[node, 'tests/configuracion-browser/run.mjs']];
  if (suite === 'logistica-browser') return [[node, 'tests/logistica-browser.mjs'], [node, 'tests/logistica-acciones-browser.mjs']];
  if (existe(`tests/${suite}.mjs`)) return [[node, `tests/${suite}.mjs`]];
  return null;
};

let suites = pedidas
  ? pedidas.split(/[\s,]+/).filter(Boolean)
  : [...readdirSync(join(root, 'tests')).filter(f => /^erp-.*\.e2e\.mjs$/.test(f)).sort().map(f => f.replace(/\.e2e\.mjs$/, '')),
      'instalacion', 'instalacion-navegacion', 'instalacion-aprobacion', 'instalacion-avisos'];
if (solo) suites = suites.filter(s => s.includes(solo));
// Un nombre de suite solo decide rutas si es un nombre simple (sin barras ni puntos): los demás no se corren.
const raras = suites.filter(s => !/^[a-z0-9][a-z0-9-]*$/.test(s));
if (raras.length) {console.error(`Nombres de suite no válidos: ${raras.join(', ')}`); process.exit(2);}
mkdirSync(registros, {recursive: true});

const resultados = [];
for (const suite of suites) {
  const caso = suite.replace(/[^a-z0-9]/g, '_').slice(0, 30);
  const lista = comandos(suite);
  let ok = Boolean(lista), salida = lista ? '' : `No existe la suite ${suite} en tests/.\n`;
  if (lista) {
    // Varios comandos (logística) corren en la misma base: un solo arnés que los encadena con sh, como ci.yml.
    const cmd = lista.length === 1 ? lista[0] : ['sh', '-c', lista.map(c => c.map(p => `'${p.replaceAll("'", "'\\''")}'`).join(' ')).join(' && ')];
    const r = spawnSync(node, ['dev/erp/entorno-prueba.mjs', '--caso', caso, ...opciones(suite), '--', ...cmd],
      {cwd: root, env: process.env, encoding: 'utf8', maxBuffer: 1 << 30});
    ok = r.status === 0;
    salida = `${r.stdout ?? ''}\n${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}`;
  }
  const registro = join(registros, `${suite}.log`);
  if (ok) rmSync(registro, {force: true}); else writeFileSync(registro, salida);
  console.log(`${ok ? 'ok     ' : 'FALLA  '} ${suite}`);
  resultados.push([suite, ok]);
}

const fallidas = resultados.filter(([, ok]) => !ok).map(([s]) => s);
console.log(`\nsuites: ${resultados.length} · fallidas: ${fallidas.length}${fallidas.length ? ` (${fallidas.join(', ')}); registros en ${registros}` : ''}`);
process.exit(fallidas.length ? 1 : 0);
