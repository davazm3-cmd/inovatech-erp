// Cierre de Captura · oleada 4 · G4P (decisiones 24 y 43): textos y claves visibles, comprobados sobre el código fuente.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const leer = ruta => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');

test('decisión 24: la visita repetida de Destajo se llama «Reproceso», no «repetición» ni «pasada»', () => {
  const api = leer('apps/api/src/modulos/destajo.js'), web = leer('apps/web/src/components/produccion/ProduccionDestajo.jsx');
  assert.equal((api.match(/reproceso:/g) ?? []).length, 2);
  assert.doesNotMatch(api, /\brepeticion:/);
  assert.match(web, /visita\.reproceso/);
  assert.match(web, /Reproceso \{visita\.visita_numero\}/);
  assert.doesNotMatch(web, /ª pasada/);
});

test('decisión 43: Calidad › Retrabajos entrega las repeticiones por mes y por motivo y la pantalla las muestra', () => {
  const api = leer('apps/api/src/modulos/calidad.js'), web = leer('apps/web/src/components/produccion/RetrabajosResumen.jsx');
  assert.match(api, /FROM order_repetitions WHERE laboratory_id=\$1 GROUP BY 1,reason_code,reason_label/);
  assert.doesNotMatch(api, /charge_treatment|discount_pct/);
  assert.match(api, /porMotivo: reps\.map\(r => \(\{[^}]*\}\)\), porMes/);
  assert.match(web, /repeticiones\.porMes/);
});
