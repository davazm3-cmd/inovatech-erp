// Ejecuta en orden los recorridos de navegador de Configuración (fases 1 → 3) contra la API y la web en ejecución sobre
// una base de PRUEBA RECIÉN CREADA (npm run erp:base-prueba -- <caso> --recrear): los recorridos fijan valores concretos y,
// sobre una base ya recorrida, algunos pasos no producen cambios (p. ej., «Guardar» queda deshabilitado, con razón).
// Uso (desde production-board-v2, ver docs/ERP-LOCAL-MAC.md):
//   ERP_DB_NAME=innovatech_erp_local_test_<caso> node --env-file-if-exists=.env tests/configuracion-browser/run.mjs
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = new URL('.', import.meta.url);
const scripts = readdirSync(dir).filter((f) => /^f\d-[a-z0-9-]+\.mjs$/.test(f)).sort();
const fallidos = [];
for (const s of scripts) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(s, dir))], { stdio: 'inherit', env: process.env });
  console.log(`${r.status === 0 ? 'OK    ' : 'FALLO '} ${s}`);
  if (r.status !== 0) fallidos.push(s);
}
console.log(fallidos.length ? `FALLARON ${fallidos.length} de ${scripts.length}: ${fallidos.join(', ')}` : `RECORRIDOS DE CONFIGURACIÓN OK (${scripts.length})`);
process.exit(fallidos.length ? 1 : 0);
