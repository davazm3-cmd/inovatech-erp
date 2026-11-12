import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plazosOrden, proyectarHechosOrden} from '../apps/api/src/dominio/ordenes-hechos.js';
import {coincideOrden, contarOrdenes} from '../apps/api/src/dominio/filtros-ordenes.js';
import {marcaPlazo} from '../apps/web/src/components/ordenes/plazos.js';

// Hoja de ruta, rama 1 (fix/ordenes-atrasadas): días de atraso y días en «Por aceptar», con los supuestos provisionales que
// David aceptó el 2026-10-20 (días naturales, compromiso de la orden, terminada sin entregar sigue atrasada, «Por aceptar»
// solo informa su antigüedad y el umbral de alerta es un ajuste sin valor de fábrica).
const HOY = '2026-10-20';
const TZ = 'America/Mexico_City';
const orden = (extra = {}) => ({order_id: 'o', estado_general: 'en-produccion', committed_due_date: null,
  submitted_at: '2026-10-10T15:00:00.000Z', cancelled_at: null, delivered_at: null, ...extra});

test('días de atraso: naturales desde el compromiso de la orden, solo con la orden abierta', () => {
  assert.deepEqual(plazosOrden(orden({committed_due_date: '2026-10-17'}), HOY, TZ), {dias_atraso: 3, dias_por_aceptar: null});
  assert.equal(plazosOrden(orden({committed_due_date: '2026-10-19'}), HOY, TZ).dias_atraso, 1);
  // El día del compromiso todavía no es atraso; tampoco una fecha futura ni la falta de compromiso.
  assert.equal(plazosOrden(orden({committed_due_date: HOY}), HOY, TZ).dias_atraso, null);
  assert.equal(plazosOrden(orden({committed_due_date: '2026-10-25'}), HOY, TZ).dias_atraso, null);
  assert.equal(plazosOrden(orden(), HOY, TZ).dias_atraso, null);
  // Cruza fin de semana sin descontarlo (días naturales) y cambio de mes.
  assert.equal(plazosOrden(orden({committed_due_date: '2026-09-30'}), HOY, TZ).dias_atraso, 20);
  // Terminada sin entregar sigue atrasada; entregada o cancelada ya no.
  assert.equal(plazosOrden(orden({estado_general: 'terminada', committed_due_date: '2026-10-15'}), HOY, TZ).dias_atraso, 5);
  assert.equal(plazosOrden(orden({estado_general: 'entregada', delivered_at: '2026-10-19T18:00:00.000Z',
    committed_due_date: '2026-10-15'}), HOY, TZ).dias_atraso, null);
  assert.equal(plazosOrden(orden({estado_general: 'cancelada', cancelled_at: '2026-10-19T18:00:00.000Z',
    committed_due_date: '2026-10-15'}), HOY, TZ).dias_atraso, null);
});

test('días por aceptar: antigüedad desde el envío en el día del laboratorio, sin marcar la fecha deseada vencida', () => {
  const porAceptar = orden({estado_general: 'en-revision', submitted_at: '2026-10-16T18:00:00.000Z', committed_due_date: null});
  assert.deepEqual(plazosOrden(porAceptar, HOY, TZ), {dias_atraso: null, dias_por_aceptar: 4});
  // 02:00 UTC del 20 es todavía el 19 en la zona del laboratorio.
  assert.equal(plazosOrden(orden({estado_general: 'en-revision', submitted_at: '2026-10-20T02:00:00.000Z'}), HOY, TZ).dias_por_aceptar, 1);
  // El día ya calculado por SQL (submitted_day) manda sobre el instante.
  assert.equal(plazosOrden({...porAceptar, submitted_day: HOY}, HOY, TZ).dias_por_aceptar, 0);
  // Otros estados no informan antigüedad de aceptación.
  assert.equal(plazosOrden(orden(), HOY, TZ).dias_por_aceptar, null);
});

test('la proyección pública lleva los días a todo actor, con o sin economía', () => {
  const publico = orden({committed_due_date: '2026-10-18'});
  const economico = {order_amount: '1.00', charge_id: null, charge_folio: null, charge_amount: null, balance: null, due_date: null, por_decidir: false};
  for (const visible of [false, true]) {
    const p = proyectarHechosOrden(publico, economico, visible, HOY, TZ);
    assert.equal(p.dias_atraso, 2); assert.equal(p.dias_por_aceptar, null); assert.equal(p.economy.visible, visible);
  }
});

test('filtro «solo atrasadas» y contador de atrasadas', () => {
  const q = {estado: 'all', categoria: 'all', prioridad: 'all', cobranza: 'all', q: '', solo_atrasadas: true};
  const atrasada = {...orden(), dias_atraso: 2};
  const aTiempo = {...orden(), dias_atraso: null};
  assert.equal(coincideOrden(atrasada, q, HOY), true);
  assert.equal(coincideOrden(aTiempo, q, HOY), false);
  assert.equal(coincideOrden(aTiempo, {...q, solo_atrasadas: false}, HOY), true);
  assert.equal(contarOrdenes([atrasada, aTiempo, {...atrasada, estado_general: 'terminada'}]).atrasadas, 2);
  assert.equal(contarOrdenes([]).atrasadas, 0);
});

test('marca de la pantalla: texto, plural y alerta solo con umbral configurado', () => {
  assert.equal(marcaPlazo({diasAtraso: null, diasPorAceptar: null}), null);
  assert.deepEqual(marcaPlazo({diasAtraso: 1}), {tipo: 'atraso', dias: 1, texto: '1 día de atraso', alerta: true});
  assert.equal(marcaPlazo({diasAtraso: 3}).texto, '3 días de atraso');
  assert.equal(marcaPlazo({diasPorAceptar: 0}).texto, 'Por aceptar desde hoy');
  assert.equal(marcaPlazo({diasPorAceptar: 5}).texto, '5 días por aceptar');
  // Sin umbral (ajuste vacío) nunca se resalta; con umbral, a partir de ese número de días.
  assert.equal(marcaPlazo({diasPorAceptar: 30}).alerta, false);
  assert.equal(marcaPlazo({diasPorAceptar: 2}, 3).alerta, false);
  assert.equal(marcaPlazo({diasPorAceptar: 3}, 3).alerta, true);
});

// Hallazgo 11 de la revisión de coordinador (2026-11-12): una orden devuelta espera a la clínica; no cuenta días «Por aceptar».
test('una orden devuelta (requiere_correccion) no cuenta días por aceptar', () => {
  const devuelta = orden({estado_general: 'en-revision', review_status: 'requiere_correccion', submitted_at: '2026-10-16T18:00:00.000Z'});
  assert.equal(plazosOrden(devuelta, HOY, TZ).dias_por_aceptar, null);
  assert.equal(plazosOrden({...devuelta, review_status: 'en_revision'}, HOY, TZ).dias_por_aceptar, 4);
});
