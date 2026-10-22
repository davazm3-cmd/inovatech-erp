import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, capturarOrden, aprobarOrden, USERS} from './helpers.js';
import {capturarConfiguracion, restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {TOPE_FILAS} from '../src/dominio/inteligencia.js';

// Bandeja «Necesita atención» de Inteligencia › Hoy (hoja de ruta, paso 6): reglas ordenes_por_vencer y
// ordenes_revision_vieja. Cambia ajustes globales (inteligencia.alertas y ordenes.alertas): grupo aislado.
// Datos SINTÉTICOS; los folios propios se comparan por inclusión/exclusión porque la semilla trae órdenes.
let app, http, admin, coordinador, recepcion, tecnico, hoy, previa;
const lab = config.labId;
const SCOPES = ['inteligencia.alertas', 'ordenes.alertas'];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const dia = (n) => {const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);};
const ruta = (scope) => `/api/v1/configuracion/ajustes/${scope}`;
const ajustar = async (scope, payload) => {
  const cur = ok(await http.get(admin, ruta(scope)));
  ok(await http.post(admin, ruta(scope), {expected_revision: cur.revision, payload, reason: 'Prueba Necesita atención · SINTÉTICA'}));
};
const reglas = async (cambio) => {
  const cur = ok(await http.get(admin, ruta('inteligencia.alertas'))).payload;
  const r = {...cur.reglas};
  for (const [k, v] of Object.entries(cambio)) { if (v === undefined) delete r[k]; else r[k] = v; }
  await ajustar('inteligencia.alertas', {...cur, reglas: r});
};
const diasPorAceptar = (n) => ajustar('ordenes.alertas', {dias_por_aceptar: n});
const folioDe = async (orderId) => (await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].folio;
const fijarCompromiso = (orderId, fecha) => owner.query('UPDATE order_admin SET committed_due_date=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId, fecha]);
const enviadaHace = async (orderId, dias) => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN'); await c.query('SET LOCAL session_replication_role=replica');
    await c.query(`UPDATE orders SET submitted_at=now()-($3::int*interval '1 day') WHERE laboratory_id=$1 AND id=$2`, [lab, orderId, dias]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
};
const hojaHoy = async () => ok(await http.get(admin, '/api/v1/inteligencia/hoy')).alertas;
const detalle = async (tipo, who = admin) => ok(await http.get(who, `/api/v1/inteligencia/alertas/${tipo}`));
const folios = (d) => new Set(d.items.map(x => x.folio));

const ord = {}, fol = {};
before(async () => {
  app = await nuevaApp({dispatcher: false}); http = cliente(app);
  [admin, coordinador, recepcion, tecnico] = await Promise.all(['admin', 'coordinador', 'recepcion', 'tecnico'].map(sesion));
  hoy = (await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
  previa = await capturarConfiguracion(owner, lab, SCOPES);
  for (const [k, n] of [['hoy', 0], ['h3', 3], ['h4', 4], ['vencida', -1]]) {
    ord[k] = (await capturarOrden(http, recepcion, {patient: `Atención ${k} · SINTÉTICO`})).orderId;
    await aprobarOrden(http, coordinador, ord[k]);
    await fijarCompromiso(ord[k], dia(n));
    fol[k] = await folioDe(ord[k]);
  }
  for (const [k, n] of [['rev3', 3], ['rev2', 2], ['revCancelada', 3]]) {
    ord[k] = (await capturarOrden(http, recepcion, {patient: `Atención ${k} · SINTÉTICO`})).orderId;
    await enviadaHace(ord[k], n);
    fol[k] = await folioDe(ord[k]);
  }
  // Cancelación por SQL (la restricción exige actor, motivo y operación registrados).
  const op = randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'cancelarOrden','atencion-SINTETICA','confirmed',200,'{}')", [lab, USERS.coordinador, op]);
  await owner.query(`UPDATE order_admin SET cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='Cancelada de prueba · SINTÉTICA',cancel_operation_id=$4,revision=revision+1
    WHERE laboratory_id=$1 AND order_id=$2`, [lab, ord.revCancelada, USERS.coordinador, op]);
});
after(async () => {
  try {
    await restaurarConfiguracion(owner, lab, USERS.admin, previa);
    // Un ámbito que no existía antes no se puede borrar (versiones append-only): se deja sin umbral, como de fábrica.
    if (!previa.some(p => p.scope === 'ordenes.alertas')) await diasPorAceptar(null);
  } finally {await app?.close(); await owner.end();}
});

test('por vencer: dias=3 incluye hoy y hoy+3, excluye hoy+4 y vencidas; dias=0 solo hoy', async () => {
  await reglas({ordenes_por_vencer: {activa: true, severidad: 'advertencia', dias: 3}});
  const d = await detalle('ordenes_por_vencer');
  assert.equal(d.dias, 3);
  const f = folios(d);
  assert.ok(f.has(fol.hoy) && f.has(fol.h3), 'hoy y hoy+3 entran');
  assert.ok(!f.has(fol.h4) && !f.has(fol.vencida), 'hoy+4 y la vencida no entran');
  const fila = d.items.find(x => x.folio === fol.h3);
  assert.equal(fila.dias_restantes, 3);
  assert.equal(fila.compromiso, dia(3));
  assert.equal(d.items.find(x => x.folio === fol.hoy).dias_restantes, 0);
  const item = (await hojaHoy()).items.find(a => a.id === 'ordenes_por_vencer');
  assert.ok(item, 'la alerta aparece en Hoy');
  assert.equal(item.severidad, 'advertencia');
  if (d.items.length < TOPE_FILAS) assert.equal(item.conteo, d.items.length, 'el conteo es el del detalle');
  await reglas({ordenes_por_vencer: {activa: true, severidad: 'advertencia', dias: 0}});
  const d0 = await detalle('ordenes_por_vencer');
  assert.ok(folios(d0).has(fol.hoy) && !folios(d0).has(fol.h3) && !folios(d0).has(fol.h4) && !folios(d0).has(fol.vencida));
  const item0 = (await hojaHoy()).items.find(a => a.id === 'ordenes_por_vencer');
  if (d0.items.length < TOPE_FILAS) assert.equal(item0.conteo, d0.items.length);
});

test('revisión vieja: sin umbral en Órdenes no está disponible; con umbral cuenta por días desde el envío', async () => {
  await reglas({ordenes_revision_vieja: {activa: true, severidad: 'advertencia'}});
  await diasPorAceptar(null);
  const h = await hojaHoy();
  assert.ok(!h.items.some(a => a.id === 'ordenes_revision_vieja'));
  const nd = h.no_disponibles.find(x => x.id === 'ordenes_revision_vieja');
  assert.equal(nd?.estado, 'configuracion_pendiente');
  const r = await http.get(admin, '/api/v1/inteligencia/alertas/ordenes_revision_vieja');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'CONFIGURACION_PENDIENTE');
  await diasPorAceptar(3);
  const d = await detalle('ordenes_revision_vieja');
  assert.equal(d.dias, 3);
  const f = folios(d);
  assert.ok(f.has(fol.rev3), 'enviado hace 3 días entra');
  assert.ok(!f.has(fol.rev2), 'enviado hace 2 días no entra');
  assert.ok(!f.has(fol.revCancelada), 'el cancelado no entra');
  assert.ok(d.items.find(x => x.folio === fol.rev3).dias_en_revision >= 3);
  const h2 = await hojaHoy();
  assert.ok(!h2.no_disponibles.some(x => x.id === 'ordenes_revision_vieja'));
  const item = h2.items.find(a => a.id === 'ordenes_revision_vieja');
  assert.ok(item);
  if (d.items.length < TOPE_FILAS) assert.equal(item.conteo, d.items.length);
});

test('regla inactiva no aparece; regla ausente se informa sin configurar', async () => {
  await reglas({ordenes_por_vencer: {activa: false, severidad: 'advertencia', dias: 3}, ordenes_revision_vieja: {activa: false, severidad: 'advertencia'}});
  let h = await hojaHoy();
  assert.ok(!h.items.some(a => ['ordenes_por_vencer', 'ordenes_revision_vieja'].includes(a.id)));
  assert.ok(!h.sin_configurar.some(x => ['ordenes_por_vencer', 'ordenes_revision_vieja'].includes(x.id)));
  await reglas({ordenes_por_vencer: undefined, ordenes_revision_vieja: undefined});
  h = await hojaHoy();
  const ids = h.sin_configurar.map(x => x.id);
  assert.ok(ids.includes('ordenes_por_vencer') && ids.includes('ordenes_revision_vieja'));
  assert.ok(!h.items.some(a => ['ordenes_por_vencer', 'ordenes_revision_vieja'].includes(a.id)));
  assert.equal((await http.get(admin, '/api/v1/inteligencia/alertas/ordenes_por_vencer')).status, 409);
});

test('permisos: sin acceso a Inteligencia el detalle responde 403', async () => {
  for (const tipo of ['ordenes_por_vencer', 'ordenes_revision_vieja']) {
    assert.equal((await http.get(tecnico, `/api/v1/inteligencia/alertas/${tipo}`)).status, 403, `técnico: ${tipo}`);
    assert.equal((await http.get(recepcion, `/api/v1/inteligencia/alertas/${tipo}`)).status, 403, `recepción: ${tipo}`);
  }
});
