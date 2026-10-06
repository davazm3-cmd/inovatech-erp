// Regresión del perfil heredado h021 (`apps/api/test`) en el espacio de red aislado de dev/compose.h021-aislado.yml:
// levanta PostgreSQL y Keycloak sin publicar puertos en el Mac, crea la base de regresión, migra, siembra y ejecuta
// `npm run test:api` dentro de un contenedor Node que comparte ese espacio de red. Al terminar —con éxito, con error o
// con Ctrl+C— baja SOLO este proyecto con `down` (los datos están en tmpfs: no quedan volúmenes). No detiene ni toca
// otras pilas h021 aunque usen 55435/58083 en el Mac.
// Uso (desde production-board-v2): node dev/regresion-h021-aislada.mjs
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const compose = ['compose', '-f', 'dev/compose.h021-aislado.yml', '--profile', 'pruebas'];
const docker = args => spawnSync('docker', [...compose, ...args], {cwd: root, stdio: 'inherit'});
let bajado = false;
const bajar = () => {
  if (bajado) return;
  bajado = true;
  docker(['down', '--remove-orphans']);
};
for (const senal of ['SIGINT', 'SIGTERM']) process.on(senal, () => {bajar(); process.exit(130);});

let codigo = 1;
try {
  if (docker(['up', '-d', '--wait', 'red', 'postgres', 'keycloak']).status !== 0) throw new Error('no se pudo levantar PostgreSQL/Keycloak aislados');
  if (docker(['exec', '-T', 'postgres', 'createdb', '-p', '55435', '-U', 'innovatech_owner', 'innovatech_alta_local_v2_test_h021_regression']).status !== 0) {
    throw new Error('no se pudo crear la base de regresión');
  }
  codigo = docker(['run', '--rm', '-T', 'pruebas', 'sh', '-c', 'npm run db:migrate && npm run db:seed && npm run test:api']).status ?? 1;
} catch (e) {
  console.error(`[h021-aislado] ${e.message}`);
} finally {
  bajar();
}
process.exit(codigo);
