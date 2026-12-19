import {almacenPredeterminado} from '../../almacen.js';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, notify, isoText, atText, cursorFor, page, cursorParam, limitParam, AT, ID,
  quantity, positiveQuantity, labScope} from '../../comun.js';
import {MODULO, LEER, verCostos, verPacientes, folio, fechaLaboratorio, metodoCosteo, bloquearClaves, disponibilidad, loteEnAlmacen, almacenActivo,
  compara, calcula, insertarMovimiento, existeActivo, codigoCatalogo, unidadProduccion, avisarReorden, avisarMaterialPorFaltar, heldSql, enCuarentenaSql, estadoSql,
  ESTADOS_PERDIDA, proyeccionMaterialValida, exigirPiezaEntera, loteEnRevision, ocultosPorConteo} from '../../dominio/inventarios.js';
import {anotar, moverCustodia, reponerNecesidad, diferenciaPorExcedente, consumoDeCustodia, exigirSinRestricciones, NECESIDAD_SQL} from '../../dominio/custodia.js';
import {excesoDeConsumo, motivoDeExceso, constanciaDeCobertura} from '../../dominio/diferencias.js';
import {degradarReservas} from '../../dominio/reservas.js';
import {liberarPorMaterial} from '../../dominio/espera-material.js';
import {crearCacheLectura,frescuraDeLista,congelarLectura} from '../../dominio/salud-cache.js';
import {opcionesLista} from '../../dominio/marca-autor.js';
import {crearTrazaFases} from '../../dominio/p7-phase-trace.js';
import {unidadesConsumoSql} from '../../dominio/consumo-unidades.js';
import {unidadesConsumoIncrementales,verificarConsumo} from '../../dominio/consumo-incremental.js';
import {guardarConsulta,paginaConsulta} from '../../consultas-lectura.js';
import {compactarBloqueOrdenes,expandirBloqueOrdenes} from '../../dominio/corte-ordenes.js';
import {fechaDiaTexto, fechaDiaTextoSql} from '../../../../../shared/fechas-texto.js';

// Operaciones que mueven existencia (transferencia, merma/baja, consumo y devolución por UP, unidades abiertas) o la
// retienen (cuarentena, bloqueo, dañado), y las acciones sobre reservas heredadas. Protocolo de cada comando:
// lectura sin bloqueo → bloquearClaves (orden global) → fecha del laboratorio → validaciones definitivas → movimientos.
const idParam = z.strictObject({id: uuid});
const dia = z.iso.date();
// CX-02 (David, 2026-10-30; D6 opción B): el traspaso entre almacenes lo hace solo Almacén (inventario.ajustar); Coordinación, que
// surte y devuelve (inventario.surtir), no traspasa; el técnico consume libre (produccion.operar).
const CONSUMIR = ['inventario.surtir', 'produccion.operar'];
const AJUSTAR = ['inventario.ajustar'];

const sumar = async (c, valores) => calcula(c, `coalesce((SELECT sum(v::numeric) FROM unnest($1::text[]) v),0)::numeric(14,4)`, [valores]);
const motivoCodigo = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);

// Verificación de cobertura por clave (almacén, SKU), igual que el surtido heredado: R = parte que consume una reserva
// protegida de ese mismo almacén; F = parte que sale de existencia libre. Se exige F ≤ max(0, E − C) y E − R − F ≥ C − R.
async function verificarCobertura(c, config, warehouseId, fecha, partes) {
  if (!partes.length) return;
  const disp = await disponibilidad(c, config, warehouseId, partes.map(p => p.sku_id), fecha);
  for (const p of partes) {
    const d = disp.get(p.sku_id);
    const ok = (await c.query(`SELECT ($4::numeric<=greatest(0,$1::numeric-$2::numeric)) AND ($1::numeric-$3::numeric-$4::numeric>=$2::numeric-$3::numeric) AS ok`,
      [d.e, d.c, p.r, p.f])).rows[0].ok;
    if (!ok) fail(409, 'COBERTURA_INSUFICIENTE', `${p.code ?? p.sku_id}: utilizable ${d.e}, comprometido ${d.c}; la salida dejaría sin cobertura reservas protegidas o excede la existencia libre`);
  }
}

// Consumo de material para una UP: valida lotes, aplica primero a la reserva abierta del trabajo (mismo SKU) y deja el
// resto como consumo adicional sobre existencia libre. Devuelve las líneas registradas.
async function aplicarConsumo(c, config, {up, warehouse, lineas, auth, key, extra = {}}) {
  const loteIds = lineas.map(l => l.lot_id);
  if (new Set(loteIds).size !== loteIds.length) fail(422, 'DATOS_INVALIDOS', 'lote repetido en el consumo');
  // El trabajo se bloquea antes que las claves de existencia (como el surtido): el consumo queda en la versión vigente del
  // trabajo sin cruzarse con una corrección concurrente.
  await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, up.work_id]);
  const lotes = new Map((await c.query('SELECT l.id,l.sku_id,s.unit,s.code FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.id=ANY($2::uuid[])',
    [config.labId, loteIds])).rows.map(r => [r.id, r]));
  for (const id of loteIds) if (!lotes.has(id)) fail(422, 'DATOS_INVALIDOS', `lote ${id} inexistente`);
  // D5: sin unidad abierta, una pieza entera no se consume en fracciones.
  if (!extra.open_unit_id) for (const l of lineas) await exigirPiezaEntera(c, config, {skuId: lotes.get(l.lot_id).sku_id, quantity: l.quantity});
  const skuIds = [...new Set([...lotes.values()].map(l => l.sku_id))];
  const pre = (await c.query(`SELECT id,sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=ANY($3::uuid[])
    AND status IN ('reservada','faltante')`, [config.labId, up.work_id, skuIds])).rows;
  await bloquearClaves(c, config, [...skuIds.map(s => ({sku_id: s, warehouse_id: warehouse.id})), ...pre.map(r => ({sku_id: r.sku_id, warehouse_id: r.warehouse_id}))]);
  const fecha = await fechaLaboratorio(c, config);
  const reservas = (await c.query(`SELECT id,sku_id,warehouse_id,status,(quantity-fulfilled)::text AS pending FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2
    AND sku_id=ANY($3::uuid[]) AND status IN ('reservada','faltante') ORDER BY id FOR UPDATE`, [config.labId, up.work_id, skuIds])).rows;
  // Validación de cada lote en el almacén de salida.
  const info = new Map();
  for (const l of lineas) {
    const r = await loteEnAlmacen(c, config, l.lot_id, warehouse.id, fecha);
    if (!r.sku_active) fail(409, 'ARTICULO_INACTIVO', `el artículo ${r.sku_code} está inactivo`);
    if (r.en_cuarentena) fail(409, 'MATERIAL_EN_EVALUACION', `el lote ${r.code} está en un almacén de cuarentena: solo sale por la evaluación de Calidad o la baja de lo no apto`);
    if (r.retenido) fail(409, 'LOTE_RETENIDO', `el lote ${r.code} tiene una retención activa (${r.retenciones})`);
    if (!r.vigente) fail(409, 'LOTE_NO_ELEGIBLE', `el lote ${r.code} ${r.expires_at ? `venció el ${fechaDiaTexto(r.expires_at)}` : 'no tiene fecha de vencimiento'} (fecha del laboratorio ${fechaDiaTexto(fecha)})`);
    if (!(await compara(c, l.quantity, '<=', r.on_hand))) fail(409, 'EXISTENCIA_INSUFICIENTE', `lote ${r.code}: solicitado ${l.quantity}, existencia ${r.on_hand}`);
    info.set(l.lot_id, r);
  }
  // Reparto por SKU: reserva abierta del trabajo (mismo almacén primero) y verificación de cobertura.
  const partes = [], aplicar = new Map();
  for (const skuId of skuIds) {
    const delSku = lineas.filter(l => info.get(l.lot_id).sku_id === skuId);
    const total = await sumar(c, delSku.map(l => l.quantity));
    const reserva = reservas.find(r => r.sku_id === skuId && r.warehouse_id === warehouse.id) ?? reservas.find(r => r.sku_id === skuId) ?? null;
    const aplicado = reserva ? await calcula(c, 'least($1::numeric,$2::numeric)::numeric(14,4)', [total, reserva.pending]) : '0.0000';
    const protegido = reserva && reserva.warehouse_id === warehouse.id && reserva.status === 'reservada' ? aplicado : '0.0000';
    partes.push({sku_id: skuId, code: info.get(delSku[0].lot_id).sku_code, r: protegido, f: await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [total, protegido])});
    aplicar.set(skuId, {reserva, restante: aplicado});
  }
  await verificarCobertura(c, config, warehouse.id, fecha, partes);
  const registradas = [];
  for (const l of lineas) {
    const r = info.get(l.lot_id), a = aplicar.get(r.sku_id);
    // D20: la parte que excede el estimado de la línea lleva un motivo del catálogo (E5-2); la que cubre lo aceptado como
    // diferencia exige la constancia de quien consume (regla 8). La atribución de una unidad abierta es una estimación de
    // rendimiento (D7 sin decidir) y no se compara con el estimado.
    const ex = extra.open_unit_id ? {exceso: '0', cubierto: '0'} : await excesoDeConsumo(c, config, {workId: up.work_id, skuId: r.sku_id, quantity: l.quantity});
    const motivo = await motivoDeExceso(c, config, {exceso: ex.exceso, motivo: extra.excess_reason_code ?? null, sku: {code: r.sku_code, unit: r.unit},
      estimado: ex.estimated});
    const cubierto = await constanciaDeCobertura(c, config, {cubierto: ex.cubierto, confirmado: extra.acknowledge_accepted_difference === true,
      sku: {code: r.sku_code, unit: r.unit}, workId: up.work_id, skuId: r.sku_id, auth});
    const porReserva = a.reserva ? await calcula(c, 'least($1::numeric,$2::numeric)::numeric(14,4)', [l.quantity, a.restante]) : '0.0000';
    if (a.reserva) a.restante = await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [a.restante, porReserva]);
    const mov = await insertarMovimiento(c, config, {type: 'consumo', sku_id: r.sku_id, lot_id: l.lot_id, warehouse_id: warehouse.id, quantity: `-${l.quantity}`,
      unit: r.unit, order_id: up.order_id, work_id: up.work_id, actor: auth.user_id, operation: key,
      reason: `consumo ${up.code}${extra.open_unit_folio ? ` · ${extra.open_unit_folio}` : ''}${extra.rework_code ? ` · retrabajo ${extra.rework_code}` : ''}`});
    const id = randomUUID();
    const exceso = motivo ? ex.exceso : '0.0000';
    const numero = (await c.query(`INSERT INTO inventory_consumptions(laboratory_id,id,movement_id,order_id,work_id,production_unit_id,sku_id,lot_id,warehouse_id,unit,quantity,
      reservation_id,applied_to_reservation,station_id,staff_id,rework_id,open_unit_id,pieces,note,created_by,operation_id,excess_quantity,excess_reason_code,
      covered_accepted_quantity)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::numeric,$12,$13::numeric,$14,$15,$16,$17,$18::numeric,$19,$20,$21,$22::numeric,$23,$24::numeric)
      RETURNING ${folio('CON', 'number')} AS folio`,
    [config.labId, id, mov.id, up.order_id, up.work_id, up.id, r.sku_id, l.lot_id, warehouse.id, r.unit, l.quantity, a.reserva?.id ?? null, porReserva,
      extra.station_id ?? null, extra.staff_id ?? null, extra.rework_id ?? null, extra.open_unit_id ?? null, extra.pieces ?? null, extra.note ?? null, auth.user_id, key,
      exceso, motivo, cubierto])).rows[0].folio;
    registradas.push({consumption_id: id, folio: numero, movement_id: mov.id, sku_id: r.sku_id, sku_code: r.sku_code, lot_id: l.lot_id, lot_code: r.code,
      quantity: (await calcula(c, '$1::numeric(14,4)', [l.quantity])), unit: r.unit, applied_to_reservation: porReserva, reservation_id: a.reserva?.id ?? null,
      excess_quantity: await calcula(c, '$1::numeric(14,4)', [exceso]), excess_reason_code: motivo, covered_accepted_quantity: cubierto});
  }
  const reservasActualizadas = [];
  for (const [skuId, a] of aplicar) {
    if (!a.reserva) continue;
    const total = await sumar(c, registradas.filter(x => x.sku_id === skuId).map(x => x.applied_to_reservation));
    if (!(await compara(c, total, '>', '0'))) continue;
    const row = (await c.query(`UPDATE stock_reservations SET fulfilled=fulfilled+$3::numeric,status=CASE WHEN fulfilled+$3::numeric=quantity THEN 'surtida' ELSE status END
      WHERE laboratory_id=$1 AND id=$2 RETURNING id,fulfilled::text AS fulfilled,quantity::text AS quantity,status`, [config.labId, a.reserva.id, total])).rows[0];
    reservasActualizadas.push({reservation_id: row.id, fulfilled: row.fulfilled, quantity: row.quantity, status: row.status});
  }
  return {fecha, lineas: registradas, reservas: reservasActualizadas, claves: skuIds.map(s => ({sku_id: s, warehouse_id: warehouse.id}))};
}

// Consumo desde la custodia de producción del trabajo (040): descuenta de lo asignado (por orden de entrega) sin movimiento de
// almacén; el registro de consumo se liga a su entrega y queda valorado al costo de esa entrega. No toca reservas: la entrega
// ya las atendió. Orden de bloqueo común: trabajo → custodias.
async function consumirDeCustodia(c, config, {up, lineas, auth, key, extra = {}}) {
  const loteIds = lineas.map(l => l.lot_id);
  if (new Set(loteIds).size !== loteIds.length) fail(422, 'DATOS_INVALIDOS', 'lote repetido en el consumo');
  await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, up.work_id]);
  const filas = (await c.query(`SELECT k.delivery_movement_id,k.sku_id,k.lot_id,k.warehouse_id,k.unit,k.assigned::text AS assigned,l.code AS lot_code,s.code AS sku_code
    FROM inventory_delivery_custody k JOIN stock_lots l ON (l.laboratory_id,l.id)=(k.laboratory_id,k.lot_id) JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id)
    WHERE k.laboratory_id=$1 AND k.work_id=$2 AND k.lot_id=ANY($3::uuid[]) ORDER BY k.delivery_movement_id FOR UPDATE OF k`, [config.labId, up.work_id, loteIds])).rows;
  const registradas = [];
  for (const l of lineas) {
    await exigirPiezaEntera(c, config, {lotId: l.lot_id, quantity: l.quantity}); // D5: la fracción solo sale de una unidad abierta
    // Lo entregado de un lote que después venció o quedó retenido (recall, bloqueo, dañado) no se consume: Calidad lo evalúa.
    await exigirSinRestricciones(c, config, {lotId: l.lot_id, accion: 'no se registra su consumo; Calidad lo evalúa (no apto) o Almacén lo resuelve'});
    const delLote = filas.filter(k => k.lot_id === l.lot_id);
    const asignado = await sumar(c, delLote.map(k => k.assigned));
    if (!(await compara(c, l.quantity, '<=', asignado))) {
      fail(409, 'CUSTODIA_INSUFICIENTE', `en custodia del trabajo para ${up.code}${delLote[0] ? ` (lote ${delLote[0].lot_code})` : ''}: ${asignado}; se pidieron ${l.quantity}`);
    }
    let resta = await calcula(c, '$1::numeric(14,4)', [l.quantity]);
    for (const k of delLote) {
      if (!(await compara(c, resta, '>', '0'))) break;
      const x = await calcula(c, 'least($1::numeric,$2::numeric)::numeric(14,4)', [k.assigned, resta]);
      if (!(await compara(c, x, '>', '0'))) continue;
      const r0 = await consumoDeCustodia(c, config, {k: {...k, order_id: up.order_id, work_id: up.work_id}, quantity: x, up, extra,
        nota: `consumo de ${up.code}${extra.rework_code ? ` · retrabajo ${extra.rework_code}` : ''}`, auth, key});
      const {consumption_id: id, folio: numero, fila} = r0;
      k.assigned = fila.assigned;
      resta = await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [resta, x]);
      registradas.push({consumption_id: id, folio: numero, movement_id: null, delivery_movement_id: k.delivery_movement_id, sku_id: k.sku_id, sku_code: k.sku_code,
        lot_id: k.lot_id, lot_code: k.lot_code, quantity: x, unit: k.unit, applied_to_reservation: '0.0000', reservation_id: null,
        excess_quantity: r0.excess_quantity, excess_reason_code: r0.excess_reason_code, covered_accepted_quantity: r0.covered_accepted_quantity});
    }
  }
  return registradas;
}

const consumoReceipt = receiptFrom({operation_id: z.string(), unit_id: z.string(), unit_code: z.string(),
  lines: z.array(z.object({consumption_id: z.string(), folio: z.string(), movement_id: z.string().nullable(), sku_code: z.string(), lot_code: z.string(), quantity: z.string(),
    unit: z.string(), applied_to_reservation: z.string(), delivery_movement_id: z.string().nullable().optional(), excess_quantity: z.string().optional(),
    excess_reason_code: z.string().nullable().optional(), covered_accepted_quantity: z.string().optional()})), reservations: z.array(z.object({reservation_id: z.string(), fulfilled: z.string(), quantity: z.string(), status: z.string()})),
  open_unit_id: z.string().nullable(), remaining: z.string().nullable()});

// Lectura de Consumo por UP lista para publicar: el texto completo y los bloques de 50 filas de la consulta paginada.
// Materiales de Consumo por trabajo (LIS-30, sprint 3 de Consumo): las mismas expresiones que la consulta completa de
// `producirConsumo`, agrupadas por trabajo para reutilizarlas entre producciones (dominio/consumo-incremental.js).
// Por trabajo: sus filas en el orden de la completa (código de artículo), su costo redondeado, las sumas sin redondear
// (costo y retrabajo) y cuántos cargos tiene, para recomponer KPI y estaciones con aritmética exacta de PostgreSQL, y sus
// lotes consumidos. `metodo` nulo deja los costos nulos, como la completa.
const materialesPorTrabajoSql=metodo=>`WITH
      ch AS MATERIALIZED (SELECT work_id,sku_id,lot_id,quantity,unit_cost,rework_id FROM inventory_material_charges($1,$3::text,NULL)
        WHERE work_id=ANY($2::uuid[])),
      mv AS MATERIALIZED (SELECT work_id,sku_id,lot_id,movement_type,quantity FROM stock_movements WHERE laboratory_id=$1
        AND work_id=ANY($2::uuid[]) AND movement_type IN ('surtido','devolucion')),
      co AS MATERIALIZED (SELECT work_id,sku_id,lot_id,quantity,rework_id FROM inventory_consumptions_net
        WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[])),
      cu AS (SELECT work_id,sku_id,sum(assigned+pending+in_return+rejected) AS q FROM inventory_delivery_custody
        WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[]) GROUP BY work_id,sku_id),
      dem AS (SELECT work_id,sku_id,sum(quantity) FILTER (WHERE status<>'cancelada') AS demanda,string_agg(DISTINCT status,',') AS statuses
        FROM stock_reservations WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[]) GROUP BY work_id,sku_id),
      mg AS (SELECT work_id,sku_id,-sum(quantity) FILTER (WHERE movement_type='surtido') AS surtido,
        sum(quantity) FILTER (WHERE movement_type='devolucion') AS devuelto FROM mv GROUP BY work_id,sku_id),
      cg AS (SELECT work_id,sku_id,sum(quantity) AS consumo,sum(quantity) FILTER (WHERE rework_id IS NOT NULL) AS retrabajo
        FROM co GROUP BY work_id,sku_id),
      chg AS (SELECT work_id,sku_id,sum(quantity) AS neto,round(sum(quantity*unit_cost),2)::text AS costo,
        round(sum(quantity*unit_cost) FILTER (WHERE rework_id IS NOT NULL),2)::text AS costo_retrabajo FROM ch GROUP BY work_id,sku_id),
      lk AS (SELECT work_id,sku_id,lot_id FROM mv UNION SELECT work_id,sku_id,lot_id FROM co),
      lots AS (SELECT lk.work_id,lk.sku_id,array_agg(DISTINCT l.code ORDER BY l.code) AS codes FROM lk
        JOIN stock_lots l ON l.laboratory_id=$1 AND l.id=lk.lot_id GROUP BY lk.work_id,lk.sku_id),
      keys AS (SELECT work_id,sku_id FROM mv UNION SELECT work_id,sku_id FROM dem UNION SELECT work_id,sku_id FROM co UNION SELECT work_id,sku_id FROM ch),
      materiales AS (SELECT k.work_id,k.sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,dem.demanda::text AS demand,dem.statuses AS reservation_status,
        coalesce(mg.surtido,0)::numeric(14,4)::text AS surtido,coalesce(cg.consumo,0)::numeric(14,4)::text AS consumo,
        coalesce(mg.devuelto,0)::numeric(14,4)::text AS devuelto,coalesce(cu.q,0)::numeric(14,4)::text AS en_custodia,
        coalesce(chg.neto,0)::numeric(14,4)::text AS neto,coalesce(cg.retrabajo,0)::numeric(14,4)::text AS retrabajo,lots.codes AS lots,
        ${metodo ? 'chg.costo,chg.costo_retrabajo' : 'NULL::text AS costo,NULL::text AS costo_retrabajo'}
        FROM keys k JOIN skus s ON (s.laboratory_id,s.id)=($1,k.sku_id) LEFT JOIN dem USING(work_id,sku_id)
        LEFT JOIN cu USING(work_id,sku_id) LEFT JOIN mg USING(work_id,sku_id) LEFT JOIN cg USING(work_id,sku_id)
        LEFT JOIN chg USING(work_id,sku_id) LEFT JOIN lots USING(work_id,sku_id)),
      pw AS (SELECT work_id,jsonb_agg(m ORDER BY m.sku_code,m.work_id) AS mats FROM materiales m GROUP BY work_id),
      cw AS (SELECT work_id,round(sum(quantity*unit_cost),2)::text AS costo,sum(quantity*unit_cost)::text AS suma,
        (sum(quantity*unit_cost) FILTER (WHERE rework_id IS NOT NULL))::text AS retrabajo,count(*)::int AS cargos FROM ch GROUP BY work_id),
      lw AS (SELECT work_id,array_agg(DISTINCT lot_id) AS lotes FROM inventory_consumptions_net
        WHERE laboratory_id=$1 AND quantity>0 AND lot_id IS NOT NULL AND work_id=ANY($2::uuid[]) GROUP BY work_id)
      SELECT w.work_id,coalesce(pw.mats,'[]'::jsonb) AS mats,cw.costo,cw.suma,cw.retrabajo,coalesce(cw.cargos,0) AS cargos,
        coalesce(lw.lotes,'{}'::uuid[]) AS lotes
      FROM unnest($2::uuid[]) w(work_id) LEFT JOIN pw USING(work_id) LEFT JOIN cw USING(work_id) LEFT JOIN lw USING(work_id)`;
// KPI y costo por estación con las sumas por trabajo: cada UP suma las de su trabajo, igual que la unión UP × cargos.
const KPI_POR_TRABAJO_SQL=`WITH w AS (SELECT * FROM unnest($2::uuid[],$3::numeric[],$4::numeric[]) x(work_id,suma,retrabajo))
  SELECT (SELECT to_jsonb(k) FROM (SELECT round(sum(w.suma) FILTER (WHERE pu.status IN ('en_flujo','lista')),2)::text AS en_proceso,
      round(sum(w.suma),2)::text AS total,round(sum(w.retrabajo),2)::text AS retrabajo,count(DISTINCT pu.id)::int AS ups_con_material
    FROM production_units pu JOIN w ON w.work_id=pu.work_id WHERE pu.laboratory_id=$1 AND pu.work_id=ANY($5::uuid[])) k) AS kpi,
    coalesce((SELECT jsonb_agg(e.payload ORDER BY e.ordinal) FROM (SELECT s.ordinal,
      jsonb_build_object('code',s.code,'label',s.label,'costo',round(sum(w.suma),2)::text) AS payload
      FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id) JOIN w ON w.work_id=pu.work_id
      WHERE pu.laboratory_id=$1 AND pu.work_id=ANY($5::uuid[]) AND pu.status IN ('en_flujo','lista') GROUP BY s.code,s.label,s.ordinal) e),'[]'::jsonb) AS estaciones`;

function empaquetarConsumo(datos,vence,desde) {
  const {items:filas,...summary}=datos;
  const encodedChunks=Array.from({length:Math.ceil(filas.length/50)},(_,i)=>compactarBloqueOrdenes(filas.slice(i*50,(i+1)*50)));
  return congelarLectura({__vence_ms:vence,__desde_ms:desde,texto:JSON.stringify(datos),
    paginado:{summary,totalItems:filas.length,chunkSize:50,encodedChunks}});
}
// Quien no ve costos recibe la lectura producida con costos sin ellos: lo mismo que su cálculo directo con método nulo
// (costos de UP y materiales nulos, sin indicadores de costo ni costo por estación). Una derivación por lectura publicada.
const lecturasSinCostos=new WeakMap();
function sinCostosConsumo(value) {
  let derivada=lecturasSinCostos.get(value);
  if(derivada)return derivada;
  const d=JSON.parse(value.texto);
  derivada=empaquetarConsumo({...d,costs:{visible:false,method:null,pending:false},
    kpis:{...d.kpis,costo_en_proceso:null,costo_total:null,costo_retrabajo:null,ups_con_material:null},by_station:[],
    items:d.items.map(i=>({...i,cost:null,materials:i.materials.map(m=>({...m,costo:null,costo_retrabajo:null}))}))},
  value.__vence_ms,value.__desde_ms);
  lecturasSinCostos.set(value,derivada);
  return derivada;
}

export function registrarOperaciones({read, command, config, app}) {
  // Refrescable (sprint 4a): el productor solo usa el cliente y el contexto que recibe.
  // LIS-30 (David, 2026-11-20): la lista de Consumo UP acepta una foto de hasta 30 s; los formularios que eligen la UP
  // (GET /consumo-up) siguen exactos.
  const leerConsumo=crearCacheLectura({nombre:'consumo',limite:2,vigencia:value=>value.__vence_ms,vigenciaDesde:value=>value.__desde_ms,
    refrescables:app?.lecturasRefrescables??null,...frescuraDeLista(config)});
  // ¿Cerrar esta unidad abierta registraría una merma? Mismo cálculo que el cierre: 1 − (consumos + pérdidas) > 0.
  // Una unidad inexistente o ya cerrada devuelve falso: el cierre responde su propio 404/409.
  const remanenteGeneraMerma = async (c, id) => (await c.query(`SELECT (1-(coalesce((SELECT sum(quantity) FROM inventory_consumptions_net
      WHERE laboratory_id=$1 AND open_unit_id=$2),0)+coalesce((SELECT sum(quantity) FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2),0)))>0 AS merma
    FROM inventory_open_units WHERE laboratory_id=$1 AND id=$2 AND status='abierta'`, [config.labId, id])).rows[0]?.merma === true;
  // ── Traspasos ── Bodega única (David, 2026-12-15): ya no se traspasa entre almacenes; los traspasos anteriores quedan
  // solo para consulta.
  read('/api/v1/inventario/transferencias', LEER, async (c, req) => {
    const q = parse(z.strictObject({lot_id: uuid.optional(), limit: limitParam(200, 50)}), req.query ?? {});
    const items = (await c.query(`SELECT t.id,${folio('TR', 't.number')} AS folio,${isoText('t.created_at')} AS at,t.purpose,t.reason,t.quantity::text AS quantity,t.unit,
        s.code AS sku_code,s.display_name AS sku_name,l.code AS lot_code,fw.code AS from_code,tw.code AS to_code,u.display_name AS actor
      FROM inventory_transfers t JOIN skus s ON (s.laboratory_id,s.id)=(t.laboratory_id,t.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(t.laboratory_id,t.lot_id)
      JOIN warehouses fw ON (fw.laboratory_id,fw.id)=(t.laboratory_id,t.from_warehouse_id) JOIN warehouses tw ON (tw.laboratory_id,tw.id)=(t.laboratory_id,t.to_warehouse_id)
      JOIN users u ON (u.laboratory_id,u.id)=(t.laboratory_id,t.created_by) WHERE t.laboratory_id=$1 AND ($2::uuid IS NULL OR t.lot_id=$2)
      ORDER BY t.created_at DESC LIMIT $3`, [config.labId, q.lot_id ?? null, q.limit])).rows;
    return {items};
  });

  // ── Retenciones de lote ─────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/retenciones', LEER, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum(['activas', 'liberadas', 'todas']).optional().default('activas'), lot_id: uuid.optional()}), req.query ?? {});
    const items = (await c.query(`SELECT h.id,${folio('RET', 'h.number')} AS folio,h.kind,h.reason,h.lot_id,l.code AS lot_code,s.code AS sku_code,s.display_name AS sku_name,
        h.warehouse_id,w.code AS warehouse_code,h.recall_id,${folio('RC', 'rc.number')} AS recall_folio,${isoText('h.created_at')} AS created_at,cu.display_name AS created_by,
        ${isoText('h.released_at')} AS released_at,ru.display_name AS released_by,h.release_reason
      FROM inventory_lot_holds h JOIN stock_lots l ON (l.laboratory_id,l.id)=(h.laboratory_id,h.lot_id) JOIN skus s ON (s.laboratory_id,s.id)=(h.laboratory_id,h.sku_id)
      LEFT JOIN warehouses w ON (w.laboratory_id,w.id)=(h.laboratory_id,h.warehouse_id) LEFT JOIN inventory_recalls rc ON (rc.laboratory_id,rc.id)=(h.laboratory_id,h.recall_id)
      JOIN users cu ON (cu.laboratory_id,cu.id)=(h.laboratory_id,h.created_by) LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=(h.laboratory_id,h.released_by)
      WHERE h.laboratory_id=$1 AND ($2='todas' OR ($2='activas')=(h.released_at IS NULL)) AND ($3::uuid IS NULL OR h.lot_id=$3)
      ORDER BY h.created_at DESC LIMIT 500`, [config.labId, q.estado, q.lot_id ?? null])).rows;
    return {items};
  });

  command('/api/v1/inventario/retenciones', {
    name: 'retenerLote', permissions: AJUSTAR,
    schema: z.strictObject({lot_id: uuid, warehouse_id: uuid.nullable(), kind: z.enum(['cuarentena', 'bloqueo', 'danado']), reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), hold_id: z.string(), folio: z.string(), kind: z.string(), reservations_short: z.number()}),
    execute: async ({client: c, auth, key, body}) => {
      // A1: el lote se bloquea antes de leer sus almacenes y la retención previa. Dos retenciones del mismo lote se
      // serializan aquí (sin existencias no hay claves que las ordenen); el índice único de la 234 lo repite la base.
      const lot = (await c.query('SELECT id,sku_id,code FROM stock_lots WHERE laboratory_id=$1 AND id=$2 FOR NO KEY UPDATE', [config.labId, body.lot_id])).rows[0];
      if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
      if (body.warehouse_id) await almacenActivo(c, config, body.warehouse_id);
      const almacenes = body.warehouse_id ? [body.warehouse_id] : (await c.query('SELECT warehouse_id FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2', [config.labId, lot.id])).rows.map(r => r.warehouse_id);
      await bloquearClaves(c, config, almacenes.map(w => ({sku_id: lot.sku_id, warehouse_id: w})));
      const dup = (await c.query(`SELECT 1 FROM inventory_lot_holds WHERE laboratory_id=$1 AND lot_id=$2 AND kind=$3 AND released_at IS NULL
        AND warehouse_id IS NOT DISTINCT FROM $4`, [config.labId, lot.id, body.kind, body.warehouse_id])).rowCount;
      if (dup) fail(409, 'RETENCION_EXISTENTE', `el lote ${lot.code} ya tiene una retención activa de tipo ${body.kind} con ese alcance`);
      const id = randomUUID();
      const f = (await c.query(`INSERT INTO inventory_lot_holds(laboratory_id,id,lot_id,sku_id,warehouse_id,kind,reason,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
        RETURNING ${folio('RET', 'number')} AS folio`, [config.labId, id, lot.id, lot.sku_id, body.warehouse_id, body.kind, body.reason, auth.user_id, key])).rows[0].folio;
      // D3: si la retención deja lo protegido sin cobertura, las reservas con la fecha compromiso más lejana pasan a faltante.
      const degradadas = await degradarReservas(c, config, {claves: almacenes.map(w => ({sku_id: lot.sku_id, warehouse_id: w})),
        motivo: `retención ${f} del lote ${lot.code}`, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'lote', entityId: lot.id, action: 'lote_retenido',
        data: {folio: f, kind: body.kind, warehouse_id: body.warehouse_id, reason: body.reason, reservations_short: String(degradadas.length)}});
      return {status: 201, result: {operation_id: key, hold_id: id, folio: f, kind: body.kind, reservations_short: degradadas.length}};
    },
  });

  command('/api/v1/inventario/retenciones/:id/liberacion', {
    name: 'liberarLote', params: idParam, permissions: AJUSTAR,
    schema: z.strictObject({reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), hold_id: z.string(), folio: z.string(), released: z.boolean()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const h = (await c.query(`SELECT h.id,h.lot_id,h.kind,h.released_at,h.recall_id,rc.status AS recall_status,${folio('RET', 'h.number')} AS folio FROM inventory_lot_holds h
        LEFT JOIN inventory_recalls rc ON (rc.laboratory_id,rc.id)=(h.laboratory_id,h.recall_id) WHERE h.laboratory_id=$1 AND h.id=$2 FOR UPDATE OF h`, [config.labId, params.id])).rows[0];
      if (!h) fail(404, 'NO_ENCONTRADO');
      if (h.released_at) fail(409, 'RETENCION_LIBERADA', 'la retención ya fue liberada');
      if (h.recall_id && h.recall_status === 'abierto') fail(409, 'RECALL_ABIERTO', 'la retención pertenece a un recall abierto: ciérralo para liberar el lote');
      // Bodega única (270): la retención propia de un lote «en revisión» no se libera a mano; lo que contiene lo resuelve el dictamen
      // de Calidad (apto vuelve a su lote original, no apto se da de baja). La base lo vuelve a exigir.
      if (h.kind === 'cuarentena' && !h.recall_id
        && (await c.query('SELECT 1 FROM stock_lots WHERE laboratory_id=$1 AND id=$2 AND review_of_lot_id IS NOT NULL', [config.labId, h.lot_id])).rowCount) {
        fail(409, 'LOTE_EN_REVISION', 'el lote está en revisión: lo libera el dictamen de Calidad (Material entregado), no una liberación manual');
      }
      await c.query('UPDATE inventory_lot_holds SET released_at=clock_timestamp(),released_by=$3,release_reason=$4,release_operation_id=$5 WHERE laboratory_id=$1 AND id=$2',
        [config.labId, h.id, auth.user_id, body.reason, key]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'lote', entityId: h.lot_id, action: 'lote_liberado',
        data: {folio: h.folio, kind: h.kind, reason: body.reason}});
      return {status: 200, result: {operation_id: key, hold_id: h.id, folio: h.folio, released: true}};
    },
  });

  // ── Merma y baja ────────────────────────────────────────────────────────────────────────────────────────────────
  command('/api/v1/inventario/mermas', {
    name: 'registrarMerma', permissions: AJUSTAR,
    schema: z.strictObject({kind: z.enum(['merma', 'baja']), lot_id: uuid, warehouse_id: uuid, quantity: positiveQuantity,
      reason_code: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/), station_id: uuid.nullable().optional().default(null),
      staff_id: uuid.nullable().optional().default(null), unit_id: uuid.nullable().optional().default(null), note: optionalText(1000)}),
    receipt: receiptFrom({operation_id: z.string(), loss_id: z.string(), folio: z.string(), kind: z.string(), quantity: z.string(), unit: z.string(), movement_id: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const w = (await c.query('SELECT id,code FROM warehouses WHERE laboratory_id=$1 AND id=$2', [config.labId, body.warehouse_id])).rows[0];
      if (!w) fail(422, 'DATOS_INVALIDOS', 'almacén inexistente');
      const loss = await registrarPerdida(c, config, {kind: body.kind, lotId: body.lot_id, warehouse: w, quantity: body.quantity, reasonCode: body.reason_code,
        stationId: body.station_id, staffId: body.staff_id, unitId: body.unit_id, note: body.note, auth, key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'merma', entityId: loss.id, action: `${body.kind}_registrada`,
        data: {folio: loss.folio, lot_id: body.lot_id, warehouse: w.code, quantity: loss.quantity, reason_code: body.reason_code}});
      await avisarReorden(c, config, [{sku_id: loss.sku_id, warehouse_id: w.id}], loss.fecha);
      await avisarMaterialPorFaltar(c, config, [{sku_id: loss.sku_id, warehouse_id: w.id}], loss.fecha);
      return {status: 201, result: {operation_id: key, loss_id: loss.id, folio: loss.folio, kind: body.kind, quantity: loss.quantity, unit: loss.unit, movement_id: loss.movement_id}};
    },
  });

  read('/api/v1/inventario/mermas', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({motivo: z.string().max(40).optional(), station_id: uuid.optional(), staff_id: uuid.optional(), kind: z.enum(['merma', 'baja']).optional(),
      dia_desde: dia.optional(), dia_hasta: dia.optional(), limit: limitParam(500, 200), cursor: cursorParam}), req.query ?? {});
    const metodo = await metodoCosteo(c, config, auth);
    const codec = cursorFor({route: 'mermas', ...q, limit: undefined, cursor: undefined});
    const cur = codec.decode(q.cursor, [AT, ID]);
    const filtro = `lo.laboratory_id=$1 AND ($2::text IS NULL OR lo.reason_code=$2) AND ($3::uuid IS NULL OR lo.station_id=$3) AND ($4::uuid IS NULL OR lo.staff_id=$4)
      AND ($5::text IS NULL OR lo.kind=$5) AND ($6::date IS NULL OR lo.created_at>=($6::date::timestamp AT TIME ZONE $8))
      AND ($7::date IS NULL OR lo.created_at<(($7::date+1)::timestamp AT TIME ZONE $8)) AND lo.sku_id<>ALL($10::uuid[])`;
    // D-9 (David, 2026-12-16): quien cuenta a ciegas no ve las mermas de los artículos que cuenta, ni en filas ni en totales.
    const ocultos = await ocultosPorConteo(c, config, auth);
    const base = [config.labId, q.motivo ?? null, q.station_id ?? null, q.staff_id ?? null, q.kind ?? null, q.dia_desde ?? null, q.dia_hasta ?? null, config.laboratoryTimezone, metodo,
      ocultos.lista];
    const costoJoin = 'LEFT JOIN inventory_movement_costs($1,$9::text) mc ON mc.movement_id=lo.movement_id';
    const rows = (await c.query(`SELECT lo.id,${folio('MER', 'lo.number')} AS folio,lo.kind,${isoText('lo.created_at')} AS at,${atText('lo.created_at')} AS at_key,
        s.code AS sku_code,s.display_name AS sku_name,lo.unit,lo.quantity::text AS quantity,l.id AS lot_id,l.code AS lot_code,w.code AS warehouse_code,
        lo.reason_code,t.label AS reason_label,st.label AS station,sm.display_name AS staff,oa.folio AS order_folio,pu.code AS unit_code,lo.note,u.display_name AS created_by,
        ${folio('RC', 'rc.number')} AS recall_folio,${folio('UA', 'ou.number')} AS open_unit_folio,
        ${metodo ? 'mc.unit_cost::numeric(14,4)::text' : 'NULL::text'} AS unit_cost,${metodo ? 'round(lo.quantity*mc.unit_cost,2)::text' : 'NULL::text'} AS value
      FROM inventory_losses lo JOIN skus s ON (s.laboratory_id,s.id)=(lo.laboratory_id,lo.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(lo.laboratory_id,lo.lot_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(lo.laboratory_id,lo.warehouse_id)
      JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(lo.laboratory_id,lo.reason_catalog,lo.reason_code)
      LEFT JOIN stations st ON (st.laboratory_id,st.id)=(lo.laboratory_id,lo.station_id) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(lo.laboratory_id,lo.staff_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(lo.laboratory_id,lo.order_id) LEFT JOIN production_units pu ON (pu.laboratory_id,pu.id)=(lo.laboratory_id,lo.production_unit_id)
      LEFT JOIN inventory_recalls rc ON (rc.laboratory_id,rc.id)=(lo.laboratory_id,lo.recall_id) LEFT JOIN inventory_open_units ou ON (ou.laboratory_id,ou.id)=(lo.laboratory_id,lo.open_unit_id)
      JOIN users u ON (u.laboratory_id,u.id)=(lo.laboratory_id,lo.created_by) ${metodo ? costoJoin : ''}
      WHERE ${filtro} ${metodo ? '' : 'AND $9::text IS NULL'} AND ($11::timestamptz IS NULL OR (lo.created_at,lo.id)<($11::timestamptz,$12::uuid))
      ORDER BY lo.created_at DESC,lo.id DESC LIMIT $13`, [...base, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const agrupa = async (expr, label) => (await c.query(`SELECT ${expr} AS key,${label} AS label,count(*)::int AS registros,
        ${metodo ? 'round(sum(lo.quantity*mc.unit_cost),2)::text' : 'NULL::text'} AS valor
      FROM inventory_losses lo JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(lo.laboratory_id,lo.reason_catalog,lo.reason_code)
      LEFT JOIN stations st ON (st.laboratory_id,st.id)=(lo.laboratory_id,lo.station_id) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(lo.laboratory_id,lo.staff_id)
      ${metodo ? costoJoin : ''} WHERE ${filtro} ${metodo ? '' : 'AND $9::text IS NULL'}
      GROUP BY 1,2 ORDER BY ${metodo ? 'sum(lo.quantity*mc.unit_cost) DESC NULLS LAST' : 'count(*) DESC'}`, base)).rows;
    const total = (await c.query(`SELECT count(*)::int AS registros,${metodo ? 'round(sum(lo.quantity*mc.unit_cost),2)::text' : 'NULL::text'} AS valor
      FROM inventory_losses lo ${metodo ? costoJoin : ''} WHERE ${filtro} ${metodo ? '' : 'AND $9::text IS NULL'}`, base)).rows[0];
    const out = page(rows, q.limit, codec, r => [r.at_key, r.id], ['at_key']);
    return {costs: {visible: verCostos(auth), method: metodo, pending: verCostos(auth) && !metodo}, total,
      by_reason: await agrupa('lo.reason_code', 't.label'), by_station: await agrupa("coalesce(st.code,'sin-etapa')", "coalesce(st.label,'Sin etapa')"),
      by_staff: await agrupa("coalesce(sm.employee_code,'sin-responsable')", "coalesce(sm.display_name,'Sin responsable')"),
      items: out.items, next_cursor: out.next_cursor, partial_total: ocultos.lista.length > 0};
  });

  // ── Consumo y devolución por unidad de producción ────────────────────────────────────────────────────────────────
  // Consumo de una UP. Sin almacén (warehouse_id nulo): desde la custodia de producción de su trabajo (lo surtido). Con
  // almacén: consumo directo (salida y consumo en un paso, aplicado a la reserva del trabajo).
  command('/api/v1/inventario/consumos', {
    name: 'consumirMaterial', permissions: CONSUMIR,
    schema: z.strictObject({unit_id: uuid, warehouse_id: uuid.nullable(), lines: z.array(z.strictObject({lot_id: uuid, quantity: positiveQuantity})).min(1).max(50),
      station_id: uuid.nullable().optional().default(null), staff_id: uuid.nullable().optional().default(null), rework_id: uuid.nullable().optional().default(null),
      note: optionalText(1000), excess_reason_code: motivoCodigo.nullable().optional().default(null),
      // Constancia de quien consume: este consumo cubre material que una diferencia aceptada declaró no consumido (D20).
      acknowledge_accepted_difference: z.boolean().optional().default(false)}),
    receipt: consumoReceipt,
    execute: async ({client: c, auth, key, body}) => {
      // A1: el estado de la UP se lee con su bloqueo compartido (una entrega o cancelación simultánea espera o ya se ve).
      const up = await unidadProduccion(c, config, body.unit_id, {bloquear: true});
      if (up.status === 'entregada') fail(409, 'UP_ENTREGADA', `la unidad ${up.code} ya fue entregada`);
      if (up.status === 'cancelada') fail(409, 'UNIDAD_CANCELADA', `la unidad ${up.code} se canceló con su orden`);
      if (body.warehouse_id === null) {
        await existeActivo(c, config, 'stations', body.station_id, 'estación');
        await existeActivo(c, config, 'staff_members', body.staff_id, 'personal');
        let reworkCode = null;
        if (body.rework_id) {
          const rw = (await c.query('SELECT code FROM reworks WHERE laboratory_id=$1 AND id=$2 AND unit_id=$3', [config.labId, body.rework_id, up.id])).rows[0];
          if (!rw) fail(422, 'DATOS_INVALIDOS', 'el retrabajo no corresponde a la unidad');
          reworkCode = rw.code;
        }
        const lineas = await consumirDeCustodia(c, config, {up, lineas: body.lines, auth, key,
          extra: {station_id: body.station_id ?? up.station_id, staff_id: body.staff_id, rework_id: body.rework_id, note: body.note, rework_code: reworkCode,
            excess_reason_code: body.excess_reason_code, acknowledge_accepted_difference: body.acknowledge_accepted_difference}});
        await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'unidad', entityId: up.id, action: 'material_consumido',
          data: {unit: up.code, origen: 'custodia', lines: lineas.map(l => ({lot: l.lot_code, quantity: l.quantity, delivery: l.delivery_movement_id})), rework: reworkCode}});
        return {status: 201, result: {operation_id: key, unit_id: up.id, unit_code: up.code, lines: lineas, reservations: [], open_unit_id: null, remaining: null}};
      }
      const w = await almacenActivo(c, config, body.warehouse_id);
      await existeActivo(c, config, 'stations', body.station_id, 'estación');
      await existeActivo(c, config, 'staff_members', body.staff_id, 'personal');
      let reworkCode = null;
      if (body.rework_id) {
        const rw = (await c.query('SELECT code FROM reworks WHERE laboratory_id=$1 AND id=$2 AND unit_id=$3', [config.labId, body.rework_id, up.id])).rows[0];
        if (!rw) fail(422, 'DATOS_INVALIDOS', 'el retrabajo no corresponde a la unidad');
        reworkCode = rw.code;
      }
      const r = await aplicarConsumo(c, config, {up, warehouse: w, lineas: body.lines, auth, key,
        extra: {station_id: body.station_id ?? up.station_id, staff_id: body.staff_id, rework_id: body.rework_id, note: body.note, rework_code: reworkCode,
          excess_reason_code: body.excess_reason_code, acknowledge_accepted_difference: body.acknowledge_accepted_difference}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'unidad', entityId: up.id, action: 'material_consumido',
        data: {unit: up.code, warehouse: w.code, lines: r.lineas.map(l => ({lot: l.lot_code, quantity: l.quantity})), rework: reworkCode}});
      await avisarReorden(c, config, r.claves, r.fecha);
      await avisarMaterialPorFaltar(c, config, r.claves, r.fecha);
      return {status: 201, result: {operation_id: key, unit_id: up.id, unit_code: up.code, lines: r.lineas, reservations: r.reservas, open_unit_id: null, remaining: null}};
    },
  });

  // Devolución por UP: lo que sigue asignado al trabajo (su custodia de producción) vuelve al almacén. Nunca se devuelve lo
  // consumido (directo o desde la custodia), lo perdido ni lo que está por resolver, en devolución o no apto: una devolución no
  // borra consumo real ni crea existencia sin material entregado detrás. Sale de las entregas del lote en orden de entrega;
  // cada entrega devuelve con su propio movimiento, al costo de esa entrega (042), y su custodia pasa de asignado a devuelto.
  // Motivo (decisión del 2026-10-04): «excedente» no genera una necesidad adicional; «sustitucion» (el trabajo mantiene su
  // necesidad y devuelve para reemplazar) deja pendiente lo que el trabajo necesita, que se reserva por la vía normal. La
  // reducción o el retiro del trabajo se resuelven al corregir la orden.
  command('/api/v1/inventario/devoluciones', {
    name: 'devolverMaterial', permissions: ['inventario.surtir'],
    schema: z.strictObject({unit_id: uuid, lot_id: uuid, warehouse_id: uuid, quantity: positiveQuantity, note: optionalText(1000),
      motivo: z.enum(['excedente', 'sustitucion']).optional().default('excedente'), revision: z.boolean().optional().default(false)}),
    receipt: receiptFrom({operation_id: z.string(), quantity: z.string(), unit: z.string(), motivo: z.string(),
      returns: z.array(z.object({folio: z.string(), delivery_movement_id: z.string(), movement_id: z.string(), quantity: z.string()})),
      additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable(),
      difference: z.object({difference_id: z.string(), folio: z.string(), quantity: z.string(), status: z.enum(['aceptada', 'en_revision'])}).nullable()}),
    execute: async ({client: c, auth, key, body}) => {
      const up = await unidadProduccion(c, config, body.unit_id);
      const w = await almacenActivo(c, config, body.warehouse_id);
      // Bodega única (David, 2026-12-15): lo que debe evaluar Calidad vuelve a la Bodega en el lote «en revisión» de su lote
      // (`revision`), no a un almacén de cuarentena.
      if (w.kind === 'cuarentena') fail(422, 'DATOS_INVALIDOS', 'la cuarentena es por lote: devuelve a la Bodega e indica que Calidad debe evaluarlo');
      const lot = (await c.query('SELECT l.id,l.sku_id,l.code,s.unit FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.id=$2',
        [config.labId, body.lot_id])).rows[0];
      if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
      await exigirPiezaEntera(c, config, {skuId: lot.sku_id, quantity: body.quantity});
      // Orden común: trabajo → custodias → claves de inventario. El trabajo serializa sus devoluciones (DEF-INV-01).
      await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, up.work_id]);
      const custodias = (await c.query(`SELECT delivery_movement_id,assigned::text AS assigned FROM inventory_delivery_custody
        WHERE laboratory_id=$1 AND work_id=$2 AND lot_id=$3 ORDER BY created_at,delivery_movement_id FOR UPDATE`, [config.labId, up.work_id, lot.id])).rows;
      const asignado = await sumar(c, custodias.map(k => k.assigned));
      if (!(await compara(c, body.quantity, '<=', asignado))) {
        fail(409, 'DEVOLUCION_EXCEDE', `${up.code} tiene ${asignado} ${lot.unit} del lote ${lot.code} entregados sin consumir: solo eso puede volver al almacén`);
      }
      await bloquearClaves(c, config, [{sku_id: lot.sku_id, warehouse_id: w.id}]);
      const loteEntra = body.revision ? (await loteEnRevision(c, config, lot.id)).id : lot.id;
      const devueltas = [];
      let primera = null;
      let resta = await calcula(c, '$1::numeric(14,4)', [body.quantity]);
      for (const k of custodias) {
        if (!(await compara(c, resta, '>', '0'))) break;
        const x = await calcula(c, 'least($1::numeric,$2::numeric)::numeric(14,4)', [k.assigned, resta]);
        if (!(await compara(c, x, '>', '0'))) continue;
        const mov = await insertarMovimiento(c, config, {type: 'devolucion', sku_id: lot.sku_id, lot_id: loteEntra, warehouse_id: w.id, quantity: x, unit: lot.unit,
          order_id: up.order_id, work_id: up.work_id, actor: auth.user_id, operation: key, reason: `devolución ${up.code}${body.revision ? ' (en revisión)' : ''}`});
        const entrada = randomUUID();
        primera ??= entrada;
        const f = await anotar(c, config, {delivery: k.delivery_movement_id, kind: 'devuelto_up', quantity: x, movementId: mov.id, id: entrada,
          note: `${body.motivo === 'sustitucion' ? 'Para sustituir' : 'Sobrante'}: devuelto por ${up.code} a ${w.code}${body.revision ? ' (en revisión de Calidad)' : ''}${body.note ? ` · ${body.note}` : ''}`.slice(0, 1000), auth, key});
        await moverCustodia(c, config, k.delivery_movement_id, {assigned: `-${x}`, returned: x});
        devueltas.push({folio: f, delivery_movement_id: k.delivery_movement_id, movement_id: mov.id, quantity: x});
        resta = await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [resta, x]);
      }
      let adicional = null;
      const work = (await c.query('SELECT id,order_id,position,(retired_at IS NOT NULL) AS retirado FROM works WHERE laboratory_id=$1 AND id=$2', [config.labId, up.work_id])).rows[0];
      if (body.motivo === 'sustitucion') {
        adicional = await reponerNecesidad(c, config, {work, skuId: lot.sku_id, motivo: `Sustitución del material devuelto por ${up.code} (${devueltas.map(d => d.folio).join(', ')})`.slice(0, 200),
          auth, key});
      }
      const cantidad = await calcula(c, '$1::numeric(14,4)', [body.quantity]);
      // AUD-14 (a) (H-95): lo devuelto como excedente no fue necesario: diferencia aceptada «no fue necesario» en el mismo paso.
      // AUD-109: sin consumo y con requisito técnico o material no medible, en revisión técnica (D20) en vez de aceptada.
      const diferencia = body.motivo === 'excedente' && primera
        ? await diferenciaPorExcedente(c, config, {work, skuId: lot.sku_id, unit: lot.unit, cantidad, entryId: primera, folioDevolucion: devueltas[0].folio, auth, key})
        : null;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'unidad', entityId: up.id, action: 'material_devuelto',
        data: {unit: up.code, lot: lot.code, warehouse: w.code, quantity: cantidad, motivo: body.motivo, returns: devueltas,
          additional_reservation: adicional ? adicional.additional : null, difference: diferencia?.folio ?? null}});
      return {status: 201, result: {operation_id: key, quantity: cantidad, unit: lot.unit, motivo: body.motivo, returns: devueltas,
        additional_reservation: adicional ? {sku_code: adicional.sku_code, quantity: adicional.quantity, additional: adicional.additional} : null, difference: diferencia}};
    },
  });

  // Consumo inutilizado por un retrabajo que obliga a rehacer: el consumo conserva su historia y su costo, pero deja de
  // satisfacer la demanda del trabajo; lo que el trabajo necesita de nuevo se reserva por la vía normal (sin existencias
  // nuevas ni consumos borrados). Lo registra Calidad (o la supervisión de Producción).
  command('/api/v1/inventario/trabajos/:id/inutilizacion', {
    name: 'inutilizarConsumo', params: idParam, permissions: ['calidad.gestionar', 'produccion.supervisar'],
    schema: z.strictObject({sku_id: uuid, quantity: positiveQuantity, reason: shortText(500), rework_id: uuid.nullable().optional().default(null)}),
    receipt: receiptFrom({operation_id: z.string(), inutilization_id: z.string(), folio: z.string(), work_id: z.string(), sku_code: z.string(), quantity: z.string(),
      need: z.string(), additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const work = (await c.query('SELECT id,order_id,position,(retired_at IS NOT NULL) AS retirado FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',
        [config.labId, params.id])).rows[0];
      if (!work) fail(404, 'NO_ENCONTRADO');
      if (work.retirado) fail(409, 'TRABAJO_RETIRADO', `el trabajo ${work.position} está retirado: no se rehace`);
      const sku = (await c.query('SELECT id,code,unit FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, body.sku_id])).rows[0];
      if (!sku) fail(422, 'DATOS_INVALIDOS', 'artículo inexistente');
      if (body.rework_id) {
        const rw = (await c.query(`SELECT 1 FROM reworks r JOIN production_units pu ON (pu.laboratory_id,pu.id)=(r.laboratory_id,r.unit_id)
          WHERE r.laboratory_id=$1 AND r.id=$2 AND pu.work_id=$3`, [config.labId, body.rework_id, work.id])).rowCount;
        if (!rw) fail(422, 'DATOS_INVALIDOS', 'el retrabajo no pertenece a una unidad del trabajo');
      }
      // Solo se inutiliza consumo registrado de la versión vigente del trabajo que aún no se inutilizó; la base lo vuelve a
      // exigir (inventory_guard_inutilization).
      const consumido = (await c.query(`SELECT (coalesce((SELECT sum(co.quantity) FROM inventory_consumptions_net co JOIN works w ON (w.laboratory_id,w.id)=(co.laboratory_id,co.work_id)
          WHERE co.laboratory_id=$1 AND co.work_id=$2 AND co.sku_id=$3 AND co.work_revision=w.work_revision),0)
        -coalesce((SELECT sum(i.quantity) FROM inventory_consumption_inutilizations i JOIN works w ON (w.laboratory_id,w.id)=(i.laboratory_id,i.work_id)
          WHERE i.laboratory_id=$1 AND i.work_id=$2 AND i.sku_id=$3 AND i.work_revision=w.work_revision),0))::numeric(14,4)::text AS q`,
      [config.labId, work.id, sku.id])).rows[0].q;
      if (!(await compara(c, body.quantity, '<=', consumido))) fail(409, 'INUTILIZACION_EXCEDE', `el trabajo ${work.position} tiene ${consumido} ${sku.unit} de ${sku.code} consumidos en su versión vigente que aún satisfacen su demanda`);
      const id = randomUUID();
      const f = (await c.query(`INSERT INTO inventory_consumption_inutilizations(laboratory_id,id,order_id,work_id,sku_id,unit,quantity,reason,rework_id,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10,$11) RETURNING ${folio('INU', 'number')} AS folio`,
      [config.labId, id, work.order_id, work.id, sku.id, sku.unit, body.quantity, body.reason, body.rework_id, auth.user_id, key])).rows[0].folio;
      // Necesidad que deja la inutilización (antes de reservarla: la reserva la crea Inventarios al procesar su evento).
      const n = (await c.query(NECESIDAD_SQL, [config.labId, work.id, sku.id])).rows[0];
      const adicional = await reponerNecesidad(c, config, {work, skuId: sku.id, motivo: `Retrabajo del trabajo ${work.position}: ${body.reason}`.slice(0, 200), auth, key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'trabajo', entityId: work.id, action: 'consumo_inutilizado',
        data: {folio: f, sku: sku.code, quantity: body.quantity, reason: body.reason, rework_id: body.rework_id, additional: adicional ? adicional.additional : null}});
      return {status: 201, result: {operation_id: key, inutilization_id: id, folio: f, work_id: work.id, sku_code: sku.code,
        quantity: await calcula(c, '$1::numeric(14,4)', [body.quantity]), need: n.need,
        additional_reservation: adicional ? {sku_code: adicional.sku_code, quantity: adicional.quantity, additional: adicional.additional} : null}};
    },
  });

  // Material por UP: demanda (reservas), surtido, consumo, devolución, neto y costo (con costos). Solo hechos persistidos.
  const filtrosConsumo=z.strictObject({estado:z.enum(['activas','todas']).optional().default('activas'),q:z.string().trim().max(100).optional(),
    dias_entregadas:z.coerce.number().int().min(0).max(3650).optional().default(30)});
  // `opciones` ({foto, meta}): la foto de la lista y la hora de su instantánea (LIS-30); sin ellas, exacto.
  // Un solo cálculo por filtros (LIS-30, sprint de Consumo, David 2026-12-08): se produce con el método de costeo vigente
  // y quien no ve costos recibe la misma lectura sin ellos (`sinCostosConsumo`), en lugar de un segundo cálculo.
  // Productor: `incremental` usa la base de la lista de UP (dominio/consumo-incremental.js); sin él, la lectura completa.
  // `costosVisibles:false` con `metodo` nulo es el cálculo directo de quien no ve costos (solo para verificar).
  const producirConsumo=async(c,q,metodo,{trace=null,info=null,incremental=true,costosVisibles=true}={})=>{
    // El productor usa el cliente que le da la caché (el de la petición, o el del refrescador de lecturas).
    const queryMeasured=(name,sql,params)=>trace ? trace.measure(name,()=>c.query(sql,params)) : c.query(sql,params);
    const proyeccionD20 = await proyeccionMaterialValida(c, config.labId);
    const bounds=q.estado==='todas'?null:(await c.query(`SELECT
        (extract(epoch FROM min(coalesce(delivered_at,cancelled_at)+make_interval(days=>$2)) FILTER(WHERE coalesce(delivered_at,cancelled_at)>transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS vence,
        (extract(epoch FROM max(coalesce(delivered_at,cancelled_at)+make_interval(days=>$2)) FILTER(WHERE coalesce(delivered_at,cancelled_at)<=transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS desde
      FROM production_units WHERE laboratory_id=$1 AND status NOT IN ('en_flujo','lista')
      `,[config.labId,q.dias_entregadas])).rows[0];
    // Por conjuntos (sprint 4a de P7): mismo resultado fila a fila que las subconsultas por UP (dominio/consumo-unidades.js).
    const parametros=[config.labId, q.estado, q.dias_entregadas, q.q ? `%${q.q}%` : null];
    // Incremental (sprint 3): los materiales de cada trabajo sin marcas desde la base se reutilizan; los demás se leen por trabajo.
    const leerMateriales=async ids=>new Map((await queryMeasured('materiales_trabajo_sql',materialesPorTrabajoSql(metodo),[config.labId,ids,metodo])).rows
      .map(r=>[r.work_id,{mats:r.mats,costo:r.costo,suma:r.suma,retrabajo:r.retrabajo,cargos:r.cargos,lotes:r.lotes}]));
    const {rows:units,materiales}=incremental
      ? await unidadesConsumoIncrementales(c,config,{parametros,proyeccionD20,catalogo:info?.catalogo??null,medir:queryMeasured,
        materiales:{metodo,leer:leerMateriales}})
      : {rows:(await queryMeasured('unidades_sql',unidadesConsumoSql({proyeccionD20}),parametros)).rows,materiales:null};
    const workIds = [...new Set(units.map(u => u.work_id))];
    // Misma forma que la consulta completa ({mats, costos, kpi, estaciones}) a partir de los materiales por trabajo.
    const calculoPorTrabajo=async(ids,porTrabajo)=>{
      const conCargos=ids.filter(w=>porTrabajo.get(w).cargos>0);
      const {kpi,estaciones}=(await queryMeasured('kpi_trabajo_sql',KPI_POR_TRABAJO_SQL,[config.labId,conCargos,
        conCargos.map(w=>porTrabajo.get(w).suma),conCargos.map(w=>porTrabajo.get(w).retrabajo),ids])).rows[0];
      return {mats:ids.flatMap(w=>porTrabajo.get(w).mats),costos:conCargos.map(w=>({work_id:w,costo:porTrabajo.get(w).costo})),kpi,estaciones};
    };
    // «surtido» es lo entregado a la custodia de producción; «consumo», lo consumido (directo o desde la custodia); «en
    // custodia», lo que sigue en producción sin consumir; «neto», lo cargado al trabajo (inventory_material_charges: consumo,
    // pérdidas y bajas de su custodia). Costos con el método vigente.
    const calculo = !workIds.length ? null : materiales ? await calculoPorTrabajo(workIds,materiales) : (await queryMeasured('materiales_sql',`WITH
      ch AS MATERIALIZED (SELECT work_id,sku_id,lot_id,quantity,unit_cost,rework_id FROM inventory_material_charges($1,$3::text,NULL)
        WHERE work_id=ANY($2::uuid[])),
      mv AS MATERIALIZED (SELECT work_id,sku_id,lot_id,movement_type,quantity FROM stock_movements WHERE laboratory_id=$1
        AND work_id=ANY($2::uuid[]) AND movement_type IN ('surtido','devolucion')),
      co AS MATERIALIZED (SELECT work_id,sku_id,lot_id,quantity,rework_id FROM inventory_consumptions_net
        WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[])),
      cu AS (SELECT work_id,sku_id,sum(assigned+pending+in_return+rejected) AS q FROM inventory_delivery_custody
        WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[]) GROUP BY work_id,sku_id),
      dem AS (SELECT work_id,sku_id,sum(quantity) FILTER (WHERE status<>'cancelada') AS demanda,string_agg(DISTINCT status,',') AS statuses
        FROM stock_reservations WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[]) GROUP BY work_id,sku_id),
      mg AS (SELECT work_id,sku_id,-sum(quantity) FILTER (WHERE movement_type='surtido') AS surtido,
        sum(quantity) FILTER (WHERE movement_type='devolucion') AS devuelto FROM mv GROUP BY work_id,sku_id),
      cg AS (SELECT work_id,sku_id,sum(quantity) AS consumo,sum(quantity) FILTER (WHERE rework_id IS NOT NULL) AS retrabajo
        FROM co GROUP BY work_id,sku_id),
      chg AS (SELECT work_id,sku_id,sum(quantity) AS neto,round(sum(quantity*unit_cost),2)::text AS costo,
        round(sum(quantity*unit_cost) FILTER (WHERE rework_id IS NOT NULL),2)::text AS costo_retrabajo FROM ch GROUP BY work_id,sku_id),
      lk AS (SELECT work_id,sku_id,lot_id FROM mv UNION SELECT work_id,sku_id,lot_id FROM co),
      lots AS (SELECT lk.work_id,lk.sku_id,array_agg(DISTINCT l.code ORDER BY l.code) AS codes FROM lk
        JOIN stock_lots l ON l.laboratory_id=$1 AND l.id=lk.lot_id GROUP BY lk.work_id,lk.sku_id),
      keys AS (SELECT work_id,sku_id FROM mv UNION SELECT work_id,sku_id FROM dem UNION SELECT work_id,sku_id FROM co UNION SELECT work_id,sku_id FROM ch),
      materiales AS (SELECT k.work_id,k.sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,dem.demanda::text AS demand,dem.statuses AS reservation_status,
        coalesce(mg.surtido,0)::numeric(14,4)::text AS surtido,coalesce(cg.consumo,0)::numeric(14,4)::text AS consumo,
        coalesce(mg.devuelto,0)::numeric(14,4)::text AS devuelto,coalesce(cu.q,0)::numeric(14,4)::text AS en_custodia,
        coalesce(chg.neto,0)::numeric(14,4)::text AS neto,coalesce(cg.retrabajo,0)::numeric(14,4)::text AS retrabajo,lots.codes AS lots,
        ${metodo ? 'chg.costo,chg.costo_retrabajo' : 'NULL::text AS costo,NULL::text AS costo_retrabajo'}
        FROM keys k JOIN skus s ON (s.laboratory_id,s.id)=($1,k.sku_id) LEFT JOIN dem USING(work_id,sku_id)
        LEFT JOIN cu USING(work_id,sku_id) LEFT JOIN mg USING(work_id,sku_id) LEFT JOIN cg USING(work_id,sku_id)
        LEFT JOIN chg USING(work_id,sku_id) LEFT JOIN lots USING(work_id,sku_id)),
      costo_up AS (SELECT work_id,round(sum(quantity*unit_cost),2)::text AS costo FROM ch GROUP BY work_id),
      kpi AS (SELECT round(sum(ch.quantity*ch.unit_cost) FILTER (WHERE pu.status IN ('en_flujo','lista')),2)::text AS en_proceso,
        round(sum(ch.quantity*ch.unit_cost),2)::text AS total,round(sum(ch.quantity*ch.unit_cost) FILTER (WHERE ch.rework_id IS NOT NULL),2)::text AS retrabajo,
        count(DISTINCT pu.id)::int AS ups_con_material FROM production_units pu JOIN ch ON ch.work_id=pu.work_id
        WHERE pu.laboratory_id=$1 AND pu.work_id=ANY($2::uuid[])),
      estacion AS (SELECT s.ordinal,jsonb_build_object('code',s.code,'label',s.label,'costo',round(sum(ch.quantity*ch.unit_cost),2)::text) AS payload
        FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id) JOIN ch ON ch.work_id=pu.work_id
        WHERE pu.laboratory_id=$1 AND pu.work_id=ANY($2::uuid[]) AND pu.status IN ('en_flujo','lista') GROUP BY s.code,s.label,s.ordinal)
      SELECT coalesce((SELECT jsonb_agg(m ORDER BY m.sku_code,m.work_id) FROM materiales m),'[]'::jsonb) AS mats,
        coalesce((SELECT jsonb_agg(u) FROM costo_up u),'[]'::jsonb) AS costos,
        (SELECT to_jsonb(k) FROM kpi k) AS kpi,
        coalesce((SELECT jsonb_agg(e.payload ORDER BY e.ordinal) FROM estacion e),'[]'::jsonb) AS estaciones`, [config.labId, workIds, metodo])).rows[0];
    const porTrabajo = new Map();
    for (const m of calculo?.mats ?? []) porTrabajo.set(m.work_id, [...(porTrabajo.get(m.work_id) ?? []), m]);
    const costoUp = new Map((calculo?.costos ?? []).map(r => [r.work_id, r.costo]));
    const items = units.map(u => ({...u, cost: metodo ? (costoUp.get(u.work_id) ?? '0.00') : null,
      materials: (porTrabajo.get(u.work_id) ?? []).map(({work_id, ...m}) => m)}));
    const kpi = metodo ? calculo?.kpi : null, porEstacion = metodo ? calculo?.estaciones ?? [] : [];
    const lotes = !workIds.length ? 0 : materiales ? new Set(workIds.flatMap(w=>materiales.get(w).lotes)).size
      : (await queryMeasured('lotes_sql',`SELECT count(DISTINCT lot_id)::int AS n FROM inventory_consumptions_net WHERE laboratory_id=$1 AND quantity>0
      AND work_id=ANY($2::uuid[])`, [config.labId, workIds])).rows[0].n;
    const datos={costs: {visible: costosVisibles, method: metodo, pending: costosVisibles && !metodo},
      kpis: {ups: units.length, ups_en_flujo: units.filter(u => ['en_flujo', 'lista'].includes(u.status)).length, lotes_consumidos: lotes,
        costo_en_proceso: kpi?.en_proceso ?? (metodo ? '0.00' : null), costo_total: kpi?.total ?? (metodo ? '0.00' : null),
        costo_retrabajo: kpi?.retrabajo ?? (metodo ? '0.00' : null), ups_con_material: kpi?.ups_con_material ?? null,
        retrabajos: units.reduce((a, u) => a + u.reworks, 0)},
      by_station: porEstacion, items};
    const prepararBloques=()=>empaquetarConsumo(datos,bounds?.vence==null?Infinity:Math.floor(Number(bounds.vence))-1,
      bounds?.desde==null?-Infinity:Math.ceil(Number(bounds.desde))+1);
    const value=trace ? await trace.measure('preparar_bloques',prepararBloques) : prepararBloques();
    // ERP_CONSUMO_VERIFICAR=1 (pruebas): en la misma instantánea, la lectura sin costos derivada debe ser idéntica al
    // cálculo directo de quien no ve costos (método nulo, lectura completa).
    if(verificarConsumo()&&incremental&&costosVisibles){
      // Con costos: la producción incremental (lista y materiales) debe ser idéntica a la completa con el mismo método.
      const completa=await producirConsumo(c,q,metodo,{incremental:false});
      if(completa.texto!==value.texto||JSON.stringify(completa.paginado)!==JSON.stringify(value.paginado))
        throw new Error('Consumo incremental distinto del cálculo completo');
      const directa=await producirConsumo(c,q,null,{incremental:false,costosVisibles:false});
      const derivada=sinCostosConsumo(value);
      if(directa.texto!==derivada.texto||JSON.stringify(directa.paginado)!==JSON.stringify(derivada.paginado))
        throw new Error('Consumo sin costos distinto del cálculo directo');
    }
    return value;
  };
  const consumoPorUP=async(c,auth,q,trace=null,opciones={})=>{
    q={...q,q:q.q||undefined};
    const metodo = await metodoCosteo(c, config, null);
    const {ahora}=(await c.query('SELECT (extract(epoch FROM transaction_timestamp())*1000)::text AS ahora')).rows[0];
    const result=await leerConsumo(c,{lab:config.labId,metodo,filtros:q,ahora},(c,_ctx,info)=>producirConsumo(c,q,metodo,{trace,info}),opciones);
    return verCostos(auth) ? result : sinCostosConsumo(result);
  };
  read('/api/v1/inventario/consumo-up', LEER, async (c,req,auth,reply)=>{
    const result=await consumoPorUP(c,auth,parse(filtrosConsumo,req.query??{}));
    reply.type('application/json; charset=utf-8');
    return result.texto;
  });
  // Arranque (sprint 3 de P7): el consumo por UP con los filtros por defecto, con y sin costos, antes de aceptar peticiones.
  app?.calentadoresLectura?.push(async c=>{
    const q=filtrosConsumo.parse({});
    for(const costos of [true,false])await consumoPorUP(c,{user_id:null,grants:[{permission:'inventario.leer',scope:'laboratorio'},
      ...(costos?[{permission:'inventario.costos',scope:'laboratorio'}]:[])]},q);
  });
  command('/api/v1/inventario/consumo-up/lista/consultas',{
    name:'consultarConsumoUP',permissions:LEER,schema:filtrosConsumo,isolation:'repeatable-read',
    receipt:receiptFrom({operation_id:uuid,consulta_id:uuid,corte:z.string(),expires_at:z.string(),calculado_en:z.string()}),
    execute:async({client:c,auth,body,key})=>{
      const trace=crearTrazaFases('consumption_cut');
      try {
      // LIS-30: `calculado_en` es la hora de la instantánea de la foto (hasta 30 s antes; exacta para su autor).
      const meta={};
      const data=await consumoPorUP(c,auth,body,trace,{...opcionesLista(config,auth.user_id),meta});
      const calculado_en=meta.calculado_en??new Date().toISOString();
      trace?.mark('resolver_corte');
      const cut=await guardarConsulta(c,config,auth,'consumo-up',body,{...data.paginado,trace});
      trace?.mark('guardar_consulta');
      return {status:201,result:{operation_id:key,...cut,calculado_en}};
      } finally {trace?.finish();}
    },
  });
  read('/api/v1/inventario/consumo-up/lista',LEER,async(c,req,auth)=>{
    const q=parse(z.strictObject({consulta_id:uuid,cursor:cursorParam,limit:limitParam(50,50)}),req.query??{});
    return paginaConsulta(c,config,auth,'consumo-up',q,{decodeChunk:expandirBloqueOrdenes});
  });

  // Materiales de UNA UP (diálogo de consumo por estación del tablero de Producción y detalle en Inventarios): demanda por
  // artículo con su nodo de ruta (congelado en el evento orden_enviada de la orden), reserva vigente, entregado y pendiente.
  read('/api/v1/inventario/consumo-up/:id', ['inventario.leer', 'produccion.operar'], async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const metodo = await metodoCosteo(c, config, auth);
    const up = (await c.query(`SELECT pu.id,pu.code,pu.order_id,oa.folio,pu.work_id,pu.status,pu.quality_status,s.id AS station_id,s.code AS station_code,s.label AS station_label,
        n.node_code,n.label AS node_label,cv.display_name AS work_name
      FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal)
      JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      WHERE pu.laboratory_id=$1 AND pu.id=$2`, [config.labId, id])).rows[0];
    if (!up) throw new ApiError(404, 'NO_ENCONTRADO');
    // La demanda vigente del trabajo (055, inventory_work_demand): la del ÚLTIMO evento completo que lo incluye, con la
    // resolución autorizada aplicada (la misma que se reserva), más lo que cubre el material entregado por resolver (040,
    // material_coverage). Corregir producto o cantidad de una orden devuelta congela una demanda nueva (035) y la anterior deja
    // de aplicar entera; un evento de material adicional solo vuelve a reservar parte de esa misma demanda. El nodo de ruta de
    // cada artículo es el de la receta congelada en ese evento (inventory_work_demand_event).
    const materiales = (await c.query(`WITH demanda AS (SELECT d.sku_id,d.quantity FROM inventory_work_demand($1,$2::uuid) d WHERE d.sku_id IS NOT NULL),
      nodos AS (SELECT l->>'sku_id' AS sku,max(l->>'route_node') AS route_node FROM inventory_work_demand_event($1,$2::uuid) ev
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ev.work_demand->'lines')='array' THEN ev.work_demand->'lines' ELSE '[]'::jsonb END
          || CASE WHEN jsonb_typeof(ev.work_demand->'material_coverage')='array' THEN ev.work_demand->'material_coverage' ELSE '[]'::jsonb END) l GROUP BY 1),
      snap AS (SELECT d.sku_id,max(n.route_node) AS route_node,sum(d.quantity)::numeric(14,4)::text AS snapshot_qty FROM demanda d
        LEFT JOIN nodos n ON n.sku=d.sku_id::text GROUP BY d.sku_id),
      res AS (SELECT r.sku_id,
          (array_agg(r.id ORDER BY (r.status IN ('reservada','faltante')) DESC,r.created_at DESC))[1] AS id,
          (array_agg(r.warehouse_id ORDER BY (r.status IN ('reservada','faltante')) DESC,r.created_at DESC))[1] AS warehouse_id,
          sum(r.quantity) AS quantity,sum(r.fulfilled) AS fulfilled,
          CASE WHEN bool_or(r.status='faltante') THEN 'faltante' WHEN bool_or(r.status='reservada') THEN 'reservada' ELSE 'surtida' END AS status
        FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.work_id=$2::uuid AND r.status<>'cancelada' GROUP BY r.sku_id),
      mv AS (SELECT m.sku_id,m.movement_type,m.quantity,m.id FROM stock_movements m WHERE m.laboratory_id=$1 AND m.work_id=$2::uuid AND m.movement_type IN ('surtido','devolucion')),
      co AS (SELECT sku_id,quantity FROM inventory_consumptions_net WHERE laboratory_id=$1 AND work_id=$2::uuid),
      ch AS MATERIALIZED (SELECT sku_id,kind,quantity,unit_cost FROM inventory_material_charges($1,$4::text,$2::uuid)),
      cu AS (SELECT sku_id,sum(assigned) AS asignado,sum(assigned+pending+in_return+rejected) AS q FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2::uuid
        GROUP BY sku_id),
      keys AS (SELECT sku_id FROM snap UNION SELECT sku_id FROM res UNION SELECT sku_id FROM mv UNION SELECT sku_id FROM co UNION SELECT sku_id FROM cu)
      SELECT k.sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,snap.route_node,snap.snapshot_qty,
        res.id AS reservation_id,res.warehouse_id AS reservation_warehouse_id,w.code AS reservation_warehouse_code,res.quantity::text AS reserved,res.fulfilled::text AS fulfilled,
        (res.quantity-res.fulfilled)::text AS pending,res.status AS reservation_status,
        coalesce((SELECT -sum(x.quantity) FROM mv x WHERE x.sku_id=k.sku_id AND x.movement_type='surtido'),0)::numeric(14,4)::text AS surtido,
        coalesce((SELECT sum(x.quantity) FROM co x WHERE x.sku_id=k.sku_id),0)::numeric(14,4)::text AS consumo,
        coalesce((SELECT sum(x.quantity) FROM mv x WHERE x.sku_id=k.sku_id AND x.movement_type='devolucion'),0)::numeric(14,4)::text AS devuelto,
        coalesce(cu.asignado,0)::numeric(14,4)::text AS asignado,coalesce(cu.q,0)::numeric(14,4)::text AS en_custodia,
        coalesce((SELECT sum(x.quantity) FROM ch x WHERE x.sku_id=k.sku_id),0)::numeric(14,4)::text AS neto,
        ${metodo ? '(SELECT round(sum(x.quantity*x.unit_cost),2)::text FROM ch x WHERE x.sku_id=k.sku_id)' : 'NULL::text'} AS costo,
        (snap.route_node IS NOT NULL AND snap.route_node=$3) AS current_node,
        ml.estimated::text AS estimated,ml.consumed::text AS real,ml.accepted::text AS accepted,ml.accepted_effective::text AS accepted_effective,
        ml.duplicated::text AS duplicated,ml.pending::text AS por_consumir,ml.excess::text AS excess,
        ml.open_unit,(SELECT count(*) FROM inventory_demand_differences d JOIN works dw ON (dw.laboratory_id,dw.id)=(d.laboratory_id,d.work_id)
          WHERE d.laboratory_id=$1 AND d.work_id=$2::uuid AND d.sku_id=k.sku_id AND d.status='en_revision' AND d.work_revision=dw.work_revision)::int AS in_review
      FROM keys k JOIN skus s ON (s.laboratory_id,s.id)=($1,k.sku_id) LEFT JOIN snap ON snap.sku_id=k.sku_id LEFT JOIN res ON res.sku_id=k.sku_id
      LEFT JOIN cu ON cu.sku_id=k.sku_id LEFT JOIN warehouses w ON (w.laboratory_id,w.id)=($1,res.warehouse_id)
      CROSS JOIN LATERAL inventory_material_line($1,$2::uuid,k.sku_id) ml ORDER BY s.code`,
    [config.labId, up.work_id, up.node_code, metodo])).rows;
    // Custodia del trabajo: lo entregado y aún asignado, por lote, para consumir desde ella o devolverlo.
    const custodia = (await c.query(`SELECT k.sku_id,s.code AS sku_code,s.display_name AS sku_name,k.lot_id,l.code AS lot_code,l.expires_at::text AS expires_at,k.unit,
        sum(k.assigned)::numeric(14,4)::text AS assigned FROM inventory_delivery_custody k JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id)
        JOIN stock_lots l ON (l.laboratory_id,l.id)=(k.laboratory_id,k.lot_id)
      WHERE k.laboratory_id=$1 AND k.work_id=$2 AND k.assigned>0 GROUP BY k.sku_id,s.code,s.display_name,k.lot_id,l.code,l.expires_at,k.unit ORDER BY s.code,l.expires_at,l.code`,
    [config.labId, up.work_id])).rows;
    return {costs: {visible: verCostos(auth), method: metodo, pending: verCostos(auth) && !metodo}, unit: up, materials: materiales, custody: custodia,
      default_warehouse_id: await almacenPredeterminado(c, config)};
  });

  // Lotes de un artículo en un almacén, en orden FEFO, con elegibilidad para salir hacia producción y la disponibilidad de la
  // clave (E, C, L). Orienta el surtido/consumo; el comando vuelve a decidir bajo bloqueo.
  read('/api/v1/inventario/lotes-elegibles', ['inventario.leer', 'inventario.surtir', 'produccion.operar'], async (c, req) => {
    const q = parse(z.strictObject({sku_id: uuid, warehouse_id: uuid}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const sku = (await c.query('SELECT id,code,display_name AS name,unit,active FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, q.sku_id])).rows[0];
    const wh = (await c.query('SELECT id,code,display_name AS name,active FROM warehouses WHERE laboratory_id=$1 AND id=$2', [config.labId, q.warehouse_id])).rows[0];
    if (!sku || !wh) throw new ApiError(404, 'NO_ENCONTRADO');
    const lots = (await c.query(`SELECT l.id AS lot_id,l.code,l.expires_at::text AS expires_at,CASE WHEN isfinite(l.expires_at) THEN (l.expires_at-$4::date) END AS days_to_expiry,b.on_hand::text AS on_hand,
        (l.expires_at IS NOT NULL AND l.expires_at>=$4::date AND NOT ${heldSql('b.laboratory_id', 'b.lot_id', 'b.warehouse_id')}) AS eligible,
        CASE WHEN l.expires_at IS NULL THEN 'sin fecha de vencimiento' WHEN l.expires_at<$4::date THEN 'vencido el '||${fechaDiaTextoSql('l.expires_at')}
          WHEN ${enCuarentenaSql('b.laboratory_id', 'b.warehouse_id')} THEN 'en evaluación (almacén de cuarentena)'
          ELSE (SELECT 'retenido ('||string_agg(DISTINCT h.kind,', ')||')' FROM inventory_lot_holds h WHERE h.laboratory_id=b.laboratory_id AND h.lot_id=b.lot_id
            AND h.released_at IS NULL AND (h.warehouse_id IS NULL OR h.warehouse_id=b.warehouse_id)) END AS ineligible_reason
      FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
      WHERE b.laboratory_id=$1 AND b.sku_id=$2 AND b.warehouse_id=$3 AND b.on_hand>0 ORDER BY l.expires_at NULLS LAST,l.code`,
    [config.labId, sku.id, wh.id, fecha])).rows.map(r => ({...r, days_to_expiry: r.days_to_expiry === null ? null : Number(r.days_to_expiry)}));
    const d = (await disponibilidad(c, config, wh.id, [sku.id], fecha)).get(sku.id);
    return {lab_date: fecha, sku, warehouse: wh, availability: {e: d.e, c: d.c, l: d.l}, lots};
  });

  // Surtido, consumo y devolución ligados a órdenes (pestaña «Surtido y consumo»). El surtido entrega a la custodia de
  // producción y el consumo sale de esa custodia sin movimiento de almacén (source 'custodia', al costo de su entrega) o directo
  // de un almacén. Los totales separan lo consumido (cargado a órdenes) de lo entregado, que sigue siendo inventario hasta
  // consumirse, y de lo devuelto.
  read('/api/v1/inventario/surtido-consumo', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({q: z.string().trim().max(100).optional(), tipo: z.enum(['surtido', 'consumo', 'devolucion']).optional(), station_id: uuid.optional(),
      unit_id: uuid.optional(), limit: limitParam(500, 100), cursor: cursorParam}), req.query ?? {});
    const metodo = await metodoCosteo(c, config, auth);
    const codec = cursorFor({route: 'surtido-consumo', ...q, limit: undefined, cursor: undefined});
    const cur = codec.decode(q.cursor, [AT, ID]);
    const ev = `WITH ev AS (
        SELECT m.id,m.created_at AS at,m.movement_type AS kind,m.quantity,m.unit,m.sku_id,m.lot_id,m.warehouse_id,m.order_id,m.work_id,m.actor_id,
          co.id AS consumption_id,m.id AS cost_movement_id,'almacen'::text AS source
        FROM stock_movements m LEFT JOIN inventory_consumptions co ON (co.laboratory_id,co.movement_id)=(m.laboratory_id,m.id)
        WHERE m.laboratory_id=$1 AND m.movement_type IN ('surtido','consumo','devolucion')
        UNION ALL
        SELECT co.id,co.created_at,'consumo',-co.quantity,co.unit,co.sku_id,co.lot_id,co.warehouse_id,co.order_id,co.work_id,co.created_by,
          co.id,co.delivery_movement_id,'custodia'
        FROM inventory_consumptions co WHERE co.laboratory_id=$1 AND co.movement_id IS NULL
        UNION ALL
        -- D15 (051): corrección de un consumo, al costo del consumo que deshace (su movimiento o su entrega).
        SELECT cc.id,cc.created_at,'correccion',cc.quantity,co.unit,co.sku_id,co.lot_id,co.warehouse_id,co.order_id,co.work_id,cc.created_by,
          co.id,coalesce(co.movement_id,co.delivery_movement_id),CASE WHEN co.movement_id IS NULL THEN 'custodia' ELSE 'almacen' END
        FROM inventory_capture_corrections cc JOIN inventory_consumptions co ON (co.laboratory_id,co.id)=(cc.laboratory_id,cc.consumption_id)
        WHERE cc.laboratory_id=$1 AND cc.kind='consumo')`;
    const filtro = `($2::text IS NULL OR e.kind=$2 OR ($2='consumo' AND e.kind='correccion')) AND ($3::uuid IS NULL OR co.station_id=$3) AND ($4::uuid IS NULL OR pu.id=$4)
      AND ($5::text IS NULL OR s.code ILIKE $5 OR s.display_name ILIKE $5 OR l.code ILIKE $5 OR coalesce(oa.folio,'') ILIKE $5 OR coalesce(pu.code,'') ILIKE $5
        OR coalesce(sm.display_name,'') ILIKE $5 OR u.display_name ILIKE $5)`;
    const joins = desde => `FROM ${desde} e JOIN skus s ON (s.laboratory_id,s.id)=($1,e.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=($1,e.lot_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=($1,e.warehouse_id) JOIN users u ON (u.laboratory_id,u.id)=($1,e.actor_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,e.order_id) LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=($1,e.work_id)
      LEFT JOIN inventory_consumptions_net co ON (co.laboratory_id,co.id)=($1,e.consumption_id)
      LEFT JOIN inventory_capture_corrections ccx ON e.kind='correccion' AND (ccx.laboratory_id,ccx.id)=($1,e.id)
      LEFT JOIN stations st ON (st.laboratory_id,st.id)=(co.laboratory_id,co.station_id) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(co.laboratory_id,co.staff_id)
      LEFT JOIN reworks rw ON (rw.laboratory_id,rw.id)=(co.laboratory_id,co.rework_id) LEFT JOIN inventory_open_units ou ON (ou.laboratory_id,ou.id)=(co.laboratory_id,co.open_unit_id)
      ${metodo ? 'LEFT JOIN inventory_movement_costs($1,$6::text) mc ON mc.movement_id=e.cost_movement_id' : ''}`;
    const base = [config.labId, q.tipo ?? null, q.station_id ?? null, q.unit_id ?? null, q.q ? `%${q.q}%` : null, metodo];
    // Sin filtros sobre los datos unidos (texto, estación, unidad), la página se toma de los eventos antes de unirles sus datos y
    // los totales solo unen el costo (H-12): ni la página ni los totales arman las uniones de toda la historia. Mismo resultado:
    // cada unión es por llave única o por una llave foránea obligatoria, así que nunca quita ni repite un evento.
    const directo = !q.q && !q.station_id && !q.unit_id;
    const tipo = `($2::text IS NULL OR e.kind=$2 OR ($2='consumo' AND e.kind='correccion'))`;
    const pagina = directo ? `, evp AS (SELECT * FROM ev e WHERE ${tipo} AND ($7::timestamptz IS NULL OR (e.at,e.id)<($7::timestamptz,$8::uuid))
      ORDER BY e.at DESC,e.id DESC LIMIT $9)` : '';
    const rows = (await c.query(`${ev}${pagina} SELECT e.id,${isoText('e.at')} AS at,${atText('e.at')} AS at_key,e.kind,e.quantity::text AS quantity,e.unit,e.source,
        s.code AS sku_code,s.display_name AS sku_name,l.id AS lot_id,l.code AS lot_code,w.code AS warehouse_code,oa.folio AS order_folio,e.order_id,pu.id AS unit_id,pu.code AS unit_code,
        st.label AS station,coalesce(sm.display_name,u.display_name) AS responsible,rw.code AS rework_code,${folio('UA', 'ou.number')} AS open_unit_folio,co.captured_pieces::text AS pieces,
        co.applied_to_reservation::text AS applied_to_reservation,${folio('CON', 'co.number')} AS folio,co.id AS consumption_id,
        CASE WHEN e.kind='consumo' THEN co.corrected_quantity::text END AS corrected,${folio('COR', 'ccx.number')} AS correction_folio,ccx.reason AS correction_reason,
        ${metodo ? 'mc.unit_cost::numeric(14,4)::text' : 'NULL::text'} AS unit_cost,${metodo ? 'round(-e.quantity*mc.unit_cost,2)::text' : 'NULL::text'} AS cost
      ${joins(directo ? 'evp' : 'ev')} WHERE ${filtro} ${metodo ? '' : 'AND $6::text IS NULL'} AND ($7::timestamptz IS NULL OR (e.at,e.id)<($7::timestamptz,$8::uuid))
      ORDER BY e.at DESC,e.id DESC LIMIT $9`, [...base, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const sumas = `${metodo ? "round(sum(-e.quantity*mc.unit_cost) FILTER (WHERE e.kind IN ('consumo','correccion')),2)::text" : 'NULL::text'} AS costo_consumido,
        ${metodo ? "round(sum(-e.quantity*mc.unit_cost) FILTER (WHERE e.kind='surtido'),2)::text" : 'NULL::text'} AS costo_entregado,
        ${metodo ? "round(sum(e.quantity*mc.unit_cost) FILTER (WHERE e.kind='devolucion'),2)::text" : 'NULL::text'} AS costo_devuelto`;
    const tot = directo
      ? (await c.query(`${ev} SELECT count(*)::int AS registros,${sumas} FROM ev e
          ${metodo ? 'LEFT JOIN inventory_movement_costs($1,$3::text) mc ON mc.movement_id=e.cost_movement_id' : ''} WHERE ${tipo}`,
        metodo ? [config.labId, q.tipo ?? null, metodo] : [config.labId, q.tipo ?? null])).rows[0]
      : (await c.query(`${ev} SELECT count(*)::int AS registros,${sumas}
      ${joins('ev')} WHERE ${filtro} ${metodo ? '' : 'AND $6::text IS NULL'}`, base)).rows[0];
    const out = page(rows, q.limit, codec, r => [r.at_key, r.id], ['at_key']);
    return {costs: {visible: verCostos(auth), method: metodo, pending: verCostos(auth) && !metodo}, total: tot, items: out.items, next_cursor: out.next_cursor};
  });

  // Órdenes con reservas abiertas (selector del surtido heredado por orden).
  read('/api/v1/inventario/ordenes-surtido', LEER, async (c, req, auth) => {
    const pacientes = verPacientes(auth);
    const items = (await c.query(`SELECT o.id AS order_id,oa.folio,${pacientes ? 'h.patient_reference' : 'NULL::text'} AS patient,d.display_name AS dentist,cu.display_name AS customer,
        oa.priority,oa.committed_due_date::text AS committed_due_date,
        count(*) FILTER (WHERE r.status IN ('reservada','faltante'))::int AS open_reservations,count(*) FILTER (WHERE r.status='faltante')::int AS shortages,
        count(*) FILTER (WHERE r.status='surtida')::int AS fulfilled,count(*)::int AS reservations
      FROM stock_reservations r JOIN orders o ON (o.laboratory_id,o.id)=(r.laboratory_id,r.order_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      WHERE r.laboratory_id=$1 GROUP BY o.id,oa.folio,h.patient_reference,d.display_name,cu.display_name,oa.priority,oa.committed_due_date
      HAVING count(*) FILTER (WHERE r.status IN ('reservada','faltante'))>0 ORDER BY oa.committed_due_date NULLS LAST,oa.folio LIMIT 300`, [config.labId])).rows;
    return {items, patients_visible: pacientes};
  });

  // ── Reservas (heredadas: las crea el consumidor del evento orden_enviada según la receta) ─────────────────────────────
  read('/api/v1/inventario/reservas', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({q: z.string().trim().max(100).optional(), estado: z.enum(['reservada', 'faltante', 'surtida', 'cancelada']).optional(),
      warehouse_id: uuid.optional(), order_id: uuid.optional(), limit: limitParam(500, 200), cursor: cursorParam}), req.query ?? {});
    const pacientes = verPacientes(auth);
    const codec = cursorFor({route: 'reservas', ...q, limit: undefined, cursor: undefined});
    const cur = codec.decode(q.cursor, [AT, ID]);
    const filtro = `r.laboratory_id=$1 AND ($2::text IS NULL OR r.status=$2) AND ($3::uuid IS NULL OR r.warehouse_id=$3) AND ($4::uuid IS NULL OR r.order_id=$4)
      AND ($5::text IS NULL OR s.code ILIKE $5 OR s.display_name ILIKE $5 OR oa.folio ILIKE $5 OR coalesce(pu.code,'') ILIKE $5 OR d.display_name ILIKE $5
        ${pacientes ? "OR h.patient_reference ILIKE $5" : ''})`;
    const joins = `FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) JOIN warehouses w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.warehouse_id)
      JOIN orders o ON (o.laboratory_id,o.id)=(r.laboratory_id,r.order_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id) JOIN works wk ON (wk.laboratory_id,wk.id)=(r.laboratory_id,r.work_id)
      LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(r.laboratory_id,r.work_id)`;
    const base = [config.labId, q.estado ?? null, q.warehouse_id ?? null, q.order_id ?? null, q.q ? `%${q.q}%` : null];
    // D-9 (David, 2026-12-16): los conteos por estado dejan fuera lo que la persona cuenta a ciegas (las filas: D6, espera a David).
    const ocultosReservas = await ocultosPorConteo(c, config, auth);
    const rows = (await c.query(`SELECT r.id,${isoText('r.created_at')} AS created_at,${atText('r.created_at')} AS at_key,${isoText('r.updated_at')} AS updated_at,
        r.status,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,(r.quantity-r.fulfilled)::text AS pending,r.unit,
        s.id AS sku_id,s.code AS sku_code,s.display_name AS sku_name,w.id AS warehouse_id,w.code AS warehouse_code,r.order_id,oa.folio,wk.position AS work_position,
        pu.id AS unit_id,pu.code AS unit_code,${pacientes ? 'h.patient_reference' : 'NULL::text'} AS patient,d.display_name AS dentist,
        (SELECT json_build_object('action',a.action,'reason',a.reason,'at',${isoText('a.created_at')},'actor',au.display_name) FROM inventory_reservation_actions a
          JOIN users au ON (au.laboratory_id,au.id)=(a.laboratory_id,a.actor_id) WHERE a.laboratory_id=r.laboratory_id AND a.reservation_id=r.id ORDER BY a.created_at DESC LIMIT 1) AS last_action
      ${joins} WHERE ${filtro} AND ($6::timestamptz IS NULL OR (r.created_at,r.id)<($6::timestamptz,$7::uuid)) ORDER BY r.created_at DESC,r.id DESC LIMIT $8`,
    [...base, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const counts = (await c.query(`SELECT r.status,count(*)::int AS n ${joins} WHERE r.laboratory_id=$1 AND ($2::text IS NULL OR true) AND ($3::uuid IS NULL OR r.warehouse_id=$3)
      AND ($4::uuid IS NULL OR r.order_id=$4) AND ($5::text IS NULL OR s.code ILIKE $5 OR s.display_name ILIKE $5 OR oa.folio ILIKE $5 OR coalesce(pu.code,'') ILIKE $5
        OR d.display_name ILIKE $5 ${pacientes ? "OR h.patient_reference ILIKE $5" : ''}) AND r.sku_id<>ALL($6::uuid[]) GROUP BY r.status`,
    [...base, ocultosReservas.lista])).rows;
    const out = page(rows, q.limit, codec, r => [r.at_key, r.id], ['at_key']);
    return {patients_visible: pacientes, partial_total: ocultosReservas.lista.length > 0, counts: Object.fromEntries(counts.map(x => [x.status, x.n])), items: out.items, next_cursor: out.next_cursor};
  });

  command('/api/v1/inventario/reservas/:id/cancelacion', {
    name: 'cancelarReserva', params: idParam, permissions: AJUSTAR,
    schema: z.strictObject({reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), reservation_id: z.string(), status: z.string(), previous_status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const pre = (await c.query('SELECT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!pre) fail(404, 'NO_ENCONTRADO');
      await bloquearClaves(c, config, [pre]);
      const r = (await c.query('SELECT id,status,order_id,sku_id FROM stock_reservations WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!['reservada', 'faltante'].includes(r.status)) fail(409, 'TRANSICION_INVALIDA', `la reserva está ${r.status}`);
      await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
      await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
        VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status, body.reason, auth.user_id, key]);
      // Cancelado su último faltante, lo que el sistema detuvo por «Falta de material» vuelve a producción.
      if (r.status === 'faltante') await liberarPorMaterial(c, config, {orderId: r.order_id, nota: 'Se canceló la reserva que faltaba'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'reserva', entityId: r.id, action: 'reserva_cancelada',
        data: {order_id: r.order_id, previous_status: r.status, reason: body.reason}});
      return {status: 200, result: {operation_id: key, reservation_id: r.id, status: 'cancelada', previous_status: r.status}};
    },
  });

  // Protege faltantes (más antiguas primero) cuando la existencia libre ya cubre su cantidad pendiente completa: misma regla
  // del consumidor de reservas (cantidad completa ≤ L), con E sin lotes retenidos.
  command('/api/v1/inventario/reservas/proteccion', {
    name: 'protegerReservas', permissions: ['inventario.surtir', 'inventario.ajustar'],
    schema: z.strictObject({warehouse_id: uuid.nullable().optional().default(null), sku_id: uuid.nullable().optional().default(null)}),
    receipt: receiptFrom({operation_id: z.string(), evaluated: z.number(), protected: z.number(), reservations: z.array(z.string())}),
    execute: async ({client: c, auth, key, body}) => {
      const pre = (await c.query(`SELECT DISTINCT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND status='faltante'
        AND ($2::uuid IS NULL OR warehouse_id=$2) AND ($3::uuid IS NULL OR sku_id=$3)`, [config.labId, body.warehouse_id, body.sku_id])).rows;
      await bloquearClaves(c, config, pre);
      const fecha = await fechaLaboratorio(c, config);
      const faltantes = (await c.query(`SELECT id,order_id,sku_id,warehouse_id,(quantity-fulfilled)::text AS pending FROM stock_reservations WHERE laboratory_id=$1 AND status='faltante'
        AND ($2::uuid IS NULL OR warehouse_id=$2) AND ($3::uuid IS NULL OR sku_id=$3) ORDER BY created_at,id FOR UPDATE`, [config.labId, body.warehouse_id, body.sku_id])).rows;
      const protegidas = [], ordenes = new Set();
      for (const r of faltantes) {
        const d = (await disponibilidad(c, config, r.warehouse_id, [r.sku_id], fecha)).get(r.sku_id);
        if (!(await compara(c, r.pending, '<=', d.l))) continue;
        await c.query("UPDATE stock_reservations SET status='reservada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
        await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,actor_id,operation_id)
          VALUES($1,$2,$3,'protegida','faltante',$4,$5)`, [config.labId, randomUUID(), r.id, auth.user_id, key]);
        protegidas.push(r.id);
        ordenes.add(r.order_id);
      }
      for (const orderId of ordenes) await liberarPorMaterial(c, config, {orderId});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'reserva', action: 'faltantes_reevaluados',
        data: {evaluated: String(faltantes.length), protected: String(protegidas.length)}});
      return {status: 200, result: {operation_id: key, evaluated: faltantes.length, protected: protegidas.length, reservations: protegidas}};
    },
  });

  // D3 (David, 2026-10-04): revisión de reservas contra la existencia utilizable. Cubre lo que no tiene un evento propio, como
  // un lote que caducó: en cada clave donde lo protegido ya no cabe, las reservas con la fecha compromiso más lejana pasan a
  // faltante, con su acción y el aviso a Almacén. No hay planificador en este entorno: la dispara Almacén desde Reservas.
  command('/api/v1/inventario/reservas/revision', {
    name: 'revisarReservas', permissions: ['inventario.surtir', 'inventario.ajustar'],
    schema: z.strictObject({}),
    receipt: receiptFrom({operation_id: z.string(), evaluated: z.number(), degraded: z.number(), reservations: z.array(z.string())}),
    execute: async ({client: c, auth, key}) => {
      const claves = (await c.query("SELECT DISTINCT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND status='reservada'", [config.labId])).rows;
      const degradadas = await degradarReservas(c, config, {claves, motivo: 'revisión de reservas (caducidades y retenciones vigentes)', actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'reserva', action: 'reservas_revisadas',
        data: {evaluated: String(claves.length), degraded: String(degradadas.length)}});
      return {status: 200, result: {operation_id: key, evaluated: claves.length, degraded: degradadas.length, reservations: degradadas.map(d => d.reservation_id)}};
    },
  });

  // ── Unidades abiertas y rendimiento ─────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/unidades-abiertas', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['abiertas', 'cerradas', 'todas']).optional().default('abiertas'), q: z.string().trim().max(100).optional()}), req.query ?? {});
    const metodo = await metodoCosteo(c, config, auth);
    // Costos de las atribuciones con el costo de SU movimiento (mismo criterio que el consumo por UP); el remanente cerrado
    // se valora con el costo de su merma. Todo en PostgreSQL; el navegador solo formatea.
    const items = (await c.query(`${metodo ? 'WITH mc AS MATERIALIZED (SELECT movement_id,unit_cost FROM inventory_movement_costs($1,$4::text))' : ''}
      SELECT ou.id,${folio('UA', 'ou.number')} AS folio,ou.status,ou.capacity::text AS capacity,ou.yield_label,ou.machine,ou.note,ou.close_note,
        ${isoText('ou.opened_at')} AS opened_at,${isoText('ou.closed_at')} AS closed_at,ou.revision::text AS revision,ou.unit,
        s.id AS sku_id,s.code AS sku_code,s.display_name AS sku_name,sp.photo_key,sp.category_code,l.id AS lot_id,l.code AS lot_code,
        w.id AS warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,u.display_name AS opened_by,cu.display_name AS closed_by,
        ua.q::numeric(14,4)::text AS used,ua.p::numeric(14,4)::text AS pieces,um.q::numeric(14,4)::text AS waste,(1-ua.q-um.q)::numeric(14,4)::text AS remaining,
        ${metodo ? 'lc.unit_cost::numeric(14,4)::text' : 'NULL::text'} AS unit_cost,
        ${metodo ? 'ua.v::text' : 'NULL::text'} AS used_value,${metodo ? 'um.v::text' : 'NULL::text'} AS waste_value,
        ou.reusable_pieces::text AS reusable_pieces,ou.reusable_basis,ou.reusable_note,${isoText('ou.reusable_at')} AS reusable_at,ru.display_name AS reusable_by,
        (SELECT json_agg(json_build_object('id',co.id,'folio',${folio('CON', 'co.number')},'unit_code',pu.code,'order_folio',oa.folio,'quantity',co.captured_quantity::text,
          'corrected',co.corrected_quantity::text,'pieces',co.captured_pieces::text,'at',${isoText('co.created_at')}) ORDER BY co.created_at)
          FROM inventory_consumptions_net co LEFT JOIN production_units pu ON (pu.laboratory_id,pu.id)=(co.laboratory_id,co.production_unit_id)
          LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(co.laboratory_id,co.order_id) WHERE co.laboratory_id=ou.laboratory_id AND co.open_unit_id=ou.id) AS attributions,
        (SELECT json_agg(json_build_object('order_folio',oa.folio,'position',w.position,'attributed',a.attributed::text,'quantity',a.quantity::text) ORDER BY oa.folio,w.position)
          FROM inventory_loss_allocations a JOIN works w ON (w.laboratory_id,w.id)=(a.laboratory_id,a.work_id)
          JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(a.laboratory_id,a.order_id) WHERE a.laboratory_id=ou.laboratory_id AND a.open_unit_id=ou.id) AS waste_allocations
      FROM inventory_open_units ou JOIN skus s ON (s.laboratory_id,s.id)=(ou.laboratory_id,ou.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(ou.laboratory_id,ou.lot_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(ou.laboratory_id,ou.warehouse_id) LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(ou.laboratory_id,ou.sku_id)
      JOIN users u ON (u.laboratory_id,u.id)=(ou.laboratory_id,ou.opened_by) LEFT JOIN users cu ON (cu.laboratory_id,cu.id)=(ou.laboratory_id,ou.closed_by)
      LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=(ou.laboratory_id,ou.reusable_by)
      CROSS JOIN LATERAL (SELECT coalesce(sum(co.quantity),0) AS q,coalesce(sum(co.pieces),0) AS p,${metodo ? 'round(sum(co.quantity*mc.unit_cost),2)' : 'NULL::numeric'} AS v
        FROM inventory_consumptions_net co ${metodo ? 'LEFT JOIN mc ON mc.movement_id=co.movement_id' : ''} WHERE co.laboratory_id=ou.laboratory_id AND co.open_unit_id=ou.id) ua
      CROSS JOIN LATERAL (SELECT coalesce(sum(lo.quantity),0) AS q,${metodo ? 'round(sum(lo.quantity*mc.unit_cost),2)' : 'NULL::numeric'} AS v
        FROM inventory_losses lo ${metodo ? 'LEFT JOIN mc ON mc.movement_id=lo.movement_id' : ''} WHERE lo.laboratory_id=ou.laboratory_id AND lo.open_unit_id=ou.id) um
      ${metodo ? 'LEFT JOIN inventory_lot_costs($1,$4::text) lc ON lc.lot_id=ou.lot_id' : ''}
      WHERE ou.laboratory_id=$1 AND ($2='todas' OR ($2='abiertas')=(ou.status='abierta'))
        AND ($3::text IS NULL OR s.code ILIKE $3 OR s.display_name ILIKE $3 OR l.code ILIKE $3 OR coalesce(ou.machine,'') ILIKE $3) ${metodo ? '' : 'AND $4::text IS NULL'}
      ORDER BY ou.status,ou.opened_at DESC`, [config.labId, q.estado, q.q ? `%${q.q}%` : null, metodo])).rows;
    return {costs: {visible: verCostos(auth), method: metodo, pending: verCostos(auth) && !metodo}, items};
  });

  command('/api/v1/inventario/unidades-abiertas', {
    name: 'abrirUnidad', permissions: CONSUMIR,
    schema: z.strictObject({lot_id: uuid, machine: optionalText(120), note: optionalText(1000)}),
    receipt: receiptFrom({operation_id: z.string(), open_unit_id: z.string(), folio: z.string(), capacity: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const lot = (await c.query(`SELECT l.id,l.sku_id,l.code,s.unit,s.code AS sku_code,sp.yield_per_unit::text AS capacity,sp.yield_label FROM stock_lots l
        JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(l.laboratory_id,l.sku_id)
        WHERE l.laboratory_id=$1 AND l.id=$2`, [config.labId, body.lot_id])).rows[0];
      if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
      if (!lot.capacity) fail(409, 'SIN_RENDIMIENTO', `el artículo ${lot.sku_code} no tiene rendimiento por unidad configurado en el catálogo`);
      // Bodega única (David, 2026-12-15): la unidad se abre en la Bodega, sin traspaso; lo que se consume sale de ella.
      const bodega = await almacenActivo(c, config, await almacenPredeterminado(c, config));
      await bloquearClaves(c, config, [{sku_id: lot.sku_id, warehouse_id: bodega.id}]);
      const fecha = await fechaLaboratorio(c, config);
      const r = await loteEnAlmacen(c, config, lot.id, bodega.id, fecha);
      if (r.en_cuarentena) fail(409, 'MATERIAL_EN_EVALUACION', `el lote ${lot.code} está en evaluación de Calidad`);
      if (r.retenido) fail(409, 'LOTE_RETENIDO', `el lote ${lot.code} tiene una retención activa`);
      if (!r.vigente) fail(409, 'LOTE_NO_ELEGIBLE', `el lote ${lot.code} no está vigente`);
      // Lo que queda de las unidades ya abiertas de este lote sigue en la existencia: no cuenta como otra unidad completa.
      const libre = (await c.query(`SELECT ($4::numeric-coalesce(sum(greatest(1-coalesce((SELECT sum(n.quantity) FROM inventory_consumptions_net n WHERE n.laboratory_id=ou.laboratory_id AND n.open_unit_id=ou.id),0)
          -coalesce((SELECT sum(x.quantity) FROM inventory_losses x WHERE x.laboratory_id=ou.laboratory_id AND x.open_unit_id=ou.id),0),0)),0))::text AS q
        FROM inventory_open_units ou WHERE ou.laboratory_id=$1 AND ou.lot_id=$2 AND ou.warehouse_id=$3 AND ou.status='abierta'`, [config.labId, lot.id, bodega.id, r.on_hand])).rows[0].q;
      if (!(await compara(c, '1', '<=', libre))) fail(409, 'EXISTENCIA_INSUFICIENTE', `el lote ${lot.code} no tiene otra unidad completa en ${bodega.code}`);
      const id = randomUUID();
      const f = (await c.query(`INSERT INTO inventory_open_units(laboratory_id,id,sku_id,lot_id,unit,warehouse_id,transfer_id,capacity,yield_label,machine,note,opened_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9,$10,$11,$12,$13) RETURNING ${folio('UA', 'number')} AS folio`,
      [config.labId, id, lot.sku_id, lot.id, lot.unit, bodega.id, null, lot.capacity, lot.yield_label, body.machine, body.note, auth.user_id, key])).rows[0].folio;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'unidad_abierta', entityId: id, action: 'unidad_abierta',
        data: {folio: f, lot: lot.code, warehouse: bodega.code, capacity: lot.capacity}});
      return {status: 201, result: {operation_id: key, open_unit_id: id, folio: f, capacity: lot.capacity}};
    },
  });

  command('/api/v1/inventario/unidades-abiertas/:id/atribucion', {
    name: 'atribuirUnidad', params: idParam, permissions: CONSUMIR,
    schema: z.strictObject({unit_id: uuid, pieces: positiveQuantity.optional(), quantity: positiveQuantity.optional(), station_id: uuid.nullable().optional().default(null),
      staff_id: uuid.nullable().optional().default(null), note: optionalText(1000)}).refine(v => (v.pieces === undefined) !== (v.quantity === undefined), 'indica piezas o fracción, no ambas'),
    receipt: consumoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const ou = (await c.query(`SELECT ou.id,ou.sku_id,ou.lot_id,ou.warehouse_id,ou.capacity::text AS capacity,ou.status,${folio('UA', 'ou.number')} AS folio
        FROM inventory_open_units ou WHERE ou.laboratory_id=$1 AND ou.id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!ou) fail(404, 'NO_ENCONTRADO');
      if (ou.status !== 'abierta') fail(409, 'UNIDAD_CERRADA', `la unidad ${ou.folio} está cerrada`);
      // A1: la UP con su bloqueo compartido, después de la unidad abierta (unidad abierta → UP).
      const up = await unidadProduccion(c, config, body.unit_id, {bloquear: true});
      if (up.status === 'entregada') fail(409, 'UP_ENTREGADA', `la unidad ${up.code} ya fue entregada`);
      if (up.status === 'cancelada') fail(409, 'UNIDAD_CANCELADA', `la unidad ${up.code} se canceló con su orden`);
      await existeActivo(c, config, 'stations', body.station_id, 'estación');
      await existeActivo(c, config, 'staff_members', body.staff_id, 'personal');
      // Por piezas: fracción = redondeo(acumulado después) − redondeo(acumulado antes), y la última pieza toma exactamente lo
      // que resta. Así la suma de todas las piezas es la unidad entera, sin residuo de redondeo (DEF-INV-06).
      let cantidad = body.quantity;
      if (body.pieces !== undefined) {
        const previas = (await c.query(`SELECT coalesce(sum(pieces),0)::text AS p FROM inventory_consumptions_net WHERE laboratory_id=$1 AND open_unit_id=$2 AND pieces IS NOT NULL`,
          [config.labId, ou.id])).rows[0].p;
        cantidad = await calcula(c, `CASE WHEN $1::numeric+$2::numeric>=$3::numeric THEN NULL
          ELSE round(($1::numeric+$2::numeric)/$3::numeric,4)-round($1::numeric/$3::numeric,4) END`, [previas, body.pieces, ou.capacity]);
      }
      const usado = (await c.query(`SELECT (coalesce((SELECT sum(quantity) FROM inventory_consumptions_net WHERE laboratory_id=$1 AND open_unit_id=$2),0)
        +coalesce((SELECT sum(quantity) FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2),0))::text AS u`, [config.labId, ou.id])).rows[0].u;
      // D5 (David, 2026-12-13): el resto fraccionario pudo darse de baja o ajustarse por conteo antes del cierre; el remanente contable
      // se acota al saldo vigente del lote en el almacén de la unidad (y no es negativo), para que cerrar no falle por EXISTENCIA_INSUFICIENTE.
      const saldoU = (await c.query('SELECT coalesce((SELECT on_hand FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4),0)::text AS q',
        [config.labId, ou.sku_id, ou.lot_id, ou.warehouse_id])).rows[0].q;
      const restante = await calcula(c, 'greatest(least(1-$1::numeric,$2::numeric),0)::numeric(14,4)', [usado, saldoU]);
      if (cantidad === null) cantidad = restante;
      if (!(await compara(c, cantidad, '>', '0'))) fail(409, 'FRACCION_EXCEDE', `la unidad ${ou.folio} ya no tiene fracción por atribuir`);
      if (!(await compara(c, cantidad, '<=', restante))) fail(409, 'FRACCION_EXCEDE', `la unidad ${ou.folio} tiene ${restante} disponible; se pidió ${cantidad}`);
      const w = await almacenActivo(c, config, ou.warehouse_id);
      const r = await aplicarConsumo(c, config, {up, warehouse: w, lineas: [{lot_id: ou.lot_id, quantity: cantidad}], auth, key,
        extra: {station_id: body.station_id ?? up.station_id, staff_id: body.staff_id, note: body.note, open_unit_id: ou.id, open_unit_folio: ou.folio, pieces: body.pieces ?? null}});
      const queda = await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [restante, cantidad]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'unidad_abierta', entityId: ou.id, action: 'unidad_atribuida',
        data: {folio: ou.folio, unit: up.code, quantity: cantidad, pieces: body.pieces ?? null, remaining: queda}});
      return {status: 201, result: {operation_id: key, unit_id: up.id, unit_code: up.code, lines: r.lineas, reservations: r.reservas, open_unit_id: ou.id, remaining: queda}};
    },
  });

  // D8 (David, 2026-10-04; migración 047): remanente reutilizable de una unidad abierta. Quien consume registra cuántas piezas
  // estima (o midió) que aún salen del remanente. Es una estimación rotulada, nunca existencia genérica: la unidad sigue abierta,
  // se puede seguir atribuyendo y al cerrarla solo lo no usado pasa a merma. Registrarlo otra vez reemplaza la estimación (la
  // anterior queda en la bitácora).
  command('/api/v1/inventario/unidades-abiertas/:id/remanente', {
    name: 'registrarRemanente', params: idParam, permissions: CONSUMIR,
    schema: z.strictObject({expected_revision: revision, pieces: quantity, basis: z.enum(['estimacion', 'medicion']), note: optionalText(500)}),
    receipt: receiptFrom({operation_id: z.string(), open_unit_id: z.string(), folio: z.string(), reusable_pieces: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const ou = (await c.query(`SELECT ou.id,ou.status,ou.revision::text AS revision,ou.reusable_pieces::text AS previas,${folio('UA', 'ou.number')} AS folio
        FROM inventory_open_units ou WHERE ou.laboratory_id=$1 AND ou.id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!ou) fail(404, 'NO_ENCONTRADO');
      if (ou.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la unidad abierta cambió (revisión vigente ${ou.revision})`);
      if (ou.status !== 'abierta') fail(409, 'UNIDAD_CERRADA', `la unidad ${ou.folio} ya está cerrada`);
      const r = (await c.query(`UPDATE inventory_open_units SET reusable_pieces=$3::numeric,reusable_basis=$4,reusable_note=$5,reusable_by=$6,reusable_at=clock_timestamp(),
          reusable_operation_id=$7,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING reusable_pieces::text AS p,revision::text AS revision`,
      [config.labId, ou.id, body.pieces, body.basis, body.note, auth.user_id, key])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'unidad_abierta', entityId: ou.id, action: 'remanente_registrado',
        data: {folio: ou.folio, pieces: r.p, previous: ou.previas, basis: body.basis, note: body.note}});
      return {status: 200, result: {operation_id: key, open_unit_id: ou.id, folio: ou.folio, reusable_pieces: r.p, revision: r.revision}};
    },
  });

  command('/api/v1/inventario/unidades-abiertas/:id/cierre', {
    name: 'cerrarUnidad', params: idParam, permissions: CONSUMIR,
    schema: z.strictObject({expected_revision: revision, reason_code: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/), note: optionalText(1000)}),
    // Si el remanente genera merma, cerrar exige además `inventario.ajustar`: la misma regla que registrar una merma
    // (`registrarMerma`). Se comprueba antes de reservar la operación (un rechazo no escribe nada); cerrar sin
    // remanente conserva el permiso de consumir. El remanente solo baja (las atribuciones lo consumen), así que no
    // puede aparecer entre esta comprobación y el cierre; aun así `execute` la repite.
    authorize: async ({client: c, auth, params}) => {
      if (labScope(auth, 'inventario.ajustar')) return;
      if (await remanenteGeneraMerma(c, params.id)) fail(403, 'NO_AUTORIZADO', 'cerrar con remanente registra una merma y exige inventario.ajustar');
    },
    receipt: receiptFrom({operation_id: z.string(), open_unit_id: z.string(), folio: z.string(), waste: z.string(), loss_folio: z.string().nullable(),
      allocations: z.array(z.object({work_id: z.string(), order_folio: z.string(), position: z.number(), attributed: z.string(), quantity: z.string()}))}),
    execute: async ({client: c, auth, key, params, body}) => {
      const ou = (await c.query(`SELECT ou.id,ou.sku_id,ou.lot_id,ou.warehouse_id,ou.status,ou.revision::text AS revision,${folio('UA', 'ou.number')} AS folio
        FROM inventory_open_units ou WHERE ou.laboratory_id=$1 AND ou.id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!ou) fail(404, 'NO_ENCONTRADO');
      if (ou.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la unidad abierta cambió (revisión vigente ${ou.revision})`);
      if (ou.status !== 'abierta') fail(409, 'UNIDAD_CERRADA', `la unidad ${ou.folio} ya está cerrada`);
      const usado = (await c.query(`SELECT (coalesce((SELECT sum(quantity) FROM inventory_consumptions_net WHERE laboratory_id=$1 AND open_unit_id=$2),0)
        +coalesce((SELECT sum(quantity) FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2),0))::text AS u`, [config.labId, ou.id])).rows[0].u;
      // D5 (David, 2026-12-13): el resto fraccionario pudo darse de baja o ajustarse por conteo antes del cierre; el remanente contable
      // se acota al saldo vigente del lote en el almacén de la unidad (y no es negativo), para que cerrar no falle por EXISTENCIA_INSUFICIENTE.
      const saldoU = (await c.query('SELECT coalesce((SELECT on_hand FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4),0)::text AS q',
        [config.labId, ou.sku_id, ou.lot_id, ou.warehouse_id])).rows[0].q;
      const restante = await calcula(c, 'greatest(least(1-$1::numeric,$2::numeric),0)::numeric(14,4)', [usado, saldoU]);
      let loss = null, reparto = [];
      if (await compara(c, restante, '>', '0')) {
        if (!labScope(auth, 'inventario.ajustar')) fail(403, 'NO_AUTORIZADO', 'cerrar con remanente registra una merma y exige inventario.ajustar');
        const w = (await c.query('SELECT id,code FROM warehouses WHERE laboratory_id=$1 AND id=$2', [config.labId, ou.warehouse_id])).rows[0];
        loss = await registrarPerdida(c, config, {kind: 'merma', lotId: ou.lot_id, warehouse: w, quantity: restante, reasonCode: body.reason_code, note: `${body.note ? `${body.note} · ` : ''}remanente contable de ${ou.folio}: 1 − lo atribuido (calculado, no medido)`.slice(0, 1000),
          openUnitId: ou.id, auth, key, permitirRetenido: true});
        reparto = await repartirMerma(c, config, {loss, ou, auth, key});
      }
      await c.query(`UPDATE inventory_open_units SET status='cerrada',closed_by=$3,closed_at=clock_timestamp(),close_operation_id=$4,close_note=$5,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2`, [config.labId, ou.id, auth.user_id, key, body.note]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'unidad_abierta', entityId: ou.id, action: 'unidad_cerrada',
        data: {folio: ou.folio, waste: restante, loss: loss?.folio ?? null, allocations: reparto.map(x => `${x.order_folio}/${x.position}: ${x.quantity}`).join(', ') || null}});
      return {status: 200, result: {operation_id: key, open_unit_id: ou.id, folio: ou.folio, waste: restante, loss_folio: loss?.folio ?? null, allocations: reparto}};
    },
  });
}

// D13 (David, 2026-10-30 y 2026-12-16; migración 278): la merma con que se cierra una unidad abierta se reparte entre los trabajos
// que la usaron, por su fracción atribuida neta. El reparto es acumulado (redondeo del acumulado después menos el de antes, en el
// orden de los trabajos), así que la suma es exactamente la merma; una parte que redondea a cero no se registra. Sin atribuciones,
// la merma se queda como merma de almacén. Solo la merma: el remanente reutilizable no se reparte.
async function repartirMerma(c, config, {loss, ou, auth, key}) {
  return (await c.query(`WITH f AS (SELECT n.order_id,n.work_id,sum(n.quantity) AS q FROM inventory_consumptions_net n
        WHERE n.laboratory_id=$1 AND n.open_unit_id=$2 GROUP BY n.order_id,n.work_id HAVING sum(n.quantity)>0),
      t AS (SELECT sum(q) AS total FROM f),
      r AS (SELECT f.*,sum(f.q) OVER (ORDER BY f.work_id) AS acum FROM f),
      p AS (SELECT r.order_id,r.work_id,r.q,(round($3::numeric*r.acum/t.total,4)-round($3::numeric*(r.acum-r.q)/t.total,4))::numeric(14,4) AS parte FROM r CROSS JOIN t),
      ins AS (INSERT INTO inventory_loss_allocations(laboratory_id,id,loss_id,open_unit_id,order_id,work_id,work_revision,sku_id,lot_id,attributed,quantity,created_by,operation_id)
        SELECT $1,gen_random_uuid(),$4,$2,p.order_id,p.work_id,w.work_revision,$5,$6,p.q,p.parte,$7,$8 FROM p
          JOIN works w ON (w.laboratory_id,w.id)=($1,p.work_id) WHERE p.parte>0
        RETURNING work_id,order_id,attributed,quantity)
    SELECT i.work_id,oa.folio AS order_folio,w.position,i.attributed::text AS attributed,i.quantity::text AS quantity FROM ins i
      JOIN works w ON (w.laboratory_id,w.id)=($1,i.work_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,i.order_id) ORDER BY oa.folio,w.position`,
  [config.labId, ou.id, loss.quantity, loss.id, ou.sku_id, ou.lot_id, auth.user_id, key])).rows;
}

// Merma o baja: movimiento 'merma' (negativo) ligado a su registro con motivo del catálogo motivos_merma. Una merma puede
// salir de un lote retenido o vencido (es justamente cómo se da de baja); nunca deja el saldo negativo.
export async function registrarPerdida(c, config, {kind, lotId, warehouse, quantity, reasonCode, stationId = null, staffId = null, unitId = null, note = null,
  recallId = null, openUnitId = null, auth, key, bajaPorEvaluacion = false}) {
  await codigoCatalogo(c, config, 'motivos_merma', reasonCode, 'motivo');
  await existeActivo(c, config, 'stations', stationId, 'estación');
  await existeActivo(c, config, 'staff_members', staffId, 'personal');
  let up = null;
  if (unitId) up = await unidadProduccion(c, config, unitId);
  const lot = (await c.query('SELECT l.id,l.sku_id,l.code,s.unit FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.id=$2',
    [config.labId, lotId])).rows[0];
  if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
  await bloquearClaves(c, config, [{sku_id: lot.sku_id, warehouse_id: warehouse.id}]);
  const fecha = await fechaLaboratorio(c, config);
  const saldo = (await c.query('SELECT coalesce(on_hand,0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4',
    [config.labId, lot.sku_id, lot.id, warehouse.id])).rows[0]?.q ?? '0';
  if (kind === 'baja' && !bajaPorEvaluacion) {
    const estado = (await c.query(`SELECT ${estadoSql('$1', '$4', '$2', '$3', 'l.expires_at')} AS estado FROM stock_lots l WHERE l.laboratory_id=$1 AND l.id=$2`,
      [config.labId, lot.id, warehouse.id, fecha])).rows[0].estado;
    if (!ESTADOS_PERDIDA.includes(estado)) {
      fail(409, 'BAJA_NO_APLICA', `la baja es para material no apto (caducado, dañado o bloqueado); el lote ${lot.code} en ${warehouse.code} está ${estado}${estado === 'cuarentena' ? ': lo no apto en cuarentena lo dictamina Calidad y la baja se ejecuta desde su evaluación' : ''}`);
    }
  }
  if (!(await compara(c, quantity, '<=', saldo))) fail(409, 'EXISTENCIA_INSUFICIENTE', `lote ${lot.code} en ${warehouse.code}: solicitado ${quantity}, existencia ${saldo}`);
  // D5 (David, 2026-12-13): toda baja fuera de una unidad abierta respeta la pieza entera (merma manual, baja de lo no apto, cierre de recall).
  // Una fracción solo cabe hasta el resto de una unidad abierta de ese lote en ese almacén; dar de baja todo el saldo ya no exime.
  if (!openUnitId) await exigirPiezaEntera(c, config, {skuId: lot.sku_id, lotId: lot.id, warehouseId: warehouse.id, quantity, baja: true});
  const mov = await insertarMovimiento(c, config, {type: 'merma', sku_id: lot.sku_id, lot_id: lot.id, warehouse_id: warehouse.id, quantity: `-${quantity}`, unit: lot.unit,
    actor: auth.user_id, operation: key, reason: `${kind} (${reasonCode})${note ? `: ${note.slice(0, 200)}` : ''}`});
  const id = randomUUID();
  const f = (await c.query(`INSERT INTO inventory_losses(laboratory_id,id,movement_id,kind,sku_id,lot_id,warehouse_id,unit,quantity,reason_code,station_id,staff_id,order_id,production_unit_id,
    recall_id,open_unit_id,note,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::numeric,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING ${folio('MER', 'number')} AS folio`,
  [config.labId, id, mov.id, kind, lot.sku_id, lot.id, warehouse.id, lot.unit, quantity, reasonCode, stationId, staffId, up?.order_id ?? null, up?.id ?? null,
    recallId, openUnitId, note, auth.user_id, key])).rows[0].folio;
  // D3: una merma o baja de existencia utilizable puede dejar reservas protegidas sin cobertura.
  await degradarReservas(c, config, {claves: [{sku_id: lot.sku_id, warehouse_id: warehouse.id}], fecha, motivo: `${kind} ${f} del lote ${lot.code}`,
    actor: auth.user_id, operation: key});
  return {id, folio: f, quantity: (await calcula(c, '$1::numeric(14,4)', [quantity])), unit: lot.unit, movement_id: mov.id, sku_id: lot.sku_id, fecha};
}

void ApiError; void notify;
