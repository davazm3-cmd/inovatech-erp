import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {uuid, textoCaptura,motivoCaptura} from '../../contracts.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, notify, guarded, isoDate, labScope} from '../../comun.js';
import {entregarUnidades} from '../../dominio/flujo.js';
import {eventoOrden} from '../../dominio/ordenes.js';
import {OPERAR, CAJA, CONFIGURAR, hora, idParam, tipoIncidencia, ajuste, paqueteriaValida, hoy, mensajeroValido, catalogoValido, sedeValida,
  rutaBloqueada, envioBloqueado, envioConRutaBloqueada, bultoBloqueado, eventoCustodia, eventoEfectivo, recetaVigente, cargarEnvios, preparacion, efectivoPositivo} from './base.js';

// Comandos de salida: consolidación → empaque → almacén de salida → despacho → mensajero → acuse. Cada comando vuelve a
// validar en el servidor lo que la interfaz solo presenta; las restricciones de la base repiten las reglas.
const ventana = {window_date: isoDate.nullable().optional(), window_start: hora.nullable().optional(), window_end: hora.nullable().optional()};
const ventanaValida = v => (v.window_start == null) === (v.window_end == null) && (v.window_start == null || (v.window_start < v.window_end && v.window_date != null));
const r = (extra = {}) => receiptFrom({operation_id: z.string(), ...extra});
const MAPA_BD = {
  logistics_shipment_units_active: [409, 'UNIDAD_YA_CONSOLIDADA', 'la unidad ya está en otro envío vigente'],
  logistics_cells_laboratory_id_code_key: [409, 'CODIGO_DUPLICADO', 'ya existe una celda con ese código'],
  logistics_dispatches_in_progress: [409, 'DESPACHO_EN_CURSO', 'el envío ya tiene una salida en curso'],
  logistics_shipments_stop: [409, 'SECUENCIA_DUPLICADA', 'secuencia de paradas repetida'],
};
const unicos = arr => new Set(arr).size === arr.length;
const carrierCode = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);

// Precondiciones de salida de un envío (ruta, paquetería o recogida): incidencias, liberación técnica, entregas por otro canal, empaque y ubicación.
function validarPreparacion(p, despacho) {
  if (p.incidencias_abiertas) fail(409, 'ENVIO_CON_INCIDENCIA', 'resuelva las incidencias abiertas del envío');
  if (!p.liberacion_tecnica) fail(409, 'UNIDAD_NO_LISTA', `${p.unidades_no_liberadas.join(', ') || 'el envío no tiene partidas'} sin liberación técnica`);
  if (p.entregadas_por_otro_canal.length) fail(409, 'UNIDAD_YA_ENTREGADA', `${p.entregadas_por_otro_canal.join(', ')} ya se entregó desde el tablero: retírela del envío`);
  if (!p.empacado) fail(409, 'EMPAQUE_PENDIENTE', 'todas las partidas deben estar en bultos sellados');
  if (despacho.exigir_ubicacion_antes_de_ruta && !p.ubicado) fail(409, 'UBICACION_PENDIENTE', 'ubique los bultos sellados en el almacén de salida');
}
// Lo mismo más los bultos sellados que saldrán (cargarEnvio, salida por paquetería y recogida en el laboratorio).
async function prepararSalida(c, config, env) {
  const despacho = await ajuste(c, config, 'logistica.despacho');
  const s = (await cargarEnvios(c, config, 's.id=$2', [env.id]))[0];
  validarPreparacion(preparacion(s), despacho);
  const pkgs = (await bultosDelEnvio(c, config, env.id)).filter(x => x.status === 'sellado');
  if (!pkgs.length) fail(409, 'SIN_BULTOS', 'el envío no tiene bultos sellados por salir');
  return {s, pkgs};
}

// UP con su orden y cliente, bloqueadas en orden de número (production_units después de los objetos logísticos).
async function unidadesParaEnvio(c, config, unitIds) {
  const rows = (await c.query(`SELECT pu.id,pu.code,pu.status,pu.order_id,o.customer_id,oa.folio FROM production_units pu
    JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    WHERE pu.laboratory_id=$1 AND pu.id=ANY($2::uuid[]) ORDER BY pu.unit_number FOR SHARE OF pu`, [config.labId, unitIds])).rows;
  if (rows.length !== unitIds.length) fail(422, 'DATOS_INVALIDOS', 'unidad de producción inexistente');
  const noListas = rows.filter(u => u.status !== 'lista');
  if (noListas.length) fail(409, 'UNIDAD_NO_LISTA', `${noListas.map(u => u.code).join(', ')} no está liberada por Calidad en Entrega`);
  const ya = (await c.query(`SELECT pu.code,s.code AS shipment FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
    JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(su.laboratory_id,su.shipment_id)
    WHERE su.laboratory_id=$1 AND su.unit_id=ANY($2::uuid[]) AND su.removed_at IS NULL`, [config.labId, unitIds])).rows;
  if (ya.length) fail(409, 'UNIDAD_YA_CONSOLIDADA', ya.map(x => `${x.code} ya está en ${x.shipment}`).join(', '));
  return rows;
}
async function validarConsolidacion(c, config, rows, customerId, orderIds = []) {
  if (rows.some(u => !u.customer_id)) fail(409, 'CLIENTE_REQUERIDO', 'la orden no tiene cliente responsable (contrato v1)');
  if (rows.some(u => u.customer_id !== customerId)) fail(422, 'DESTINOS_DISTINTOS', 'un envío agrupa unidades de un mismo cliente destino');
  const despacho = await ajuste(c, config, 'logistica.despacho');
  const ordenes = new Set([...orderIds, ...rows.map(u => u.order_id)]);
  if (!despacho.consolidar_por_ruta && ordenes.size > 1) fail(409, 'CONSOLIDACION_DESHABILITADA', 'la configuración solo permite envíos de una misma orden');
}
async function bultosDelEnvio(c, config, shipmentId) {
  return (await c.query(`SELECT *,revision::text AS revision_text FROM logistics_packages WHERE laboratory_id=$1 AND shipment_id=$2 AND status<>'cancelado'
    ORDER BY id FOR UPDATE`, [config.labId, shipmentId])).rows;
}
async function partidas(c, config, shipmentId) {
  return (await c.query(`SELECT su.id,su.unit_id,su.package_id,pu.code,pu.status,pu.order_id,oa.folio FROM logistics_shipment_units su
    JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    WHERE su.laboratory_id=$1 AND su.shipment_id=$2 AND su.removed_at IS NULL ORDER BY pu.unit_number`, [config.labId, shipmentId])).rows;
}
async function nuevoBulto(c, config, {shipmentId, actor, operation, description = null, weight = null}) {
  const receta = await recetaVigente(c, config);
  const pkg = (await c.query(`INSERT INTO logistics_packages(laboratory_id,id,shipment_id,description,weight_kg,recipe_revision,checklist,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,code`, [config.labId, randomUUID(), shipmentId, description, weight, receta.revision,
    JSON.stringify(receta.checklist), actor])).rows[0];
  await eventoCustodia(c, config, {packageId: pkg.id, type: 'creado', custodian: 'laboratorio', actor, operation, detail: 'Bulto abierto en el área de empaque'});
  return pkg;
}
const bump = (c, config, table, id) => c.query(`UPDATE ${table} SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, id])
  .then(x => x.rows[0].revision);
async function eventosOrdenes(c, config, units, {actor, type, title, detail = null, data = {}}) {
  const porOrden = new Map();
  for (const u of units) {if (!porOrden.has(u.order_id)) porOrden.set(u.order_id, []); porOrden.get(u.order_id).push(u.code ?? u.unit_code);}
  // La bitácora de la orden admite títulos de hasta 200 caracteres y detalles de hasta 2000.
  for (const [orderId, codes] of porOrden) {
    await eventoOrden(c, config, {orderId, actor, type, title: title(codes).slice(0, 200), detail: detail ? String(detail).slice(0, 2000) : null, data});
  }
}

export function registrarComandosSalida({command, config}) {
  // ── Consolidación ──────────────────────────────────────────────────────────────────────────────────────────────
  command('/api/v1/logistica/envios', {
    name: 'crearEnvio', permissions: OPERAR,
    schema: z.strictObject({unit_ids: z.array(uuid).min(1).max(100).refine(unicos, 'unidades repetidas'), ...ventana,
      collect_on_delivery: z.boolean().optional().default(false), notes: optionalText(1000)}).refine(ventanaValida, 'ventana incompleta o inválida'),
    receipt: r({shipment_id: z.string(), shipment_code: z.string(), package_id: z.string(), package_code: z.string(), units: z.array(z.string())}),
    execute: async ({client: c, auth, key, body}) => guarded(MAPA_BD, async () => {
      const today = await hoy(c, config);
      if (body.window_date && body.window_date < today) fail(422, 'DATOS_INVALIDOS', 'la ventana de entrega no puede ser anterior a hoy');
      const rows = await unidadesParaEnvio(c, config, body.unit_ids);
      await validarConsolidacion(c, config, rows, rows[0].customer_id);
      const dest = (await c.query(`SELECT cu.display_name,cp.address,cp.zone_code,cp.site_id FROM customers cu
        LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.id=$2`, [config.labId, rows[0].customer_id])).rows[0];
      const s = (await c.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,delivery_address,zone_code,site_id,window_date,window_start,window_end,
        collect_on_delivery,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,code`,
        [config.labId, randomUUID(), rows[0].customer_id, dest.display_name, dest.address, dest.zone_code, dest.site_id, body.window_date ?? null,
          body.window_start ?? null, body.window_end ?? null, body.collect_on_delivery, body.notes, auth.user_id])).rows[0];
      const pkg = await nuevoBulto(c, config, {shipmentId: s.id, actor: auth.user_id, operation: key});
      for (const u of rows) {
        await c.query(`INSERT INTO logistics_shipment_units(laboratory_id,id,shipment_id,unit_id,package_id,added_by) VALUES($1,$2,$3,$4,$5,$6)`,
          [config.labId, randomUUID(), s.id, u.id, pkg.id, auth.user_id]);
        await eventoCustodia(c, config, {packageId: pkg.id, type: 'unidad_agregada', custodian: 'laboratorio', actor: auth.user_id, operation: key,
          detail: `${u.code} · ${u.folio}`, data: {unit_id: u.id}});
      }
      await eventosOrdenes(c, config, rows, {actor: auth.user_id, type: 'logistica_consolidada', title: codes => `${codes.join(', ')} consolidada(s) en ${s.code}`});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: s.id, action: 'envio_creado',
        data: {code: s.code, units: rows.map(u => u.code), package: pkg.code}});
      return {status: 201, result: {operation_id: key, shipment_id: s.id, shipment_code: s.code, package_id: pkg.id, package_code: pkg.code, units: rows.map(u => u.code)}};
    }),
  });

  command('/api/v1/logistica/envios/:id/datos', {
    name: 'actualizarEnvio', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, ...ventana, collect_on_delivery: z.boolean().optional(),
      delivery_address: z.string().trim().min(1).max(500).nullable().optional(), notes: optionalText(1000)})
      .refine(v => ['window_date', 'window_start', 'window_end', 'collect_on_delivery', 'delivery_address', 'notes'].some(k => v[k] !== undefined && !(k === 'notes' && v[k] === null)), 'sin cambios'),
    receipt: r({shipment_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const env = await envioBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || env.handed_over_at) fail(409, 'ENVIO_NO_EDITABLE', 'solo un envío abierto (no cargado ni entregado a la paquetería) cambia sus datos');
      const next = {window_date: body.window_date !== undefined ? body.window_date : env.window_date_text,
        window_start: body.window_start !== undefined ? body.window_start : env.window_start_text, window_end: body.window_end !== undefined ? body.window_end : env.window_end_text};
      if (!ventanaValida(next)) fail(422, 'DATOS_INVALIDOS', 'ventana incompleta o inválida');
      if (body.window_date && body.window_date < await hoy(c, config)) fail(422, 'DATOS_INVALIDOS', 'la ventana de entrega no puede ser anterior a hoy');
      if (env.route_id && next.window_date) {
        const route = (await c.query('SELECT route_date::text AS d FROM logistics_routes WHERE laboratory_id=$1 AND id=$2', [config.labId, env.route_id])).rows[0];
        if (route.d !== next.window_date) fail(422, 'FECHA_DISTINTA', 'la fecha de la ventana debe coincidir con la fecha de la ruta asignada');
      }
      const rev = (await c.query(`UPDATE logistics_shipments SET window_date=$3,window_start=$4,window_end=$5,collect_on_delivery=$6,delivery_address=$7,notes=$8,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, env.id, next.window_date, next.window_start, next.window_end,
        body.collect_on_delivery ?? env.collect_on_delivery, body.delivery_address !== undefined ? body.delivery_address : env.delivery_address,
        body.notes !== null && body.notes !== undefined ? body.notes : env.notes])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_actualizado',
        data: {window: next.window_start ? `${next.window_date} ${next.window_start}-${next.window_end}` : null, collect_on_delivery: String(body.collect_on_delivery ?? env.collect_on_delivery)}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, revision: rev}};
    },
  });

  command('/api/v1/logistica/envios/:id/unidades', {
    name: 'modificarUnidadesEnvio', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, agregar: z.array(uuid).max(100).optional().default([]), retirar: z.array(uuid).max(100).optional().default([]),
      motivo: shortText(500).optional()}).refine(v => v.agregar.length + v.retirar.length > 0, 'sin cambios')
      .refine(v => !v.retirar.length || v.motivo, 'retirar exige motivo').refine(v => unicos([...v.agregar, ...v.retirar]), 'unidades repetidas'),
    receipt: r({shipment_id: z.string(), revision: z.string(), agregadas: z.array(z.string()), retiradas: z.array(z.string())}),
    execute: async ({client: c, auth, key, params, body}) => guarded(MAPA_BD, async () => {
      const env = await envioBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || env.handed_over_at) fail(409, 'ENVIO_NO_EDITABLE', 'solo un envío abierto (no entregado a la paquetería) cambia sus partidas');
      const pkgs = await bultosDelEnvio(c, config, env.id);
      const actuales = await partidas(c, config, env.id);
      const retiradas = [];
      for (const unitId of body.retirar) {
        const p = actuales.find(x => x.unit_id === unitId);
        if (!p) fail(422, 'DATOS_INVALIDOS', 'la unidad no pertenece al envío');
        const pkg = pkgs.find(x => x.id === p.package_id);
        if (pkg && pkg.status !== 'abierto') fail(409, 'BULTO_SELLADO', `${pkg.code} está sellado: reábralo antes de retirar ${p.code}`);
        await c.query('UPDATE logistics_shipment_units SET removed_at=clock_timestamp(),removed_by=$3,remove_reason=$4 WHERE laboratory_id=$1 AND id=$2',
          [config.labId, p.id, auth.user_id, body.motivo]);
        if (pkg) await eventoCustodia(c, config, {packageId: pkg.id, type: 'unidad_retirada', custodian: 'laboratorio', actor: auth.user_id, operation: key,
          detail: `${p.code} · ${body.motivo}`, data: {unit_id: unitId}});
        retiradas.push(p);
      }
      let agregadas = [];
      if (body.agregar.length) {
        agregadas = await unidadesParaEnvio(c, config, body.agregar);
        await validarConsolidacion(c, config, agregadas, env.customer_id, actuales.filter(x => !body.retirar.includes(x.unit_id)).map(x => x.order_id));
        const abierto = pkgs.find(x => x.status === 'abierto') ?? null;
        for (const u of agregadas) {
          await c.query('INSERT INTO logistics_shipment_units(laboratory_id,id,shipment_id,unit_id,package_id,added_by) VALUES($1,$2,$3,$4,$5,$6)',
            [config.labId, randomUUID(), env.id, u.id, abierto?.id ?? null, auth.user_id]);
          if (abierto) await eventoCustodia(c, config, {packageId: abierto.id, type: 'unidad_agregada', custodian: 'laboratorio', actor: auth.user_id, operation: key,
            detail: `${u.code} · ${u.folio}`, data: {unit_id: u.id}});
        }
        await eventosOrdenes(c, config, agregadas, {actor: auth.user_id, type: 'logistica_consolidada', title: codes => `${codes.join(', ')} consolidada(s) en ${env.code}`});
      }
      if (retiradas.length) await eventosOrdenes(c, config, retiradas, {actor: auth.user_id, type: 'logistica_retirada', title: codes => `${codes.join(', ')} retirada(s) de ${env.code}`,
        detail: body.motivo});
      const rev = await bump(c, config, 'logistics_shipments', env.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_partidas',
        data: {agregadas: agregadas.map(u => u.code), retiradas: retiradas.map(u => u.code), motivo: body.motivo ?? null}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, revision: rev, agregadas: agregadas.map(u => u.code), retiradas: retiradas.map(u => u.code)}};
    }),
  });

  command('/api/v1/logistica/envios/:id/cancelacion', {
    name: 'cancelarEnvio', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: r({shipment_id: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env} = await envioConRutaBloqueada(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || env.handed_over_at) fail(409, 'ENVIO_NO_CANCELABLE', 'solo se cancela un envío abierto (no cargado ni entregado a la paquetería)');
      if ((await c.query("SELECT 1 FROM logistics_packages WHERE laboratory_id=$1 AND shipment_id=$2 AND status='entregado'", [config.labId, env.id])).rowCount) {
        fail(409, 'ENVIO_NO_CANCELABLE', 'el envío ya tiene bultos entregados');
      }
      const pkgs = await bultosDelEnvio(c, config, env.id);
      const units = await partidas(c, config, env.id);
      for (const p of units) await c.query("UPDATE logistics_shipment_units SET removed_at=clock_timestamp(),removed_by=$3,remove_reason=$4 WHERE laboratory_id=$1 AND id=$2",
        [config.labId, p.id, auth.user_id, `Envío cancelado: ${body.motivo}`.slice(0, 500)]);
      for (const p of pkgs) {
        if (p.cell_id) await eventoCustodia(c, config, {packageId: p.id, type: 'retirado_celda', custodian: 'laboratorio', cellId: p.cell_id, actor: auth.user_id, operation: key,
          detail: 'Retirado de la celda por cancelación del envío'});
        await c.query(`UPDATE logistics_packages SET status='cancelado',cell_id=NULL,located_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, p.id]);
        await eventoCustodia(c, config, {packageId: p.id, type: 'cancelado', custodian: 'ninguno', actor: auth.user_id, operation: key, detail: body.motivo});
      }
      await c.query(`UPDATE logistics_incidents SET status='resuelta',resolution=$3,resolved_at=clock_timestamp(),resolved_by=$4,revision=revision+1
        WHERE laboratory_id=$1 AND shipment_id=$2 AND status='abierta'`, [config.labId, env.id, `Envío cancelado: ${body.motivo}`.slice(0, 2000), auth.user_id]);
      await c.query(`UPDATE logistics_shipments SET status='cancelada',cancelled_at=clock_timestamp(),cancel_reason=$3,route_id=NULL,stop_sequence=NULL,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2`, [config.labId, env.id, body.motivo]);
      if (env.route_id) await bump(c, config, 'logistics_routes', env.route_id);
      await eventosOrdenes(c, config, units, {actor: auth.user_id, type: 'logistica_retirada', title: codes => `${env.code} cancelado (${codes.join(', ')} disponibles para consolidar)`,
        detail: body.motivo});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_cancelado', data: {motivo: body.motivo}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, status: 'cancelada'}};
    },
  });

  // ── Bultos y empaque ───────────────────────────────────────────────────────────────────────────────────────────
  command('/api/v1/logistica/envios/:id/bultos', {
    name: 'crearBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, unit_ids: z.array(uuid).max(100).optional().default([]).refine(unicos, 'unidades repetidas'),
      description: z.string().trim().min(1).max(300).optional(), weight_kg: z.string().regex(/^(0|[1-9][0-9]{0,4})(\.[0-9]{1,3})?$/).refine(v => /[1-9]/.test(v)).optional()}),
    receipt: r({shipment_id: z.string(), package_id: z.string(), package_code: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const env = await envioBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || env.handed_over_at) fail(409, 'ENVIO_NO_EDITABLE', 'solo un envío abierto (no entregado a la paquetería) agrega bultos');
      const pkgs = await bultosDelEnvio(c, config, env.id);
      const actuales = await partidas(c, config, env.id);
      const pkg = await nuevoBulto(c, config, {shipmentId: env.id, actor: auth.user_id, operation: key, description: body.description ?? null, weight: body.weight_kg ?? null});
      await moverUnidades(c, {env, pkgs, actuales, destino: pkg, unitIds: body.unit_ids, auth, key});
      const rev = await bump(c, config, 'logistics_shipments', env.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'bulto_creado', data: {code: pkg.code, shipment: env.code}});
      return {status: 201, result: {operation_id: key, shipment_id: env.id, package_id: pkg.id, package_code: pkg.code, revision: rev}};
    },
  });

  // Mueve partidas del mismo envío a `destino` (bulto abierto). Las de origen deben estar en un bulto abierto o sin bulto.
  async function moverUnidades(c, {env, pkgs, actuales, destino, unitIds, auth, key}) {
    for (const unitId of unitIds) {
      const p = actuales.find(x => x.unit_id === unitId);
      if (!p) fail(422, 'DATOS_INVALIDOS', 'la unidad no pertenece al envío');
      if (p.package_id === destino.id) continue;
      const origen = pkgs.find(x => x.id === p.package_id);
      if (origen && origen.status !== 'abierto') fail(409, 'BULTO_SELLADO', `${origen.code} está sellado: reábralo antes de mover ${p.code}`);
      await c.query('UPDATE logistics_shipment_units SET package_id=$3 WHERE laboratory_id=$1 AND id=$2', [config.labId, p.id, destino.id]);
      if (origen) await eventoCustodia(c, config, {packageId: origen.id, type: 'unidad_retirada', custodian: 'laboratorio', actor: auth.user_id, operation: key,
        detail: `${p.code} pasa a ${destino.code}`, data: {unit_id: unitId}});
      await eventoCustodia(c, config, {packageId: destino.id, type: 'unidad_agregada', custodian: 'laboratorio', actor: auth.user_id, operation: key,
        detail: `${p.code} · ${p.folio}${origen ? ` (desde ${origen.code})` : ''}`, data: {unit_id: unitId}});
    }
    void env;
  }

  command('/api/v1/logistica/bultos/:id/unidades', {
    name: 'moverUnidadesBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, unit_ids: z.array(uuid).min(1).max(100).refine(unicos, 'unidades repetidas')}),
    receipt: r({package_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env, pkg} = await bultoBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || pkg.status !== 'abierto') fail(409, 'BULTO_SELLADO', 'solo un bulto abierto de un envío abierto recibe partidas');
      const pkgs = await bultosDelEnvio(c, config, env.id);
      await moverUnidades(c, {env, pkgs, actuales: await partidas(c, config, env.id), destino: pkg, unitIds: body.unit_ids, auth, key});
      const rev = await bump(c, config, 'logistics_packages', pkg.id);
      await bump(c, config, 'logistics_shipments', env.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'bulto_partidas', data: {code: pkg.code}});
      return {status: 200, result: {operation_id: key, package_id: pkg.id, revision: rev}};
    },
  });

  command('/api/v1/logistica/bultos/:id/datos', {
    name: 'actualizarBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, description: z.string().trim().min(1).max(300).nullable().optional(),
      weight_kg: z.string().regex(/^(0|[1-9][0-9]{0,4})(\.[0-9]{1,3})?$/).refine(v => /[1-9]/.test(v)).nullable().optional()})
      .refine(v => v.description !== undefined || v.weight_kg !== undefined, 'sin cambios'),
    receipt: r({package_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {pkg} = await bultoBloqueado(c, config, params.id, body.expected_revision);
      if (pkg.status !== 'abierto') fail(409, 'BULTO_SELLADO', 'el contenido y el peso solo cambian con el bulto abierto');
      const rev = (await c.query('UPDATE logistics_packages SET description=$3,weight_kg=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
        [config.labId, pkg.id, body.description !== undefined ? body.description : pkg.description, body.weight_kg !== undefined ? body.weight_kg : pkg.weight_kg])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'bulto_actualizado', data: {code: pkg.code}});
      return {status: 200, result: {operation_id: key, package_id: pkg.id, revision: rev}};
    },
  });

  command('/api/v1/logistica/bultos/:id/descarte', {
    name: 'descartarBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: r({package_id: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env, pkg} = await bultoBloqueado(c, config, params.id, body.expected_revision);
      if (pkg.status !== 'abierto') fail(409, 'BULTO_SELLADO', 'solo se descarta un bulto abierto');
      if ((await c.query('SELECT 1 FROM logistics_shipment_units WHERE laboratory_id=$1 AND package_id=$2 AND removed_at IS NULL', [config.labId, pkg.id])).rowCount) {
        fail(409, 'BULTO_CON_PARTIDAS', 'mueva sus partidas a otro bulto antes de descartarlo');
      }
      await c.query("UPDATE logistics_packages SET status='cancelado',revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, pkg.id]);
      await eventoCustodia(c, config, {packageId: pkg.id, type: 'cancelado', custodian: 'ninguno', actor: auth.user_id, operation: key, detail: 'Bulto vacío descartado'});
      await bump(c, config, 'logistics_shipments', env.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'bulto_descartado', data: {code: pkg.code}});
      return {status: 200, result: {operation_id: key, package_id: pkg.id, status: 'cancelado'}};
    },
  });

  command('/api/v1/logistica/bultos/:id/receta', {
    name: 'marcarRecetaBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, item_id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), hecho: z.boolean()}),
    receipt: r({package_id: z.string(), revision: z.string(), hechos: z.string(), total: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {pkg} = await bultoBloqueado(c, config, params.id, body.expected_revision);
      if (pkg.status !== 'abierto') fail(409, 'BULTO_SELLADO', 'la receta solo cambia con el bulto abierto; reábralo con motivo');
      const list = pkg.checklist;
      const item = list.find(i => i.id === body.item_id);
      if (!item) fail(422, 'DATOS_INVALIDOS', 'paso ajeno a la receta del bulto');
      if (item.done === body.hecho) fail(409, 'SIN_CAMBIOS', 'el paso ya tiene ese estado');
      item.done = body.hecho; item.done_by = body.hecho ? auth.user_id : null; item.done_at = body.hecho ? new Date().toISOString() : null;
      const rev = (await c.query('UPDATE logistics_packages SET checklist=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
        [config.labId, pkg.id, JSON.stringify(list)])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'receta_marcada',
        data: {code: pkg.code, item: body.item_id, hecho: String(body.hecho)}});
      return {status: 200, result: {operation_id: key, package_id: pkg.id, revision: rev, hechos: String(list.filter(i => i.done).length), total: String(list.length)}};
    },
  });

  command('/api/v1/logistica/bultos/:id/sello', {
    name: 'sellarBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, seal_number: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/).optional()}),
    receipt: r({package_id: z.string(), package_code: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env, pkg} = await bultoBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || pkg.status !== 'abierto') fail(409, 'BULTO_NO_ABIERTO', `el bulto está ${pkg.status}`);
      const empaque = await ajuste(c, config, 'logistica.empaque');
      const faltan = pkg.checklist.filter(i => i.required && !i.done);
      if (faltan.length) fail(422, 'RECETA_INCOMPLETA', `faltan pasos obligatorios: ${faltan.map(i => i.label).join(', ')}`);
      if (empaque.exigir_numero_sello && !body.seal_number) fail(422, 'NUMERO_SELLO_REQUERIDO', 'la configuración exige el número de sello');
      const units = (await c.query(`SELECT pu.code,pu.status FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        WHERE su.laboratory_id=$1 AND su.package_id=$2 AND su.removed_at IS NULL`, [config.labId, pkg.id])).rows;
      if (!units.length) fail(409, 'BULTO_VACIO', 'un bulto sin partidas no se sella');
      const noListas = units.filter(u => u.status !== 'lista');
      if (noListas.length) fail(409, 'UNIDAD_NO_LISTA', `${noListas.map(u => u.code).join(', ')} no está lista para salir (no liberada o ya entregada)`);
      const rev = (await c.query(`UPDATE logistics_packages SET status='sellado',sealed_at=clock_timestamp(),sealed_by=$3,seal_number=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, pkg.id, auth.user_id, body.seal_number ?? null])).rows[0].revision;
      await eventoCustodia(c, config, {packageId: pkg.id, type: 'sellado', custodian: 'laboratorio', actor: auth.user_id, operation: key,
        detail: body.seal_number ? `Sello ${body.seal_number}` : 'Sellado sin número de sello', data: {units: units.map(u => u.code)}});
      await bump(c, config, 'logistics_shipments', env.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'bulto_sellado',
        data: {code: pkg.code, seal: body.seal_number ?? null}});
      return {status: 200, result: {operation_id: key, package_id: pkg.id, package_code: pkg.code, status: 'sellado', revision: rev}};
    },
  });

  command('/api/v1/logistica/bultos/:id/reapertura', {
    name: 'reabrirBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: r({package_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env, pkg} = await bultoBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || pkg.status !== 'sellado') fail(409, 'BULTO_NO_REABRIBLE', 'solo se reabre un bulto sellado que no ha salido a ruta');
      if (pkg.cell_id) await eventoCustodia(c, config, {packageId: pkg.id, type: 'retirado_celda', custodian: 'laboratorio', cellId: pkg.cell_id, actor: auth.user_id,
        operation: key, detail: 'Retirado de la celda para reabrir'});
      const rev = (await c.query(`UPDATE logistics_packages SET status='abierto',sealed_at=NULL,sealed_by=NULL,seal_number=NULL,cell_id=NULL,located_at=NULL,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, pkg.id])).rows[0].revision;
      await eventoCustodia(c, config, {packageId: pkg.id, type: 'reabierto', custodian: 'laboratorio', actor: auth.user_id, operation: key, detail: body.motivo});
      await bump(c, config, 'logistics_shipments', env.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'bulto_reabierto', data: {code: pkg.code, motivo: body.motivo}});
      return {status: 200, result: {operation_id: key, package_id: pkg.id, status: 'abierto', revision: rev}};
    },
  });

  // ── Almacén de salida ──────────────────────────────────────────────────────────────────────────────────────────
  command('/api/v1/logistica/celdas', {
    name: 'crearCelda', permissions: CONFIGURAR,
    schema: z.strictObject({code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/), capacity: z.number().int().min(1).max(50)}),
    receipt: r({cell_id: z.string(), cell_code: z.string()}),
    execute: async ({client: c, auth, key, body}) => guarded(MAPA_BD, async () => {
      const id = randomUUID();
      await c.query('INSERT INTO logistics_cells(laboratory_id,id,code,capacity) VALUES($1,$2,$3,$4)', [config.labId, id, body.code, body.capacity]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'celda', entityId: id, action: 'celda_creada', data: {code: body.code, capacity: String(body.capacity)}});
      return {status: 201, result: {operation_id: key, cell_id: id, cell_code: body.code}};
    }),
  });

  command('/api/v1/logistica/celdas/:id/bloqueo', {
    name: 'bloquearCelda', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, bloquear: z.boolean(), motivo: shortText(500).optional()}).refine(v => !v.bloquear || v.motivo, 'bloquear exige motivo'),
    receipt: r({cell_id: z.string(), blocked: z.boolean(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cell = (await c.query('SELECT *,revision::text AS revision_text FROM logistics_cells WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!cell) fail(404, 'NO_ENCONTRADO');
      if (cell.revision_text !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la celda cambió (revisión vigente ${cell.revision_text})`);
      if (cell.blocked === body.bloquear) fail(409, 'SIN_CAMBIOS', body.bloquear ? 'la celda ya está bloqueada' : 'la celda no está bloqueada');
      if (body.bloquear && (await c.query('SELECT 1 FROM logistics_packages WHERE laboratory_id=$1 AND cell_id=$2', [config.labId, cell.id])).rowCount) {
        fail(409, 'CELDA_OCUPADA', 'reubique los bultos antes de bloquear la celda');
      }
      const rev = (await c.query('UPDATE logistics_cells SET blocked=$3,block_reason=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
        [config.labId, cell.id, body.bloquear, body.bloquear ? body.motivo : null])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'celda', entityId: cell.id, action: body.bloquear ? 'celda_bloqueada' : 'celda_desbloqueada',
        data: {code: cell.code, motivo: body.motivo ?? null}});
      return {status: 200, result: {operation_id: key, cell_id: cell.id, blocked: body.bloquear, revision: rev}};
    },
  });

  command('/api/v1/logistica/bultos/:id/ubicacion', {
    name: 'ubicarBulto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, cell_id: uuid}),
    receipt: r({package_id: z.string(), cell_id: z.string(), cell_code: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env, pkg} = await bultoBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || pkg.status !== 'sellado') fail(409, 'BULTO_NO_UBICABLE', 'solo un bulto sellado (no en ruta) se ubica en el almacén de salida');
      if (pkg.cell_id === body.cell_id) fail(409, 'SIN_CAMBIOS', 'el bulto ya está en esa celda');
      const cell = (await c.query('SELECT id,code,capacity,blocked,active FROM logistics_cells WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, body.cell_id])).rows[0];
      if (!cell || !cell.active) fail(422, 'DATOS_INVALIDOS', 'celda inexistente o inactiva');
      if (cell.blocked) fail(409, 'CELDA_BLOQUEADA', `la celda ${cell.code} está bloqueada`);
      const used = Number((await c.query('SELECT count(*) FROM logistics_packages WHERE laboratory_id=$1 AND cell_id=$2', [config.labId, cell.id])).rows[0].count);
      if (used >= cell.capacity) fail(409, 'CELDA_LLENA', `la celda ${cell.code} no tiene capacidad (${used}/${cell.capacity})`);
      const rev = (await c.query('UPDATE logistics_packages SET cell_id=$3,located_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
        [config.labId, pkg.id, cell.id])).rows[0].revision;
      await eventoCustodia(c, config, {packageId: pkg.id, type: pkg.cell_id ? 'reubicado' : 'ubicado', custodian: 'almacen', cellId: cell.id, actor: auth.user_id, operation: key,
        detail: `Almacén de salida · celda ${cell.code} (sin movimiento de existencias de Inventarios)`});
      await bump(c, config, 'logistics_shipments', env.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'bulto', entityId: pkg.id, action: 'bulto_ubicado', data: {code: pkg.code, cell: cell.code}});
      return {status: 200, result: {operation_id: key, package_id: pkg.id, cell_id: cell.id, cell_code: cell.code, revision: rev}};
    },
  });

  // ── Despacho: rutas ────────────────────────────────────────────────────────────────────────────────────────────
  const rutaDatos = {zone_code: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).nullable().optional(), site_id: uuid.nullable().optional(),
    capacity_bultos: z.number().int().min(1).max(500).optional(), window_start: hora.nullable().optional(), window_end: hora.nullable().optional(), notes: optionalText(1000)};
  const rutaVentana = v => (v.window_start == null) === (v.window_end == null) && (v.window_start == null || v.window_start < v.window_end);

  command('/api/v1/logistica/rutas', {
    name: 'crearRutaReparto', permissions: OPERAR,
    schema: z.strictObject({route_date: isoDate, courier_staff_id: uuid, ...rutaDatos}).refine(rutaVentana, 'ventana inválida'),
    receipt: r({route_id: z.string(), route_code: z.string(), capacity_bultos: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      if (body.route_date < await hoy(c, config)) fail(422, 'DATOS_INVALIDOS', 'la ruta no puede tener fecha pasada');
      await mensajeroValido(c, config, body.courier_staff_id);
      if (body.zone_code) await catalogoValido(c, config, 'zonas', body.zone_code, 'zona');
      await sedeValida(c, config, body.site_id);
      const capacidad = body.capacity_bultos ?? (await ajuste(c, config, 'logistica.despacho')).capacidad_bultos_ruta;
      const row = (await c.query(`INSERT INTO logistics_routes(laboratory_id,id,route_date,courier_staff_id,zone_code,site_id,capacity_bultos,window_start,window_end,notes,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,code`, [config.labId, randomUUID(), body.route_date, body.courier_staff_id, body.zone_code ?? null,
        body.site_id ?? null, capacidad, body.window_start ?? null, body.window_end ?? null, body.notes, auth.user_id])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'ruta', entityId: row.id, action: 'ruta_creada',
        data: {code: row.code, date: body.route_date, capacity: String(capacidad)}});
      return {status: 201, result: {operation_id: key, route_id: row.id, route_code: row.code, capacity_bultos: String(capacidad)}};
    },
  });

  async function cargaRuta(c, routeId, excludeShipment = null) {
    return Number((await c.query(`SELECT count(*) FROM logistics_packages p JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.shipment_id)
      WHERE p.laboratory_id=$1 AND s.route_id=$2 AND s.status IN ('abierta','en_ruta') AND p.status IN ('abierto','sellado','en_ruta')
        AND ($3::uuid IS NULL OR s.id<>$3)`, [config.labId, routeId, excludeShipment])).rows[0].count);
  }

  command('/api/v1/logistica/rutas/:id/datos', {
    name: 'actualizarRutaReparto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, route_date: isoDate.optional(), courier_staff_id: uuid.optional(), ...rutaDatos})
      .refine(v => Object.keys(v).some(k => k !== 'expected_revision' && v[k] !== undefined && !(k === 'notes' && v[k] === null)), 'sin cambios'),
    receipt: r({route_id: z.string(), revision: z.string(), capacity_warning: z.boolean()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const route = await rutaBloqueada(c, config, params.id, body.expected_revision);
      if (!['borrador', 'publicada'].includes(route.status)) fail(409, 'RUTA_NO_EDITABLE', `la ruta está ${route.status}`);
      if (body.route_date && body.route_date < await hoy(c, config)) fail(422, 'DATOS_INVALIDOS', 'la ruta no puede tener fecha pasada');
      if (body.courier_staff_id) await mensajeroValido(c, config, body.courier_staff_id);
      if (body.zone_code) await catalogoValido(c, config, 'zonas', body.zone_code, 'zona');
      if (body.site_id) await sedeValida(c, config, body.site_id);
      const next = {window_start: body.window_start !== undefined ? body.window_start : route.window_start_text, window_end: body.window_end !== undefined ? body.window_end : route.window_end_text};
      if (!rutaVentana(next)) fail(422, 'DATOS_INVALIDOS', 'ventana inválida');
      let warning = false;
      if (body.capacity_bultos !== undefined) {
        const carga = await cargaRuta(c, route.id);
        if (carga > body.capacity_bultos) {
          if ((await ajuste(c, config, 'logistica.despacho')).exceder_capacidad === 'bloquear') fail(409, 'CAPACIDAD_EXCEDIDA', `la ruta ya lleva ${carga} bultos`);
          warning = true;
        }
      }
      if (body.route_date) {
        const distinta = (await c.query(`SELECT code FROM logistics_shipments WHERE laboratory_id=$1 AND route_id=$2 AND window_date IS NOT NULL AND window_date<>$3::date LIMIT 1`,
          [config.labId, route.id, body.route_date])).rows[0];
        if (distinta) fail(422, 'FECHA_DISTINTA', `la ventana de ${distinta.code} no coincide con la nueva fecha`);
      }
      const rev = (await c.query(`UPDATE logistics_routes SET route_date=coalesce($3,route_date),courier_staff_id=coalesce($4,courier_staff_id),zone_code=$5,site_id=$6,
        capacity_bultos=coalesce($7,capacity_bultos),window_start=$8,window_end=$9,notes=$10,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
        [config.labId, route.id, body.route_date ?? null, body.courier_staff_id ?? null, body.zone_code !== undefined ? body.zone_code : route.zone_code,
          body.site_id !== undefined ? body.site_id : route.site_id, body.capacity_bultos ?? null, next.window_start, next.window_end,
          body.notes !== null && body.notes !== undefined ? body.notes : route.notes])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'ruta', entityId: route.id, action: 'ruta_actualizada', data: {code: route.code}});
      return {status: 200, result: {operation_id: key, route_id: route.id, revision: rev, capacity_warning: warning}};
    },
  });

  // Asignar (o retirar) un envío listo a una ruta. Readiness: liberación técnica, empaque sellado, ventana confirmada, sin
  // incidencias y, si la configuración lo exige, bultos ubicados. Capacidad en bultos por ruta (bloquear o advertir).
  command('/api/v1/logistica/envios/:id/ruta', {
    name: 'asignarEnvioRuta', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, route_id: uuid.nullable()}),
    receipt: r({shipment_id: z.string(), route_id: z.string().nullable(), route_code: z.string().nullable(), stop_sequence: z.string().nullable(),
      revision: z.string(), capacity_warning: z.boolean()}),
    execute: async ({client: c, auth, key, params, body}) => guarded(MAPA_BD, async () => {
      const {env, routes} = await envioConRutaBloqueada(c, config, params.id, body.expected_revision, body.route_id ? [body.route_id] : []);
      if (env.status !== 'abierta') fail(409, 'ENVIO_NO_EDITABLE', 'el envío ya salió a ruta o está cerrado');
      if (body.route_id && env.delivery_method !== 'ruta') fail(409, 'ENVIO_NO_ES_RUTA', 'el envío va por paquetería o lo recoge la clínica: no se asigna a una ruta');
      if (body.route_id === env.route_id) fail(409, 'SIN_CAMBIOS', 'el envío ya está en esa ruta');
      const anterior = env.route_id ? routes[env.route_id] : null;
      if (anterior && !['borrador', 'publicada', 'en_ruta'].includes(anterior.status)) fail(409, 'RUTA_NO_EDITABLE', `la ruta ${anterior.code} está ${anterior.status}`);
      let warning = false, nueva = null, seq = null;
      if (body.route_id) {
        nueva = routes[body.route_id];
        if (!nueva) fail(422, 'DATOS_INVALIDOS', 'ruta inexistente');
        if (!['borrador', 'publicada'].includes(nueva.status)) fail(409, 'RUTA_NO_EDITABLE', `la ruta ${nueva.code} está ${nueva.status}`);
        const despacho = await ajuste(c, config, 'logistica.despacho');
        const s = (await cargarEnvios(c, config, 's.id=$2', [env.id]))[0];
        const p = preparacion(s);
        validarPreparacion(p, despacho);
        if (!p.ventana) fail(409, 'VENTANA_PENDIENTE', 'confirme la ventana de entrega del envío');
        const fechaRuta = nueva.route_date_text;
        if (s.window_date !== fechaRuta) fail(422, 'FECHA_DISTINTA', `la ventana (${s.window_date}) no coincide con la fecha de la ruta (${fechaRuta})`);
        const carga = await cargaRuta(c, nueva.id) + s.packages.length;
        if (carga > nueva.capacity_bultos) {
          if (despacho.exceder_capacidad === 'bloquear') fail(409, 'CAPACIDAD_EXCEDIDA', `la ruta ${nueva.code} llevaría ${carga} de ${nueva.capacity_bultos} bultos`);
          warning = true;
        }
        seq = (await c.query('SELECT coalesce(max(stop_sequence),0)+1 AS s FROM logistics_shipments WHERE laboratory_id=$1 AND route_id=$2', [config.labId, nueva.id])).rows[0].s;
      }
      const rev = (await c.query('UPDATE logistics_shipments SET route_id=$3,stop_sequence=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
        [config.labId, env.id, body.route_id, seq])).rows[0].revision;
      if (anterior) await bump(c, config, 'logistics_routes', anterior.id);
      if (nueva) await bump(c, config, 'logistics_routes', nueva.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: body.route_id ? 'envio_asignado' : 'envio_desasignado',
        data: {code: env.code, route: nueva?.code ?? null, previous: anterior?.code ?? null, capacity_warning: String(warning)}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, route_id: body.route_id, route_code: nueva?.code ?? null, stop_sequence: seq == null ? null : String(seq),
        revision: rev, capacity_warning: warning}};
    }),
  });

  command('/api/v1/logistica/rutas/:id/secuencia', {
    name: 'ordenarParadas', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, shipment_ids: z.array(uuid).min(1).max(500).refine(unicos, 'paradas repetidas')}),
    receipt: r({route_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => guarded(MAPA_BD, async () => {
      const route = await rutaBloqueada(c, config, params.id, body.expected_revision);
      if (!['borrador', 'publicada', 'en_ruta'].includes(route.status)) fail(409, 'RUTA_NO_EDITABLE', `la ruta está ${route.status}`);
      const stops = (await c.query('SELECT id FROM logistics_shipments WHERE laboratory_id=$1 AND route_id=$2 ORDER BY id FOR UPDATE', [config.labId, route.id])).rows.map(x => x.id);
      if (stops.length !== body.shipment_ids.length || stops.some(id => !body.shipment_ids.includes(id))) fail(422, 'DATOS_INVALIDOS', 'la secuencia debe incluir exactamente las paradas de la ruta');
      for (const [i, id] of body.shipment_ids.entries()) {
        await c.query('UPDATE logistics_shipments SET stop_sequence=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, id, i + 1]);
      }
      const rev = await bump(c, config, 'logistics_routes', route.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'ruta', entityId: route.id, action: 'ruta_secuencia', data: {code: route.code}});
      return {status: 200, result: {operation_id: key, route_id: route.id, revision: rev}};
    }),
  });

  command('/api/v1/logistica/rutas/:id/publicacion', {
    name: 'publicarRutaReparto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: r({route_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const route = await rutaBloqueada(c, config, params.id, body.expected_revision);
      if (route.status !== 'borrador') fail(409, 'TRANSICION_INVALIDA', `${route.status} → publicada no permitido`);
      const n = Number((await c.query("SELECT count(*) FROM logistics_shipments WHERE laboratory_id=$1 AND route_id=$2 AND status='abierta'", [config.labId, route.id])).rows[0].count);
      if (!n) fail(409, 'RUTA_SIN_PARADAS', 'asigne al menos un envío antes de publicar');
      const courier = await mensajeroValido(c, config, route.courier_staff_id);
      const rev = (await c.query(`UPDATE logistics_routes SET status='publicada',published_at=clock_timestamp(),published_by=$3,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, route.id, auth.user_id])).rows[0].revision;
      await notify(c, config, {kind: 'logistica.ruta_publicada', module: 'logistica', title: `Ruta ${route.code} publicada a ${courier.display_name}`,
        body: `${n} parada(s)`, entity: 'ruta', entityId: route.id, audience: 'logistica.operar'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'ruta', entityId: route.id, action: 'ruta_publicada', data: {code: route.code, stops: String(n)}});
      return {status: 200, result: {operation_id: key, route_id: route.id, status: 'publicada', revision: rev}};
    },
  });

  command('/api/v1/logistica/rutas/:id/cancelacion', {
    name: 'cancelarRutaReparto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: r({route_id: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const route = await rutaBloqueada(c, config, params.id, body.expected_revision);
      if (!['borrador', 'publicada'].includes(route.status)) fail(409, 'RUTA_NO_CANCELABLE', 'una ruta en curso no se cancela: devuelva o entregue sus paradas y ciérrela');
      const stops = (await c.query('SELECT id FROM logistics_shipments WHERE laboratory_id=$1 AND route_id=$2 ORDER BY id FOR UPDATE', [config.labId, route.id])).rows;
      for (const s of stops) await c.query('UPDATE logistics_shipments SET route_id=NULL,stop_sequence=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, s.id]);
      await c.query("UPDATE logistics_routes SET status='cancelada',cancelled_at=clock_timestamp(),cancel_reason=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
        [config.labId, route.id, body.motivo]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'ruta', entityId: route.id, action: 'ruta_cancelada', data: {code: route.code, motivo: body.motivo}});
      return {status: 200, result: {operation_id: key, route_id: route.id, status: 'cancelada'}};
    },
  });

  command('/api/v1/logistica/rutas/:id/cierre', {
    name: 'cerrarRutaReparto', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: r({route_id: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const route = await rutaBloqueada(c, config, params.id, body.expected_revision);
      if (route.status !== 'en_ruta') fail(409, 'TRANSICION_INVALIDA', `${route.status} → cerrada no permitido`);
      const pend = (await c.query("SELECT code,status FROM logistics_shipments WHERE laboratory_id=$1 AND route_id=$2 AND status IN ('abierta','en_ruta')", [config.labId, route.id])).rows;
      if (pend.length) fail(409, 'PARADAS_PENDIENTES', `${pend.map(p => `${p.code} (${p.status === 'abierta' ? 'sin cargar' : 'en ruta'})`).join(', ')}: entregue, devuelva o retire las paradas`);
      await c.query("UPDATE logistics_routes SET status='cerrada',closed_at=clock_timestamp(),closed_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
        [config.labId, route.id, auth.user_id]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'ruta', entityId: route.id, action: 'ruta_cerrada', data: {code: route.code}});
      return {status: 200, result: {operation_id: key, route_id: route.id, status: 'cerrada'}};
    },
  });

  // ── Mensajero: carga, entrega, incidencias y devolución ────────────────────────────────────────────────────────
  // Escanear/cargar: los bultos salen del almacén y quedan en custodia del mensajero de la ruta; nace el acuse.
  command('/api/v1/logistica/envios/:id/carga', {
    name: 'cargarEnvio', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: r({shipment_id: z.string(), dispatch_id: z.string(), dispatch_code: z.string(), packages: z.array(z.string()), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => guarded(MAPA_BD, async () => {
      const {env, routes} = await envioConRutaBloqueada(c, config, params.id, body.expected_revision);
      if (env.delivery_method !== 'ruta') fail(409, 'ENVIO_NO_ES_RUTA', 'el envío va por paquetería o lo recoge la clínica: su salida no es por ruta');
      if (env.status !== 'abierta' || !env.route_id) fail(409, 'ENVIO_SIN_RUTA', 'el envío debe estar abierto y asignado a una ruta');
      const route = routes[env.route_id];
      if (!['publicada', 'en_ruta'].includes(route.status)) fail(409, 'RUTA_NO_PUBLICADA', 'publique la ruta al mensajero antes de cargar');
      const {s, pkgs} = await prepararSalida(c, config, env);
      const courier = await mensajeroValido(c, config, route.courier_staff_id);
      const dispatch = (await c.query(`INSERT INTO logistics_dispatches(laboratory_id,id,shipment_id,route_id,courier_staff_id,packages_count,loaded_by)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,code`, [config.labId, randomUUID(), env.id, route.id, route.courier_staff_id, pkgs.length, auth.user_id])).rows[0];
      for (const pkg of pkgs) {
        if (pkg.cell_id) await eventoCustodia(c, config, {packageId: pkg.id, type: 'retirado_celda', custodian: 'laboratorio', cellId: pkg.cell_id, actor: auth.user_id,
          operation: key, detail: 'Salida del almacén para carga'});
        await c.query("UPDATE logistics_packages SET status='en_ruta',cell_id=NULL,located_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, pkg.id]);
        await eventoCustodia(c, config, {packageId: pkg.id, type: 'cargado', custodian: 'mensajero', staffId: route.courier_staff_id, routeId: route.id, dispatchId: dispatch.id,
          actor: auth.user_id, operation: key, detail: `${courier.display_name} · ruta ${route.code} · ${dispatch.code}`});
      }
      const rev = (await c.query("UPDATE logistics_shipments SET status='en_ruta',loaded_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text",
        [config.labId, env.id])).rows[0].revision;
      if (route.status === 'publicada') await c.query("UPDATE logistics_routes SET status='en_ruta',started_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
        [config.labId, route.id]);
      else await bump(c, config, 'logistics_routes', route.id);
      await eventosOrdenes(c, config, s.units, {actor: auth.user_id, type: 'logistica_en_ruta', title: codes => `${codes.join(', ')} en ruta ${route.code} con ${courier.display_name}`});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_cargado',
        data: {code: env.code, dispatch: dispatch.code, route: route.code, packages: pkgs.map(x => x.code)}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, dispatch_id: dispatch.id, dispatch_code: dispatch.code, packages: pkgs.map(x => x.code), revision: rev}};
    }),
  });

  // Confirmar entrega: quién recibe + evidencia (archivos del envío, si la configuración la exige) → entregarUnidades
  // (origen 'logistica') por cada orden. Nunca entrega dos veces: las UP ya entregadas por el tablero se omiten y se informan.
  command('/api/v1/logistica/envios/:id/entrega', {
    name: 'entregarEnvio', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, received_by: shortText(160), package_ids: z.array(uuid).min(1).max(100).refine(unicos, 'bultos repetidos').optional(),
      nota: optionalText(300), motivo_pruebas: motivoCaptura().optional(), cobro: z.strictObject({amount: efectivoPositivo, receipt_reference: z.string().trim().min(1).max(60).optional()}).optional()}),
    authorize: async ({auth, body}) => {
      // Registrar efectivo recibido en la parada exige además el permiso de caja (custodia de efectivo).
      if (body.cobro && !CAJA.some(p => labScope(auth, p))) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    receipt: r({shipment_id: z.string(), shipment_status: z.string(), dispatch_code: z.string(), dispatch_status: z.string(), delivered_units: z.array(z.string()),
      skipped_units: z.array(z.string()), orders_delivered: z.array(z.string()), deliveries: z.array(z.string()), cash_folio: z.string().nullable(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env, routes} = await envioConRutaBloqueada(c, config, params.id, body.expected_revision);
      if (env.status !== 'en_ruta') fail(409, 'ENVIO_NO_EN_RUTA', 'cargue el envío (salida con el mensajero) antes de confirmar la entrega');
      const route = routes[env.route_id];
      const dispatch = (await c.query(`SELECT *,revision::text AS revision_text FROM logistics_dispatches WHERE laboratory_id=$1 AND shipment_id=$2
        AND delivered_count+returned_count<packages_count FOR UPDATE`, [config.labId, env.id])).rows[0];
      if (!dispatch) fail(409, 'SIN_DESPACHO', 'el envío no tiene una salida en curso');
      const entrega = await ajuste(c, config, 'logistica.entrega');
      const pkgs = (await bultosDelEnvio(c, config, env.id)).filter(x => x.status === 'en_ruta');
      const elegidos = body.package_ids ? pkgs.filter(x => body.package_ids.includes(x.id)) : pkgs;
      if (body.package_ids && elegidos.length !== body.package_ids.length) fail(422, 'DATOS_INVALIDOS', 'bulto ajeno al envío o que no está en ruta');
      if (!elegidos.length) fail(409, 'SIN_BULTOS', 'no hay bultos en ruta por entregar');
      if (elegidos.length < pkgs.length && !entrega.permitir_entrega_parcial) fail(409, 'ENTREGA_PARCIAL_NO_PERMITIDA', 'la configuración exige entregar todos los bultos en ruta');
      const evidencias = Number((await c.query(`SELECT count(*) FROM attachments a WHERE a.laboratory_id=$1 AND a.entity='envio' AND a.entity_id=$2 AND a.withdrawn_at IS NULL
        AND a.category='evidencia_entrega' AND a.uploaded_at>=(SELECT s.loaded_at FROM logistics_shipments s WHERE s.laboratory_id=$1 AND s.id=$2)`,
        [config.labId, env.id])).rows[0].count);
      if (entrega.exigir_evidencia && !evidencias) fail(409, 'EVIDENCIA_REQUERIDA', 'adjunte la foto o firma de quien recibe antes de confirmar la entrega');
      const units = (await c.query(`SELECT su.unit_id,su.package_id,pu.code,pu.order_id,oa.folio FROM logistics_shipment_units su
        JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        WHERE su.laboratory_id=$1 AND su.shipment_id=$2 AND su.removed_at IS NULL AND su.package_id=ANY($3::uuid[]) ORDER BY pu.order_id,pu.unit_number`,
        [config.labId, env.id, elegidos.map(x => x.id)])).rows;
      const ordenes = [...new Set(units.map(u => u.order_id))].sort();
      // order_admin antes que production_units: mismo orden que el tablero de Órdenes.
      for (const orderId of ordenes) await c.query('SELECT 1 FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE', [config.labId, orderId]);
      const estados = new Map((await c.query('SELECT id,status FROM production_units WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY unit_number FOR UPDATE',
        [config.labId, units.map(u => u.unit_id)])).rows.map(x => [x.id, x.status]));
      const invalidas = units.filter(u => !['lista', 'entregada'].includes(estados.get(u.unit_id)));
      if (invalidas.length) fail(409, 'UNIDAD_NO_LISTA', `${invalidas.map(u => u.code).join(', ')} ya no está liberada; registre una incidencia y devuelva el bulto`);
      const evidencia = `${dispatch.code} · ${evidencias} evidencia(s) adjunta(s) al envío ${env.code}${body.nota ? ` · ${body.nota}` : ''}`.slice(0, 500);
      const entregadas = [], omitidas = [], ordenesEntregadas = [], deliveries = [];
      for (const orderId of ordenes) {
        const mias = units.filter(u => u.order_id === orderId);
        const listas = mias.filter(u => estados.get(u.unit_id) === 'lista');
        omitidas.push(...mias.filter(u => estados.get(u.unit_id) === 'entregada').map(u => u.code));
        if (!listas.length) continue;
        const res = await entregarUnidades(c, config, {orderId, auth, operation: key, unitIds: listas.map(u => u.unit_id), recibe: body.received_by, evidencia, motivoPruebas: body.motivo_pruebas, origen: 'logistica'});
        await c.query('INSERT INTO logistics_dispatch_deliveries(laboratory_id,dispatch_id,delivery_id) VALUES($1,$2,$3)', [config.labId, dispatch.id, res.delivery_id]);
        entregadas.push(...res.units);
        deliveries.push(res.delivery_id);
        if (res.order_delivered) {
          ordenesEntregadas.push(listas[0].folio);
          await notify(c, config, {kind: 'orden.entregada', module: 'orden', title: `Orden ${listas[0].folio} entregada`, body: `Recibe: ${body.received_by} · ${env.code}`,
            entity: 'orden', entityId: orderId, audience: 'ordenes.leer'});
        }
      }
      for (const pkg of elegidos) {
        await c.query("UPDATE logistics_packages SET status='entregado',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, pkg.id]);
        await eventoCustodia(c, config, {packageId: pkg.id, type: 'entregado', custodian: 'cliente', receivedBy: body.received_by, routeId: route.id, dispatchId: dispatch.id,
          actor: auth.user_id, operation: key, detail: `Recibe ${body.received_by} · ${evidencias} evidencia(s)`});
      }
      const delivered = dispatch.delivered_count + elegidos.length;
      const dStatus = delivered + dispatch.returned_count === dispatch.packages_count && dispatch.returned_count === 0 ? 'entregado' : 'parcial';
      await c.query(`UPDATE logistics_dispatches SET delivered_count=$3,status=$4,received_by=$5,delivered_at=clock_timestamp(),evidence_summary=$6,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2`, [config.labId, dispatch.id, delivered, dStatus, body.received_by, evidencia]);
      await c.query(`UPDATE logistics_incidents SET status='resuelta',resolution=$3,resolved_at=clock_timestamp(),resolved_by=$4,revision=revision+1
        WHERE laboratory_id=$1 AND dispatch_id=$2 AND status='abierta'`, [config.labId, dispatch.id, `Entrega confirmada en reintento · recibe ${body.received_by}`, auth.user_id]);
      const restantes = Number((await c.query("SELECT count(*) FROM logistics_packages WHERE laboratory_id=$1 AND shipment_id=$2 AND status IN ('abierto','sellado','en_ruta')",
        [config.labId, env.id])).rows[0].count);
      const sStatus = restantes === 0 ? 'entregada' : 'en_ruta';
      const rev = (await c.query(`UPDATE logistics_shipments SET status=$3,delivered_at=CASE WHEN $3='entregada' THEN clock_timestamp() ELSE NULL END,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, env.id, sStatus])).rows[0].revision;
      await bump(c, config, 'logistics_routes', route.id);
      let cashFolio = null;
      if (body.cobro) {
        const cid = randomUUID();
        cashFolio = (await c.query(`INSERT INTO logistics_cash_custody(laboratory_id,id,customer_id,order_id,shipment_id,dispatch_id,courier_staff_id,amount,receipt_reference,
          collected_at,recorded_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp(),$10,$11) RETURNING folio`,
          [config.labId, cid, env.customer_id, ordenes.length === 1 ? ordenes[0] : null, env.id, dispatch.id, route.courier_staff_id, body.cobro.amount,
            body.cobro.receipt_reference ?? null, auth.user_id, key])).rows[0].folio;
        await eventoEfectivo(c, config, {custodyId: cid, type: 'registrado', amount: body.cobro.amount, note: `Cobro en la entrega ${dispatch.code}`, actor: auth.user_id, operation: key});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_entregado',
        data: {code: env.code, dispatch: dispatch.code, received_by: body.received_by, units: entregadas, omitidas, cash: cashFolio}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, shipment_status: sStatus, dispatch_code: dispatch.code, dispatch_status: dStatus,
        delivered_units: entregadas, skipped_units: omitidas, orders_delivered: ordenesEntregadas, deliveries, cash_folio: cashFolio, revision: rev}};
    },
  });

  // ── Salida por paquetería o recogida en el laboratorio (migración 201) ─────────────────────────────────────────
  // Decisión de diseño (menos invasiva): el envío «en_ruta» exige ruta y mensajero, por eso un envío externo sigue «abierta» con
  // handed_over_at; sus bultos pasan a «en_ruta» con custodio «ninguno» (ni laboratorio, ni mensajero, ni cliente) y la paquetería/guía en el detalle.
  command('/api/v1/logistica/envios/:id/metodo', {
    name: 'definirMetodoEnvio', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, delivery_method: z.enum(['ruta', 'paqueteria', 'recoge_cliente']), carrier_code: carrierCode.optional(),
      tracking_number: z.string().trim().min(1).max(80).optional()}).refine(v => v.delivery_method !== 'paqueteria' || v.carrier_code, 'la paquetería exige carrier_code'),
    receipt: r({shipment_id: z.string(), delivery_method: z.string(), carrier_code: z.string().nullable(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const env = await envioBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || env.handed_over_at) fail(409, 'ENVIO_NO_EDITABLE', 'solo un envío abierto y sin salida cambia su método de entrega');
      if (env.route_id) fail(409, 'ENVIO_CON_RUTA', 'quite el envío de su ruta antes de cambiar el método de entrega');
      const paq = body.delivery_method === 'paqueteria';
      if (paq) await paqueteriaValida(c, config, body.carrier_code);
      const rev = (await c.query(`UPDATE logistics_shipments SET delivery_method=$3,carrier_code=$4,tracking_number=$5,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, env.id, body.delivery_method, paq ? body.carrier_code : null, paq ? body.tracking_number ?? null : null])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_metodo',
        data: {code: env.code, metodo: body.delivery_method, paqueteria: paq ? body.carrier_code : null}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, delivery_method: body.delivery_method, carrier_code: paq ? body.carrier_code : null, revision: rev}};
    },
  });

  // Entregar a la paquetería: mismas precondiciones de empaque que la carga a ruta, sin ruta, mensajero ni acuse; fija la guía.
  command('/api/v1/logistica/envios/:id/salida-paqueteria', {
    name: 'salidaPaqueteria', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, tracking_number: z.string().trim().min(1).max(80)}),
    receipt: r({shipment_id: z.string(), carrier_code: z.string(), tracking_number: z.string(), packages: z.array(z.string()), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => guarded(MAPA_BD, async () => {
      const env = await envioBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || env.delivery_method !== 'paqueteria') fail(409, 'ENVIO_NO_PAQUETERIA', 'el envío debe estar abierto y con método paquetería');
      if (env.handed_over_at) fail(409, 'ENVIO_YA_SALIO', 'el envío ya se entregó a la paquetería');
      const paq = await paqueteriaValida(c, config, env.carrier_code);
      const {s, pkgs} = await prepararSalida(c, config, env);
      for (const pkg of pkgs) {
        if (pkg.cell_id) await eventoCustodia(c, config, {packageId: pkg.id, type: 'retirado_celda', custodian: 'laboratorio', cellId: pkg.cell_id, actor: auth.user_id,
          operation: key, detail: 'Salida del almacén para la paquetería'});
        await c.query("UPDATE logistics_packages SET status='en_ruta',cell_id=NULL,located_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, pkg.id]);
        await eventoCustodia(c, config, {packageId: pkg.id, type: 'cargado', custodian: 'ninguno', actor: auth.user_id, operation: key,
          detail: `Entregado a ${paq.nombre} · guía ${body.tracking_number}`});
      }
      const rev = (await c.query(`UPDATE logistics_shipments SET tracking_number=$3,handed_over_at=clock_timestamp(),handed_over_by=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, env.id, body.tracking_number, auth.user_id])).rows[0].revision;
      await eventosOrdenes(c, config, s.units, {actor: auth.user_id, type: 'logistica_en_ruta', title: codes => `${codes.join(', ')} entregada(s) a ${paq.nombre} · guía ${body.tracking_number}`});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_paqueteria',
        data: {code: env.code, paqueteria: paq.id, guia: body.tracking_number, packages: pkgs.map(x => x.code)}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, carrier_code: paq.id, tracking_number: body.tracking_number, packages: pkgs.map(x => x.code), revision: rev}};
    }),
  });

  // Confirmar la entrega de un envío externo: recogida en el laboratorio (desde abierta) o paquetería (tras su salida). Mismas reglas de
  // evidencia y de entrega de unidades que entregarEnvio (origen 'logistica').
  command('/api/v1/logistica/envios/:id/entrega-externa', {
    name: 'entregarEnvioExterno', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, recibe: shortText(160), evidencia: optionalText(300), motivo_pruebas: motivoCaptura().optional()}),
    receipt: r({shipment_id: z.string(), shipment_status: z.string(), delivered_units: z.array(z.string()), skipped_units: z.array(z.string()),
      orders_delivered: z.array(z.string()), deliveries: z.array(z.string()), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => guarded(MAPA_BD, async () => {
      const env = await envioBloqueado(c, config, params.id, body.expected_revision);
      if (env.status !== 'abierta' || env.delivery_method === 'ruta') fail(409, 'ENVIO_NO_EXTERNO', 'solo un envío abierto por paquetería o con recogida se entrega así');
      const paq = env.delivery_method === 'paqueteria';
      if (paq && !env.handed_over_at) fail(409, 'SALIDA_PENDIENTE', 'entregue el envío a la paquetería y registre la guía antes de confirmar la entrega');
      const entrega = await ajuste(c, config, 'logistica.entrega');
      let pkgs;
      if (paq) {
        pkgs = (await bultosDelEnvio(c, config, env.id)).filter(x => x.status === 'en_ruta');
        if (!pkgs.length) fail(409, 'SIN_BULTOS', 'no hay bultos por entregar');
      } else pkgs = (await prepararSalida(c, config, env)).pkgs;
      const evidencias = Number((await c.query(`SELECT count(*) FROM attachments a WHERE a.laboratory_id=$1 AND a.entity='envio' AND a.entity_id=$2 AND a.withdrawn_at IS NULL
        AND a.category='evidencia_entrega' AND a.uploaded_at>=(SELECT coalesce(s.handed_over_at,s.created_at) FROM logistics_shipments s WHERE s.laboratory_id=$1 AND s.id=$2)`,
        [config.labId, env.id])).rows[0].count);
      if (entrega.exigir_evidencia && !evidencias) fail(409, 'EVIDENCIA_REQUERIDA', 'adjunte la foto o firma de quien recibe antes de confirmar la entrega');
      const units = (await c.query(`SELECT su.unit_id,su.package_id,pu.code,pu.order_id,oa.folio FROM logistics_shipment_units su
        JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        WHERE su.laboratory_id=$1 AND su.shipment_id=$2 AND su.removed_at IS NULL AND su.package_id=ANY($3::uuid[]) ORDER BY pu.order_id,pu.unit_number`,
        [config.labId, env.id, pkgs.map(x => x.id)])).rows;
      const ordenes = [...new Set(units.map(u => u.order_id))].sort();
      for (const orderId of ordenes) await c.query('SELECT 1 FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE', [config.labId, orderId]);
      const estados = new Map((await c.query('SELECT id,status FROM production_units WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY unit_number FOR UPDATE',
        [config.labId, units.map(u => u.unit_id)])).rows.map(x => [x.id, x.status]));
      const invalidas = units.filter(u => !['lista', 'entregada'].includes(estados.get(u.unit_id)));
      if (invalidas.length) fail(409, 'UNIDAD_NO_LISTA', `${invalidas.map(u => u.code).join(', ')} ya no está liberada`);
      const origen = paq ? `Paquetería ${env.carrier_code} · guía ${env.tracking_number}` : 'Recoge en el laboratorio';
      const evidencia = `${origen} · ${evidencias} evidencia(s) adjunta(s) al envío ${env.code}${body.evidencia ? ` · ${body.evidencia}` : ''}`.slice(0, 500);
      const entregadas = [], omitidas = [], ordenesEntregadas = [], deliveries = [];
      for (const orderId of ordenes) {
        const mias = units.filter(u => u.order_id === orderId);
        const listas = mias.filter(u => estados.get(u.unit_id) === 'lista');
        omitidas.push(...mias.filter(u => estados.get(u.unit_id) === 'entregada').map(u => u.code));
        if (!listas.length) continue;
        const res = await entregarUnidades(c, config, {orderId, auth, operation: key, unitIds: listas.map(u => u.unit_id), recibe: body.recibe, evidencia, motivoPruebas: body.motivo_pruebas, origen: 'logistica'});
        entregadas.push(...res.units);
        deliveries.push(res.delivery_id);
        if (res.order_delivered) {
          ordenesEntregadas.push(listas[0].folio);
          await notify(c, config, {kind: 'orden.entregada', module: 'orden', title: `Orden ${listas[0].folio} entregada`, body: `Recibe: ${body.recibe} · ${env.code}`,
            entity: 'orden', entityId: orderId, audience: 'ordenes.leer'});
        }
      }
      for (const pkg of pkgs) {
        // Recogida: el bulto sale del almacén y se entrega en el mismo acto (sellado → en_ruta → entregado).
        if (!paq) {
          if (pkg.cell_id) await eventoCustodia(c, config, {packageId: pkg.id, type: 'retirado_celda', custodian: 'laboratorio', cellId: pkg.cell_id, actor: auth.user_id,
            operation: key, detail: 'Salida del almacén para entrega a quien recoge'});
          await c.query("UPDATE logistics_packages SET status='en_ruta',cell_id=NULL,located_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, pkg.id]);
        }
        await c.query("UPDATE logistics_packages SET status='entregado',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, pkg.id]);
        await eventoCustodia(c, config, {packageId: pkg.id, type: 'entregado', custodian: 'cliente', receivedBy: body.recibe, actor: auth.user_id, operation: key,
          detail: `Recibe ${body.recibe} · ${origen}`});
      }
      const rev = (await c.query(`UPDATE logistics_shipments SET status='entregada',delivered_at=clock_timestamp(),received_by=$3,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, env.id, body.recibe])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_entregado_externo',
        data: {code: env.code, metodo: env.delivery_method, recibe: body.recibe, units: entregadas, omitidas}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, shipment_status: 'entregada', delivered_units: entregadas, skipped_units: omitidas,
        orders_delivered: ordenesEntregadas, deliveries, revision: rev}};
    }),
  });

  // Devolución desde ruta: los bultos aún con el mensajero regresan al laboratorio (sin stock falso ni movimiento de
  // Inventarios) y el envío vuelve a abierto para una nueva salida.
  command('/api/v1/logistica/envios/:id/devolucion', {
    name: 'devolverEnvio', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: r({shipment_id: z.string(), dispatch_code: z.string(), dispatch_status: z.string(), returned: z.array(z.string()), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {env, routes} = await envioConRutaBloqueada(c, config, params.id, body.expected_revision);
      if (env.status !== 'en_ruta') fail(409, 'ENVIO_NO_EN_RUTA', 'solo se devuelve un envío en ruta');
      const route = routes[env.route_id];
      const dispatch = (await c.query(`SELECT *,revision::text AS revision_text FROM logistics_dispatches WHERE laboratory_id=$1 AND shipment_id=$2
        AND delivered_count+returned_count<packages_count FOR UPDATE`, [config.labId, env.id])).rows[0];
      if (!dispatch) fail(409, 'SIN_DESPACHO', 'el envío no tiene una salida en curso');
      const pkgs = (await bultosDelEnvio(c, config, env.id)).filter(x => x.status === 'en_ruta');
      if (!pkgs.length) fail(409, 'SIN_BULTOS', 'no hay bultos en ruta por devolver');
      for (const pkg of pkgs) {
        await c.query("UPDATE logistics_packages SET status='sellado',revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, pkg.id]);
        await eventoCustodia(c, config, {packageId: pkg.id, type: 'devuelto', custodian: 'laboratorio', routeId: route.id, dispatchId: dispatch.id, actor: auth.user_id,
          operation: key, detail: `Devuelto al laboratorio: ${body.motivo} (pendiente de ubicar; sin movimiento de Inventarios)`});
      }
      const returned = dispatch.returned_count + pkgs.length;
      const dStatus = dispatch.delivered_count === 0 ? 'devuelto' : 'parcial';
      await c.query(`UPDATE logistics_dispatches SET returned_count=$3,status=$4,returned_at=clock_timestamp(),return_reason=$5,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2`, [config.labId, dispatch.id, returned, dStatus, body.motivo]);
      await c.query(`UPDATE logistics_incidents SET status='resuelta',resolution=$3,resolved_at=clock_timestamp(),resolved_by=$4,revision=revision+1
        WHERE laboratory_id=$1 AND dispatch_id=$2 AND status='abierta'`, [config.labId, dispatch.id, `Devuelto al laboratorio: ${body.motivo}`.slice(0, 2000), auth.user_id]);
      const rev = (await c.query(`UPDATE logistics_shipments SET status='abierta',route_id=NULL,stop_sequence=NULL,loaded_at=NULL,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, env.id])).rows[0].revision;
      await bump(c, config, 'logistics_routes', route.id);
      const units = await partidas(c, config, env.id);
      await eventosOrdenes(c, config, units.filter(u => pkgs.some(p => p.id === u.package_id)), {actor: auth.user_id, type: 'logistica_devuelta',
        title: codes => `${codes.join(', ')} devuelta(s) al laboratorio (${dispatch.code})`, detail: body.motivo});
      await notify(c, config, {kind: 'logistica.devolucion', severity: 'advertencia', module: 'logistica', title: `${env.code} devuelto al laboratorio`,
        body: `${pkgs.map(p => p.code).join(', ')} · ${body.motivo}`.slice(0, 2000), entity: 'envio', entityId: env.id, audience: 'logistica.leer'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'envio', entityId: env.id, action: 'envio_devuelto',
        data: {code: env.code, dispatch: dispatch.code, packages: pkgs.map(p => p.code), motivo: body.motivo}});
      return {status: 200, result: {operation_id: key, shipment_id: env.id, dispatch_code: dispatch.code, dispatch_status: dStatus, returned: pkgs.map(p => p.code), revision: rev}};
    },
  });

  // Cerrar el acuse: solo cuando entregados + devueltos = cargados (la base lo vuelve a exigir).
  command('/api/v1/logistica/acuses/:id/cierre', {
    name: 'cerrarAcuse', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: r({dispatch_id: z.string(), closed: z.boolean()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const d = (await c.query('SELECT *,revision::text AS revision_text FROM logistics_dispatches WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!d) fail(404, 'NO_ENCONTRADO');
      if (d.revision_text !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el acuse cambió (revisión vigente ${d.revision_text})`);
      if (d.closed_at) fail(409, 'ACUSE_CERRADO', 'el acuse ya está cerrado');
      if (d.delivered_count + d.returned_count !== d.packages_count) {
        fail(409, 'ACUSE_DESBALANCEADO', `bultos ${d.packages_count} ≠ recibidos ${d.delivered_count} + devueltos ${d.returned_count}`);
      }
      await c.query('UPDATE logistics_dispatches SET closed_at=clock_timestamp(),closed_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, d.id, auth.user_id]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'acuse', entityId: d.id, action: 'acuse_cerrado',
        data: {code: d.code, entregados: String(d.delivered_count), devueltos: String(d.returned_count)}});
      return {status: 200, result: {operation_id: key, dispatch_id: d.id, closed: true}};
    },
  });

  // ── Incidencias (entrega, consolidación o recolección) ─────────────────────────────────────────────────────────
  command('/api/v1/logistica/incidencias', {
    name: 'registrarIncidencia', permissions: OPERAR,
    schema: z.strictObject({stage: z.enum(['consolidacion', 'entrega', 'recoleccion']), shipment_id: uuid.optional(), pickup_id: uuid.optional(),
      expected_revision: revision, type_code: tipoIncidencia, description: shortText(2000)})
      .refine(v => (v.stage === 'recoleccion') === Boolean(v.pickup_id) && (v.stage !== 'recoleccion') === Boolean(v.shipment_id), 'referencia incompatible con la etapa'),
    receipt: r({incident_id: z.string(), incident_code: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const tipo = await catalogoValido(c, config, 'incidencias_logistica', body.type_code, 'tipo de incidencia');
      const id = randomUUID();
      let ref, dispatchId = null, shipmentId = null, pickupId = null;
      if (body.stage === 'recoleccion') {
        const p = (await c.query('SELECT *,revision::text AS revision_text FROM logistics_pickups WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, body.pickup_id])).rows[0];
        if (!p) fail(404, 'NO_ENCONTRADO');
        if (p.revision_text !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la recolección cambió (revisión vigente ${p.revision_text})`);
        if (['recibida', 'cancelada'].includes(p.status)) fail(409, 'RECOLECCION_CERRADA', `la recolección está ${p.status}`);
        await bump(c, config, 'logistics_pickups', p.id);
        ref = p.code; pickupId = p.id;
      } else {
        const {env} = await envioConRutaBloqueada(c, config, body.shipment_id, body.expected_revision);
        if (body.stage === 'consolidacion' && env.status !== 'abierta') fail(409, 'ETAPA_INVALIDA', 'una excepción de consolidación aplica a envíos abiertos');
        if (body.stage === 'entrega') {
          if (env.status !== 'en_ruta') fail(409, 'ENVIO_NO_EN_RUTA', 'la incidencia de entrega aplica a envíos en ruta');
          const d = (await c.query(`SELECT * FROM logistics_dispatches WHERE laboratory_id=$1 AND shipment_id=$2 AND delivered_count+returned_count<packages_count FOR UPDATE`,
            [config.labId, env.id])).rows[0];
          if (!d) fail(409, 'SIN_DESPACHO', 'el envío no tiene una salida en curso');
          dispatchId = d.id;
          await c.query(`UPDATE logistics_dispatches SET status=CASE WHEN delivered_count=0 THEN 'incidencia' ELSE status END,revision=revision+1
            WHERE laboratory_id=$1 AND id=$2`, [config.labId, d.id]);
          const enRuta = (await c.query("SELECT id FROM logistics_packages WHERE laboratory_id=$1 AND shipment_id=$2 AND status='en_ruta' ORDER BY id FOR UPDATE",
            [config.labId, env.id])).rows;
          for (const p of enRuta) await eventoCustodia(c, config, {packageId: p.id, type: 'incidencia', custodian: 'mensajero', staffId: d.courier_staff_id, routeId: d.route_id,
            dispatchId: d.id, actor: auth.user_id, operation: key, detail: `${tipo}: ${body.description}`});
        }
        await bump(c, config, 'logistics_shipments', env.id);
        ref = env.code; shipmentId = env.id;
        const units = await partidas(c, config, env.id);
        await eventosOrdenes(c, config, units, {actor: auth.user_id, type: 'logistica_incidencia', title: codes => `Incidencia logística en ${env.code} (${codes.join(', ')})`,
          detail: `${tipo}: ${body.description}`.slice(0, 2000)});
      }
      const code = (await c.query(`INSERT INTO logistics_incidents(laboratory_id,id,stage,shipment_id,dispatch_id,pickup_id,type_code,description,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING code`, [config.labId, id, body.stage, shipmentId, dispatchId, pickupId, body.type_code, body.description,
        auth.user_id, key])).rows[0].code;
      await notify(c, config, {kind: 'logistica.incidencia', severity: body.stage === 'entrega' ? 'critica' : 'advertencia', module: 'logistica',
        title: `${code} · ${tipo} (${ref})`, body: body.description.slice(0, 2000), entity: 'incidencia', entityId: id, audience: 'logistica.leer'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'incidencia', entityId: id, action: 'incidencia_registrada',
        data: {code, stage: body.stage, type: body.type_code, ref}});
      return {status: 201, result: {operation_id: key, incident_id: id, incident_code: code}};
    },
  });

  command('/api/v1/logistica/incidencias/:id/resolucion', {
    name: 'resolverIncidencia', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, resolution: shortText(2000)}),
    receipt: r({incident_id: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const peek = (await c.query('SELECT shipment_id,pickup_id FROM logistics_incidents WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!peek) fail(404, 'NO_ENCONTRADO');
      if (peek.shipment_id) await envioConRutaBloqueada(c, config, peek.shipment_id);
      const inc = (await c.query('SELECT *,revision::text AS revision_text FROM logistics_incidents WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (inc.revision_text !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la incidencia cambió (revisión vigente ${inc.revision_text})`);
      if (inc.status !== 'abierta') fail(409, 'INCIDENCIA_RESUELTA', 'la incidencia ya fue resuelta');
      await c.query(`UPDATE logistics_incidents SET status='resuelta',resolution=$3,resolved_at=clock_timestamp(),resolved_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
        [config.labId, inc.id, body.resolution, auth.user_id]);
      if (inc.dispatch_id) {
        // Reintento: sin otras incidencias abiertas y sin entregas, el acuse vuelve a «en ruta».
        await c.query(`UPDATE logistics_dispatches d SET status=CASE WHEN d.delivered_count=0 THEN 'en_ruta' ELSE d.status END,revision=d.revision+1
          WHERE d.laboratory_id=$1 AND d.id=$2 AND d.status='incidencia' AND d.delivered_count+d.returned_count<d.packages_count
            AND NOT EXISTS(SELECT 1 FROM logistics_incidents i WHERE i.laboratory_id=d.laboratory_id AND i.dispatch_id=d.id AND i.status='abierta')`, [config.labId, inc.dispatch_id]);
      }
      if (inc.shipment_id) await bump(c, config, 'logistics_shipments', inc.shipment_id);
      if (inc.pickup_id) await c.query('UPDATE logistics_pickups SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, inc.pickup_id]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'incidencia', entityId: inc.id, action: 'incidencia_resuelta', data: {code: inc.code}});
      return {status: 200, result: {operation_id: key, incident_id: inc.id, status: 'resuelta'}};
    },
  });

  void envioBloqueado;
}
