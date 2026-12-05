import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { TONO_ESTADO, tonoDeSeveridad } from '../apps/web/src/components/ui/tono-estado.js';

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');

test('B3: crítica en rojo, advertencia en naranja, info en gris', () => {
  assert.equal(tonoDeSeveridad('critica'), TONO_ESTADO.bloqueo);
  assert.equal(tonoDeSeveridad('advertencia'), TONO_ESTADO.riesgo);
  assert.equal(tonoDeSeveridad('info'), TONO_ESTADO.neutro);
  assert.equal(tonoDeSeveridad('otra'), TONO_ESTADO.neutro);
  assert.match(TONO_ESTADO.bloqueo.punto, /red/);
  assert.match(TONO_ESTADO.riesgo.punto, /orange/);
});

test('B3: el pie de Notificaciones usa el mismo «sin leer» que la campana', () => {
  const panel = leer('apps/web/src/components/layout/NotificationsPanel.jsx');
  assert.match(panel, /\$\{data\.counts\.total\} avisos · \$\{data\.counts\.no_leidos\} sin leer/);
  assert.doesNotMatch(panel, /críticos sin leer/);
  assert.doesNotMatch(panel, /bg-red-500/, 'el rojo sale de tono-estado, no de una clase escrita a mano');
});

test('B3: reorden crítico, alerta alta y falla alta de equipo ya no son críticos; el rechazo en inspección sí', () => {
  const inv = leer('apps/api/src/dominio/inventarios.js');
  assert.match(inv, /severity: sinExistencia \? 'critica' : 'advertencia'/);
  assert.match(inv, /const sinExistencia = critico && Number\(p\.l\) <= 0;/);
  const eq = leer('apps/api/src/modulos/equipos.js');
  assert.doesNotMatch(eq, /a\.level === 'alta' \? 'critica'/);
  assert.match(eq, /const SEVERIDAD_AVISO = \{alta: 'advertencia', media: 'advertencia', baja: 'info'\};/);
  // La no conformidad de un rechazo bloquea la unidad: siempre crítica.
  assert.match(leer('apps/api/src/modulos/calidad.js'), /kind: 'calidad\.rechazo', severity: 'critica'/);
});

test('B5: sin «¿Cómo funciona?» en pantalla', () => {
  // Captura R-90 («¿Cómo se calcula?») espera decisión de David y no se cuenta aquí.
  const raiz = new URL('../apps/web/src/', import.meta.url);
  const hallados = readdirSync(raiz, { recursive: true })
    .filter((f) => /\.(jsx?|mjs)$/.test(f))
    .filter((f) => readFileSync(new URL(f, raiz), 'utf8').includes('¿Cómo funciona?'));
  assert.deepEqual(hallados, []);
});
