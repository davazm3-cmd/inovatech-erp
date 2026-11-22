// Lee un paso `run: |` de ../../../.github/workflows/ci.yml tal como está, para ejecutarlo fuera de GitHub Actions sin
// copiar su lógica: lo usan npm run verificar (dev/erp/verificar-pr.mjs) y tests/migraciones-integradas.test.mjs.
import {readFileSync} from 'node:fs';

export const CI_YML = new URL('../../../.github/workflows/ci.yml', import.meta.url);

// Bloque `run: |` del primer paso con run del job indicado, sin la sangría de YAML. Se ejecuta con bash -e, como Actions.
export function scriptDelJob(job, texto = readFileSync(CI_YML, 'utf8')) {
  const lineas = texto.split('\n');
  const inicio = lineas.findIndex(l => new RegExp(`^ {2}${job}:\\s*$`).test(l));
  if (inicio < 0) throw new Error(`ci.yml no tiene el job ${job}`);
  const fin = lineas.findIndex((l, i) => i > inicio && /^ {2}[a-z][a-z0-9_-]*:\s*$/.test(l));
  const run = lineas.findIndex((l, i) => i > inicio && (fin < 0 || i < fin) && /^\s+run: \|\s*$/.test(l));
  if (run < 0) throw new Error(`el job ${job} no tiene un paso con run: |`);
  const sangria = lineas[run].search(/\S/), bloque = [];
  for (let i = run + 1; i < lineas.length; i++) {
    if (lineas[i].trim() === '') {bloque.push(''); continue;}
    if (lineas[i].search(/\S/) <= sangria) break;
    bloque.push(lineas[i]);
  }
  const margen = Math.min(...bloque.filter(Boolean).map(l => l.search(/\S/)));
  return bloque.map(l => l.slice(margen)).join('\n');
}
