import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario, COMANDOS_INVENTARIO, CONSULTAS_INVENTARIO} from '../src/dominio/consistencia-inventario.js';
import {registrarLecturas} from '../src/modulos/inventarios/lecturas.js';
import {registrarMaestros} from '../src/modulos/inventarios/maestros.js';
import {registrarOperaciones} from '../src/modulos/inventarios/operaciones.js';
import {registrarConteos} from '../src/modulos/inventarios/conteos.js';
import {registrarAbastecimiento} from '../src/modulos/inventarios/abastecimiento.js';
import {registrarRecall} from '../src/modulos/inventarios/recall.js';
import {registrarCustodia} from '../src/modulos/inventarios/custodia.js';
import {registrarDiferencias} from '../src/modulos/inventarios/diferencias.js';
import {registrarCargaInicial} from '../src/modulos/inventarios/carga-inicial.js';
import {registrarCorrecciones} from '../src/modulos/inventarios/correcciones.js';
import {sid} from '../src/semillas/_util.js';
import {poolRuntime} from '../src/conexiones.js';

// Consistencia de cantidades y costos de Inventarios (decisión del 2026-10-04: instalar desde cero con datos nuevos que
// permitan comprobarla). La auditoría (src/dominio/consistencia-inventario.js) se ejecuta sobre la historia sembrada, después
// de un recorrido completo con los comandos reales y frente a una inconsistencia introducida a propósito (que se revierte).
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const fallas = r => r.checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);
const auditar = async () => {
  const c = await owner.connect();
  try {return await auditarInventario(c, config);} finally {c.release();}
};

test('la historia sembrada desde cero es consistente: saldos, custodias, devoluciones, consumos, reservas, cargos y costos congelados', async () => {
  const r = await auditar();
  assert.deepEqual(fallas(r), []);
  assert.ok(r.ok);
  // La semilla procesa toda la demanda congelada de sus órdenes (las que crean otras pruebas pueden esperar al despachador).
  const sembradas = Array.from({length: 36}, (_, i) => sid(`orden:o${String(i + 1).padStart(2, '0')}`));
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND type='orden_enviada' AND published_at IS NULL
    AND order_id=ANY($2::uuid[])`, [lab, sembradas])).rows[0].n, 0, 'la semilla procesa toda la demanda congelada');
  // La semilla recorre los casos que la auditoría vigila (no hay comprobaciones vacías por falta de datos).
  const n = async sql => Number((await owner.query(sql, [lab])).rows[0].n);
  assert.ok(await n("SELECT count(*) AS n FROM stock_movements WHERE laboratory_id=$1 AND movement_type='surtido'") > 0);
  assert.ok(await n('SELECT count(*) AS n FROM inventory_consumptions WHERE laboratory_id=$1 AND delivery_movement_id IS NOT NULL') > 0, 'consumo desde la custodia');
  assert.ok(await n('SELECT count(*) AS n FROM inventory_consumptions WHERE laboratory_id=$1 AND open_unit_id IS NOT NULL') > 0, 'atribución de unidad abierta');
  assert.ok(await n("SELECT count(*) AS n FROM inventory_custody_entries WHERE laboratory_id=$1 AND kind='devuelto_up'") > 0, 'devolución por UP');
  assert.ok(await n("SELECT count(*) AS n FROM inventory_custody_entries WHERE laboratory_id=$1 AND kind='perdido'") > 0, 'pérdida de lo entregado');
  assert.ok(await n("SELECT count(*) AS n FROM inventory_delivery_returns WHERE laboratory_id=$1 AND status='registrada'") > 0, 'devolución por recibir');
  assert.ok(await n('SELECT count(*) AS n FROM inventory_quarantine_items WHERE laboratory_id=$1 AND pending>0') > 0, 'material en evaluación');
  assert.ok(await n('SELECT count(*) AS n FROM inventory_consumption_inutilizations WHERE laboratory_id=$1') > 0, 'consumo inutilizado');
  assert.ok(await n("SELECT count(*) AS n FROM stock_reservations WHERE laboratory_id=$1 AND status='faltante'") > 0, 'faltante');
  assert.ok(await n("SELECT count(*) AS n FROM business_events WHERE laboratory_id=$1 AND content->>'origin'='material_adicional'") > 0, 'material adicional');
  assert.ok(await n("SELECT count(*) AS n FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND source_promedio='entrega'") > 0, 'costo heredado de la entrega');
  // Diferencias entre lo estimado y lo consumido (D20).
  assert.ok(await n("SELECT count(*) AS n FROM inventory_demand_differences WHERE laboratory_id=$1 AND cause='menor_consumo' AND status='aceptada'") > 0, 'menor consumo aceptado');
  assert.ok(await n(`SELECT count(*) AS n FROM inventory_demand_differences WHERE laboratory_id=$1 AND cause='no_necesario' AND status='aceptada'
    AND review_result='confirmada'`) > 0, 'consumo cero confirmado por la revisión técnica');
  assert.ok(await n("SELECT count(*) AS n FROM inventory_demand_differences WHERE laboratory_id=$1 AND status='en_revision'") > 0, 'diferencia en revisión técnica');
  assert.ok(await n('SELECT count(*) AS n FROM inventory_consumptions WHERE laboratory_id=$1 AND excess_quantity>0 AND excess_reason_code IS NOT NULL') > 0, 'consumo superior con motivo');
  // Cobertura duplicada (fase 15): un consumo posterior a una aceptación, con la constancia de quien consumió (OT-0032).
  const dup = (await owner.query(`SELECT oa.folio,ml.accepted::text AS accepted,ml.accepted_effective::text AS vigente,ml.duplicated::text AS duplicada
    FROM inventory_consumptions co JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(co.laboratory_id,co.order_id)
    CROSS JOIN LATERAL inventory_material_line($1,co.work_id,co.sku_id) ml WHERE co.laboratory_id=$1 AND co.covered_accepted_quantity>0`, [lab])).rows;
  assert.deepEqual(dup, [{folio: 'OT-0032', accepted: '2.0000', vigente: '1.0000', duplicada: '1.0000'}], 'cobertura duplicada con constancia');
});

test('después de un recorrido completo con los comandos (reserva, surtido, consumo parcial y devolución del resto) la auditoría sigue limpia', async () => {
  const disco = (await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-ZIR-DISCO'", [lab])).rows[0].id;
  const hoyMas = async d => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d])).rows[0].d;
  let r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `CONSISTENCIA ${sufijo}`,
    lines: [{sku_id: disco, new_lot: {code: `CS-${sufijo}`, expires_at: await hoyMas(300)}, quantity: '4'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const lote = r.body.lines[0].lot_id;
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: '2'});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId]))
    .rows.map(x => x.id);
  const t = await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1}).tick();
  assert.equal(t.published, ids.length);
  const up = (await owner.query('SELECT id,work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  const res = (await owner.query("SELECT id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3 AND status IN ('reservada','faltante')",
    [lab, up.work_id, disco])).rows[0];
  r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote, quantity: '2'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: up.id, warehouse_id: null, lines: [{lot_id: lote, quantity: '1'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: up.id, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', motivo: 'excedente'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const a = await auditar();
  assert.deepEqual(fallas(a), []);
});

test('la auditoría detecta una inconsistencia: una salida por consumo sin su registro de consumo (y, antes de confirmar, sin costo congelado)', async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const sku = (await c.query("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code='SKU-YESO-IV'", [lab])).rows[0];
    const lote = randomUUID();
    await c.query("INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,current_date+100)", [lab, lote, sku.id, `INC-${sufijo}`]);
    const usuario = (await c.query('SELECT id FROM users WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [lab])).rows[0].id;
    const w = (await c.query('SELECT order_id,id FROM works WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [lab])).rows[0];
    await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason)
      VALUES($1,$2,$3,$4,$5,'recepcion',5,$6,$7,'inconsistencia de prueba')`, [lab, randomUUID(), sku.id, lote, PRINCIPAL, sku.unit, usuario]);
    await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,order_id,work_id,actor_id,reason)
      VALUES($1,$2,$3,$4,$5,'consumo',-2,$6,$7,$8,$9,'inconsistencia de prueba')`, [lab, randomUUID(), sku.id, lote, PRINCIPAL, sku.unit, w.order_id, w.id, usuario]);
    const r = await auditarInventario(c, config);
    assert.equal(r.ok, false);
    const codigos = r.checks.filter(x => x.level === 'error' && x.failures).map(x => x.code).sort();
    assert.deepEqual(codigos, ['CONSUMO_DIRECTO', 'COSTO_CONGELADO', 'COSTO_PROMEDIO_CANTIDAD'],
      'el consumo sin registro y, mientras la transacción no confirma, los costos sin congelar y el promedio sin esas cantidades');
  } finally {await c.query('ROLLBACK'); c.release();}
  assert.ok((await auditar()).ok, 'la base queda como estaba');
});

test('bitácora: la lista de comandos que la auditoría vigila es exactamente la de las rutas de comando de Inventarios', () => {
  const nombres = new Set();
  // La validación de la carga inicial es una consulta por POST registrada directamente en la app: no es un comando.
  const ctx = {app: {post: () => {}}, pool: null, config, read: () => {}, command: (_path, def) => nombres.add(def.name)};
  for (const registrar of [registrarLecturas, registrarMaestros, registrarOperaciones, registrarConteos, registrarAbastecimiento, registrarRecall, registrarCustodia,
    registrarDiferencias, registrarCargaInicial, registrarCorrecciones]) {
    registrar(ctx);
  }
  assert.equal(new Set([...COMANDOS_INVENTARIO,...CONSULTAS_INVENTARIO]).size,COMANDOS_INVENTARIO.length+CONSULTAS_INVENTARIO.length);
  assert.deepEqual([...COMANDOS_INVENTARIO,...CONSULTAS_INVENTARIO].sort(), [...nombres].sort());
});

test('un corte autorizado de Consumo no mueve inventario ni exige bitácora de movimiento',async()=>{
  const before=(await auditar()).checks.find(x=>x.code==='OPERACION_SIN_BITACORA').failures;
  const changes=Number((await owner.query('SELECT count(*) AS n FROM health_changes WHERE laboratory_id=$1',[lab])).rows[0].n);
  const r=await http.post(S.tecnico,'/api/v1/inventario/consumo-up/lista/consultas',{});
  assert.equal(r.status,201,JSON.stringify(r.body));
  assert.equal((await auditar()).checks.find(x=>x.code==='OPERACION_SIN_BITACORA').failures,before);
  assert.equal(Number((await owner.query('SELECT count(*) AS n FROM health_changes WHERE laboratory_id=$1',[lab])).rows[0].n),changes);
});

test('bitácora: una operación confirmada de un comando de Inventarios sin su entrada en la bitácora es una inconsistencia', async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const usuario = (await c.query('SELECT id FROM users WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [lab])).rows[0].id;
    const operacion = async (command, result) => {
      const id = randomUUID();
      await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
        VALUES($1,$2,$3,$4,$5,'confirmed',201,$6)`, [lab, usuario, id, command, `prueba-${id}`, {operation_id: id, ...result}]);
      return id;
    };
    const sinBitacora = await operacion('registrarMerma', {});
    await operacion('registrarMerma', {semilla: true});
    const conBitacora = await operacion('transferirMaterial', {});
    await c.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
      VALUES($1,$2,$3,$4,'inventarios','transferencia',NULL,'transferencia_registrada','{}')`, [lab, randomUUID(), usuario, conBitacora]);
    const r = await auditarInventario(c, config, {costos: false});
    const x = r.checks.find(k => k.code === 'OPERACION_SIN_BITACORA');
    assert.equal(x.failures, 1, 'ni la historia sembrada ni la operación con bitácora cuentan');
    assert.equal(x.examples[0].operation_id, sinBitacora);
    assert.match(x.examples[0].ref, /^registrarMerma · \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    assert.equal(r.ok, false);
  } finally {await c.query('ROLLBACK'); c.release();}
});
