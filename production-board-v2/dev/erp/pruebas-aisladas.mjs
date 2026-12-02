// Pruebas que alteran el clúster (apps/api/test-aislado: migrador, identidad de la base y frontera de privilegios) en el
// clúster desechable de dev/compose.erp-aislado.yml: levanta PostgreSQL sin publicar puertos, migra y siembra su base,
// ejecuta las suites en un contenedor Node del mismo espacio de red y, al terminar —con éxito, con error o con Ctrl+C—,
// baja SOLO este proyecto con `down` (tmpfs: no quedan volúmenes ni el rol global que crean las pruebas).
// Uso (desde production-board-v2): node dev/erp/pruebas-aisladas.mjs
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const compose = ['compose', '-f', 'dev/compose.erp-aislado.yml', '--profile', 'pruebas'];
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
  if (docker(['up', '-d', '--wait', 'red', 'postgres']).status !== 0) throw new Error('no se pudo levantar el PostgreSQL desechable');
  // Ejecuciones en orden (node --test ordena los archivos por nombre): el migrador va al final porque su última prueba
  // deja a propósito un rol global en este clúster, que haría fallar la frontera de privilegios.
  codigo = docker(['run', '--rm', '-T', 'pruebas', 'sh', '-c',
    'node apps/api/src/migrate.js && node apps/api/src/seed.js && node --test --test-concurrency=1 --test-timeout=900000 apps/api/test-aislado/privilegios.test.js'
    + ' && node --test --test-concurrency=1 --test-timeout=900000 apps/api/test-aislado/rls-etapa3.test.js'
    + ' && node --test --test-concurrency=1 --test-timeout=900000 apps/api/test-aislado/instalar.test.js'
    + ' && node --test --test-concurrency=1 --test-timeout=900000 apps/api/test-aislado/migrador.test.js']).status ?? 1;
} catch (e) {
  console.error(`[erp-aislado] ${e.message}`);
} finally {
  bajar();
}
process.exit(codigo);
