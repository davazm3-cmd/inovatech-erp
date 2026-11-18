// Verificación previa a un PR en un solo comando (hoja de ruta, filas 18 y 19). El CI solo corre a mano (sus minutos se
// pagan): cada PR lleva en su descripción esta tabla. Corre en orden y no se detiene al primer fallo, para que la tabla
// diga todo lo aprobado, fallido, omitido y no ejecutado.
//
//   npm run verificar                 lint, build, unitarias, auditoría de dependencias y secretos
//   npm run verificar -- --base       además test:db-isolation (clúster desechable)
//   npm run verificar -- --api        además test:api completo en el arnés aislado (una sesión a la vez: avisar a las demás)
//
// La auditoría consulta el registro público de npm con la lista de paquetes del lock (no envía código ni datos del ERP).
// Falla solo con vulnerabilidades altas o críticas en dependencias de ejecución; las de desarrollo se informan aparte.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const args = process.argv.slice(2);
const conApi = args.includes('--api');

const filas = [];
const correr = (nombre, cmd, cmdArgs, {cwd = root, esperado = 0, nota = ''} = {}) => {
  const t0 = Date.now();
  console.log(`\n[verificar] ${nombre}: ${cmd} ${cmdArgs.join(' ')}`);
  const r = spawnSync(cmd, cmdArgs, {cwd, stdio: 'inherit', env: process.env});
  const seg = Math.round((Date.now() - t0) / 1000);
  const estado = r.error ? 'no ejecutada' : r.status === esperado ? 'aprobada' : 'fallida';
  filas.push({nombre, estado, seg, nota: r.error ? String(r.error.code ?? r.error.message) : nota || (r.status === esperado ? '' : `código ${r.status}`)});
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
if (existe('gitleaks')) correr('Secretos en el historial (gitleaks)', 'gitleaks', ['git', repo, '--redact', '--no-banner'], {cwd: repo});
else if (existe('docker')) correr('Secretos en el historial (gitleaks en Docker)', 'docker', ['run', '--rm', '-v', `${repo}:/repo`, '-w', '/repo',
  'ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f', 'git', '/repo', '--redact', '--no-banner'], {cwd: repo});
else filas.push({nombre: 'Secretos en el historial (gitleaks)', estado: 'no ejecutada', seg: 0, nota: 'sin gitleaks ni Docker'});
if (args.includes('--base')) correr('Migrador y privilegios (test:db-isolation)', 'npm', ['run', 'test:db-isolation']);
else filas.push({nombre: 'Migrador y privilegios (test:db-isolation)', estado: 'omitida', seg: 0, nota: 'usar --base'});
if (conApi) correr('API en el arnés (test:api)', 'npm', ['run', 'test:api'], {nota: ''});
else filas.push({nombre: 'API en el arnés (test:api)', estado: 'omitida', seg: 0, nota: 'usar --api; una sesión a la vez'});

const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: repo, encoding: 'utf8'}).stdout.trim();
console.log(`\n## Verificación local (${new Date().toISOString().slice(0, 16)}Z, ${head}, Node ${process.versions.node})\n`);
console.log('| Comprobación | Resultado | Segundos | Nota |\n|---|---|---|---|');
for (const f of filas) console.log(`| ${f.nombre} | ${f.estado} | ${f.seg} | ${f.nota} |`);
process.exit(filas.some(f => f.estado === 'fallida') ? 1 : 0);
