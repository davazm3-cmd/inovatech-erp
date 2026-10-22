import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config} from './helpers.js';

// Decisión de David (2026-10-22): una orden con material del dentista en su revisión vigente no se entrega por el tablero
// (409 MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO); se entrega por Logística. Este ayudante recorre el camino real, sin atajos:
// envío con las UP listas de la orden, resultado por pieza, empaque, sello y ubicación de cada bulto, ruta publicada,
// carga y entrega con evidencia. Entrega el mismo contrato de respuesta que el tablero en lo que importa a las pruebas:
// UP y orden quedan entregadas, con sus etiquetas y trabajos.
const L = '/api/v1/logistica';
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

const ok = (r, que, status = 200) => {assert.equal(r.status, status, `${que}: ${JSON.stringify(r.body)}`); return r.body;};

/** ¿La orden tiene piezas del dentista en su revisión vigente? (misma consulta que la regla del tablero) */
export async function ordenConMaterial(orderId) {
  return (await owner.query(`SELECT count(*)::int AS n FROM orders o JOIN order_sent_items e ON (e.laboratory_id,e.order_id,e.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, orderId])).rows[0].n > 0;
}

/**
 * Entrega por Logística todas las UP listas de la orden. `http` es el cliente de pruebas y `logistica` la sesión con permisos de Logística.
 * `resultado` es «va_en_trabajo» o «regresa» (o una función (item) => resultado) y se aplica a cada pieza. Devuelve el cuerpo de la entrega.
 */
export async function entregarPorLogistica(http, logistica, orderId, {recibe = 'Recepción de la clínica (prueba)', resultado = 'va_en_trabajo', motivoPruebas} = {}) {
  const units = (await owner.query(`SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND status='lista' ORDER BY unit_number`, [config.labId, orderId])).rows.map(u => u.id);
  assert.ok(units.length, `entregarPorLogistica: la orden ${orderId} no tiene UP listas`);
  const envio = async id => ok(await http.get(logistica, `${L}/envios/${id}`), 'lectura del envío');
  const hoy = (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;

  const cr = ok(await http.post(logistica, `${L}/envios`, {unit_ids: units, window_date: hoy, window_start: '16:00', window_end: '18:00'}), 'crear envío', 201);
  const shipmentId = cr.shipment_id;

  // Resultado por pieza de la revisión vigente.
  const piezas = (await envio(shipmentId)).material.flatMap(o => o.material_regreso.map(p => ({order_id: o.order_id ?? orderId, item_no: p.item_no, item: p})));
  if (piezas.length) {
    const items = piezas.map(p => ({order_id: p.order_id, item_no: p.item_no, outcome: typeof resultado === 'function' ? resultado(p.item) : resultado}));
    ok(await http.post(logistica, `${L}/envios/${shipmentId}/material-regreso`, {expected_revision: (await envio(shipmentId)).revision, items}), 'material de regreso');
  }

  // Empaque, sello y ubicación de cada bulto (una celda libre por bulto; las celdas son de capacidad 1 en la base común).
  const bultos = (await envio(shipmentId)).packages.map(p => p.id);
  for (const bultoId of bultos) {
    let pkg = (await envio(shipmentId)).packages.find(p => p.id === bultoId);
    for (const item of pkg.checklist.filter(i => i.required)) {
      ok(await http.post(logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}), 'receta de empaque');
      pkg = (await envio(shipmentId)).packages.find(p => p.id === bultoId);
    }
    ok(await http.post(logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: `T-${randomUUID().slice(0, 6)}`}), 'sello');
    pkg = (await envio(shipmentId)).packages.find(p => p.id === bultoId);
    const almacen = ok(await http.get(logistica, `${L}/almacen`), 'almacén');
    const celda = almacen.celdas.find(c => !c.blocked && c.packages.length < c.capacity);
    assert.ok(celda, 'entregarPorLogistica: no queda una celda libre en el almacén de pruebas');
    ok(await http.post(logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: celda.id}), 'ubicación');
  }

  // Ruta propia publicada, carga, evidencia y entrega.
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(logistica, `${L}/rutas`, {route_date: hoy, courier_staff_id: courier, zone_code: 'sur'}), 'crear ruta', 201);
  ok(await http.post(logistica, `${L}/envios/${shipmentId}/ruta`, {expected_revision: (await envio(shipmentId)).revision, route_id: ru.route_id}), 'asignar ruta');
  const rutas = ok(await http.get(logistica, `${L}/rutas`), 'rutas').rutas;
  ok(await http.post(logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: rutas.find(x => x.id === ru.route_id).revision}), 'publicar ruta');
  ok(await http.post(logistica, `${L}/envios/${shipmentId}/carga`, {expected_revision: (await envio(shipmentId)).revision}), 'carga');
  ok(await http.raw(logistica, {method: 'POST', url: `/api/v1/archivos?${new URLSearchParams({entidad: 'envio', id: shipmentId, nombre: 'firma-recibe.png', visibilidad: 'operacional', categoria: 'evidencia_entrega'})}`,
    payload: PNG, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}}), 'evidencia', 201);
  const cuerpo = {expected_revision: (await envio(shipmentId)).revision, received_by: recibe, ...(motivoPruebas ? {motivo_pruebas: motivoPruebas} : {})};
  let r = await http.post(logistica, `${L}/envios/${shipmentId}/entrega`, cuerpo);
  if (r.status === 422 && r.body?.code === 'AVISO_SIN_MOTIVO' && !motivoPruebas) {
    r = await http.post(logistica, `${L}/envios/${shipmentId}/entrega`, {...cuerpo, motivo_pruebas: 'Entregar con prueba SINTÉTICA abierta'});
  }
  return {status: r.status, body: r.body, shipmentId};
}
