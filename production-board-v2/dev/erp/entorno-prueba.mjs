// Entorno de prueba AISLADO y reproducible del perfil erp. En cada ejecución:
//   1. recrea una base de prueba propia (innovatech_erp_local_test_<caso>) migrada y sembrada (o instalada, con --instalar);
//   2. arranca SU PROPIA API y SU PROPIA web en puertos dedicados (salvo --sin-servidores);
//   3. ejecuta el comando indicado con las variables de ese entorno;
//   4. al terminar —con éxito, con error o con Ctrl+C— detiene solo los procesos que lanzó y elimina esa base de prueba
//      (salvo --conservar, para inspeccionarla).
// No toca la base de trabajo (innovatech_erp_local), ni otras bases, ni procesos ajenos: los puertos se validan libres.
// Solo recrea o elimina una base que él mismo creó: la marca con un comentario (`entorno-prueba`) y se niega a borrar una
// base existente sin esa marca (p. ej., bases de prueba de otras sesiones con el mismo nombre de caso).
// Puertos admitidos: web 3021–3029 (callbacks registrados en el realm; 3020 es la aplicación de trabajo) y API 3121–3129.
// Keycloak propio de pruebas (David, 2026-11-11): el del portal (58091) lleva la contraseña de prueba del portal
// (_privado/portal-local/keycloak-prueba.mjs), así que las pruebas usan otro, con el realm sintético: proyecto compose
// inovatech-erp-e2e en 127.0.0.1:58092 (lo cambian ERP_PRUEBAS_OIDC_PORT o un ERP_OIDC_PORT distinto de 58091). Si no responde, el arnés genera su realm
// (dev/erp/generado/innovatech-erp-realm-pruebas.json) y lo levanta; se queda arriba para las corridas siguientes.
// Si cambian las identidades sintéticas: ERP_COMPOSE_PROJECT=inovatech-erp-e2e ERP_OIDC_PORT=58092
//   ERP_REALM_ARCHIVO=innovatech-erp-realm-pruebas.json node dev/erp/compose.mjs up -d --wait --force-recreate keycloak
//
// Uso (desde production-board-v2):
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso <c> [--web 3022 --api 3122] [--sin-servidores]
//        [--conservar] [--instalar|--pre101] [--frescura-listas <0–30>] -- <comando> [argumentos…]
// Frescura de las listas (LIS-30; David, 2026-11-26): la API que lanza este arnés arranca con ERP_FRESCURA_LISTAS_S=0, es
// decir, con las cuatro listas (Órdenes, Tablero de producción, Consumo UP, Diferencias) siempre exactas. Las suites siembran
// y cambian datos con su propia conexión, sin pasar por esa API, y esperan verlos en pantalla al instante; con la foto de
// hasta 30 s de producción su resultado dependería de qué termina primero (fallo intermitente). El atraso real de 30 s lo
// ejercitan las suites de LIS-30, que piden --frescura-listas 30. Producción no admite 0 (config.js). No afecta al comando:
// las pruebas de API arman su propia aplicación en el proceso, con la frescura de fábrica.
// Ejemplos:
//   … --caso api --sin-servidores -- npm run erp:test
//   … --caso configuracion --web 3023 --api 3123 -- node tests/configuracion-browser/run.mjs
import {spawn, spawnSync} from 'node:child_process';
import {mkdtempSync, openSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const argv = process.argv.slice(2);
const corte = argv.indexOf('--');
if (corte < 0 || corte === argv.length - 1) {
  console.error('uso: node dev/erp/entorno-prueba.mjs --caso <c> [--web 302x --api 312x] [--sin-servidores] [--conservar] [--instalar] -- <comando…>');
  process.exit(2);
}
const opciones = argv.slice(0, corte), comando = argv.slice(corte + 1);
const valor = (nombre, def = null) => {
  const i = opciones.indexOf(nombre);
  return i >= 0 ? opciones[i + 1] : def;
};
const caso = valor('--caso');
if (!caso || !/^[a-z0-9_]{1,40}$/.test(caso)) throw new Error('--caso obligatorio: [a-z0-9_]{1,40}');
const sinServidores = opciones.includes('--sin-servidores'), conservar = opciones.includes('--conservar'), instalada = opciones.includes('--instalar');
const pre101 = opciones.includes('--pre101');
const frescuraListas = valor('--frescura-listas', '0');
if (!/^([0-9]|[12][0-9]|30)$/.test(frescuraListas)) throw new Error('--frescura-listas: de 0 a 30 segundos');
if (sinServidores && opciones.includes('--frescura-listas')) throw new Error('--frescura-listas solo aplica a la API que arranca el arnés: no admite --sin-servidores');
if (pre101 && (!sinServidores || instalada)) throw new Error('--pre101 exige --sin-servidores y no admite --instalar');
const web = Number(valor('--web', '3022')), api = Number(valor('--api', '3122'));
if (!sinServidores && !(web >= 3021 && web <= 3029)) throw new Error('--web debe estar entre 3021 y 3029 (3020 es la aplicación de trabajo)');
if (!sinServidores && !(api >= 3121 && api <= 3129)) throw new Error('--api debe estar entre 3121 y 3129 (3120 es la API de trabajo)');

const root = fileURLToPath(new URL('../../', import.meta.url));
const project = process.env.ERP_COMPOSE_PROJECT || 'inovatech-erp-local';
if (!/^[a-z0-9][a-z0-9_-]{2,60}$/.test(project)) throw new Error('ERP_COMPOSE_PROJECT inválido');
const db = `innovatech_erp_local_test_${caso}`;
const base = {
  HOME: process.env.HOME, PATH: process.env.PATH, ERP_COMPOSE_PROJECT: project,
  ERP_DB_PORT: process.env.ERP_DB_PORT || '55441', ERP_OIDC_PORT: process.env.ERP_PRUEBAS_OIDC_PORT
    || (process.env.ERP_OIDC_PORT && process.env.ERP_OIDC_PORT !== '58091' ? process.env.ERP_OIDC_PORT : '58092'),
};
if (!/^[0-9]{4,5}$/.test(base.ERP_OIDC_PORT) || base.ERP_OIDC_PORT === '58091') throw new Error('ERP_PRUEBAS_OIDC_PORT inválido (58091 es el Keycloak del portal)');
const entorno = {...base, APP_ENV: 'desarrollo', ERP_DB_NAME: db, ERP_WEB_PORT: String(web), ERP_API_PORT: String(api),
  ...(sinServidores ? {} : {ERP_PRUEBAS_FRESCURA_LISTAS: frescuraListas})};
const logs = mkdtempSync(join(tmpdir(), `erp-prueba-${caso}-`));
const procesos = [];

const libre = puerto => new Promise(ok => {
  const s = createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true)));
  s.listen(puerto, '127.0.0.1');
});
const esperar = async (url, estado, segundos = 120) => {
  for (let i = 0; i < segundos; i++) {
    try {
      if ((await fetch(url, {redirect: 'manual'})).status === estado) return;
    } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error(`${url} no respondió ${estado} en ${segundos} s (registros en ${logs})`);
};
const lanzar = (nombre, args, env) => {
  const salida = openSync(join(logs, `${nombre}.log`), 'a');
  const p = spawn(args[0], args.slice(1), {cwd: root, env, detached: true, stdio: ['ignore', salida, salida]});
  procesos.push({nombre, p});
  return p;
};
const psql = sql => {
  const r = spawnSync('docker', ['exec', `${project}-postgres-1`, 'psql', '-U', 'innovatech_owner', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`psql falló: ${r.stderr}`);
  return r.stdout.trim();
};
const MARCA = 'entorno-prueba';
// '' si la base no existe; si existe, su comentario (la marca de este arnés o cualquier otro texto).
const estadoBase = () => psql(`SELECT 'existe:'||coalesce(shobj_description(oid,'pg_database'),'') FROM pg_database WHERE datname='${db}'`);
let creada = false;
let limpiado = false;
async function limpiar() {
  if (limpiado) return;
  limpiado = true;
  for (const {p} of procesos) {
    try { process.kill(-p.pid, 'SIGTERM'); } catch {}
  }
  await new Promise(r => setTimeout(r, 1500));
  for (const {p} of procesos) {
    try { process.kill(-p.pid, 'SIGKILL'); } catch {}
  }
  if (!creada) {
    console.log(`[entorno] la base ${db} no la creó esta ejecución: no se toca; registros en ${logs}`);
  } else if (!conservar) {
    psql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${db}' AND pid<>pg_backend_pid()`);
    psql(`DROP DATABASE IF EXISTS ${db}`);
    console.log(`[entorno] base ${db} eliminada; registros de API y web en ${logs}`);
  } else {
    console.log(`[entorno] base ${db} conservada (--conservar); registros en ${logs}`);
  }
}
for (const senal of ['SIGINT', 'SIGTERM']) process.on(senal, () => limpiar().then(() => process.exit(130)));

// Keycloak de pruebas: responde el realm o se genera y se levanta (no se detiene al terminar).
async function asegurarKeycloak() {
  const url = `http://127.0.0.1:${base.ERP_OIDC_PORT}/realms/innovatech-local/.well-known/openid-configuration`;
  try { if ((await fetch(url)).status === 200) return; } catch {}
  const kc = {...base, ERP_COMPOSE_PROJECT: 'inovatech-erp-e2e', ERP_REALM_ARCHIVO: 'innovatech-erp-realm-pruebas.json'};
  for (const args of [['dev/erp/preparar.mjs'], ['dev/erp/compose.mjs', 'up', '-d', '--wait', 'keycloak']]) {
    const r = spawnSync(process.execPath, args, {cwd: root, env: kc, encoding: 'utf8'});
    if (r.status !== 0) throw new Error(`no se pudo levantar el Keycloak de pruebas (${args[0]}):\n${r.stdout}${r.stderr}`);
  }
  await esperar(url, 200);
  console.log(`[entorno] Keycloak de pruebas en http://127.0.0.1:${base.ERP_OIDC_PORT} (proyecto inovatech-erp-e2e)`);
}

let codigo = 1;
try {
  await asegurarKeycloak();
  if (!sinServidores) {
    for (const puerto of [web, api]) if (!(await libre(puerto))) throw new Error(`el puerto ${puerto} está ocupado: elija otro par --web/--api`);
  }
  const previa = estadoBase();
  if (previa && previa !== `existe:${MARCA}`) {
    throw new Error(`la base ${db} ya existe y no la creó este arnés: no se borra. Elija otro --caso.`);
  }
  const preparar = spawnSync(process.execPath, ['dev/erp/base-prueba.mjs', caso, '--recrear', ...(instalada ? ['--instalar'] : []), ...(pre101 ? ['--pre101'] : [])], {cwd: root, env: base, encoding: 'utf8'});
  creada = true;
  if (preparar.status !== 0) throw new Error(`no se pudo preparar ${db}:\n${preparar.stdout}${preparar.stderr}`);
  psql(`COMMENT ON DATABASE ${db} IS '${MARCA}'`);
  console.log(`[entorno] ${db} recreada, ${pre101 ? 'migrada hasta 107_captura_ciclo, sin semillas' : instalada ? 'migrada e instalada (sin datos de ejemplo)' : 'migrada y sembrada'}`);
  if (!sinServidores) {
    // La frescura del arnés manda sobre un ERP_FRESCURA_LISTAS_S exportado en el shell: así cada suite corre igual en todos lados.
    lanzar('api', [process.execPath, 'apps/api/src/server.js'], {...entorno, ERP_FRESCURA_LISTAS_S: frescuraListas});
    lanzar('web', ['npm', 'run', 'dev', '--prefix', 'apps/web'], entorno);
    await esperar(`http://127.0.0.1:${api}/api/v1/session`, 401);
    await esperar(`http://127.0.0.1:${web}/`, 200);
    console.log(`[entorno] API http://127.0.0.1:${api} (listas con frescura ${frescuraListas} s) y web http://127.0.0.1:${web} sobre ${db}`);
  }
  const r = spawnSync(comando[0], comando.slice(1), {cwd: root, env: {...process.env, ...entorno}, stdio: 'inherit'});
  codigo = r.status ?? 1;
} catch (e) {
  console.error(`[entorno] ${e.message}`);
} finally {
  await limpiar();
}
process.exit(codigo);
