// Verificación previa a un PR en un solo comando (hoja de ruta, filas 18 y 19). En el CI cada PR corre solo el job barato
// `migraciones` y lo demás va a mano (sus minutos se pagan): cada PR lleva en su descripción esta tabla. Corre en orden y
// no se detiene al primer fallo, para que la tabla diga todo lo aprobado, fallido, omitido y no ejecutado. Lo ejecuta el
// gancho versionado .githooks/pre-push (ERP-LOCAL-MAC §1, punto 4); no se salta con --no-verify sin el OK de David (AGENTS.md).
//
//   npm run verificar                 lint, build, unitarias, migraciones integradas contra dev, auditoría de dependencias
//                                     y secretos de los commits que el remoto aún no tiene
//   npm run verificar -- --hasta SHA  revisa ese commit en lugar de HEAD (migraciones y secretos; lo usa el gancho)
//   npm run verificar -- --historial  secretos en todo el historial, como el paso de secretos del job migraciones del CI
//   npm run verificar -- --base       además test:db-isolation (clúster desechable)
//   npm run verificar -- --api        además test:api completo en el arnés aislado (una sesión a la vez: avisar a las demás)
//
// Las migraciones se comparan con la última origin/dev conocida (no hace fetch): el script es el del job migraciones de
// ci.yml, leído con dev/erp/ci-pasos.mjs, no una copia.
// La auditoría consulta el registro público de npm con la lista de paquetes del lock (no envía código ni datos del ERP).
// Falla solo con vulnerabilidades altas o críticas en dependencias de ejecución; las de desarrollo se informan aparte.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {scriptDelJob} from './ci-pasos.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const args = process.argv.slice(2);
const conApi = args.includes('--api');
const valor = (op, def) => {const i = args.indexOf(op); return i >= 0 && args[i + 1] ? args[i + 1] : def;};
const git = (...a) => {const r = spawnSync('git', a, {cwd: repo, encoding: 'utf8'}); return r.status === 0 ? r.stdout.trim() : '';};
const hasta = git('rev-parse', '--verify', `${valor('--hasta', 'HEAD')}^{commit}`);
const remoto = valor('--remoto', 'origin');
const inicio = Date.now();

const filas = [];
const correr = (nombre, cmd, cmdArgs, {cwd = root, esperado = 0, nota = ''} = {}) => {
  const t0 = Date.now();
  console.log(`\n[verificar] ${nombre}: ${cmd} ${cmdArgs.join(' ')}`);
  const r = spawnSync(cmd, cmdArgs, {cwd, stdio: 'inherit', env: process.env});
  const seg = Math.round((Date.now() - t0) / 1000);
  const estado = r.error ? 'no ejecutada' : r.status === esperado ? 'aprobada' : 'fallida';
  filas.push({nombre, estado, seg, nota: r.error ? String(r.error.code ?? r.error.message) : [nota, r.status === esperado ? '' : `código ${r.status}`].filter(Boolean).join('; ')});
};
const existe = bin => spawnSync('sh', ['-c', `command -v ${bin}`]).status === 0;

if (Number(process.versions.node.split('.')[0]) !== 22) {
  console.error('Usar Node 22 (.nvmrc): las pruebas de configuración lo exigen.');
  process.exit(2);
}
correr('Lint (web y API)', 'npm', ['run', 'lint']);
correr('Build del portal', 'npm', ['run', 'build']);
correr('Unitarias (npm test)', 'npm', ['test']);
correr('Dependencias de ejecución (npm audit, alta o crítica)', 'npm', ['audit', '--omit=dev', '--audit-level=high']);
// Informativa: las de desarrollo no llegan al servidor; se listan para revisarlas sin bloquear.
{
  const r = spawnSync('npm', ['audit', '--json'], {cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  let nota = 'sin respuesta del registro';
  try {const m = JSON.parse(r.stdout).metadata.vulnerabilities; nota = `crítica ${m.critical}, alta ${m.high}, moderada ${m.moderate}, baja ${m.low}`;} catch {}
  filas.push({nombre: 'Todas las dependencias (informativa)', estado: 'informativa', seg: 0, nota});
}
// Migraciones integradas contra dev: el script del job migraciones de ci.yml, con la base común con origin/dev y HASTA =
// el commit que se sube. Además, una migración nueva no puede repetir ni quedar antes de la última que dev ya integró
// después de esa base: el job la detectaría al abrir el PR contra dev.
{
  const dev = `${remoto}/dev`, dir = 'production-board-v2/apps/api/migrations';
  const base = git('merge-base', dev, hasta);
  if (!hasta || !base) filas.push({nombre: 'Migraciones integradas contra dev', estado: 'no ejecutada', seg: 0, nota: `sin ${dev} o sin base común`});
  else {
    const t0 = Date.now();
    console.log(`\n[verificar] Migraciones integradas contra dev: job migraciones de ci.yml, base ${base.slice(0, 7)}, hasta ${hasta.slice(0, 7)}`);
    const r = spawnSync('bash', ['-e', '-c', scriptDelJob('migraciones')], {cwd: repo, stdio: 'inherit', env: {...process.env, BASE_PR: base, ANTES: '', HASTA: hasta}});
    let estado = r.status === 0 ? 'aprobada' : 'fallida', nota = r.status === 0 ? '' : `código ${r.status}`;
    const ultimaDev = git('ls-tree', '--name-only', `${dev}:${dir}`).split('\n').filter(n => n.endsWith('.sql')).sort().pop() ?? '';
    const nuevas = git('diff', '--name-only', '--diff-filter=A', '--no-renames', base, hasta, '--', dir).split('\n').filter(Boolean)
      .map(r => r.slice(dir.length + 1)).filter(n => !git('ls-tree', '--name-only', `${dev}:${dir}/${n}`));
    const chocan = nuevas.filter(n => ultimaDev && Number.parseInt(n, 10) <= Number.parseInt(ultimaDev, 10));
    if (chocan.length) {
      estado = 'fallida';
      nota = `${chocan.join(', ')}: ${dev} ya llega a ${ultimaDev}; traer dev y renumerar`;
      console.error(`[verificar] ${nota}`);
    }
    filas.push({nombre: 'Migraciones integradas contra dev', estado, seg: Math.round((Date.now() - t0) / 1000), nota: nota || `${dev} ${git('rev-parse', '--short', dev)}, ${nuevas.length} nueva(s)`});
  }
}
// Secretos: por omisión, solo los commits que el remoto aún no tiene (lo que se va a subir); --historial, todo.
{
  const historial = args.includes('--historial');
  const rango = [hasta, '--not', `--remotes=${remoto}`];
  const n = historial ? null : Number(git('rev-list', '--count', ...rango) || 0);
  const nombre = historial ? 'Secretos en todo el historial (gitleaks)' : 'Secretos en lo que se va a subir (gitleaks)';
  const opciones = historial ? [] : ['--log-opts', rango.join(' ')];
  const nota = historial ? '' : `${n} commit(s) que ${remoto} no tiene`;
  if (!historial && n === 0) filas.push({nombre, estado: 'aprobada', seg: 0, nota: `sin commits que ${remoto} no tenga`});
  else if (existe('gitleaks')) correr(nombre, 'gitleaks', ['git', repo, ...opciones, '--redact', '--no-banner'], {cwd: repo, nota});
  else if (existe('docker')) correr(`${nombre} en Docker`, 'docker', ['run', '--rm', '-v', `${repo}:/repo`, '-w', '/repo',
    'ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f', 'git', '/repo', ...opciones, '--redact', '--no-banner'], {cwd: repo, nota});
  else filas.push({nombre, estado: 'no ejecutada', seg: 0, nota: 'sin gitleaks ni Docker'});
}
if (args.includes('--base')) correr('Migrador y privilegios (test:db-isolation)', 'npm', ['run', 'test:db-isolation']);
else filas.push({nombre: 'Migrador y privilegios (test:db-isolation)', estado: 'omitida', seg: 0, nota: 'usar --base'});
if (conApi) correr('API en el arnés (test:api)', 'npm', ['run', 'test:api'], {nota: ''});
else filas.push({nombre: 'API en el arnés (test:api)', estado: 'omitida', seg: 0, nota: 'usar --api; una sesión a la vez'});

// Lint, build y unitarias ven el árbol de trabajo: si hay cambios sin commit, la tabla lo dice.
const sucio = git('status', '--porcelain', '--untracked-files=no');
if (sucio) filas.push({nombre: 'Árbol de trabajo (informativa)', estado: 'informativa', seg: 0, nota: `${sucio.split('\n').length} archivo(s) con cambios sin commit: lint, build y unitarias los incluyen`});
const head = git('rev-parse', '--short', 'HEAD');
const total = Math.round((Date.now() - inicio) / 1000);
console.log(`\n## Verificación local (${new Date().toISOString().slice(0, 16)}Z, ${hasta.slice(0, 7) || head}, Node ${process.versions.node}, ${total} s)\n`);
console.log('| Comprobación | Resultado | Segundos | Nota |\n|---|---|---|---|');
for (const f of filas) console.log(`| ${f.nombre} | ${f.estado} | ${f.seg} | ${f.nota} |`);
process.exit(filas.some(f => f.estado === 'fallida') ? 1 : 0);
