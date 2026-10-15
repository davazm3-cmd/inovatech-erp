import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {COMANDOS_SIN_MARCA} from '../apps/api/src/commands.js';

test('la lista de comandos sin marca coincide con la del disparador de la migración 096',()=>{
  const sql=readFileSync(new URL('../apps/api/migrations/096_marcas_lecturas_temporales.sql',import.meta.url),'utf8');
  const listas=[...sql.matchAll(/command NOT IN \(([^)]+)\)/g)].map(m=>m[1].split(',').map(x=>x.trim().replace(/^'|'$/g,'')));
  assert.ok(listas.length>=1);
  for(const lista of listas)assert.deepEqual([...lista].sort(),[...COMANDOS_SIN_MARCA].sort());
});
