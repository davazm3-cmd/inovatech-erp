import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {capturarOrden, config} from './helpers.js';

// Flujos reales para preparar datos de las pruebas de Inteligencia (API y recorrido de navegador): una orden hasta su UP
// liberada y un envío de Logística cargado a una ruta, siempre por las rutas de cada módulo (nunca escribiendo sus
// tablas). `ctx` = {http, S: sesiones por rol, owner: pool del propietario (solo lecturas de apoyo)}.
const L = '/api/v1/logistica';
const lab = config.labId, tz = config.laboratoryTimezone;
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
// PNG mínimo válido para la evidencia de entrega que exige Logística.
export const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
export const hoyLab = async ({owner}) => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [tz])).rows[0].d;

// Orden capturada, aprobada e incorporada, avanzada hasta Calidad y liberada: su UP queda lista para entregar.
export async function ordenLista({http, S}, customerCode = 'CLN-003') {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode, variant: 'Rebase de prótesis · EJEMPLO'});
  let d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const cot = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true}));
  d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const unitId = d.units[0].id;
  let revision = d.units[0].revision, r;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    ok(r);
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Prueba de Inteligencia (sin materiales)'}));
  return {orderId, unitId};
}
export const envio = async ({http, S}, id) => ok(await http.get(S.logistica, `${L}/envios/${id}`));
// Envío consolidado, con receta completa, sellado y ubicado; ventana de todo el día de hoy (para medir «dentro»).
export async function envioListo(ctx) {
  const {http, S} = ctx;
  const o = await ordenLista(ctx);
  const today = await hoyLab(ctx);
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o.unitId], window_date: today, window_start: '00:00', window_end: '23:59'}), 201);
  let pkg = (await envio(ctx, cr.shipment_id)).packages[0];
  for (const item of pkg.checklist.filter(i => i.required)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(ctx, cr.shipment_id)).packages[0];
  }
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: `BI-${randomUUID().slice(0, 6)}`}));
  pkg = (await envio(ctx, cr.shipment_id)).packages[0];
  const cell = ok(await http.get(S.logistica, `${L}/almacen`)).celdas.find(c => !c.blocked && c.packages.length < c.capacity);
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: cell.id}));
  return {...o, shipmentId: cr.shipment_id, packageId: pkg.id, packageCode: pkg.code};
}
// Ruta de hoy publicada con los envíos dados y cada envío cargado por el mensajero (bultos «en ruta»).
export async function rutaYCarga(ctx, shipmentIds) {
  const {http, S, owner} = ctx;
  const today = await hoyLab(ctx);
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [lab])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur'}), 201);
  for (const id of shipmentIds) ok(await http.post(S.logistica, `${L}/envios/${id}/ruta`, {expected_revision: (await envio(ctx, id)).revision, route_id: ru.route_id}));
  const route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: route.revision}));
  for (const id of shipmentIds) {
    const parada = ok(await http.get(S.logistica, `${L}/mensajero?staff_id=${courier}`)).rutas.flatMap(x => x.paradas).find(p => p.shipment_id === id);
    ok(await http.post(S.logistica, `${L}/envios/${id}/carga`, {expected_revision: parada.revision}));
  }
  return ru.route_id;
}
// Evidencia de entrega (foto/firma) adjunta al envío, como la sube Logística antes de entregar.
export async function subirEvidencia({http, S}, shipmentId) {
  const params = new URLSearchParams({entidad: 'envio', id: shipmentId, nombre: 'firma-recibe.png', visibilidad: 'operacional', categoria: 'evidencia_entrega'});
  return ok(await http.raw(S.logistica, {method: 'POST', url: `/api/v1/archivos?${params}`, payload: PNG,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}}), 201);
}
