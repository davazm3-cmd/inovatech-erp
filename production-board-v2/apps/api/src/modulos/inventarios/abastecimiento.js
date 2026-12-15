import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {almacenPredeterminado} from '../../almacen.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, notify, marcarLeidoParaTodos, isoText, quantity, positiveQuantity, labScope} from '../../comun.js';
import {MODULO, LEER, COSTOS, verCostos, folio, fechaLaboratorio, bloquearClaves, almacenActivo, compara, calcula, insertarMovimiento, ajustesRequeridos,
  ajustesOpcionales, existeActivo, codigoCatalogo, ocultosPorConteo, exigirPiezaEntera} from '../../dominio/inventarios.js';
import {reordenSql, materialPorFaltarSql} from './abastecimiento-sql.js';
import {NO_CADUCA, skusSinCaducidad, caducidadNueva, vencidoEn} from '../../dominio/caducidad.js';
import {fechaDiaTexto} from '../../../../../shared/fechas-texto.js';

// D21: una diferencia al recibir (dañado aceptado, rechazado o faltante) lleva su cantidad y su motivo obligatorio.
const diferenciaRecepcion = z.strictObject({quantity: positiveQuantity, reason: shortText(500), note: optionalText(1000)});

// Abastecimiento: puntos de reorden, proveedores y compras (solicitud → cotizaciones → selección/aprobación → OC → envío →
// recepción contra OC). La recepción contra OC usa la cabecera y los movimientos heredados de la recepción general
// (stock_receptions + 'recepcion') con las mismas reglas de lote (016) y liga cada línea a la OC con su costo unitario.
const idParam = z.strictObject({id: uuid});
// Permisos separados (decisión del 2026-10-04, migración 043): comprar, aprobar y administrar la política de compras.
const COMPRAR = ['inventario.comprar'];
const APROBAR = ['inventario.aprobar_compras'];
const LEER_COMPRAS = ['inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras'];
// AUD-03 (David, 2026-10-06; H-74, SEG-11): Almacén no ve costos de compra y el precio de una OC lo captura quien tiene el
// permiso de costos. Comprar ya no basta para ver precios: costos unitarios, totales y el orden por precio de las
// cotizaciones se proyectan con inventario.costos y, por AUD-21, a quien aprueba compras (verPreciosCompra). Almacén
// prepara solicitudes y OC (sin precio) y recibe; quien tiene el permiso de costos registra las cotizaciones (cada una
// lleva su precio) y captura los precios que falten en el borrador; la cotización la elige quien ve precios. Una OC no
// se aprueba ni se envía con precios pendientes (la base repite lo segundo, 061). El servidor rechaza un precio enviado por
// quien no tiene el permiso. Cambiar el proveedor de un borrador deja pendientes todos sus precios (R16/R25) y una OC con
// precios pendientes avisa a quien tiene el permiso (R14).
const PRECIOS = [COSTOS];
// AUD-21 (David, 2026-10-06; R13, R26): excepción acotada de DEC-5 y de AUD-03. Quien aprueba compras (de fábrica,
// Administración) ve el precio y el total de lo que aprueba: en cada solicitud, el precio y el total de sus cotizaciones y
// cuál está seleccionada; en cada OC, el precio de cada línea y el total; en las listas y en el detalle de Compras. No abre
// nada más: la valuación, el costo de lotes, recepciones y kardex, el costo de referencia de los artículos, la carga
// inicial y la bitácora siguen solo con inventario.costos, y capturar precios o registrar cotizaciones también. AUD-34
// (2026-10-07): la excepción se queda en Compras; los totales de compras de Inteligencia › Inventario siguen con el permiso
// de costos (dominio/inteligencia-modulos.js). AUD-40: la bitácora muestra los precios de compra también a quien tiene el
// permiso de cuentas por pagar (configuracion.js).
const verPreciosCompra = auth => verCostos(auth) || labScope(auth, APROBAR[0]);
// AUD-21: la cotización la elige quien ve los precios (permiso de costos o de aprobar compras), no Almacén. AUD-33 (David,
// 2026-10-07): con «aprobador distinto», quien la eligió no aprueba la solicitud (tampoco quien la pidió), así el precio que se
// compromete lo ven dos personas. La solicitud guarda quién la eligió (selected_by, 067).
const SELECCIONAR = [COSTOS, ...APROBAR];
// AUD-33: por qué quien consulta no puede aprobar la solicitud (null si puede, o si la política no lo exige). Lo usa la lista
// para deshabilitar «Aprobar» con su explicación; la decisión lo vuelve a comprobar con la solicitud bloqueada.
const bloqueoAprobacion = (r, politica, userId) => {
  if (!politica?.aprobador_distinto || r.status !== 'en_aprobacion') return null;
  if (r.requested_by_id === userId) return 'solicitante';
  if (r.selected_by_id === userId) return 'eligio_cotizacion';
  return null;
};
const SIN_PERMISO_PRECIO = 'el precio de compra lo captura quien tiene el permiso de costos («Pagos y costos»)';
const exigirPermisoPrecio = (auth, lines) => {
  if (lines?.some(l => l.unit_cost !== undefined && l.unit_cost !== null) && !verCostos(auth)) throw new ApiError(403, 'NO_AUTORIZADO', `NO_AUTORIZADO: ${SIN_PERMISO_PRECIO}`);
};
// Líneas de una OC con precio pendiente (lo ven todos los que leen la OC; el precio, solo con el permiso de costos).
const PENDIENTES_SQL = `(SELECT count(*) FROM inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id
  AND l.unit_cost IS NULL)::int`;
async function preciosPendientes(c, config, id) {
  return (await c.query('SELECT line FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 AND unit_cost IS NULL ORDER BY line',
    [config.labId, id])).rows.map(r => r.line);
}
const faltanPrecios = (folioOc, lineas, para) => fail(409, 'PRECIOS_INCOMPLETOS',
  `${folioOc} tiene ${lineas.length} línea(s) sin precio (${lineas.join(', ')}): quien tiene el permiso de costos los captura antes de ${para}`);
// R14 (revisión de la etapa 3): una OC que queda con precios pendientes avisa a quien tiene el permiso de costos, que es quien
// los captura. Mientras falten, el aviso «por aprobar» no sale (quien aprueba recibiría PRECIOS_INCOMPLETOS): lo manda la
// captura que completa los precios. Tipo propio: una regla configurada para «inventario.compra» (la semilla de desarrollo
// tiene una) fija la audiencia de todo ese tipo, y este aviso no es para quien aprueba.
const AVISO_PRECIOS = 'inventario.compra_precios';
const avisarPreciosPendientes = (c, config, {id, folioOc, lineas, motivo = null}) => notify(c, config, {kind: AVISO_PRECIOS, severity: 'advertencia',
  module: MODULO, title: `${folioOc}: precios por capturar`,
  body: `${motivo ? `${motivo} ` : ''}Orden de compra en borrador con ${lineas} línea(s) sin precio: quien tiene el permiso de costos los captura en Inventarios › Compras › Órdenes de compra («Capturar precios») antes de aprobarla y enviarla.`,
  entity: 'orden_compra', entityId: id, audience: COSTOS});
// AUD-61 (David, 2026-10-07): dos tipos de aviso de compras, cada uno con su regla en Configuración › Avisos. «Compra por aprobar»
// (la solicitud o la OC que espera aprobación) va a quien aprueba compras y conserva el código de antes, así una regla de
// «inventario.compra» que el laboratorio ya ajustó sigue valiendo para él. «OC aprobada» va a quien compra, que la envía.
const AVISO_POR_APROBAR = 'inventario.compra';
const AVISO_OC_APROBADA = 'inventario.oc_aprobada';
// AUD-62 (David, 2026-10-07): igual que AUD-51 con la solicitud, con «aprobador distinto» el aviso «OC-… por aprobar» deja fuera a
// quien creó la orden de compra y a quien hizo su último cambio relevante (edited_by), que no pueden aprobarla (aprobarOrdenCompra
// lo vuelve a comprobar). Son dos personas como máximo, las que admite notify() (068). Con la política apagada llega, como antes, a
// todos los que aprueban compras.
// AUD-77 (David, 2026-10-08): cada «OC-… por aprobar» nuevo deja leídos, para todos sus destinatarios, los anteriores de la misma
// OC, con el mecanismo de AUD-48 (marcarLeidoParaTodos, antes de registrar el nuevo, que así nace sin leer). Nadie ve sin leer un
// aviso viejo de algo que ya no puede aprobar, como quien recibió el anterior y ahora hizo el último cambio. Como en AUD-48, los
// anteriores quedan leídos aunque la regla de «Compra por aprobar» no registre el nuevo; cada quien puede volver a dejarlos «no leído».
// AUD-85 (David, 2026-10-08): también quedan leídos para todos, sin aviso nuevo, cuando una edición deja la OC en «precios por
// capturar» y cuando la OC se aprueba o se cancela: nadie ve un aviso viejo de algo que ya no puede aprobar.
const leidosPorAprobarOc = (c, config, id) => marcarLeidoParaTodos(c, config, {kind: AVISO_POR_APROBAR, entity: 'orden_compra', entityId: id});
// AUD-92 (David, 2026-10-08): con «Aprobar solicitudes de compra» apagada, ni la edición ni completar precios mandan «OC-… por
// aprobar» (al crearla ya se revisaba). Los anteriores de esa OC igual quedan leídos (AUD-77/AUD-85): describen un contenido que
// cambió. Encendida, todo sigue como antes.
const avisarOcPorAprobarSiExige = async (c, config, datos) => {
  const politica = await politicaCompras(c, config);
  if (!politica.requiere_aprobacion) return leidosPorAprobarOc(c, config, datos.id);
  return avisarOcPorAprobar(c, config, politica, datos);
};
const avisarOcPorAprobar = async (c, config, politica, {id, title, body, creo, edito = null}) => {
  await leidosPorAprobarOc(c, config, id);
  return notify(c, config, {kind: AVISO_POR_APROBAR, severity: 'info', module: MODULO, title, body, entity: 'orden_compra', entityId: id,
    audience: 'inventario.aprobar_compras', exceptUserIds: politica.aprobador_distinto ? [creo, edito] : []});
};
const PLANIFICAR = ['inventario.configurar', 'inventario.comprar'];
const lotCode = z.string().min(1).max(60).regex(/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/);
const MAX_ON_HAND = '9999999999.9999';
const ETAPAS = ['solicitud', 'cotizacion', 'comparacion', 'aprobacion', 'oc', 'recepcion'];

// Etapa del flujo de compra (presentación del prototipo) derivada de los registros reales.
const ETAPA_SQL = `CASE WHEN r.status IN ('rechazada','cancelada') THEN r.status
  WHEN r.status='convertida' AND po.status IN ('parcial','recibida','cerrada') THEN 'recepcion'
  WHEN r.status='convertida' THEN 'oc' WHEN r.status IN ('en_aprobacion','aprobada') THEN 'aprobacion'
  WHEN (SELECT count(*) FROM inventory_purchase_quotes q WHERE q.laboratory_id=r.laboratory_id AND q.request_id=r.id)>=2 THEN 'comparacion'
  WHEN (SELECT count(*) FROM inventory_purchase_quotes q WHERE q.laboratory_id=r.laboratory_id AND q.request_id=r.id)=1 THEN 'cotizacion' ELSE 'solicitud' END`;

const solicitudReceipt = receiptFrom({operation_id: z.string(), request_id: z.string(), folio: z.string(), status: z.string(), revision: z.string()});
const ordenReceipt = receiptFrom({operation_id: z.string(), purchase_order_id: z.string(), folio: z.string(), status: z.string(), revision: z.string(),
  approval_status: z.string().optional()});

async function solicitud(c, config, id) {
  const r = (await c.query(`SELECT r.id,${folio('SOL', 'r.number')} AS folio,r.sku_id,r.unit,r.warehouse_id,r.quantity::text AS quantity,r.status,r.selected_quote_id,
    r.requested_by,r.selected_by,r.revision::text AS revision FROM inventory_purchase_requests r WHERE r.laboratory_id=$1 AND r.id=$2 FOR UPDATE`, [config.labId, id])).rows[0];
  if (!r) fail(404, 'NO_ENCONTRADO');
  return r;
}
async function orden(c, config, id) {
  const o = (await c.query(`SELECT o.id,${folio('OC', 'o.number')} AS folio,o.supplier_id,o.warehouse_id,o.status,o.revision::text AS revision,o.approval_status,
      o.approval_basis,o.approval_fingerprint,o.created_by,o.edited_by,inventory_purchase_order_fingerprint(o.laboratory_id,o.id) AS fingerprint
    FROM inventory_purchase_orders o WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE`, [config.labId, id])).rows[0];
  if (!o) fail(404, 'NO_ENCONTRADO');
  return o;
}
// Política vigente de compras: sin versión vigente se trata como si exigiera aprobación (igual que la base).
const politicaCompras = async (c, config) => {
  const a = await ajustesOpcionales(c, config, 'inventario.compras');
  return {requiere_aprobacion: a ? a.requiere_aprobacion : true, aprobador_distinto: a ? a.aprobador_distinto : false, configurada: Boolean(a)};
};
// Aprobación heredada de solicitudes: todas aprobadas explícitamente y, con aprobador distinto, por otra persona que quien
// crea la OC. Una aprobación «no requerida» (automática) no se hereda.
async function aprobacionHeredada(c, config, solicitudes, auth, politica) {
  if (!solicitudes.length) return null;
  const r = (await c.query(`SELECT bool_and(approval_kind='explicita') AS explicitas,bool_or(decided_by=$3) AS propia,max(decided_at) AS at
    FROM inventory_purchase_requests WHERE laboratory_id=$1 AND id=ANY($2::uuid[])`, [config.labId, solicitudes.map(x => x.id), auth.user_id])).rows[0];
  if (!r.explicitas || (politica.aprobador_distinto && r.propia)) return null;
  return r.at;
}
const revisa = (actual, esperada, que) => {if (actual !== esperada) fail(409, 'REVISION_CAMBIO', `${que} cambió (revisión vigente ${actual})`);};

// AUD-50 (David, 2026-10-07): una solicitud nueva (manual o sugerida por reorden) avisa en el panel a quien tiene el permiso de
// costos, que es quien registra sus cotizaciones (AUD-03): «SOL-… espera cotizaciones». Tipo propio, configurable en
// Configuración › Avisos como los demás (avisos-catalogo.js); sin precios ni cantidades.
async function crearSolicitud(c, config, {skuId, warehouseId, cantidad, origin, reason, auth, key}) {
  const s = (await c.query('SELECT id,code,display_name,unit,active FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, skuId])).rows[0];
  if (!s) fail(422, 'DATOS_INVALIDOS', 'artículo inexistente');
  if (!s.active) fail(409, 'ARTICULO_INACTIVO', `el artículo ${s.code} está inactivo`);
  await almacenActivo(c, config, warehouseId);
  const id = randomUUID();
  const r = (await c.query(`INSERT INTO inventory_purchase_requests(laboratory_id,id,sku_id,unit,warehouse_id,quantity,origin,reason,requested_by,operation_id)
    VALUES($1,$2,$3,$4,$5,$6::numeric,$7,$8,$9,$10) RETURNING ${folio('SOL', 'number')} AS folio`, [config.labId, id, s.id, s.unit, warehouseId, cantidad, origin, reason, auth.user_id, key])).rows[0];
  await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'solicitud_compra', entityId: id, action: 'solicitud_creada',
    data: {folio: r.folio, sku: s.code, quantity: cantidad, origin}});
  await notify(c, config, {kind: 'inventario.solicitud_por_cotizar', severity: 'info', module: MODULO, title: `${r.folio} espera cotizaciones`,
    body: `Solicitud de compra de ${s.code} · ${s.display_name}: quien tiene el permiso de costos registra las cotizaciones en Inventarios › Compras › Solicitudes y cotizaciones.`,
    entity: 'solicitud_compra', entityId: id, audience: COSTOS});
  return {id, folio: r.folio};
}

export function registrarAbastecimiento({read, command, config}) {
  // ── Reorden ─────────────────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/reorden', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({warehouse_id: uuid.optional(), estado: z.enum(['critico', 'reorden', 'ok', 'inactivo']).optional(),
      q: z.string().trim().max(100).optional(), incluir_inactivos: z.enum(['0', '1']).optional()}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const r = await reordenSql(c, config, fecha, {warehouseId: q.warehouse_id ?? null, incluirInactivos: q.incluir_inactivos === '1' || q.estado === 'inactivo'});
    const t = q.q?.toLowerCase();
    const ocultos = await ocultosPorConteo(c, config, auth);
    const items = r.items.filter(i => ocultos.visible(i.sku_id) && (!q.estado || i.status === q.estado) && (!t || `${i.sku_code} ${i.sku_name}`.toLowerCase().includes(t)));
    const sinPunto = (await c.query(`SELECT s.id,s.code,s.display_name AS name,s.unit FROM skus s WHERE s.laboratory_id=$1 AND s.active
      AND NOT EXISTS(SELECT 1 FROM inventory_reorder_points rp WHERE rp.laboratory_id=s.laboratory_id AND rp.sku_id=s.id) ORDER BY s.code`, [config.labId])).rows;
    return {lab_date: fecha, configurado: r.configurado, settings: r.ajustes, items, skus_sin_punto: sinPunto,
      counts: {critico: r.items.filter(i => i.status === 'critico').length, reorden: r.items.filter(i => i.status === 'reorden').length, ok: r.items.filter(i => i.status === 'ok').length},
      blind_count: ocultos.aviso};
  });

  // Material por faltar (paso 5, David 2026-10-21): necesidad (demanda de órdenes enviadas sin aprobar + faltantes) contra lo
  // disponible (libre + en pedido), por artículo y almacén. Solo devuelve las claves en que no alcanza.
  read('/api/v1/inventario/material-por-faltar', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({warehouse_id: uuid.optional(), q: z.string().trim().max(100).optional()}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const r = await materialPorFaltarSql(c, config, fecha, {warehouseId: q.warehouse_id ?? null});
    const t = q.q?.toLowerCase();
    const ocultos = await ocultosPorConteo(c, config, auth);
    const items = r.items.filter(i => i.short && ocultos.visible(i.sku_id) && (!t || `${i.sku_code} ${i.sku_name}`.toLowerCase().includes(t)));
    return {lab_date: fecha, items, lineas_sin_dato: r.lineas_sin_dato, blind_count: ocultos.aviso};
  });
  command('/api/v1/inventario/reorden', {
    name: 'guardarPuntoReorden', permissions: PLANIFICAR,
    schema: z.strictObject({sku_id: uuid, warehouse_id: uuid, min_qty: quantity, max_qty: positiveQuantity, active: z.boolean().optional().default(true), expected_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), sku_id: z.string(), warehouse_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      if (!(await compara(c, body.max_qty, '>=', body.min_qty))) fail(422, 'DATOS_INVALIDOS', 'el máximo debe ser mayor o igual al mínimo');
      if (!(await c.query('SELECT 1 FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, body.sku_id])).rowCount) fail(422, 'DATOS_INVALIDOS', 'artículo inexistente');
      await almacenActivo(c, config, body.warehouse_id);
      const cur = (await c.query('SELECT revision::text AS revision FROM inventory_reorder_points WHERE laboratory_id=$1 AND sku_id=$2 AND warehouse_id=$3 FOR UPDATE',
        [config.labId, body.sku_id, body.warehouse_id])).rows[0];
      revisa(cur?.revision ?? '0', body.expected_revision, 'el punto de reorden');
      const rev = cur
        ? (await c.query(`UPDATE inventory_reorder_points SET min_qty=$4::numeric,max_qty=$5::numeric,active=$6,revision=revision+1,updated_by=$7,updated_at=clock_timestamp()
            WHERE laboratory_id=$1 AND sku_id=$2 AND warehouse_id=$3 RETURNING revision::text AS r`, [config.labId, body.sku_id, body.warehouse_id, body.min_qty, body.max_qty, body.active, auth.user_id])).rows[0].r
        : (await c.query(`INSERT INTO inventory_reorder_points(laboratory_id,sku_id,warehouse_id,min_qty,max_qty,active,updated_by) VALUES($1,$2,$3,$4::numeric,$5::numeric,$6,$7)
            RETURNING revision::text AS r`, [config.labId, body.sku_id, body.warehouse_id, body.min_qty, body.max_qty, body.active, auth.user_id])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'articulo', entityId: body.sku_id, action: 'punto_reorden_guardado',
        data: {warehouse_id: body.warehouse_id, min: body.min_qty, max: body.max_qty, active: body.active}});
      return {status: 200, result: {operation_id: key, sku_id: body.sku_id, warehouse_id: body.warehouse_id, revision: rev}};
    },
  });

  // «Sugerir compra»: crea la solicitud con la cantidad sugerida (redondeada a la presentación de compra si existe).
  command('/api/v1/inventario/reorden/solicitudes', {
    name: 'crearSolicitudCompra', permissions: COMPRAR,
    schema: z.strictObject({sku_id: uuid, warehouse_id: uuid}),
    receipt: solicitudReceipt,
    execute: async ({client: c, auth, key, body}) => {
      const fecha = await fechaLaboratorio(c, config);
      const p = (await reordenSql(c, config, fecha, {skuId: body.sku_id, warehouseId: body.warehouse_id})).items[0];
      if (!p) fail(422, 'DATOS_INVALIDOS', 'el artículo no tiene punto de reorden activo en ese almacén');
      if (p.open_requests > 0) fail(409, 'SOLICITUD_EXISTENTE', 'ya hay una solicitud de compra en proceso para ese artículo y almacén');
      if (!(await compara(c, p.suggestion, '>', '0'))) fail(409, 'SIN_SUGERENCIA', 'la posición cubre el máximo: no hay cantidad sugerida');
      let cantidad = p.purchase_factor ? await calcula(c, '(ceil($1::numeric/$2::numeric)*$2::numeric)::numeric(14,4)', [p.suggestion, p.purchase_factor]) : p.suggestion;
      // D5: un artículo de pieza entera se compra por piezas completas; la sugerencia puede traer fracciones (faltantes de 0.125 de disco).
      const entera = (await c.query('SELECT whole_units FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2', [config.labId, body.sku_id])).rows[0]?.whole_units;
      if (entera) cantidad = await calcula(c, 'ceil($1::numeric)::numeric(14,4)', [cantidad]);
      await exigirPiezaEntera(c, config, {skuId: body.sku_id, quantity: cantidad});
      const s = await crearSolicitud(c, config, {skuId: body.sku_id, warehouseId: body.warehouse_id, cantidad, origin: 'reorden',
        reason: `Sugerida por reorden: libre ${p.l}, en pedido ${p.on_order}, faltantes ${p.shortages}, mínimo ${p.min}, máximo ${p.max}`, auth, key});
      return {status: 201, result: {operation_id: key, request_id: s.id, folio: s.folio, status: 'abierta', revision: '1'}};
    },
  });

  // ── Proveedores ─────────────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/proveedores', LEER, async (c, req) => {
    const q = parse(z.strictObject({q: z.string().trim().max(100).optional(), categoria: z.string().max(40).optional(),
      estado: z.enum(['activos', 'inactivos', 'todos']).optional().default('todos')}), req.query ?? {});
    const items = (await c.query(`SELECT p.id,p.code,p.name,p.category_code,ct.label AS category_label,p.contact_name,p.email,p.phone,p.lead_time_days,p.rating,p.notes,
        p.active,p.revision::text AS revision,${isoText('p.created_at')} AS created_at,
        (SELECT count(*) FROM inventory_sku_profiles sp WHERE sp.laboratory_id=p.laboratory_id AND sp.default_supplier_id=p.id)::int AS skus,
        (SELECT count(*) FROM inventory_purchase_orders o WHERE o.laboratory_id=p.laboratory_id AND o.supplier_id=p.id AND o.status IN ('borrador','enviada','parcial'))::int AS open_orders
      FROM inventory_suppliers p LEFT JOIN tech_catalog_items ct ON (ct.laboratory_id,ct.catalog_key,ct.code)=(p.laboratory_id,p.category_catalog,p.category_code)
      WHERE p.laboratory_id=$1 AND ($2='todos' OR ($2='activos')=p.active) AND ($3::text IS NULL OR p.category_code=$3)
        AND ($4::text IS NULL OR p.code ILIKE $4 OR p.name ILIKE $4 OR coalesce(p.contact_name,'') ILIKE $4 OR coalesce(p.email,'') ILIKE $4)
      ORDER BY p.active DESC,p.name`, [config.labId, q.estado, q.categoria ?? null, q.q ? `%${q.q}%` : null])).rows;
    return {items};
  });

  const proveedorDatos = {name: shortText(160), category_code: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).nullable().optional().default(null),
    contact_name: optionalText(160), email: z.string().trim().regex(/^[^@\s]{1,64}@[^@\s]{1,190}$/).nullable().optional().default(null), phone: optionalText(40),
    lead_time_days: z.number().int().min(0).max(365).nullable().optional().default(null), rating: z.enum(['A', 'B', 'C']).nullable().optional().default(null),
    notes: optionalText(1000)};
  const proveedorReceipt = receiptFrom({operation_id: z.string(), supplier_id: z.string(), supplier_code: z.string(), active: z.boolean(), revision: z.string()});
  command('/api/v1/inventario/proveedores', {
    name: 'guardarProveedor', permissions: ['inventario.comprar', 'inventario.configurar'],
    schema: z.strictObject({code: z.string().trim().min(1).max(30).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/), ...proveedorDatos, active: z.boolean().optional().default(true)}),
    receipt: proveedorReceipt,
    execute: async ({client: c, auth, key, body}) => {
      await codigoCatalogo(c, config, 'categorias_inventario', body.category_code, 'categoría');
      if ((await c.query('SELECT 1 FROM inventory_suppliers WHERE laboratory_id=$1 AND code=$2', [config.labId, body.code])).rowCount) fail(409, 'CODIGO_DUPLICADO', `ya existe el proveedor ${body.code}`);
      const id = randomUUID();
      await c.query(`INSERT INTO inventory_suppliers(laboratory_id,id,code,name,category_code,contact_name,email,phone,lead_time_days,rating,notes,active)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [config.labId, id, body.code, body.name, body.category_code, body.contact_name, body.email, body.phone,
        body.lead_time_days, body.rating, body.notes, body.active]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'proveedor', entityId: id, action: 'proveedor_creado', data: {code: body.code}});
      return {status: 201, result: {operation_id: key, supplier_id: id, supplier_code: body.code, active: body.active, revision: '1'}};
    },
  });
  command('/api/v1/inventario/proveedores/:id', {
    name: 'guardarProveedor', params: idParam, permissions: ['inventario.comprar', 'inventario.configurar'],
    schema: z.strictObject({expected_revision: revision, ...proveedorDatos, active: z.boolean()}),
    receipt: proveedorReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query('SELECT code,active,revision::text AS revision FROM inventory_suppliers WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      revisa(cur.revision, body.expected_revision, 'el proveedor');
      await codigoCatalogo(c, config, 'categorias_inventario', body.category_code, 'categoría');
      const rev = (await c.query(`UPDATE inventory_suppliers SET name=$3,category_code=$4,contact_name=$5,email=$6,phone=$7,lead_time_days=$8,rating=$9,notes=$10,active=$11,
        revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, params.id, body.name, body.category_code, body.contact_name,
        body.email, body.phone, body.lead_time_days, body.rating, body.notes, body.active])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'proveedor', entityId: params.id, action: 'proveedor_editado',
        data: {code: cur.code, active: body.active}});
      return {status: 200, result: {operation_id: key, supplier_id: params.id, supplier_code: cur.code, active: body.active, revision: rev}};
    },
  });

  // ── Compras: solicitudes y cotizaciones ─────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/compras/solicitudes', LEER_COMPRAS, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['abierta', 'en_aprobacion', 'aprobada', 'rechazada', 'cancelada', 'convertida']).optional(),
      etapa: z.enum([...ETAPAS, 'rechazada', 'cancelada']).optional(), q: z.string().trim().max(100).optional()}), req.query ?? {});
    const items = (await c.query(`SELECT * FROM (SELECT r.id,${folio('SOL', 'r.number')} AS folio,r.status,${ETAPA_SQL} AS stage,r.origin,r.reason,r.quantity::text AS quantity,r.unit,
        r.revision::text AS revision,${isoText('r.created_at')} AS created_at,u.display_name AS requested_by,r.requested_by AS requested_by_id,
        s.id AS sku_id,s.code AS sku_code,s.display_name AS sku_name,w.id AS warehouse_id,w.code AS warehouse_code,r.selected_quote_id,
        r.selected_by AS selected_by_id,eu.display_name AS selected_by,
        ${isoText('r.decided_at')} AS decided_at,du.display_name AS decided_by,r.decision_note,r.purchase_order_id,${folio('OC', 'po.number')} AS po_folio,po.status AS po_status,
        (SELECT coalesce(json_agg(json_build_object('id',q.id,'supplier_id',q.supplier_id,'supplier',sp.name,'unit_cost',CASE WHEN $5 THEN q.unit_cost::text END,
          'total',CASE WHEN $5 THEN round(q.unit_cost*r.quantity,2)::text END,'lead_time_days',q.lead_time_days,'valid_until',q.valid_until::text,'note',q.note,
          'selected',q.id=r.selected_quote_id) ORDER BY CASE WHEN $5 THEN q.unit_cost END,q.created_at),'[]'::json)
          FROM inventory_purchase_quotes q JOIN inventory_suppliers sp ON (sp.laboratory_id,sp.id)=(q.laboratory_id,q.supplier_id)
          WHERE q.laboratory_id=r.laboratory_id AND q.request_id=r.id) AS quotes
      FROM inventory_purchase_requests r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) JOIN warehouses w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.warehouse_id)
      JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.requested_by) LEFT JOIN users du ON (du.laboratory_id,du.id)=(r.laboratory_id,r.decided_by)
      LEFT JOIN users eu ON (eu.laboratory_id,eu.id)=(r.laboratory_id,r.selected_by)
      LEFT JOIN inventory_purchase_orders po ON (po.laboratory_id,po.id)=(r.laboratory_id,r.purchase_order_id)
      WHERE r.laboratory_id=$1 AND ($2::text IS NULL OR r.status=$2)
        AND ($4::text IS NULL OR ${folio('SOL', 'r.number')} ILIKE $4 OR s.code ILIKE $4 OR s.display_name ILIKE $4 OR coalesce(${folio('OC', 'po.number')},'') ILIKE $4 OR u.display_name ILIKE $4)) x
      WHERE ($3::text IS NULL OR x.stage=$3) ORDER BY x.created_at DESC LIMIT 300`, [config.labId, q.estado ?? null, q.etapa ?? null, q.q ? `%${q.q}%` : null,
      verPreciosCompra(auth)])).rows;
    const ajustes = await ajustesOpcionales(c, config, 'inventario.compras');
    // AUD-33: approval_blocked dice por qué quien consulta no aprobaría cada solicitud en aprobación (la pidió o eligió su
    // cotización, con «aprobador distinto»); la interfaz deshabilita «Aprobar» y lo explica.
    return {items: items.map(r => ({...r, approval_blocked: bloqueoAprobacion(r, ajustes, auth.user_id)})), stages: ETAPAS, settings: ajustes, configured: !!ajustes,
      prices_visible: verPreciosCompra(auth)};
  });

  // Opciones de los formularios de Compras (AUD-21): proveedores, almacenes y artículos con lo que piden la solicitud, la
  // cotización y la OC. Las lee quien entra a Compras (comprar, costos o aprobar compras): «Pagos y costos» registra
  // cotizaciones sin inventario.leer, que le abriría existencias, lotes y movimientos (/inventario/catalogos lo exige).
  // AUD-35 (David, 2026-10-07): con el permiso de costos, cada artículo trae su costo de referencia y la revisión de su perfil,
  // para capturarlo desde Compras (fijarCostoReferencia). A nadie más: la excepción de AUD-21 no abre la referencia.
  read('/api/v1/inventario/compras/catalogos', LEER_COMPRAS, async (c, req, auth) => {
    const costos = verCostos(auth);
    const proveedores = (await c.query('SELECT id,code,name,active FROM inventory_suppliers WHERE laboratory_id=$1 ORDER BY active DESC,name', [config.labId])).rows;
    const almacenes = (await c.query(`SELECT w.id,w.code,w.display_name AS name,w.active,wp.kind FROM warehouses w
      LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=$1 ORDER BY w.active DESC,w.code`,
    [config.labId])).rows;
    const articulos = (await c.query(`SELECT s.id,s.code,s.display_name AS name,s.unit,s.active,sp.purchase_unit,sp.purchase_factor::text AS purchase_factor
        ${costos ? ',sp.reference_cost::text AS reference_cost,coalesce(sp.revision,0)::text AS profile_revision' : ''}
      FROM skus s LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 ORDER BY s.active DESC,s.code`,
    [config.labId])).rows;
    return {proveedores, almacenes, articulos, default_warehouse_id: await almacenPredeterminado(c, config), costs_visible: costos};
  });

  command('/api/v1/inventario/compras/solicitudes', {
    name: 'crearSolicitudCompra', permissions: COMPRAR,
    schema: z.strictObject({sku_id: uuid, warehouse_id: uuid, quantity: positiveQuantity, reason: optionalText(500)}),
    receipt: solicitudReceipt,
    execute: async ({client: c, auth, key, body}) => {
      await exigirPiezaEntera(c, config, {skuId: body.sku_id, quantity: body.quantity}); // D5
      const s = await crearSolicitud(c, config, {skuId: body.sku_id, warehouseId: body.warehouse_id, cantidad: body.quantity, origin: 'manual', reason: body.reason, auth, key});
      return {status: 201, result: {operation_id: key, request_id: s.id, folio: s.folio, status: 'abierta', revision: '1'}};
    },
  });

  command('/api/v1/inventario/compras/solicitudes/:id/cotizaciones', {
    name: 'registrarCotizacion', params: idParam, permissions: PRECIOS,
    schema: z.strictObject({expected_revision: revision, supplier_id: uuid, unit_cost: quantity, lead_time_days: z.number().int().min(0).max(365).nullable().optional().default(null),
      valid_until: z.iso.date().nullable().optional().default(null), note: optionalText(500)}),
    receipt: receiptFrom({operation_id: z.string(), request_id: z.string(), quote_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const r = await solicitud(c, config, params.id);
      revisa(r.revision, body.expected_revision, 'la solicitud');
      if (r.status !== 'abierta') fail(409, 'TRANSICION_INVALIDA', `solo se cotiza una solicitud abierta (está ${r.status})`);
      await existeActivo(c, config, 'suppliers', body.supplier_id, 'proveedor');
      if ((await c.query('SELECT 1 FROM inventory_purchase_quotes WHERE laboratory_id=$1 AND request_id=$2 AND supplier_id=$3', [config.labId, r.id, body.supplier_id])).rowCount) {
        fail(409, 'COTIZACION_EXISTENTE', 'ese proveedor ya cotizó esta solicitud');
      }
      const id = randomUUID();
      await c.query(`INSERT INTO inventory_purchase_quotes(laboratory_id,id,request_id,supplier_id,unit_cost,lead_time_days,valid_until,note,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5::numeric,$6,$7::date,$8,$9,$10)`, [config.labId, id, r.id, body.supplier_id, body.unit_cost, body.lead_time_days, body.valid_until, body.note, auth.user_id, key]);
      const rev = (await c.query('UPDATE inventory_purchase_requests SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r', [config.labId, r.id])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'solicitud_compra', entityId: r.id, action: 'cotizacion_registrada',
        data: {folio: r.folio, supplier_id: body.supplier_id, unit_cost: body.unit_cost}});
      return {status: 201, result: {operation_id: key, request_id: r.id, quote_id: id, revision: rev}};
    },
  });

  // AUD-21: elige quien compara precios (permiso de costos o de aprobar compras); Almacén, solo con comprar, recibe 403.
  // AUD-33: queda quién la eligió (selected_by); con «aprobador distinto», esa persona no aprueba la solicitud.
  command('/api/v1/inventario/compras/solicitudes/:id/seleccion', {
    name: 'seleccionarCotizacion', params: idParam, permissions: SELECCIONAR,
    schema: z.strictObject({expected_revision: revision, quote_id: uuid}),
    receipt: solicitudReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const ajustes = await ajustesRequeridos(c, config, 'inventario.compras');
      const r = await solicitud(c, config, params.id);
      revisa(r.revision, body.expected_revision, 'la solicitud');
      if (r.status !== 'abierta') fail(409, 'TRANSICION_INVALIDA', `la solicitud está ${r.status}`);
      const q = (await c.query(`SELECT q.id,sp.active FROM inventory_purchase_quotes q JOIN inventory_suppliers sp ON (sp.laboratory_id,sp.id)=(q.laboratory_id,q.supplier_id)
        WHERE q.laboratory_id=$1 AND q.id=$2 AND q.request_id=$3`, [config.labId, body.quote_id, r.id])).rows[0];
      if (!q) fail(422, 'DATOS_INVALIDOS', 'la cotización no pertenece a la solicitud');
      if (!q.active) fail(409, 'REFERENCIA_INACTIVA', 'el proveedor de la cotización está inactivo');
      const status = ajustes.requiere_aprobacion ? 'en_aprobacion' : 'aprobada';
      const rev = (await c.query(`UPDATE inventory_purchase_requests SET status=$3,selected_quote_id=$4,selected_by=$5,decided_by=CASE WHEN $3='aprobada' THEN $5::uuid ELSE NULL END,
        decided_at=CASE WHEN $3='aprobada' THEN clock_timestamp() ELSE NULL END,decision_note=CASE WHEN $3='aprobada' THEN 'La configuración no exige aprobación.' ELSE NULL END,
        approval_kind=CASE WHEN $3='aprobada' THEN 'no_requerida' END,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`,
      [config.labId, r.id, status, q.id, auth.user_id])).rows[0].r;
      if (status === 'en_aprobacion') {
        // AUD-51 (David, 2026-10-07): con «aprobador distinto», el aviso deja fuera a quien pidió la solicitud y a quien eligió la
        // cotización (quien elige ahora), que no pueden aprobarla (AUD-33), como el de la cancelación de nómina (AUD-31; 068 admite a
        // dos personas fuera). Con la política apagada llega a todos los que aprueban compras, como antes.
        await notify(c, config, {kind: AVISO_POR_APROBAR, severity: 'info', module: MODULO, title: `Solicitud ${r.folio} por aprobar`,
          body: 'Cotización seleccionada; pendiente de aprobación.', entity: 'solicitud_compra', entityId: r.id, audience: 'inventario.aprobar_compras',
          exceptUserIds: ajustes.aprobador_distinto ? [r.requested_by, auth.user_id] : []});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'solicitud_compra', entityId: r.id, action: 'cotizacion_seleccionada',
        data: {folio: r.folio, quote_id: q.id, status}});
      return {status: 200, result: {operation_id: key, request_id: r.id, folio: r.folio, status, revision: rev}};
    },
  });

  command('/api/v1/inventario/compras/solicitudes/:id/decision', {
    name: 'decidirSolicitudCompra', params: idParam, permissions: APROBAR,
    schema: z.strictObject({expected_revision: revision, decision: z.enum(['aprobar', 'rechazar', 'devolver']), note: shortText(500)}),
    receipt: solicitudReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const ajustes = await ajustesRequeridos(c, config, 'inventario.compras');
      const r = await solicitud(c, config, params.id);
      revisa(r.revision, body.expected_revision, 'la solicitud');
      if (r.status !== 'en_aprobacion') fail(409, 'TRANSICION_INVALIDA', `la solicitud está ${r.status}`);
      // Con «aprobador distinto», no aprueba quien pidió la solicitud ni, desde AUD-33, quien eligió la cotización. Devolver y
      // rechazar no cambian.
      if (ajustes.aprobador_distinto && body.decision === 'aprobar') {
        if (r.requested_by === auth.user_id) fail(409, 'APROBADOR_DISTINTO', 'la configuración exige que apruebe una persona distinta de quien solicitó');
        if (r.selected_by === auth.user_id) {
          fail(409, 'APROBADOR_DISTINTO', 'la configuración exige que apruebe una persona distinta de quien eligió la cotización: así el precio que se compromete lo ven dos personas');
        }
      }
      const status = {aprobar: 'aprobada', rechazar: 'rechazada', devolver: 'abierta'}[body.decision];
      // Devolver la deja de nuevo en cotización: sin cotización elegida ni quien la eligió (AUD-33).
      const rev = (await c.query(`UPDATE inventory_purchase_requests SET status=$3,selected_quote_id=CASE WHEN $3='abierta' THEN NULL ELSE selected_quote_id END,
        selected_by=CASE WHEN $3='abierta' THEN NULL ELSE selected_by END,
        decided_by=$4,decided_at=clock_timestamp(),decision_note=$5,approval_kind=CASE WHEN $3='aprobada' THEN 'explicita' END,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, r.id, status, auth.user_id, body.note])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'solicitud_compra', entityId: r.id, action: `solicitud_${status}`,
        data: {folio: r.folio, note: body.note}});
      return {status: 200, result: {operation_id: key, request_id: r.id, folio: r.folio, status, revision: rev}};
    },
  });

  command('/api/v1/inventario/compras/solicitudes/:id/cancelacion', {
    name: 'cancelarSolicitudCompra', params: idParam, permissions: COMPRAR,
    schema: z.strictObject({expected_revision: revision, reason: shortText(500)}),
    receipt: solicitudReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const r = await solicitud(c, config, params.id);
      revisa(r.revision, body.expected_revision, 'la solicitud');
      if (!['abierta', 'en_aprobacion', 'aprobada'].includes(r.status)) fail(409, 'TRANSICION_INVALIDA', `la solicitud está ${r.status}`);
      const rev = (await c.query(`UPDATE inventory_purchase_requests SET status='cancelada',decided_by=$3,decided_at=clock_timestamp(),decision_note=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, r.id, auth.user_id, body.reason])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'solicitud_compra', entityId: r.id, action: 'solicitud_cancelada',
        data: {folio: r.folio, reason: body.reason}});
      return {status: 200, result: {operation_id: key, request_id: r.id, folio: r.folio, status: 'cancelada', revision: rev}};
    },
  });

  // ── Órdenes de compra ───────────────────────────────────────────────────────────────────────────────────────────
  const OC_SQL = `SELECT o.id,${folio('OC', 'o.number')} AS folio,o.status,o.expected_date::text AS expected_date,o.notes,o.revision::text AS revision,
      ${isoText('o.created_at')} AS created_at,cu.display_name AS created_by,${isoText('o.sent_at')} AS sent_at,su.display_name AS sent_by,
      ${isoText('o.cancelled_at')} AS cancelled_at,o.cancel_reason,${isoText('o.closed_at')} AS closed_at,o.close_reason,
      o.approval_status,o.approval_basis,au.display_name AS approved_by,${isoText('o.approved_at')} AS approved_at,o.approval_note,
      eu.display_name AS edited_by,${isoText('o.edited_at')} AS edited_at,o.send_policy,o.created_by AS created_by_id,o.edited_by AS edited_by_id,
      (o.approval_status='aprobada' AND o.approval_fingerprint IS DISTINCT FROM inventory_purchase_order_fingerprint(o.laboratory_id,o.id)) AS approval_stale,
      sp.id AS supplier_id,sp.code AS supplier_code,sp.name AS supplier,sp.email AS supplier_email,w.id AS warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,
      (SELECT CASE WHEN bool_or(l.unit_cost IS NULL) THEN NULL ELSE round(sum(l.quantity*l.unit_cost),2)::text END FROM inventory_purchase_order_lines l
        WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id) AS total,${PENDIENTES_SQL} AS missing_prices,
      (SELECT count(*) FROM inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id)::int AS lines,
      (SELECT count(*) FROM inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id AND l.received_qty>=l.quantity)::int AS lines_received
    FROM inventory_purchase_orders o JOIN inventory_suppliers sp ON (sp.laboratory_id,sp.id)=(o.laboratory_id,o.supplier_id)
    JOIN warehouses w ON (w.laboratory_id,w.id)=(o.laboratory_id,o.warehouse_id) JOIN users cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.created_by)
    LEFT JOIN users su ON (su.laboratory_id,su.id)=(o.laboratory_id,o.sent_by) LEFT JOIN users au ON (au.laboratory_id,au.id)=(o.laboratory_id,o.approved_by)
    LEFT JOIN users eu ON (eu.laboratory_id,eu.id)=(o.laboratory_id,o.edited_by)`;

  read('/api/v1/inventario/compras/ordenes', LEER_COMPRAS, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['borrador', 'enviada', 'parcial', 'recibida', 'cerrada', 'cancelada']).optional(), q: z.string().trim().max(100).optional(),
      supplier_id: uuid.optional()}), req.query ?? {});
    const items = (await c.query(`${OC_SQL} WHERE o.laboratory_id=$1 AND ($2::text IS NULL OR o.status=$2) AND ($3::uuid IS NULL OR o.supplier_id=$3)
      AND ($4::text IS NULL OR ${folio('OC', 'o.number')} ILIKE $4 OR sp.name ILIKE $4) ORDER BY o.created_at DESC LIMIT 300`,
    [config.labId, q.estado ?? null, q.supplier_id ?? null, q.q ? `%${q.q}%` : null])).rows;
    const precios = verPreciosCompra(auth);
    return {items: precios ? items : items.map(o => ({...o, total: null})), policy: await politicaCompras(c, config), prices_visible: precios};
  });

  read('/api/v1/inventario/compras/ordenes/:id', [...LEER_COMPRAS, 'inventario.recibir'], async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const o = (await c.query(`${OC_SQL} WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, id])).rows[0];
    if (!o) throw new ApiError(404, 'NO_ENCONTRADO');
    // AUD-03 y AUD-21: costos unitarios, importes y total con el permiso de costos o con el de aprobar compras (Almacén o
    // quien solo recibe ve cantidades). Todos ven qué líneas tienen el precio pendiente; capturarlo sigue con costos.
    const precios = verPreciosCompra(auth);
    if (!precios) o.total = null;
    o.lines_list = (await c.query(`SELECT l.line,l.sku_id,s.code AS sku_code,s.display_name AS sku_name,l.unit,l.quantity::text AS quantity,
        ${precios ? 'l.unit_cost::text' : 'NULL::text'} AS unit_cost,${precios ? 'round(l.quantity*l.unit_cost,2)::text' : 'NULL::text'} AS amount,
        l.unit_cost IS NOT NULL AS priced,
        l.received_qty::text AS received_qty,greatest(0,l.quantity-l.received_qty)::text AS pending
      FROM inventory_purchase_order_lines l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.purchase_order_id=$2 ORDER BY l.line`,
    [config.labId, id])).rows;
    // D18: si la categoría del artículo no caduca, el lote nuevo puede recibirse sin fecha.
    const sinCaducidad = await skusSinCaducidad(c, config, o.lines_list.map(l => l.sku_id));
    for (const l of o.lines_list) l.no_expiry = sinCaducidad.has(l.sku_id);
    // D21: quien recibe (también con solo `inventario.recibir`) elige a qué cuarentena va lo dañado si hay más de una.
    o.quarantine_warehouses = (await c.query(`SELECT w.id,w.code,w.display_name AS name FROM warehouses w
        JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id)
      WHERE w.laboratory_id=$1 AND w.active AND wp.kind='cuarentena' ORDER BY w.code`, [config.labId])).rows;
    o.receipts = (await c.query(`SELECT pr.id,pr.reception_id,${isoText('pr.created_at')} AS created_at,u.display_name AS received_by,sr.reference,
        (SELECT json_agg(json_build_object('po_line',rl.po_line,'sku_code',s.code,'lot_id',rl.lot_id,'lot_code',l.code,'quantity',rl.captured_quantity::text,
            'corrected',rl.corrected_quantity::text,'net',rl.quantity::text,'movement_id',rl.movement_id) ORDER BY rl.line)
          FROM inventory_purchase_receipt_lines_net rl JOIN skus s ON (s.laboratory_id,s.id)=(rl.laboratory_id,rl.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(rl.laboratory_id,rl.lot_id)
          WHERE rl.laboratory_id=pr.laboratory_id AND rl.receipt_id=pr.id) AS lines,
        (SELECT json_agg(json_build_object('id',d.id,'po_line',d.po_line,'kind',d.kind,'quantity',d.quantity::text,'reason',d.reason,'note',d.note,'movement_id',d.movement_id,
            'sku_code',sk.code,'by',du.display_name,'created_at',${isoText('d.created_at')},'quarantine_folio',${folio('CU', 'qi.number')}) ORDER BY d.created_at,d.po_line,d.kind)
          FROM inventory_receipt_differences d JOIN users du ON (du.laboratory_id,du.id)=(d.laboratory_id,d.created_by)
          JOIN inventory_purchase_order_lines pol ON (pol.laboratory_id,pol.purchase_order_id,pol.line)=(d.laboratory_id,d.purchase_order_id,d.po_line)
          JOIN skus sk ON (sk.laboratory_id,sk.id)=(pol.laboratory_id,pol.sku_id)
          LEFT JOIN inventory_quarantine_items qi ON (qi.laboratory_id,qi.movement_id)=(d.laboratory_id,d.movement_id)
          WHERE d.laboratory_id=pr.laboratory_id AND d.receipt_id=pr.id) AS differences
      FROM inventory_purchase_receipts pr JOIN users u ON (u.laboratory_id,u.id)=(pr.laboratory_id,pr.created_by) JOIN stock_receptions sr ON (sr.laboratory_id,sr.id)=(pr.laboratory_id,pr.reception_id)
      WHERE pr.laboratory_id=$1 AND pr.purchase_order_id=$2 ORDER BY pr.created_at`, [config.labId, id])).rows;
    o.requests = (await c.query(`SELECT r.id,${folio('SOL', 'r.number')} AS folio FROM inventory_purchase_requests r WHERE r.laboratory_id=$1 AND r.purchase_order_id=$2 ORDER BY r.number`,
      [config.labId, id])).rows;
    o.prices_visible = precios;
    o.can_capture_prices = verCostos(auth) && o.status === 'borrador';
    o.policy = await politicaCompras(c, config);
    return o;
  });

  command('/api/v1/inventario/compras/ordenes', {
    name: 'crearOrdenCompra', permissions: COMPRAR,
    schema: z.union([
      z.strictObject({request_ids: z.array(uuid).min(1).max(50), expected_date: z.iso.date().nullable().optional().default(null), notes: optionalText(1000)}),
      z.strictObject({supplier_id: uuid, warehouse_id: uuid, expected_date: z.iso.date().nullable().optional().default(null), notes: optionalText(1000),
        lines: z.array(z.strictObject({sku_id: uuid, quantity: positiveQuantity, unit_cost: quantity.nullable().optional()})).min(1).max(100)}),
    ]),
    receipt: ordenReceipt,
    authorize: async ({auth, body}) => exigirPermisoPrecio(auth, body.lines),
    execute: async ({client: c, auth, key, body}) => {
      let supplierId, warehouseId, lineas, solicitudes = [];
      if (body.request_ids) {
        if (new Set(body.request_ids).size !== body.request_ids.length) fail(422, 'DATOS_INVALIDOS', 'solicitud repetida');
        solicitudes = (await c.query(`SELECT r.id,${folio('SOL', 'r.number')} AS folio,r.status,r.sku_id,r.unit,r.warehouse_id,r.quantity::text AS quantity,q.supplier_id,q.unit_cost::text AS unit_cost
          FROM inventory_purchase_requests r LEFT JOIN inventory_purchase_quotes q ON (q.laboratory_id,q.request_id,q.id)=(r.laboratory_id,r.id,r.selected_quote_id)
          WHERE r.laboratory_id=$1 AND r.id=ANY($2::uuid[]) ORDER BY r.number FOR UPDATE OF r`, [config.labId, body.request_ids])).rows;
        if (solicitudes.length !== body.request_ids.length) fail(422, 'DATOS_INVALIDOS', 'solicitud inexistente');
        const noAprobada = solicitudes.find(r => r.status !== 'aprobada');
        if (noAprobada) fail(409, 'SOLICITUD_NO_APROBADA', `${noAprobada.folio} está ${noAprobada.status}`);
        if (new Set(solicitudes.map(r => r.supplier_id)).size !== 1) fail(422, 'PROVEEDORES_DISTINTOS', 'las solicitudes tienen proveedores seleccionados distintos: genere una OC por proveedor');
        if (new Set(solicitudes.map(r => r.warehouse_id)).size !== 1) fail(422, 'ALMACENES_DISTINTOS', 'las solicitudes van a almacenes distintos: genere una OC por almacén');
        supplierId = solicitudes[0].supplier_id; warehouseId = solicitudes[0].warehouse_id;
        // DEF-INV-12: un artículo desactivado después de aprobar la solicitud no entra en una OC.
        const inactivo = (await c.query('SELECT code FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND NOT active ORDER BY code LIMIT 1',
          [config.labId, solicitudes.map(r => r.sku_id)])).rows[0];
        if (inactivo) fail(409, 'ARTICULO_INACTIVO', `el artículo ${inactivo.code} está inactivo`);
        const porSku = new Map();
        for (const r of solicitudes) {
          const prev = porSku.get(r.sku_id);
          if (prev && prev.unit_cost !== r.unit_cost) fail(422, 'DATOS_INVALIDOS', 'el mismo artículo tiene costos distintos en las solicitudes: genere OC separadas');
          porSku.set(r.sku_id, {sku_id: r.sku_id, unit: r.unit, unit_cost: r.unit_cost, quantity: prev ? await calcula(c, '($1::numeric+$2::numeric)::numeric(14,4)', [prev.quantity, r.quantity]) : r.quantity});
        }
        lineas = [...porSku.values()];
      } else {
        supplierId = body.supplier_id; warehouseId = body.warehouse_id;
        if (new Set(body.lines.map(l => l.sku_id)).size !== body.lines.length) fail(422, 'DATOS_INVALIDOS', 'artículo repetido en la OC');
        const skus = new Map((await c.query('SELECT id,code,unit,active FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [config.labId, body.lines.map(l => l.sku_id)])).rows.map(s => [s.id, s]));
        for (const l of body.lines) {
          const s = skus.get(l.sku_id);
          if (!s) fail(422, 'DATOS_INVALIDOS', 'artículo inexistente');
          if (!s.active) fail(409, 'ARTICULO_INACTIVO', `el artículo ${s.code} está inactivo`);
        }
        lineas = body.lines.map(l => ({sku_id: l.sku_id, unit: skus.get(l.sku_id).unit, quantity: l.quantity, unit_cost: l.unit_cost ?? null}));
      }
      for (const l of lineas) await exigirPiezaEntera(c, config, {skuId: l.sku_id, quantity: l.quantity}); // D5: la OC se captura en unidad de existencia
      await existeActivo(c, config, 'suppliers', supplierId, 'proveedor');
      await almacenActivo(c, config, warehouseId);
      const id = randomUUID();
      const o = (await c.query(`INSERT INTO inventory_purchase_orders(laboratory_id,id,supplier_id,warehouse_id,expected_date,notes,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5::date,$6,$7,$8) RETURNING ${folio('OC', 'number')} AS folio,revision::text AS revision`,
      [config.labId, id, supplierId, warehouseId, body.expected_date, body.notes, auth.user_id, key])).rows[0];
      let n = 0;
      for (const l of lineas) {
        await c.query(`INSERT INTO inventory_purchase_order_lines(laboratory_id,purchase_order_id,line,sku_id,unit,quantity,unit_cost) VALUES($1,$2,$3,$4,$5,$6::numeric,$7::numeric)`,
          [config.labId, id, n += 1, l.sku_id, l.unit, l.quantity, l.unit_cost]);
      }
      for (const r of solicitudes) {
        await c.query("UPDATE inventory_purchase_requests SET status='convertida',purchase_order_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id, id]);
      }
      // Aprobación: heredada de solicitudes aprobadas explícitamente (mismo contenido), o pendiente.
      const politica = await politicaCompras(c, config);
      const heredada = await aprobacionHeredada(c, config, solicitudes, auth, politica);
      const pendientes = lineas.filter(l => l.unit_cost === null).length;
      let rev = o.revision, aprobacion = 'pendiente';
      if (heredada) {
        rev = (await c.query(`UPDATE inventory_purchase_orders SET approval_status='aprobada',approval_basis='solicitudes',approved_at=$3::timestamptz,
            approval_fingerprint=inventory_purchase_order_fingerprint(laboratory_id,id),revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`,
        [config.labId, id, heredada])).rows[0].r;
        aprobacion = 'aprobada';
      }
      // R14: con precios pendientes avisa a quien los captura; con todos, a quien aprueba (si la política lo exige). AUD-62: sin quien
      // la crea (aún nadie la editó).
      if (pendientes) await avisarPreciosPendientes(c, config, {id, folioOc: o.folio, lineas: pendientes});
      else if (!heredada && politica.requiere_aprobacion) {
        await avisarOcPorAprobar(c, config, politica, {id, title: `${o.folio} por aprobar`, body: 'Orden de compra en borrador: requiere aprobación antes de enviarse.',
          creo: auth.user_id});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: id, action: 'orden_compra_creada',
        data: {folio: o.folio, supplier_id: supplierId, lines: String(lineas.length), requests: solicitudes.map(r => r.folio), approval: aprobacion,
          missing_prices: String(pendientes)}});
      return {status: 201, result: {operation_id: key, purchase_order_id: id, folio: o.folio, status: 'borrador', revision: rev, approval_status: aprobacion}};
    },
  });

  // Editar el borrador (Compras). Cambiar proveedor, almacén o líneas invalida la aprobación: vuelve a «pendiente» y queda
  // registrado quién hizo el cambio (con aprobador distinto, esa persona ya no puede aprobarla). Fecha y notas no la invalidan.
  // Un cambio de cantidad conserva el precio unitario capturado (la aprobación vence por la huella). Cambiar el proveedor deja
  // pendientes los precios de todas las líneas (R16/R25): se capturaron para el proveedor anterior, y AUD-03 los deja a quien
  // tiene el permiso de costos; solo vale un precio enviado en este mismo cambio (que exige ese permiso).
  command('/api/v1/inventario/compras/ordenes/:id', {
    name: 'editarOrdenCompra', params: idParam, permissions: COMPRAR,
    schema: z.strictObject({expected_revision: revision, supplier_id: uuid.optional(), warehouse_id: uuid.optional(),
      expected_date: z.iso.date().nullable().optional(), notes: optionalText(1000).nullable().optional(),
      lines: z.array(z.strictObject({sku_id: uuid, quantity: positiveQuantity, unit_cost: quantity.nullable().optional()})).min(1).max(100).optional()}),
    receipt: ordenReceipt,
    authorize: async ({auth, body}) => exigirPermisoPrecio(auth, body.lines),
    execute: async ({client: c, auth, key, params, body}) => {
      const o = await orden(c, config, params.id);
      revisa(o.revision, body.expected_revision, 'la orden de compra');
      if (o.status !== 'borrador') fail(409, 'TRANSICION_INVALIDA', `solo se edita una OC en borrador (está ${o.status})`);
      if (body.supplier_id) await existeActivo(c, config, 'suppliers', body.supplier_id, 'proveedor');
      if (body.warehouse_id) await almacenActivo(c, config, body.warehouse_id);
      // La interfaz manda siempre el proveedor: cambia solo si es otro.
      const cambiaProveedor = body.supplier_id !== undefined && body.supplier_id !== o.supplier_id;
      if (body.lines) {
        if (new Set(body.lines.map(l => l.sku_id)).size !== body.lines.length) fail(422, 'DATOS_INVALIDOS', 'artículo repetido en la OC');
        const skus = new Map((await c.query('SELECT id,code,unit,active FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [config.labId, body.lines.map(l => l.sku_id)])).rows
          .map(x => [x.id, x]));
        for (const l of body.lines) {
          const x = skus.get(l.sku_id);
          if (!x) fail(422, 'DATOS_INVALIDOS', 'artículo inexistente');
          if (!x.active) fail(409, 'ARTICULO_INACTIVO', `el artículo ${x.code} está inactivo`);
          await exigirPiezaEntera(c, config, {skuId: l.sku_id, quantity: l.quantity}); // D5
        }
        // Una línea sin precio conserva el que ya tenía su artículo (quien no ve precios edita cantidades sin borrarlos), salvo
        // si cambia el proveedor: entonces queda pendiente (R16/R25).
        const previos = cambiaProveedor ? new Map()
          : new Map((await c.query('SELECT sku_id,unit_cost::text AS unit_cost FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2',
            [config.labId, o.id])).rows.map(x => [x.sku_id, x.unit_cost]));
        await c.query('DELETE FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2', [config.labId, o.id]);
        let n = 0;
        for (const l of body.lines) {
          await c.query(`INSERT INTO inventory_purchase_order_lines(laboratory_id,purchase_order_id,line,sku_id,unit,quantity,unit_cost) VALUES($1,$2,$3,$4,$5,$6::numeric,$7::numeric)`,
            [config.labId, o.id, n += 1, l.sku_id, skus.get(l.sku_id).unit, l.quantity, l.unit_cost ?? previos.get(l.sku_id) ?? null]);
        }
      } else if (cambiaProveedor) {
        // Sin líneas en el cuerpo, las líneas siguen, pero ninguna conserva el precio del proveedor anterior (R16/R25).
        await c.query('UPDATE inventory_purchase_order_lines SET unit_cost=NULL WHERE laboratory_id=$1 AND purchase_order_id=$2 AND unit_cost IS NOT NULL',
          [config.labId, o.id]);
      }
      // Misma huella que inventory_purchase_order_fingerprint (061: un precio pendiente cuenta como «pendiente»).
      const huella = (await c.query(`SELECT md5($3::text||'|'||$4::text||'|'||coalesce((SELECT string_agg(l.sku_id::text||':'||l.quantity::text||':'||coalesce(l.unit_cost::text,'pendiente'),';' ORDER BY l.sku_id::text)
        FROM inventory_purchase_order_lines l WHERE l.laboratory_id=$1 AND l.purchase_order_id=$2),'')) AS h`,
      [config.labId, o.id, body.supplier_id ?? o.supplier_id, body.warehouse_id ?? o.warehouse_id])).rows[0].h;
      const relevante = huella !== o.fingerprint;
      const r = (await c.query(`UPDATE inventory_purchase_orders SET supplier_id=$3,warehouse_id=$4,
          expected_date=CASE WHEN $5 THEN $6::date ELSE expected_date END,notes=CASE WHEN $7 THEN $8 ELSE notes END,
          approval_status=CASE WHEN $9 THEN 'pendiente' ELSE approval_status END,approval_basis=CASE WHEN $9 THEN NULL ELSE approval_basis END,
          approved_by=CASE WHEN $9 THEN NULL ELSE approved_by END,approved_at=CASE WHEN $9 THEN NULL ELSE approved_at END,
          approval_note=CASE WHEN $9 THEN NULL ELSE approval_note END,approval_fingerprint=CASE WHEN $9 THEN NULL ELSE approval_fingerprint END,
          edited_by=CASE WHEN $9 THEN $10::uuid ELSE edited_by END,edited_at=CASE WHEN $9 THEN clock_timestamp() ELSE edited_at END,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r,approval_status,edited_by`,
      [config.labId, o.id, body.supplier_id ?? o.supplier_id, body.warehouse_id ?? o.warehouse_id, body.expected_date !== undefined, body.expected_date ?? null,
        body.notes !== undefined, body.notes ?? null, relevante, auth.user_id])).rows[0];
      const invalidada = relevante && o.approval_status === 'aprobada';
      const pendientes = await preciosPendientes(c, config, o.id);
      // R14: si quedan precios pendientes avisa a quien los captura; si no, a quien aprueba. AUD-62: sin quien la creó ni quien
      // hizo este cambio (edited_by).
      // AUD-85: si quedan precios por capturar, los «por aprobar» anteriores quedan leídos para todos (ya no puede aprobarse).
      // AUD-92: el «por aprobar» solo sale si la política exige aprobar.
      if (relevante && pendientes.length) {
        await leidosPorAprobarOc(c, config, o.id);
        await avisarPreciosPendientes(c, config, {id: o.id, folioOc: o.folio, lineas: pendientes.length,
          motivo: cambiaProveedor ? 'Cambió el proveedor: los precios capturados para el anterior dejaron de valer.' : null});
      } else if (relevante) {
        await avisarOcPorAprobarSiExige(c, config, {id: o.id, title: `${o.folio} por aprobar${invalidada ? ' de nuevo' : ''}`,
          body: invalidada ? 'Cambió proveedor, almacén o líneas: la aprobación anterior dejó de valer.' : 'Orden de compra en borrador modificada.',
          creo: o.created_by, edito: r.edited_by});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: o.id, action: 'orden_compra_editada',
        data: {folio: o.folio, relevant: relevante, approval_invalidated: invalidada, lines: body.lines ? String(body.lines.length) : null,
          supplier_changed: cambiaProveedor, missing_prices: String(pendientes.length)}});
      return {status: 200, result: {operation_id: key, purchase_order_id: o.id, folio: o.folio, status: 'borrador', revision: r.r, approval_status: r.approval_status}};
    },
  });

  // Capturar precios del borrador (AUD-03): quien tiene el permiso de costos fija el costo unitario de las líneas indicadas
  // (las demás no cambian). Es una edición del borrador (comando editarOrdenCompra, que la consistencia de Inventarios ya
  // vigila; en la bitácora, «orden_compra_precios_capturados»): si cambia la huella, la aprobación vigente deja de valer y
  // queda quién lo hizo (con aprobador distinto, esa persona ya no puede aprobarla).
  command('/api/v1/inventario/compras/ordenes/:id/precios', {
    name: 'editarOrdenCompra', params: idParam, permissions: PRECIOS,
    schema: z.strictObject({expected_revision: revision,
      lines: z.array(z.strictObject({line: z.number().int().min(1).max(1000), unit_cost: quantity})).min(1).max(100)})
      .refine(v => new Set(v.lines.map(l => l.line)).size === v.lines.length, 'línea repetida'),
    receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const o = await orden(c, config, params.id);
      revisa(o.revision, body.expected_revision, 'la orden de compra');
      if (o.status !== 'borrador') fail(409, 'TRANSICION_INVALIDA', `los precios se capturan en el borrador (la OC está ${o.status})`);
      const lineas = new Set((await c.query('SELECT line FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 FOR UPDATE',
        [config.labId, o.id])).rows.map(r => r.line));
      const ajena = body.lines.find(l => !lineas.has(l.line));
      if (ajena) fail(422, 'DATOS_INVALIDOS', `la OC no tiene la línea ${ajena.line}`);
      for (const l of body.lines) {
        await c.query('UPDATE inventory_purchase_order_lines SET unit_cost=$4::numeric WHERE laboratory_id=$1 AND purchase_order_id=$2 AND line=$3',
          [config.labId, o.id, l.line, l.unit_cost]);
      }
      const relevante = (await c.query('SELECT inventory_purchase_order_fingerprint($1,$2) AS h', [config.labId, o.id])).rows[0].h !== o.fingerprint;
      const r = (await c.query(`UPDATE inventory_purchase_orders SET
          approval_status=CASE WHEN $3 THEN 'pendiente' ELSE approval_status END,approval_basis=CASE WHEN $3 THEN NULL ELSE approval_basis END,
          approved_by=CASE WHEN $3 THEN NULL ELSE approved_by END,approved_at=CASE WHEN $3 THEN NULL ELSE approved_at END,
          approval_note=CASE WHEN $3 THEN NULL ELSE approval_note END,approval_fingerprint=CASE WHEN $3 THEN NULL ELSE approval_fingerprint END,
          edited_by=CASE WHEN $3 THEN $4::uuid ELSE edited_by END,edited_at=CASE WHEN $3 THEN clock_timestamp() ELSE edited_at END,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r,approval_status,edited_by`, [config.labId, o.id, relevante, auth.user_id])).rows[0];
      const invalidada = relevante && o.approval_status === 'aprobada';
      const pendientes = await preciosPendientes(c, config, o.id);
      // AUD-62: sin quien la creó ni quien capturó los precios (edited_by). AUD-92: solo si la política exige aprobar.
      if (relevante && !pendientes.length) {
        await avisarOcPorAprobarSiExige(c, config, {id: o.id, title: `${o.folio} con precios: por aprobar${invalidada ? ' de nuevo' : ''}`,
          body: invalidada ? 'Cambiaron los precios: la aprobación anterior dejó de valer.' : 'Orden de compra en borrador con todos sus precios.',
          creo: o.created_by, edito: r.edited_by});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: o.id, action: 'orden_compra_precios_capturados',
        data: {folio: o.folio, lines: body.lines.map(l => ({line: String(l.line), unit_cost: l.unit_cost})), approval_invalidated: invalidada,
          missing_prices: String(pendientes.length)}});
      return {status: 200, result: {operation_id: key, purchase_order_id: o.id, folio: o.folio, status: 'borrador', revision: r.r, approval_status: r.approval_status}};
    },
  });

  // Aprobar una OC en borrador (permiso de aprobar). Con aprobador distinto, no aprueba quien la creó ni quien hizo su último
  // cambio relevante. La aprobación ampara el contenido actual (huella); cualquier cambio relevante posterior la anula.
  command('/api/v1/inventario/compras/ordenes/:id/aprobacion', {
    name: 'aprobarOrdenCompra', params: idParam, permissions: APROBAR,
    schema: z.strictObject({expected_revision: revision, note: shortText(500)}),
    receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const o = await orden(c, config, params.id);
      revisa(o.revision, body.expected_revision, 'la orden de compra');
      if (o.status !== 'borrador') fail(409, 'TRANSICION_INVALIDA', `solo se aprueba una OC en borrador (está ${o.status})`);
      if (o.approval_status === 'aprobada' && o.approval_fingerprint === o.fingerprint) fail(409, 'YA_APROBADA', `${o.folio} ya tiene una aprobación vigente`);
      // La aprobación ampara proveedor, almacén y líneas con su costo: con precios pendientes no hay qué aprobar (capturarlos
      // después la vencería).
      const pendientes = await preciosPendientes(c, config, o.id);
      if (pendientes.length) faltanPrecios(o.folio, pendientes, 'aprobarla');
      const politica = await politicaCompras(c, config);
      if (politica.aprobador_distinto && (o.created_by === auth.user_id || o.edited_by === auth.user_id)) {
        fail(409, 'APROBADOR_DISTINTO', 'la configuración exige que apruebe una persona distinta de quien creó o modificó la orden');
      }
      const rev = (await c.query(`UPDATE inventory_purchase_orders SET approval_status='aprobada',approval_basis='orden',approved_by=$3,approved_at=clock_timestamp(),
          approval_note=$4,approval_fingerprint=inventory_purchase_order_fingerprint(laboratory_id,id),revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, o.id, auth.user_id, body.note])).rows[0].r;
      // R17 (revisión de la etapa 3): la bitácora no guarda la huella. Es un md5 sin secreto de proveedor, almacén, artículos,
      // cantidades y costos: con lo demás a la vista, el costo se recuperaba por fuerza bruta. Lo aprobado lo ampara la huella
      // guardada en la OC (approval_fingerprint), que ninguna lectura proyecta.
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: o.id, action: 'orden_compra_aprobada',
        data: {folio: o.folio, note: body.note}});
      // AUD-85: aprobada, sus «OC-… por aprobar» quedan leídos para todos sus destinatarios.
      await leidosPorAprobarOc(c, config, o.id);
      // AUD-61: «OC aprobada», con su propia regla, a quien compra.
      await notify(c, config, {kind: AVISO_OC_APROBADA, severity: 'info', module: MODULO, title: `${o.folio} aprobada`, body: 'Ya puede enviarse al proveedor.',
        entity: 'orden_compra', entityId: o.id, audience: 'inventario.comprar'});
      return {status: 200, result: {operation_id: key, purchase_order_id: o.id, folio: o.folio, status: 'borrador', revision: rev, approval_status: 'aprobada'}};
    },
  });

  command('/api/v1/inventario/compras/ordenes/:id/envio', {
    name: 'enviarOrdenCompra', params: idParam, permissions: COMPRAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const o = await orden(c, config, params.id);
      revisa(o.revision, body.expected_revision, 'la orden de compra');
      if (o.status !== 'borrador') fail(409, 'TRANSICION_INVALIDA', `la OC está ${o.status}`);
      await existeActivo(c, config, 'suppliers', o.supplier_id, 'proveedor');
      const pendientes = await preciosPendientes(c, config, o.id);
      if (pendientes.length) faltanPrecios(o.folio, pendientes, 'enviarla');
      const pol = (await c.query('SELECT inventory_purchase_policy($1) AS p', [config.labId])).rows[0].p;
      const vigente = o.approval_status === 'aprobada' && o.approval_fingerprint === o.fingerprint;
      if (o.approval_status === 'aprobada' && !vigente) fail(409, 'APROBACION_VENCIDA', `${o.folio} cambió después de aprobarse: requiere aprobarse de nuevo`);
      if (pol.requiere_aprobacion !== false && !vigente) fail(409, 'APROBACION_REQUERIDA', `la política de compras exige aprobar ${o.folio} antes de enviarla`);
      const rev = (await c.query(`UPDATE inventory_purchase_orders SET status='enviada',sent_by=$3,sent_at=clock_timestamp(),
          approval_status=CASE WHEN approval_status='aprobada' THEN 'aprobada' ELSE 'no_requerida' END,send_policy=$4::jsonb,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r,approval_status`,
      [config.labId, o.id, auth.user_id, JSON.stringify({requiere_aprobacion: pol.requiere_aprobacion !== false, aprobador_distinto: pol.aprobador_distinto === true,
        revision: pol.revision ?? null})])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: o.id, action: 'orden_compra_enviada',
        data: {folio: o.folio, canal: 'registro interno (este entorno no envía correo)', approval: rev.approval_status, policy_revision: pol.revision ?? null}});
      // AUD-95 (David, 2026-10-08): enviada con la política apagada, sus «OC-… por aprobar» (p. ej., de cuando estaba encendida)
      // quedan leídos para todos, como al aprobarla o cancelarla (AUD-85). Encendida no cambia nada: no se envía sin aprobación
      // vigente, y la aprobación ya los dejó leídos.
      if (pol.requiere_aprobacion === false) await leidosPorAprobarOc(c, config, o.id);
      return {status: 200, result: {operation_id: key, purchase_order_id: o.id, folio: o.folio, status: 'enviada', revision: rev.r, approval_status: rev.approval_status}};
    },
  });

  command('/api/v1/inventario/compras/ordenes/:id/cancelacion', {
    name: 'cancelarOrdenCompra', params: idParam, permissions: COMPRAR,
    schema: z.strictObject({expected_revision: revision, reason: shortText(500)}),
    receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const o = await orden(c, config, params.id);
      revisa(o.revision, body.expected_revision, 'la orden de compra');
      if (!['borrador', 'enviada'].includes(o.status)) fail(409, 'TRANSICION_INVALIDA', `la OC está ${o.status}: con recepciones se cierra, no se cancela`);
      // D21: una OC enviada con una recepción registrada (aunque solo trajera diferencias y nada entrara) también se cierra, no se cancela.
      if (o.status === 'enviada' && (await c.query('SELECT 1 FROM inventory_purchase_receipts WHERE laboratory_id=$1 AND purchase_order_id=$2 LIMIT 1', [config.labId, o.id])).rows[0]) {
        fail(409, 'TRANSICION_INVALIDA', `la ${o.folio} ya tiene recepciones registradas: con recepciones se cierra con motivo, no se cancela`);
      }
      // AUD-14 (b) (David, 2026-10-06; H-102): una OC con factura de proveedor vigente no se cancela; primero Finanzas anula la
      // factura. La OC ya está bloqueada (FOR UPDATE): una factura en curso (que la lee FOR SHARE) se confirma antes y aquí se ve.
      // La base repite la regla (inventory_purchase_order_invoiced, 074).
      const factura = (await c.query(`SELECT folio FROM supplier_invoices WHERE laboratory_id=$1 AND purchase_order_id=$2 AND cancelled_at IS NULL
        ORDER BY invoice_number LIMIT 1`, [config.labId, o.id])).rows[0];
      if (factura) fail(409, 'OC_CON_FACTURA', `la ${o.folio} tiene la factura de proveedor ${factura.folio} vigente: Finanzas la anula primero y después se cancela la OC`);
      const rev = (await c.query(`UPDATE inventory_purchase_orders SET status='cancelada',cancelled_by=$3,cancelled_at=clock_timestamp(),cancel_reason=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, o.id, auth.user_id, body.reason])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: o.id, action: 'orden_compra_cancelada', data: {folio: o.folio, reason: body.reason}});
      // AUD-85: cancelada, sus «OC-… por aprobar» quedan leídos para todos sus destinatarios.
      await leidosPorAprobarOc(c, config, o.id);
      return {status: 200, result: {operation_id: key, purchase_order_id: o.id, folio: o.folio, status: 'cancelada', revision: rev}};
    },
  });

  command('/api/v1/inventario/compras/ordenes/:id/cierre', {
    name: 'cerrarOrdenCompra', params: idParam, permissions: COMPRAR,
    schema: z.strictObject({expected_revision: revision, reason: shortText(500)}),
    receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const o = await orden(c, config, params.id);
      revisa(o.revision, body.expected_revision, 'la orden de compra');
      // D21 (David, 2026-12-10): una OC «enviada» que recibió solo diferencias (nada entró) también se cierra con motivo, con al
      // menos una recepción registrada; sin recepción se cancela. La base repite la regla (267).
      if (o.status === 'enviada') {
        const hay = (await c.query('SELECT 1 FROM inventory_purchase_receipts WHERE laboratory_id=$1 AND purchase_order_id=$2 LIMIT 1', [config.labId, o.id])).rows[0];
        if (!hay) fail(409, 'TRANSICION_INVALIDA', 'la OC enviada no tiene recepciones: sin recibir nada se cancela, no se cierra');
      } else if (o.status !== 'parcial') fail(409, 'TRANSICION_INVALIDA', `solo se cierra con faltante una OC parcial, o enviada con alguna recepción registrada (está ${o.status})`);
      const rev = (await c.query(`UPDATE inventory_purchase_orders SET status='cerrada',closed_by=$3,closed_at=clock_timestamp(),close_reason=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, o.id, auth.user_id, body.reason])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: o.id, action: 'orden_compra_cerrada', data: {folio: o.folio, reason: body.reason}});
      return {status: 200, result: {operation_id: key, purchase_order_id: o.id, folio: o.folio, status: 'cerrada', revision: rev}};
    },
  });

  // Recepción contra OC (parcial o total). D21 (David, 2026-10-30, opción B): cada línea admite además diferencias con efectos:
  // `damaged_accepted` (llegó dañado y se acepta: entra con su lote al almacén de CUARENTENA, que abre su evaluación de Calidad, y
  // cuenta como recibido), `rejected` (llegó y se rechaza: no entra) y `missing` (la remisión lo dice y no llegó: no entra); las dos
  // últimas siguen pendientes en la OC hasta que se reciban o se cierre con motivo. Cada diferencia lleva su motivo. Una línea
  // puede traer solo diferencias: la recepción registra la entrega aunque nada entre. Reglas de lote heredadas (016): vencimiento conocido y vigente; un código nuevo
  // reutiliza la identidad (SKU, código) y rechaza un vencimiento distinto. La sobre-recepción solo se admite dentro de la
  // tolerancia configurada (inventario.compras); sin configuración, no se acepta recibir más de lo pedido.
  command('/api/v1/inventario/compras/ordenes/:id/recepcion', {
    name: 'recibirOrdenCompra', params: idParam, permissions: ['inventario.recibir'],
    schema: z.strictObject({expected_revision: revision, reference: z.string().trim().min(1).max(200).optional(),
      // D21: almacén de cuarentena de lo dañado aceptado; obligatorio solo si hay varios activos (mismo criterio que la devolución).
      quarantine_warehouse_id: uuid.optional(),
      lines: z.array(z.strictObject({
        line: z.number().int().min(1).max(1000),
        lot_id: uuid.optional(),
        // D18: sin fecha solo si la categoría del artículo está configurada como «no caduca».
        new_lot: z.strictObject({code: lotCode, expires_at: z.iso.date().nullable()}).optional(),
        // Lo que llegó en buen estado (entra al almacén de la OC). Opcional: una línea puede traer solo diferencias (D21).
        quantity: positiveQuantity.optional(),
        damaged_accepted: diferenciaRecepcion.optional(), rejected: diferenciaRecepcion.optional(), missing: diferenciaRecepcion.optional(),
      }).superRefine((l, ctx) => {
        const entra = l.quantity !== undefined || l.damaged_accepted !== undefined;
        if (!entra && !l.rejected && !l.missing) ctx.addIssue({code: 'custom', message: 'la línea no trae cantidades'});
        else if (entra && Number(Boolean(l.lot_id)) + Number(Boolean(l.new_lot)) !== 1) ctx.addIssue({code: 'custom', message: 'indica el lote (existente o nuevo) de lo que entra'});
        else if (!entra && (l.lot_id || l.new_lot)) ctx.addIssue({code: 'custom', message: 'sin cantidad que entre, la línea no lleva lote'});
      })).min(1).max(100)}),
    receipt: receiptFrom({operation_id: z.string(), purchase_order_id: z.string(), folio: z.string(), status: z.string(), revision: z.string(), reception_id: z.string(),
      lines: z.array(z.object({line: z.number(), movement_id: z.string(), lot_id: z.string(), lot_code: z.string(), lot_created: z.boolean(), quantity: z.string(),
        quarantine: z.boolean().optional()})),
      differences: z.array(z.object({id: z.string(), line: z.number(), kind: z.string(), quantity: z.string(), movement_id: z.string().nullable()}))}),
    execute: async ({client: c, auth, key, params, body}) => {
      const o = await orden(c, config, params.id);
      revisa(o.revision, body.expected_revision, 'la orden de compra');
      if (!['enviada', 'parcial'].includes(o.status)) fail(409, 'TRANSICION_INVALIDA', `solo se recibe una OC enviada o parcial (está ${o.status})`);
      const w = await almacenActivo(c, config, o.warehouse_id);
      const poLines = new Map((await c.query(`SELECT line,sku_id,unit,quantity::text AS quantity,received_qty::text AS received,unit_cost::text AS unit_cost
        FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 FOR UPDATE`, [config.labId, o.id])).rows.map(l => [l.line, l]));
      for (const l of body.lines) if (!poLines.has(l.line)) fail(422, 'DATOS_INVALIDOS', `la OC no tiene la línea ${l.line}`);
      // D21: lo dañado aceptado entra a un almacén de cuarentena activo: el único que haya o el que se elija si hay varios (como la
      // devolución, entrarDevolucion en custodia.js); sin ninguno no se acepta.
      let cuarentena = null;
      if (body.lines.some(l => l.damaged_accepted)) {
        const cuarentenas = (await c.query(`SELECT w.id FROM warehouses w JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id)
          WHERE w.laboratory_id=$1 AND w.active AND wp.kind='cuarentena' ORDER BY w.code`, [config.labId])).rows;
        if (!cuarentenas.length) fail(409, 'ALMACEN_CUARENTENA_PENDIENTE', 'lo dañado que se acepta entra a cuarentena para que Calidad lo evalúe y no hay un almacén activo de tipo cuarentena');
        const elegido = body.quarantine_warehouse_id ?? (cuarentenas.length === 1 ? cuarentenas[0].id : null);
        if (!elegido) fail(422, 'DATOS_INVALIDOS', 'hay varios almacenes de cuarentena: elige uno');
        cuarentena = await almacenActivo(c, config, elegido);
        if (cuarentena.kind !== 'cuarentena') fail(422, 'DATOS_INVALIDOS', 'lo dañado que se acepta entra a un almacén de cuarentena');
      } else if (body.quarantine_warehouse_id) fail(422, 'DATOS_INVALIDOS', 'el almacén de cuarentena solo se indica si algo llegó dañado y se acepta');
      // 1. Identidad de lotes (existentes del SKU de la línea; nuevos por (SKU, código) sin sobrescribir). Los nuevos se crean
      //    en el orden global de la recepción general (artículo, código), no en el del cuerpo: dos recepciones con los mismos
      //    lotes nuevos en distinto orden no se interbloquean (observación 2 de la auditoría).
      const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
      const nuevos = new Map(), creados = new Set();
      const sinCaducidad = body.lines.some(l => l.new_lot?.expires_at === null)
        ? await skusSinCaducidad(c, config, [...new Set(body.lines.map(l => poLines.get(l.line).sku_id))]) : new Set();
      for (const l of body.lines.filter(x => x.new_lot).sort((a, b) => cmp(poLines.get(a.line).sku_id, poLines.get(b.line).sku_id) || cmp(a.new_lot.code, b.new_lot.code))) {
        const pl = poLines.get(l.line), clave = `${pl.sku_id}|${l.new_lot.code}`;
        const expires = caducidadNueva(l.new_lot.expires_at, sinCaducidad.has(pl.sku_id));
        if (expires === null) fail(422, 'CADUCIDAD_REQUERIDA', `el lote ${l.new_lot.code} necesita fecha de caducidad: su categoría no está configurada como «no caduca»`);
        let lot = nuevos.get(clave);
        if (!lot) {
          const ins = (await c.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date) ON CONFLICT (laboratory_id,sku_id,code) DO NOTHING RETURNING id`,
            [config.labId, randomUUID(), pl.sku_id, l.new_lot.code, expires])).rows[0];
          lot = (await c.query('SELECT id,sku_id,code,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 AND code=$3', [config.labId, pl.sku_id, l.new_lot.code])).rows[0];
          if (ins) creados.add(lot.id);
          nuevos.set(clave, lot);
        }
        if (lot.expires_at !== expires) fail(409, 'LOTE_INCOMPATIBLE', `el lote ${l.new_lot.code} ya existe con vencimiento ${lot.expires_at === NO_CADUCA ? '«no caduca»' : lot.expires_at ? fechaDiaTexto(lot.expires_at) : 'sin fecha'}, no ${expires === NO_CADUCA ? '«no caduca»' : fechaDiaTexto(expires)}`);
      }
      const lotes = [];
      for (const l of body.lines) {
        if (!l.lot_id && !l.new_lot) continue; // solo rechazado o faltante: nada entra
        const pl = poLines.get(l.line);
        let lot;
        if (l.lot_id) {
          lot = (await c.query('SELECT id,sku_id,code,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND id=$2', [config.labId, l.lot_id])).rows[0];
          if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
        } else lot = nuevos.get(`${pl.sku_id}|${l.new_lot.code}`);
        if (lot.sku_id !== pl.sku_id) fail(422, 'DATOS_INVALIDOS', `el lote ${lot.code} no pertenece al artículo de la línea ${l.line}`);
        // Un movimiento por destino: lo bueno al almacén de la OC; lo dañado aceptado, a cuarentena.
        if (l.quantity) lotes.push({line: l.line, lot, pl, quantity: l.quantity, dest: w, damaged: null});
        if (l.damaged_accepted) lotes.push({line: l.line, lot, pl, quantity: l.damaged_accepted.quantity, dest: cuarentena, damaged: l.damaged_accepted});
      }
      for (const x of lotes) await exigirPiezaEntera(c, config, {skuId: x.pl.sku_id, quantity: x.quantity}); // D5
      for (const l of body.lines) for (const d of [l.rejected, l.missing]) if (d) await exigirPiezaEntera(c, config, {skuId: poLines.get(l.line).sku_id, quantity: d.quantity}); // D5
      const pos = new Set();
      for (const x of lotes) {const k = `${x.line}|${x.lot.id}|${x.dest.id}`; if (pos.has(k)) fail(422, 'DATOS_INVALIDOS', `lote repetido en la línea ${x.line}`); pos.add(k);}
      // 2. Inventario en orden global; 3. fecha del laboratorio tras los bloqueos.
      await bloquearClaves(c, config, lotes.map(x => ({sku_id: x.pl.sku_id, warehouse_id: x.dest.id})));
      const fecha = await fechaLaboratorio(c, config);
      for (const x of lotes) {
        if (!x.lot.expires_at || vencidoEn(x.lot.expires_at, fecha)) fail(409, 'LOTE_NO_ELEGIBLE', `lote ${x.lot.code} ${x.lot.expires_at ? `vencido el ${fechaDiaTexto(x.lot.expires_at)}` : 'sin fecha de vencimiento'} (fecha del laboratorio ${fechaDiaTexto(fecha)})`);
      }
      // 4. Cantidad contra lo pedido (tolerancia configurada) y capacidad del saldo.
      //    D21: lo bueno + lo dañado aceptado + lo rechazado + lo faltante de una línea tampoco pasa de lo pendiente más la tolerancia, y
      //    lo rechazado + lo faltante, que no entran, no pasan de lo pendiente (sin tolerancia). Todo antes de escribir.
      let ajustes = null;
      for (const [line, pl] of poLines) {
        const entra = lotes.filter(x => x.line === line).map(x => x.quantity);
        const noEntra = body.lines.filter(l => l.line === line).flatMap(l => [l.rejected?.quantity, l.missing?.quantity]).filter(Boolean);
        if (!entra.length && !noEntra.length) continue;
        const suma = vs => calcula(c, 'coalesce((SELECT sum(v::numeric) FROM unnest($1::text[]) v),0)::numeric(14,4)', [vs]);
        const pendiente = await calcula(c, 'greatest($1::numeric-$2::numeric,0)::numeric(14,4)', [pl.quantity, pl.received]);
        const sinEntrar = await suma(noEntra);
        if (await compara(c, sinEntrar, '>', pendiente)) fail(409, 'DIFERENCIA_EXCEDE_PENDIENTE', `línea ${line}: lo rechazado y lo que no llegó (${sinEntrar}) no pueden pasar de lo pendiente (${pendiente})`);
        const total = await calcula(c, '($1::numeric+$2::numeric+$3::numeric)::numeric(14,4)', [pl.received, await suma(entra), sinEntrar]);
        if (await compara(c, total, '>', pl.quantity)) {
          ajustes ??= await ajustesRequeridos(c, config, 'inventario.compras');
          const limite = await calcula(c, '($1::numeric*(1+$2::numeric/100))::numeric(14,4)', [pl.quantity, String(ajustes.tolerancia_recepcion_pct)]);
          if (await compara(c, total, '>', limite)) fail(409, 'RECEPCION_EXCEDE_OC', `línea ${line}: entre lo bueno, lo dañado, lo rechazado y lo que no llegó se registrarían ${total} de ${pl.quantity} pedidos (tolerancia ${ajustes.tolerancia_recepcion_pct} %)`);
        }
      }
      for (const x of lotes) {
        const r = (await c.query(`SELECT (coalesce((SELECT on_hand FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4),0)+$5::numeric)>$6::numeric AS over`,
          [config.labId, x.pl.sku_id, x.lot.id, x.dest.id, x.quantity, MAX_ON_HAND])).rows[0];
        if (r.over) fail(409, 'CAPACIDAD_EXCEDIDA', `el saldo del lote ${x.lot.code} excedería ${MAX_ON_HAND}`);
      }
      // 5. Cabecera heredada, movimientos 'recepcion' y vínculo con la OC (costo unitario de la línea).
      const receptionId = randomUUID();
      await c.query(`INSERT INTO stock_receptions(laboratory_id,id,actor_id,operation_id,warehouse_id,reference,lab_date,created_lot_ids) VALUES($1,$2,$3,$4,$5,$6,$7::date,$8::uuid[])`,
        [config.labId, receptionId, auth.user_id, key, w.id, body.reference ?? o.folio, fecha, [...creados]]);
      const receiptId = randomUUID();
      await c.query('INSERT INTO inventory_purchase_receipts(laboratory_id,id,purchase_order_id,reception_id,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6)',
        [config.labId, receiptId, o.id, receptionId, auth.user_id, key]);
      const out = [], movimientoDanado = new Map(), avisosCuarentena = [];
      let n = 0;
      for (const x of lotes) {
        const mov = await insertarMovimiento(c, config, {type: 'recepcion', sku_id: x.pl.sku_id, lot_id: x.lot.id, warehouse_id: x.dest.id, quantity: x.quantity, unit: x.pl.unit,
          actor: auth.user_id, operation: key, reason: `recepción ${o.folio} línea ${x.line}${x.damaged ? ' (llegó dañado, se acepta a cuarentena)' : ''}`});
        if (x.damaged) {
          movimientoDanado.set(x.damaged, mov.id);
          const item = (await c.query(`SELECT id,${folio('CU', 'number')} AS folio FROM inventory_quarantine_items WHERE laboratory_id=$1 AND movement_id=$2`, [config.labId, mov.id])).rows[0];
          if (item) avisosCuarentena.push({item, x});
        }
        await c.query(`INSERT INTO inventory_purchase_receipt_lines(laboratory_id,receipt_id,line,purchase_order_id,po_line,movement_id,sku_id,lot_id,quantity,unit_cost)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::numeric,$10::numeric)`, [config.labId, receiptId, n += 1, o.id, x.line, mov.id, x.pl.sku_id, x.lot.id, x.quantity, x.pl.unit_cost]);
        await c.query('UPDATE inventory_purchase_order_lines SET received_qty=received_qty+$4::numeric WHERE laboratory_id=$1 AND purchase_order_id=$2 AND line=$3',
          [config.labId, o.id, x.line, x.quantity]);
        out.push({line: x.line, movement_id: mov.id, lot_id: x.lot.id, lot_code: x.lot.code, lot_created: creados.has(x.lot.id), quantity: mov.quantity,
          ...(x.damaged ? {quarantine: true} : {})});
      }
      // Diferencias (inmutables): lo dañado aceptado enlaza su movimiento a cuarentena; rechazado y faltante no mueven inventario.
      const diffs = [];
      for (const l of body.lines) {
        for (const [kind, d] of [['danado_aceptado', l.damaged_accepted], ['rechazado', l.rejected], ['faltante', l.missing]]) {
          if (!d) continue;
          const id = randomUUID();
          await c.query(`INSERT INTO inventory_receipt_differences(laboratory_id,id,receipt_id,purchase_order_id,po_line,kind,quantity,reason,note,movement_id,created_by,operation_id)
            VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10,$11,$12)`,
            [config.labId, id, receiptId, o.id, l.line, kind, d.quantity, d.reason, d.note ?? null, kind === 'danado_aceptado' ? movimientoDanado.get(l.damaged_accepted) : null, auth.user_id, key]);
          diffs.push({id, line: l.line, kind, quantity: d.quantity, movement_id: kind === 'danado_aceptado' ? movimientoDanado.get(l.damaged_accepted) : null});
        }
      }
      const completa = (await c.query('SELECT bool_and(received_qty>=quantity) AS ok FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2', [config.labId, o.id])).rows[0].ok;
      // Si nada entró (todo rechazado o faltante) la OC conserva su estado: solo se anota la recepción y sube la revisión.
      const status = !lotes.length ? o.status : completa ? 'recibida' : 'parcial';
      const rev = (await c.query('UPDATE inventory_purchase_orders SET status=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r', [config.labId, o.id, status])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'orden_compra', entityId: o.id, action: 'orden_compra_recibida',
        data: {folio: o.folio, reception_id: receptionId, status, lines: out.map(l => ({line: String(l.line), lot: l.lot_code, quantity: l.quantity})),
          ...(diffs.length ? {differences: diffs.map(d => ({line: String(d.line), kind: d.kind, quantity: d.quantity}))} : {})}});
      // Avisos sin audiencias nuevas: Calidad evalúa lo dañado (como toda entrada a cuarentena); Compras ve cualquier diferencia.
      for (const {item, x} of avisosCuarentena) {
        await notify(c, config, {kind: 'inventario.en_evaluacion', module: 'inventarios', title: `${item.folio} en evaluación (recepción ${o.folio})`,
          body: `${x.quantity} ${x.pl.unit} en ${cuarentena.code} · llegó dañado y se aceptó`.slice(0, 200), entity: 'cuarentena', entityId: item.id, audience: 'calidad.liberar_material'});
      }
      // A Compras solo le avisa lo que sigue pendiente (rechazado o sin llegar). Lo dañado aceptado ya entró y cuenta como recibido: lo
      // atiende Calidad con su aviso de evaluación, y la OC lo muestra en «Diferencias al recibir».
      const pendientes = diffs.filter(d => d.kind !== 'danado_aceptado');
      if (pendientes.length) {
        const suma = k => pendientes.filter(d => d.kind === k).length;
        const partes = [suma('rechazado') && 'rechazado', suma('faltante') && 'sin llegar'].filter(Boolean).join(' y ');
        await notify(c, config, {kind: 'inventario.recepcion_diferencia', module: 'inventarios', title: `${o.folio}: la recepción trae diferencias`,
          body: `${pendientes.length} ${pendientes.length === 1 ? 'línea con' : 'líneas con'} material ${partes}: sigue pendiente en la OC hasta recibirlo o cerrarla con motivo`.slice(0, 200),
          entity: 'orden_compra', entityId: o.id, audience: 'inventario.comprar'});
      }
      return {status: 201, result: {operation_id: key, purchase_order_id: o.id, folio: o.folio, status, revision: rev, reception_id: receptionId, lines: out, differences: diffs}};
    },
  });
}

void insertarMovimiento;
