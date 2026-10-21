import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PORTAL_ORDEN_ESTADO} from '../apps/web/src/components/dentistas/catalogos.js';

// La lista de órdenes del portal (OrdenesAutorizadas) usa los nombres de la SPEC: estado «Por aceptar» (R-10/CA-010,
// David 2026-10-15) y tipos de R-60/CA-060 («Implantes», «Guarda»), no «En revisión», «Implantología» ni «Guardas».
const fuente = readFileSync(new URL('../apps/web/src/components/ordenes/OrdenesAutorizadas.jsx', import.meta.url), 'utf8');

test('Portal: la orden enviada sin aceptar se nombra «Por aceptar»', () => {
  assert.equal(PORTAL_ORDEN_ESTADO.en_revision.label, 'Por aceptar');
  assert.ok(!Object.values(PORTAL_ORDEN_ESTADO).some((e) => /revisi[oó]n/i.test(e.label)));
});

test('Portal: los tipos de trabajo de la lista son los de R-60', () => {
  const m = fuente.match(/const categories = (\{[^}]*\})/);
  assert.ok(m, 'se encontró el mapa de tipos');
  const tipos = Function(`return ${m[1]}`)();
  assert.deepEqual(Object.values(tipos), ['Fija', 'Removible', 'Implantes', 'Ortodoncia', 'Guarda', 'Servicios']);
  assert.ok(!/Implantolog|'Guardas'|En revisión/.test(fuente));
});

test('Portal: solo la orden de Captura de orden enlaza a Captura; la anterior muestra su chat en el seguimiento', () => {
  assert.match(fuente, /shownDetail\.capture_schema === 'captura-v1'/);
  assert.match(fuente, /data-testid="orden-heredada"/);
  assert.match(fuente, /shownDetail\.capture_schema !== 'captura-v1' && <CapturaChatPanel/);
  assert.ok(!/no tiene chat/.test(fuente), 'el chat no depende de capture_schema: no se niega');
  // La marca de mensajes sin leer de la lista lleva a Captura solo si allí se abre la orden.
  assert.match(fuente, /order\.capture_schema === 'captura-v1' \? '' : 'orders\/'/);
});
