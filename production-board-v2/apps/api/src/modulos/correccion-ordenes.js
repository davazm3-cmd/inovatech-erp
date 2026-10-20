import {almacenPredeterminado} from '../almacen.js';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid, canonical, orderBody, workQuantity, validarCantidadTrabajo, textoCaptura, motivoCaptura} from '../contracts.js';
import {commandRunner} from '../commands.js';
import {customerContext, requireCustomerRead} from '../customer-access.js';
import {authorizeCapture} from '../order-access.js';
import {validateWorkDetails, exigirCatalogoDentalPermitido} from '../dental-contract.js';
import {demandSnapshot} from '../inventory.js';
import {receiptFrom, revision, fail, audit, notify, preautorizar} from '../comun.js';
import {eventoOrden} from '../dominio/ordenes.js';
import {bloquearClaves} from '../dominio/inventarios.js';
import {bloquearCustodias, anotar, moverCustodia, reponerNecesidad} from '../dominio/custodia.js';

// Corregir y reenviar una orden devuelta (SPEC-02 §9.5 (3) y §9.5.2 «Correcciones de trabajos»; SPEC-03 `corregirOrden`:
// «lista explícita de altas/correcciones/retiros de pendientes, IDs estables»).
// - Solo una orden con «requiere corrección»: ninguno de sus trabajos está incorporado. La orden vuelve a «en revisión»
//   en la misma operación.
// - Autoridad: la de captura (ACC-01) en el contexto comercial elegido, sobre la cabecera resultante, más la lectura del
//   objeto (precondición técnica de actuar sobre él). Se comprueba antes de reservar la operación: un rechazo no escribe.
// - Corregir mantiene la identidad: cada trabajo corregido conserva id y posición y recibe una versión nueva de su
//   contenido (work_revision + 1). Lo que cambia de la cabecera (paciente, solicitante, origen), una versión nueva de
//   cabecera. Fechas e instrucciones comunes no se cambian aquí (cambio controlado de cabecera).
// - Descripción, instrucciones y datos dentales omitidos se conservan: quien corrige puede no tener acceso a leerlos.
// - Alta: trabajo nuevo con la siguiente posición libre (no se reutilizan), versión 1 y sin revisión, validado como en la
//   captura. Retiro (039): el trabajo deja de ser vigente y conserva su fila, sus versiones y quién, cuándo, por qué y con
//   qué operación se retiró. La orden no queda sin trabajos vigentes; un retirado no se corrige ni se vuelve a retirar.
// - Demanda de material: la de los trabajos que cambian de producto o de cantidad, y la de los agregados, la congela un
//   evento orden_enviada nuevo, que el despachador reserva como en la captura. Las reservas pendientes de los corregidos y
//   de los retirados se cancelan con su acción registrada. Con la demanda anterior aún sin procesar no se cambia nada (409).
// - Material ya entregado (política aprobada el 2026-10-04, migración 040): queda «por resolver» por entrega y cantidad
//   (conservar, consumido, perdido o devolución, en Inventarios), también si el trabajo se retira. La demanda corregida que
//   ese material aún cubre no se reserva otra vez (cobertura provisional). Nada se consume, restituye ni cobra por corregir.
// - Diferencias de material (D20): son de la versión del trabajo. Corregir la cabecera no cambia esa versión y lo aceptado
//   sigue aplicando. Corregir el trabajo (técnico o de cantidad) deja sus diferencias como historia de la versión anterior
//   y la línea se reevalúa en la nueva; lo que una diferencia aceptada había liberado vuelve a reservarse por la vía normal
//   (con demanda nueva, en su evento; sin ella, como material adicional). Nada se traslada ni se invalida en silencio: la
//   corrección registra qué diferencias quedan por reevaluar.
const TEXTO = z.string().max(10000).nullable();
const TEXTO_CAPTURA = textoCaptura(10000).nullable();
export const motivoCorreccionOrden = motivoCaptura().min(1);
const trabajo = z.strictObject({
  work_id: uuid, category: z.enum(['fija', 'removible', 'implante', 'ortodoncia', 'guardas', 'servicios']),
  catalog_item_id: uuid, catalog_item_version: z.string().regex(/^[1-9][0-9]*$/).max(18),
  quantity: workQuantity,
  unit: z.string().min(1).max(100), details_schema_version: z.string().min(1).max(100),
  description: TEXTO_CAPTURA.optional(), instructions: TEXTO_CAPTURA.optional(), details: z.record(z.string(), z.unknown()).optional(),
}).superRefine((w, ctx) => { if (w.details !== undefined) validateWorkDetails(w, ctx); });
// Un trabajo agregado lleva el mismo contrato que un trabajo de la captura (client_work_key solo correlaciona la respuesta).
const nuevoTrabajo = orderBody.shape.works.element;
export const cuerpoCorregirOrden = z.strictObject({
  contract_version: z.literal('2'), customer_id: uuid, context_id: uuid, expected_revision: revision, reason: motivoCorreccionOrden,
  header: z.strictObject({patient_reference: textoCaptura(300).min(1).optional(), requesting_dentist_id: uuid.optional(),
    origin_channel: TEXTO.optional(), origin_reference: TEXTO.optional()}).optional().default({}),
  works: z.array(trabajo).max(50).optional().default([]),
  added_works: z.array(nuevoTrabajo).max(50).optional().default([]),
  withdrawn_work_ids: z.array(uuid).max(50).optional().default([]),
}).refine(v => new Set([...v.works.map(w => w.work_id), ...v.withdrawn_work_ids]).size === v.works.length + v.withdrawn_work_ids.length,
  'trabajo repetido, o corregido y retirado a la vez')
  .refine(v => new Set(v.added_works.map(w => w.client_work_key)).size === v.added_works.length, 'client_work_key repetida')
  .refine(v => v.works.length > 0 || v.added_works.length > 0 || v.withdrawn_work_ids.length > 0 || Object.keys(v.header).length > 0, 'sin cambios');
const CABECERA = {patient_reference: 'paciente', requesting_dentist_id: 'dentista solicitante', origin_channel: 'canal de origen', origin_reference: 'referencia de origen'};
const recibo = receiptFrom({operation_id: z.string(), order_id: z.string(), folio: z.string(), revision: z.string(), order_revision: z.string(),
  header_revision: z.string(), review_status: z.string(), reservations_cancelled: z.number(),
  works: z.array(z.object({work_id: z.string(), position: z.number(), work_revision: z.string()})),
  added_works: z.array(z.object({client_work_key: z.string(), work_id: z.string(), position: z.number(), work_revision: z.string()})),
  withdrawn_works: z.array(z.object({work_id: z.string(), position: z.number()})),
  material_pending: z.array(z.object({work_id: z.string(), position: z.number(), sku_code: z.string(), quantity: z.string(), unit: z.string(), covered: z.string()}))});

export async function registrar({app, pool, config}) {
  const runCommand = commandRunner(pool, config);

  async function autorizar(c, auth, orderId, body, lock) {
    const resolved = await customerContext(c, auth, body.context_id, {lock});
    const globalReception = resolved.context.kind === 'lab_staff' && resolved.context.capture_all_customers === true;
    const customer = globalReception ? (await c.query(`SELECT * FROM customers WHERE laboratory_id=$1 AND id=$2 AND active ${lock ? 'FOR SHARE' : ''}`,
      [config.labId, body.customer_id])).rows[0] : resolved.customer;
    if (!customer || customer.id !== body.customer_id) throw new ApiError(403, 'NO_AUTORIZADO');
    const order = (await c.query(`SELECT o.*,cu.kind AS customer_kind,to_jsonb(h)-'laboratory_id'-'order_id'-'header_revision' AS header FROM orders o
      JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      WHERE o.laboratory_id=$1 AND o.id=$2 AND o.contract_version=2`, [config.labId, orderId])).rows[0];
    if (!order || order.customer_id !== body.customer_id) throw new ApiError(404, 'NO_ENCONTRADO');
    requireCustomerRead(resolved, order);
    const dentistId = body.header.requesting_dentist_id ?? order.header.requesting_dentist_id;
    const link = (await c.query(`SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND active ${lock ? 'FOR SHARE' : ''}`,
      [config.labId, body.customer_id, dentistId])).rows[0];
    const dentist = (await c.query(`SELECT * FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active ${lock ? 'FOR SHARE' : ''}`, [config.labId, dentistId])).rows[0];
    const decision = authorizeCapture(resolved.context, {customer: {...customer, dentist_ids: link ? [link.dentist_id] : []}, dentist,
      patient_name: body.header.patient_reference ?? order.header.patient_reference});
    if (!decision.allowed) throw new ApiError(403, 'NO_AUTORIZADO');
  }

  // Catálogo vigente, con las mismas comprobaciones que la captura (orders.js).
  async function variante(c, w) {
    const item = (await c.query(`SELECT i.category,i.current_version::text AS current_version,v.* FROM catalog_items i JOIN catalog_item_versions v
      ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.id=$2 FOR SHARE OF i,v`,
    [config.labId, w.catalog_item_id])).rows[0];
    if (!item) fail(422, 'DATOS_INVALIDOS', 'variante inexistente');
    if (item.current_version !== w.catalog_item_version) fail(409, 'CATALOGO_CAMBIO');
    if (!item.enabled || item.category !== w.category || item.unit !== w.unit || item.details_schema_version !== w.details_schema_version) {
      fail(422, 'DATOS_INVALIDOS', 'variante, unidad o esquema incompatible');
    }
  }
  // H-93 (SPEC R-59: las líneas existentes no se revalidan contra el catálogo activo): un trabajo corregido que conserva su variante
  // y la versión del catálogo con que se capturó se compara con ESA versión (inmutable), no con la vigente; tampoco se le exige que
  // la variante siga activa. Cambiar de variante o de versión sí pasa por el catálogo vigente (variante).
  async function varianteConservada(c, w) {
    const item = (await c.query(`SELECT i.category,v.* FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id)=(i.laboratory_id,i.id)
      WHERE i.laboratory_id=$1 AND i.id=$2 AND v.version=$3`, [config.labId, w.catalog_item_id, w.catalog_item_version])).rows[0];
    if (!item) fail(422, 'DATOS_INVALIDOS', 'variante inexistente');
    if (item.category !== w.category || item.unit !== w.unit || item.details_schema_version !== w.details_schema_version) {
      fail(422, 'DATOS_INVALIDOS', 'variante, unidad o esquema incompatible');
    }
  }

  // Material ya entregado a los trabajos que cambian de demanda o se retiran (política del 2026-10-04, migración 040):
  // todo lo que sigue con el trabajo pasa a «por resolver» (conservar, consumido, perdido o devolución lo decide después
  // Inventarios, por cantidad). De la demanda corregida, la parte que ese material aún cubre es cobertura provisional y no
  // se reserva otra vez; el resto se reserva. Un retirado no tiene demanda: todo su material es sobrante.
  async function materialAfectado(c, auth, key, {sinDemanda, cambios, retirados, trabajos, demand, custodia, folio, reason}) {
    const porReservar = new Map(), cubierto = new Map(), pendiente = [];
    const motivo = new Map(sinDemanda.map(x => [x.id, x.motivo]));
    for (const {id} of sinDemanda) {
      const filas = custodia.filter(r => r.work_id === id);
      const coberturas = (await c.query('SELECT sku_id FROM inventory_work_material_coverage WHERE laboratory_id=$1 AND work_id=$2', [config.labId, id])).rows;
      if (!filas.length && !coberturas.length) continue;
      const retirado = retirados.find(r => r.id === id);
      const cambio = cambios.find(x => x.cur.id === id);
      const rev = retirado ? retirado.work_revision : trabajos.find(t => t.work_id === id).work_revision;
      const pedida = new Map(cambio ? (demand.find(d => d.work_id === id)?.lines ?? []).map(l => [l.sku_id, l]) : []);
      for (const r of filas) {
        if (r.assigned === '0.0000') continue;
        await anotar(c, config, {delivery: r.delivery_movement_id, kind: 'por_resolver', quantity: r.assigned, cause: retirado ? 'retiro' : 'correccion',
          workRevision: rev, note: `Orden ${folio}: ${motivo.get(id)} · ${reason}`, auth, key});
        await moverCustodia(c, config, r.delivery_movement_id, {assigned: `-${r.assigned}`, pending: r.assigned});
      }
      const porArticulo = (await c.query(`SELECT k.sku_id,s.code AS sku_code,s.unit,sum(k.pending)::numeric(14,4)::text AS pendiente FROM inventory_delivery_custody k
        JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id) WHERE k.laboratory_id=$1 AND k.work_id=$2 GROUP BY k.sku_id,s.code,s.unit ORDER BY k.sku_id`,
      [config.labId, id])).rows;
      const skus = [...new Set([...porArticulo.map(x => x.sku_id), ...coberturas.map(x => x.sku_id)])].sort();
      for (const sku of skus) {
        const a = porArticulo.find(x => x.sku_id === sku);
        const d = pedida.get(sku);
        const q = (await c.query(`SELECT least($1::numeric,$2::numeric)::numeric(14,4)::text AS p,($2::numeric-least($1::numeric,$2::numeric))::numeric(14,4)::text AS n,
          ($2::numeric-least($1::numeric,$2::numeric))>0 AS reservar,$2::numeric(14,4)::text AS d`, [a?.pendiente ?? '0', d?.quantity ?? '0'])).rows[0];
        await c.query(`INSERT INTO inventory_work_material_coverage(laboratory_id,work_id,sku_id,order_id,work_revision,demand,provisional)
          SELECT $1,$2,$3,w.order_id,$4,$5::numeric,$6::numeric FROM works w WHERE w.laboratory_id=$1 AND w.id=$2
          ON CONFLICT (laboratory_id,work_id,sku_id) DO UPDATE SET work_revision=EXCLUDED.work_revision,demand=EXCLUDED.demand,provisional=EXCLUDED.provisional,
            revision=inventory_work_material_coverage.revision+1,updated_at=clock_timestamp()`, [config.labId, id, sku, rev, q.d, q.p]);
        if (d) porReservar.set(`${id}|${sku}`, q.reservar ? q.n : null);
        if (q.p !== '0.0000') cubierto.set(id, [...(cubierto.get(id) ?? []), {sku_id: sku, sku_code: d?.sku_code ?? a.sku_code, quantity: q.p}]);
        if (a && a.pendiente !== '0.0000') {
          const pos = (retirado ?? cambio.cur).position;
          pendiente.push({work_id: id, position: pos, sku_code: a.sku_code, quantity: a.pendiente, unit: a.unit, covered: q.p});
        }
      }
    }
    return {porReservar, cubierto, pendiente};
  }

  async function corregir(c, auth, key, orderId, body) {
    const oa = (await c.query(`SELECT folio,review_status,revision::text AS revision,cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE`,
      [config.labId, orderId])).rows[0];
    if (!oa) fail(404, 'NO_ENCONTRADO');
    if (oa.cancelled_at) fail(409, 'ORDEN_CANCELADA', `la orden ${oa.folio} está cancelada`);
    if (oa.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la orden cambió (revisión vigente ${oa.revision})`);
    if (oa.review_status !== 'requiere_correccion') fail(409, 'ORDEN_NO_DEVUELTA', 'solo se corrige una orden devuelta con «requiere corrección»');
    const orden = (await c.query(`SELECT o.header_revision::text AS header_revision,h.patient_reference,h.requesting_dentist_id,h.origin_channel,h.origin_reference,
        h.received_at,h.requested_due_date::text AS requested_due_date,to_char(h.requested_due_time,'HH24:MI') AS requested_due_time,h.instructions
      FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE OF o`, [config.labId, orderId])).rows[0];
    const cabecera = Object.fromEntries(Object.keys(CABECERA).map(k => [k, body.header[k] !== undefined ? body.header[k] : orden[k]]));
    const camposCabecera = Object.keys(CABECERA).filter(k => cabecera[k] !== orden[k]);

    // Todos los trabajos de la orden, también los retirados: las posiciones nuevas no reutilizan ninguna.
    const todos = (await c.query(`SELECT w.id,w.position,w.work_revision::text AS work_revision,(w.retired_at IS NOT NULL) AS retirado,
        v.catalog_item_id,v.catalog_item_version::text AS catalog_item_version,v.description,v.quantity::text AS quantity,v.unit,v.instructions,
        v.details_schema_version,v.details,v.urgent,v.urgent_marked_by,v.requested_due_date,
        EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id) AS incorporado
      FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position FOR UPDATE OF w`, [config.labId, orderId])).rows;
    const actuales = new Map(todos.map(w => [w.id, w]));
    const vigente = (id, que) => {
      const cur = actuales.get(id);
      if (!cur) fail(422, 'DATOS_INVALIDOS', 'trabajo ajeno a la orden');
      if (cur.retirado) fail(409, 'TRABAJO_RETIRADO', `el trabajo ${cur.position} ya está retirado: no se ${que}`);
      if (cur.incorporado) fail(409, 'TRABAJO_YA_INCORPORADO', `el trabajo ${cur.position} ya está en producción`);
      return cur;
    };
    // AUD-01: el mismo validador de cantidad que la captura (contracts.js), antes de comparar o escribir nada.
    for (const nw of body.works) validarCantidadTrabajo(nw.quantity, `trabajo ${actuales.get(nw.work_id)?.position ?? 'corregido'}`);
    body.added_works.forEach((nw, i) => validarCantidadTrabajo(nw.quantity, `trabajo agregado ${i + 1}`));
    // FUN-12 (H-23): fuera de desarrollo no se corrige con datos dentales del catálogo de prueba.
    exigirCatalogoDentalPermitido(config, [...body.works, ...body.added_works]);
    const cambios = [];
    for (const nw of body.works) {
      const cur = vigente(nw.work_id, 'corrige');
      if (nw.catalog_item_id === cur.catalog_item_id && nw.catalog_item_version === cur.catalog_item_version) await varianteConservada(c, nw);
      else await variante(c, nw);
      if (nw.details === undefined && nw.details_schema_version !== cur.details_schema_version) {
        fail(422, 'DATOS_INVALIDOS', `el trabajo ${cur.position} cambia de esquema de datos: capture de nuevo sus datos`);
      }
      const nuevo = {catalog_item_id: nw.catalog_item_id, catalog_item_version: nw.catalog_item_version, quantity: nw.quantity, unit: nw.unit,
        category: nw.category, details_schema_version: nw.details_schema_version,
        description: nw.description !== undefined ? nw.description : cur.description,
        instructions: nw.instructions !== undefined ? nw.instructions : cur.instructions,
        details: nw.details !== undefined ? nw.details : cur.details};
      const mismaCantidad = (await c.query('SELECT $1::numeric=$2::numeric AS igual', [cur.quantity, nw.quantity])).rows[0].igual;
      const demanda = nuevo.catalog_item_id !== cur.catalog_item_id || nuevo.catalog_item_version !== cur.catalog_item_version || !mismaCantidad;
      if (!demanda && nuevo.unit === cur.unit && nuevo.description === cur.description && nuevo.instructions === cur.instructions
        && nuevo.details_schema_version === cur.details_schema_version && canonical(nuevo.details) === canonical(cur.details)) {
        fail(422, 'SIN_CAMBIOS', `el trabajo ${cur.position} no cambia`);
      }
      cambios.push({cur, nuevo, demanda});
    }
    const retirados = body.withdrawn_work_ids.map(id => vigente(id, 'retira'));
    for (const nw of body.added_works) await variante(c, nw);
    const quedan = todos.filter(w => !w.retirado).length - retirados.length + body.added_works.length;
    if (quedan < 1) fail(422, 'ORDEN_SIN_TRABAJOS', 'la orden no puede quedar sin trabajos vigentes');
    if (!cambios.length && !camposCabecera.length && !body.added_works.length && !retirados.length) fail(422, 'SIN_CAMBIOS', 'la corrección no cambia nada');

    // Demanda de material: se reemplaza la de los corregidos que cambian de producto o de cantidad y se cancela la de los
    // retirados; la de los agregados se congela en el evento nuevo. Lo ya entregado a esos trabajos queda por resolver (040).
    const conDemanda = cambios.filter(x => x.demanda);
    const sinDemanda = [...conDemanda.map(x => ({id: x.cur.id, motivo: 'demanda reemplazada'})), ...retirados.map(r => ({id: r.id, motivo: 'trabajo retirado'}))];
    let canceladas = 0, custodia = [];
    if (sinDemanda.length) {
      const ids = sinDemanda.map(x => x.id);
      const pendiente = (await c.query(`SELECT 1 FROM business_events e WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada' AND e.published_at IS NULL
        AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.content->'work_ids')='array' THEN e.content->'work_ids' ELSE '[]'::jsonb END) w
          WHERE w=ANY($3::text[])) LIMIT 1`, [config.labId, orderId, ids])).rowCount;
      if (pendiente) fail(409, 'DEMANDA_PENDIENTE', 'Inventarios aún no procesa la demanda de material de esta orden (en curso o en cuarentena)');
      // Custodia de lo entregado y coberturas, antes que las claves de inventario (orden de bloqueo de dominio/custodia.js).
      custodia = await bloquearCustodias(c, config, ids);
      await c.query('SELECT 1 FROM inventory_work_material_coverage WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[]) ORDER BY work_id,sku_id FOR UPDATE',
        [config.labId, ids]);
      // Solo las reservas pendientes se cancelan; una surtida queda como historia de lo entregado.
      const claves = (await c.query(`SELECT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[])
        AND status IN ('reservada','faltante')`, [config.labId, ids])).rows;
      await bloquearClaves(c, config, claves);
      const reservas = (await c.query(`SELECT r.id,r.work_id,r.status,w.position FROM stock_reservations r
        JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
        WHERE r.laboratory_id=$1 AND r.work_id=ANY($2::uuid[]) AND r.status IN ('reservada','faltante') ORDER BY r.id FOR UPDATE OF r`, [config.labId, ids])).rows;
      const motivo = new Map(sinDemanda.map(x => [x.id, x.motivo]));
      for (const r of reservas) {
        await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
        await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
          VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status,
          `Corrección de la orden ${oa.folio} (trabajo ${r.position}): ${motivo.get(r.work_id)}`, auth.user_id, key]);
      }
      canceladas = reservas.length;
    }

    let headerRevision = orden.header_revision;
    if (camposCabecera.length) {
      headerRevision = String(BigInt(orden.header_revision) + 1n);
      await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,origin_channel,origin_reference,
        received_at,requested_due_date,requested_due_time,instructions) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::time,$11)`, [config.labId, orderId, headerRevision, cabecera.patient_reference,
        cabecera.requesting_dentist_id, cabecera.origin_channel, cabecera.origin_reference, orden.received_at, orden.requested_due_date, orden.requested_due_time, orden.instructions]);
    }
    const orderRevision = (await c.query('UPDATE orders SET revision=revision+1,header_revision=$3 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r',
      [config.labId, orderId, headerRevision])).rows[0].r;
    const trabajos = [];
    for (const {cur, nuevo} of cambios) {
      const rev = String(BigInt(cur.work_revision) + 1n);
      await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,
        details_schema_version,details,urgent,urgent_marked_by,requested_due_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [config.labId, cur.id, rev, nuevo.catalog_item_id, nuevo.catalog_item_version,
        nuevo.description, nuevo.quantity, nuevo.unit, nuevo.instructions, nuevo.details_schema_version, nuevo.details,
        cur.urgent, cur.urgent_marked_by, cur.requested_due_date]);
      await c.query("INSERT INTO work_assignments VALUES($1,$2,$3,'pendiente','RUTA_OPERATIVA_PENDIENTE')", [config.labId, cur.id, rev]);
      await c.query('UPDATE works SET work_revision=$3 WHERE laboratory_id=$1 AND id=$2', [config.labId, cur.id, rev]);
      trabajos.push({work_id: cur.id, position: cur.position, work_revision: rev});
    }
    // D20: diferencias de la versión anterior de cada trabajo corregido. Con demanda nueva, su evento reserva la demanda
    // corregida; sin ella (descripción, instrucciones o datos dentales), lo que una diferencia aceptada había liberado se
    // reserva de nuevo como material adicional: la línea vuelve a estar pendiente en la versión nueva.
    const reevaluar = [];
    for (const {cur, demanda} of cambios) {
      const difs = (await c.query(`SELECT d.sku_id,s.code AS sku_code,string_agg('DIF-'||lpad(d.number::text,greatest(5,length(d.number::text)),'0'),', ' ORDER BY d.number) AS folios,
          bool_or(d.status='aceptada') AS aceptada FROM inventory_demand_differences d JOIN skus s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.sku_id)
        WHERE d.laboratory_id=$1 AND d.work_id=$2 AND d.work_revision=$3 AND d.status IN ('aceptada','en_revision') GROUP BY d.sku_id,s.code ORDER BY s.code`,
      [config.labId, cur.id, cur.work_revision])).rows;
      for (const dif of difs) {
        const repuesta = !demanda && dif.aceptada ? await reponerNecesidad(c, config, {work: {id: cur.id, order_id: orderId, position: cur.position, retirado: false},
          skuId: dif.sku_id, motivo: `Corrección de la orden ${oa.folio} (trabajo ${cur.position}): ${dif.folios} se reevalúa en la versión nueva`.slice(0, 200),
          auth, key}) : null;
        reevaluar.push({work_id: cur.id, position: cur.position, sku_code: dif.sku_code, differences: dif.folios, previous_revision: cur.work_revision,
          reserved_again: repuesta?.quantity ?? null, via: demanda ? 'demanda_corregida' : (dif.aceptada ? 'material_adicional' : null)});
      }
    }
    // Altas: como en la captura (orders.js), con la siguiente posición libre de la orden.
    let posicion = Math.max(0, ...todos.map(w => w.position));
    const agregados = [];
    for (const nw of body.added_works) {
      const id = randomUUID();
      posicion += 1;
      await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,$4)', [config.labId, id, orderId, posicion]);
      await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,
        details_schema_version,details) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10)`, [config.labId, id, nw.catalog_item_id, nw.catalog_item_version, nw.description,
        nw.quantity, nw.unit, nw.instructions, nw.details_schema_version, nw.details]);
      await c.query("INSERT INTO work_assignments VALUES($1,$2,1,'pendiente','RUTA_OPERATIVA_PENDIENTE')", [config.labId, id]);
      agregados.push({client_work_key: nw.client_work_key, work_id: id, position: posicion, work_revision: '1', nw});
    }
    for (const r of retirados) {
      await c.query(`UPDATE works SET retired_at=clock_timestamp(),retired_by=$3,retire_reason=$4,retire_operation_id=$5 WHERE laboratory_id=$1 AND id=$2`,
        [config.labId, r.id, auth.user_id, body.reason, key]);
    }
    const lista = [
      ...conDemanda.map(x => ({work_id: x.cur.id, category: x.nuevo.category, catalog_item_id: x.nuevo.catalog_item_id,
        catalog_item_version: x.nuevo.catalog_item_version, quantity: x.nuevo.quantity})),
      ...agregados.map(a => ({work_id: a.work_id, client_work_key: a.client_work_key, category: a.nw.category, catalog_item_id: a.nw.catalog_item_id,
        catalog_item_version: a.nw.catalog_item_version, quantity: a.nw.quantity})),
    ];
    const demand = lista.length ? await demandSnapshot(c, config, lista) : [];
    // Material entregado de los afectados: todo pasa a «por resolver»; la parte que la demanda corregida aún pide queda como
    // cobertura provisional y no se reserva otra vez. Lo que falte después de resolver se reserva por la vía normal.
    const material = await materialAfectado(c, auth, key, {sinDemanda, cambios: conDemanda, retirados, trabajos, demand, custodia, folio: oa.folio, reason: body.reason});
    const ajustada = (d, l) => (material.porReservar.has(`${d.work_id}|${l.sku_id}`) ? material.porReservar.get(`${d.work_id}|${l.sku_id}`) : l.quantity);
    // `lines` es lo que se reserva; `material_coverage`, la parte de la demanda que cubre material entregado por resolver
    // (informativa: el despachador no la reserva). Juntas son la demanda corregida del trabajo.
    const reservar = demand.map(d => {
      const cubiertas = (material.cubierto.get(d.work_id) ?? []).map(cv => {
        const l = d.lines.find(x => x.sku_id === cv.sku_id);
        return {sku_id: cv.sku_id, sku_code: cv.sku_code, quantity: cv.quantity, unit: l.unit, per_unit: l.per_unit, route_node: l.route_node};
      });
      return {...d, lines: d.lines.map(l => ({...l, quantity: ajustada(d, l)})).filter(l => l.quantity !== null),
        ...(cubiertas.length ? {material_coverage: cubiertas} : {})};
    });
    if (reservar.length) {
      // Mismo contrato de evento que la captura (orders.js): el despachador reserva la demanda corregida y la de los agregados.
      await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content)
        VALUES($1,$2,$3,$4,$5,'orden_enviada',$6,'2',$7)`, [config.labId, randomUUID(), orderId, auth.user_id, key, orderRevision,
        {work_ids: reservar.map(w => w.work_id), demand: reservar, warehouse_id: await almacenPredeterminado(c, config, {requerido: true}), contract_version: '2',
          customer_id: body.customer_id, context_id: body.context_id}]);
    }
    const admin = (await c.query(`UPDATE order_admin SET review_status='en_revision',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text AS r`,
      [config.labId, orderId])).rows[0];
    const added = agregados.map(({nw, ...a}) => a);
    const withdrawn = retirados.map(r => ({work_id: r.id, position: r.position}));
    const resumen = [...camposCabecera.map(k => CABECERA[k]), ...trabajos.map(t => `trabajo ${t.position}`),
      ...added.map(a => `trabajo ${a.position} agregado`), ...withdrawn.map(w => `trabajo ${w.position} retirado`)].join(', ');
    await eventoOrden(c, config, {orderId, actor: auth.user_id, type: 'orden_corregida', title: 'Orden corregida y reenviada a revisión', detail: body.reason,
      data: {header: camposCabecera, works: trabajos, added_works: added, withdrawn_works: withdrawn, reservations_cancelled: canceladas,
        material_pending: material.pendiente, differences_to_reevaluate: reevaluar}});
    await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: orderId, action: 'orden_corregida',
      data: {header: camposCabecera, works: trabajos, added_works: added, withdrawn_works: withdrawn, demand_replaced: conDemanda.map(x => x.cur.id),
        reservations_cancelled: canceladas, material_pending: material.pendiente, differences_to_reevaluate: reevaluar, reason: body.reason}});
    await notify(c, config, {kind: 'orden.corregida', module: 'orden', title: `Orden ${oa.folio} corregida`, body: `Lista para revisión · ${resumen}`.slice(0, 200),
      entity: 'orden', entityId: orderId, audience: 'ordenes.revisar'});
    if (material.pendiente.length) {
      await notify(c, config, {kind: 'inventario.material_por_resolver', module: 'inventarios', title: `Material entregado por resolver · ${oa.folio}`,
        body: material.pendiente.map(m => `trabajo ${m.position}: ${m.quantity} ${m.unit} de ${m.sku_code}`).join(', ').slice(0, 200),
        entity: 'orden', entityId: orderId, audience: 'inventario.surtir'});
    }
    return {status: 200, reference: orderId, result: {operation_id: key, order_id: orderId, folio: oa.folio, revision: admin.r, order_revision: orderRevision,
      header_revision: headerRevision, review_status: 'en_revision', reservations_cancelled: canceladas, works: trabajos, added_works: added, withdrawn_works: withdrawn,
      material_pending: material.pendiente}};
  }

  app.patch('/api/v1/orders/:id', async (req, reply) => {
    await preautorizar(pool, config, req);
    const {id} = parse(z.strictObject({id: uuid}), req.params ?? {});
    const body = parse(cuerpoCorregirOrden, req.body), key = parse(uuid, req.headers['idempotency-key']);
    if (req.headers['x-order-context'] && req.headers['x-order-context'] !== body.context_id) throw new ApiError(403, 'NO_AUTORIZADO');
    return runCommand({req, reply, name: 'corregirOrden', key, body: {params: {id}, body}, receipt: recibo,
      record: {contract_version: 2, customer_id: body.customer_id, context_id: body.context_id},
      authorize: ({client, auth, lock}) => autorizar(client, auth, id, body, lock),
      execute: ({client, auth, key: k}) => corregir(client, auth, k, id, body)});
  });
}
