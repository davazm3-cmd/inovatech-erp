#!/usr/bin/env node
// npm run erp:sincronizar (David, 2026-10-29): después de cada fusión deja las ramas locales al día, el portal local en
// dev y Railway en main, y comprueba con la huella del código (apps/api/src/huella.js) que cada lugar corre lo que dice.
// No fusiona, no abre PR y no aplica migraciones en Railway: pasar dev a main sigue siendo decisión de David, y si main
// va atrás de dev, Railway se queda en main.
//   --revisar       solo compara e informa; no mueve nada
//   --sin-railway   hace lo local y no despliega en Railway
//   --vista-previa <rama>   pone el portal local en origin/<rama> para que David vea el cambio antes de fusionarlo en dev
//                   (David, 2026-12-03). No migra: si la rama trae migraciones que dev no tiene, no se mueve. No toca
//                   Railway. Para regresar el portal a dev: `npm run erp:sincronizar -- --sin-railway`.
// Configuración de esta máquina en dev/erp/generado/sincronizar.json (ignorada por Git); plantilla en
// dev/erp/sincronizar.ejemplo.json.
import {execFileSync, spawn} from 'node:child_process';
import {mkdtempSync, openSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const pb = fileURLToPath(new URL('../..', import.meta.url));
const repo = join(pb, '..');
const argumentos = process.argv.slice(2);
const opciones = new Set(argumentos);
const vistaPrevia = opciones.has('--vista-previa') ? argumentos[argumentos.indexOf('--vista-previa') + 1] : null;
if (opciones.has('--vista-previa') && (!vistaPrevia || vistaPrevia.startsWith('--'))) {
  console.error('Uso: npm run erp:sincronizar -- --vista-previa <rama>'); process.exit(2);
}
const revisar = opciones.has('--revisar'), sinRailway = opciones.has('--sin-railway') || Boolean(vistaPrevia);
const cfg = JSON.parse(readFileSync(join(pb, 'dev/erp/generado/sincronizar.json'), 'utf8'));
const env = {...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}`};

const run = (cmd, args, o = {}) => execFileSync(cmd, args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env, ...o}).trim();
const git = (dir, ...args) => run('git', ['-C', dir, ...args]);
const esAncestro = (a, b) => { try { run('git', ['-C', repo, 'merge-base', '--is-ancestor', a, b]); return true; } catch { return false; } };
const espera = ms => new Promise(r => setTimeout(r, ms));
const paso = t => console.log(`\n· ${t}`);
const fallas = [];
const falla = t => { fallas.push(t); console.log(`  ✗ ${t}`); };

async function leer(url) {
  try { const r = await fetch(url, {signal: AbortSignal.timeout(8000)}); return r.ok ? await r.text() : null; } catch { return null; }
}
const huellaWeb = async base => (await leer(`${base}/`))?.match(/<meta name="erp-huella" content="([^"]+)"/)?.[1] ?? null;
async function versionApi(base) {
  const t = await leer(`${base}/api/v1/version`);
  try { return t ? JSON.parse(t) : null; } catch { return null; }
}
async function hasta(leerla, lista, segundos) {
  for (let fin = Date.now() + segundos * 1000; Date.now() < fin; await espera(3000)) {
    const v = await leerla();
    if (lista(v)) return v;
  }
  return leerla();
}
// Proceso que escucha en el puerto, solo si corre desde `dir` (nunca se detiene un proceso de otra copia o sesión).
function procesoEn(puerto, dir) {
  let pid;
  try { pid = run('lsof', ['-tiTCP:' + puerto, '-sTCP:LISTEN']).split('\n')[0]; } catch { return null; }
  const cwd = run('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn']).split('\n').find(l => l.startsWith('n'))?.slice(1);
  return cwd?.startsWith(dir) ? Number(pid) : (falla(`el puerto ${puerto} lo usa otro proceso (${cwd}); no se toca`), undefined);
}
async function reiniciar(nombre, puerto, cwd, script, log) {
  const pid = procesoEn(puerto, cfg.portal.dir);
  if (pid === undefined) return;
  if (pid) {
    process.kill(pid, 'SIGTERM');
    await hasta(async () => procesoEn(puerto, cfg.portal.dir), v => v === null, 30);
  }
  const salida = openSync(log, 'a');
  spawn('npm', ['run', script], {cwd, env, detached: true, stdio: ['ignore', salida, salida]}).unref();
  console.log(`  ${nombre} reiniciada (registro: ${log})`);
}

// 1. GitHub: huella y última migración de dev y main.
paso('GitHub');
git(repo, 'fetch', '-q', '--prune', 'origin');
const arbol = ref => git(repo, 'rev-parse', `${ref}:production-board-v2`).slice(0, 12);
const migracion = ref => git(repo, 'ls-tree', '--name-only', `${ref}:production-board-v2/apps/api/migrations`)
  .split('\n').filter(n => n.endsWith('.sql')).sort().at(-1);
const dev = {huella: arbol('origin/dev'), migracion: migracion('origin/dev')};
const main = {huella: arbol('origin/main'), migracion: migracion('origin/main')};
console.log(`  dev ${dev.huella} (${dev.migracion}) · main ${main.huella} (${main.migracion})`);
// Lo que debe correr el portal local: dev, o la rama de la vista previa.
const meta = vistaPrevia ? {ref: `origin/${vistaPrevia}`, nombre: vistaPrevia} : {ref: 'origin/dev', nombre: 'dev'};
if (vistaPrevia) {
  try { git(repo, 'rev-parse', '--verify', '-q', `${meta.ref}^{commit}`); } catch { console.error(`  No existe ${meta.ref}: haz push de la rama.`); process.exit(2); }
}
Object.assign(meta, {huella: arbol(meta.ref), migracion: migracion(meta.ref)});
if (vistaPrevia) {
  // La vista previa enseña la rama sobre lo último de dev y con el mismo esquema: nunca migra la base de trabajo.
  if (!esAncestro('origin/dev', meta.ref)) {
    console.error(`  ${vistaPrevia} no incluye lo último de dev: actualízala con dev y súbela antes de la vista previa.`); process.exit(2);
  }
  const migraciones = git(repo, 'diff', '--name-only', 'origin/dev', meta.ref, '--', 'production-board-v2/apps/api/migrations');
  if (migraciones) {
    console.error(`  ${vistaPrevia} cambia migraciones (${migraciones.split('\n').join(', ')}): la vista previa no migra la base de trabajo.`);
    process.exit(2);
  }
}
if (dev.huella !== main.huella) {
  console.log(`  main va atrás de dev (${git(repo, 'diff', '--shortstat', 'origin/main', 'origin/dev', '--', 'production-board-v2')}).`);
  console.log('  Pasarlo a main es decisión de David; Railway se queda en main.');
}

// 2. Ramas locales: solo avance rápido; nunca se pierde un commit local ni trabajo sin guardar.
paso('Ramas locales');
const abierta = git(repo, 'branch', '--show-current');
for (const rama of ['dev', 'main']) {
  const local = git(repo, 'rev-parse', rama), remota = git(repo, 'rev-parse', `origin/${rama}`);
  if (local === remota) { console.log(`  ${rama} al día`); continue; }
  if (!esAncestro(local, remota)) { falla(`${rama} local tiene commits que no están en origin/${rama}; no se toca`); continue; }
  if (revisar) { console.log(`  ${rama} local va atrás de origin/${rama}`); continue; }
  if (rama !== abierta) git(repo, 'branch', '-f', rama, `origin/${rama}`);
  else if (git(repo, 'status', '--porcelain')) { falla(`${rama} está abierta con cambios sin commit; no se mueve`); continue; }
  else git(repo, 'merge', '-q', '--ff-only', `origin/${rama}`);
  console.log(`  ${rama} → ${remota.slice(0, 7)}`);
}

// 3. Portal local: sigue a dev (o a la rama de la vista previa).
paso(vistaPrevia ? `Portal local (vista previa de ${vistaPrevia})` : 'Portal local (sigue a dev)');
const portal = cfg.portal, ppb = join(portal.dir, 'production-board-v2');
const antes = git(portal.dir, 'rev-parse', 'HEAD'), destino = git(repo, 'rev-parse', meta.ref);
if (git(portal.dir, 'status', '--porcelain')) falla('el portal local tiene cambios sin commit; no se mueve');
else if (!revisar) {
  if (antes !== destino) git(portal.dir, 'checkout', '-q', '--detach', destino);
  const cambio = antes === destino ? [] : git(portal.dir, 'diff', '--name-only', antes, destino, '--', '.').split('\n').filter(Boolean);
  const toca = re => cambio.some(f => re.test(f));
  if (toca(/package-lock\.json$/)) { console.log('  npm ci'); run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {cwd: ppb}); }
  if (toca(/apps\/api\/migrations\//)) { console.log('  npm run migrar'); console.log(run('npm', ['run', 'migrar'], {cwd: ppb})); }
  if ((await versionApi(portal.web))?.huella !== meta.huella) await reiniciar('API', portal.api_puerto, ppb, 'erp:api', portal.api_log);
  if (toca(/vite\.config\.js$|package-lock\.json$|apps\/web\/package\.json$/) || !(await huellaWeb(portal.web)))
    await reiniciar('pantalla', portal.web_puerto, join(ppb, 'apps/web'), 'dev', portal.web_log);
  await hasta(() => versionApi(portal.web), v => v?.huella === meta.huella, 120);
  console.log(`  en ${destino.slice(0, 7)}`);
}

// 4. Railway: sigue a main. La base de Railway se migra aparte, con OK de David.
paso('Railway (sigue a main)');
const rw = cfg.railway;
const servido = {web: await huellaWeb(rw.url), api: await versionApi(rw.url)};
let pendientes = [...(servido.web === main.huella ? [] : ['portal']), ...(servido.api?.huella === main.huella ? [] : ['api'])];
if (pendientes.includes('api') && servido.api && servido.api.migracion !== main.migracion) {
  falla(`la base de Railway está en ${servido.api.migracion} y main trae ${main.migracion}: se migra aparte, con OK de David; la API no se despliega`);
  pendientes = pendientes.filter(s => s !== 'api');
}
if (!pendientes.length) console.log('  al día');
else if (revisar || sinRailway) console.log(`  por desplegar: ${pendientes.join(', ')}`);
else {
  const dir = mkdtempSync(join(tmpdir(), 'erp-railway-'));
  try {
    execFileSync('sh', ['-c', 'git -C "$1" archive origin/main production-board-v2 | tar -x -C "$2"', 'sh', repo, dir]);
    // La imagen no lleva .git: la huella viaja en un archivo que solo existe en esta copia.
    writeFileSync(join(dir, 'production-board-v2/apps/api/src/huella-codigo.json'), `${JSON.stringify({huella: main.huella})}\n`);
    for (const servicio of pendientes) {
      console.log(`  railway up ${servicio}`);
      execFileSync('railway', ['up', 'production-board-v2', '--path-as-root', '--ci', '--project', rw.project,
        '--environment', rw.environment, '--service', servicio], {cwd: dir, env: {...env, HOME: rw.home}, stdio: ['ignore', 'ignore', 'inherit']});
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
  await hasta(async () => [await huellaWeb(rw.url), (await versionApi(rw.url))?.huella], v => v.every(h => h === main.huella), 300);
}

// 5. Comprobación final: cada lugar contra la rama que sigue.
paso('Comprobación');
const local = await versionApi(portal.web), nube = await versionApi(rw.url);
const filas = [
  ['rama dev local', arbol('dev'), dev.huella],
  ['rama main local', arbol('main'), main.huella],
  [`portal local · pantalla`, await huellaWeb(portal.web), meta.huella],
  [`portal local · API`, local?.huella, meta.huella],
  [`portal local · base`, local?.migracion, meta.migracion],
  ['Railway · pantalla', await huellaWeb(rw.url), main.huella],
  ['Railway · API', nube?.huella, main.huella],
  ['Railway · base', nube?.migracion, main.migracion],
];
for (const [lugar, tiene, debe] of filas) {
  const ok = tiene === debe;
  if (!ok) fallas.push(`${lugar}: ${tiene ?? 'sin respuesta'} (debe ser ${debe})`);
  console.log(`  ${ok ? '✓' : '✗'} ${lugar.padEnd(24)} ${tiene ?? 'sin respuesta'}${ok ? '' : `  ← debe ser ${debe}`}`);
}
if (fallas.length) { console.log(`\n${fallas.length} diferencia(s). Nada queda igual hasta resolverlas.`); process.exit(1); }
console.log(vistaPrevia
  ? `\nVista previa lista: el portal local corre ${vistaPrevia} (${meta.huella}); Railway sigue en main. Para volver a dev: npm run erp:sincronizar -- --sin-railway`
  : `\nTodo igual: local sigue a dev (${dev.huella}) y Railway a main (${main.huella}).`);
