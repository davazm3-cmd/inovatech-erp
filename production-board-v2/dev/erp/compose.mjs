// Envoltorio de `docker compose` para el perfil erp: usa dev/compose.erp.yml, el proyecto de ERP_COMPOSE_PROJECT
// (por defecto inovatech-erp-local) y las variables ERP_* ya cargadas por `node --env-file-if-exists=.env`.
// Rechaza cualquier forma de borrar volúmenes: los datos del laboratorio sintético deben sobrevivir a reinicios.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
if (!args.length) {
  console.error('uso: node dev/erp/compose.mjs <up -d --wait | down | ps | logs …>');
  process.exit(2);
}
if (args.some(a => a === '-v' || a === '--volumes' || a === '--rmi') || (args[0] === 'rm' && args.includes('-v'))) {
  console.error('Rechazado: este entorno no elimina volúmenes ni imágenes. Para empezar de cero use otro ERP_COMPOSE_PROJECT.');
  process.exit(2);
}
const project = process.env.ERP_COMPOSE_PROJECT || 'inovatech-erp-local';
if (!/^[a-z0-9][a-z0-9_-]{2,60}$/.test(project)) {
  console.error('ERP_COMPOSE_PROJECT inválido');
  process.exit(2);
}
const file = fileURLToPath(new URL('../compose.erp.yml', import.meta.url));
const result = spawnSync('docker', ['compose', '-p', project, '-f', file, ...args], {stdio: 'inherit', env: process.env});
process.exit(result.status ?? 1);
