import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {COMANDOS_SIN_MARCA} from '../apps/api/src/commands.js';

const listas=archivo=>{const sql=readFileSync(new URL(`../apps/api/migrations/${archivo}`,import.meta.url),'utf8');
  return [...sql.matchAll(/command NOT IN \(([^)]+)\)/g)].map(m=>m[1].split(',').map(x=>x.trim().replace(/^'|'$/g,'')));};
test('la lista de comandos sin marca coincide con la del disparador vigente (migración 261, que reemplaza a la 096)',()=>{
  const vigentes=listas('261_captura_montos_cargo_manual.sql');
  assert.ok(vigentes.length>=1);
  for(const lista of vigentes)assert.deepEqual([...lista].sort(),[...COMANDOS_SIN_MARCA].sort());
});
test('la migración 096 conserva su lista original; la 261 solo añade la vista previa de montos',()=>{
  const originales=listas('096_marcas_lecturas_temporales.sql');
  assert.ok(originales.length>=1);
  for(const lista of originales)assert.deepEqual([...lista].sort(),COMANDOS_SIN_MARCA.filter(c=>c!=='vistaPreviaMontosLaboratorio').sort());
});
