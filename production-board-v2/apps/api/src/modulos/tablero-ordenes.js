import {randomUUID} from 'node:crypto';
import {MONEY2} from './finanzas.js';
import {z} from 'zod';
import {ApiError, authFor} from '../security.js';
import {prepararCsv} from '../csv.js';
import {guardarConsulta, paginaConsulta} from '../consultas-lectura.js';
import {versionDeCorte,persistirVersionLectura,bloquesDeVersion,limpiarVersionesLectura} from '../dominio/version-lectura.js';

// P7 sprint 4b: el corte de Órdenes referencia una versión de lectura compartida. ORDENES_CORTE_BLOQUES=1 vuelve a copiar
// los bloques por actor (comparación y vuelta atrás sin desplegar otra versión).
const CORTE_BLOQUES_POR_ACTOR=process.env.ORDENES_CORTE_BLOQUES==='1';
import {compactarCorteOrdenes,expandirCorteOrdenes,compactarBloqueOrdenes,expandirBloqueOrdenes} from '../dominio/corte-ordenes.js';
import {coincideOrden, contarOrdenes} from '../dominio/filtros-ordenes.js';
import {separarHechosOrden, proyectarHechosOrden} from '../dominio/ordenes-hechos.js';
import {leerCalendarioPlazos} from '../dominio/captura-fechas.js';
import {parse, uuid, textoCaptura,motivoCaptura} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, requireAny, labScope, revision, shortText, optionalText, fail, audit, notify,
  isoDate, labToday, currentSettings, isoText, marcarLeidoParaTodos, readOnly, cursorParam, limitParam} from '../comun.js';
import {registrarTareaPlanificador} from '../planificador.js';
import {rutaAutomaticaTrabajo, registrarAjustesRuta, ajusteRutaManual} from '../dominio/ruta-automatica.js';
import {mensajeObservacionesLargas} from '../../../../shared/captura-textos.mjs';
import {textoPreciosFaltantes} from '../../../../shared/captura-textos-cotizacion.mjs';
import {ESTADO_GENERAL_SQL, UNIDADES_LATERAL, COBRO_LATERAL, POR_DECIDIR_SQL, cotizar, sugerirCompromiso, crearCargoDeOrden, eventoOrden,
  llegoATerminada, validarFechasCabecera} from '../dominio/ordenes.js';
import {incorporarTrabajos, entregarUnidades, cancelarUnidadesDeOrden, bloquearEnviosDe} from '../dominio/flujo.js';
import {copiarEstadosOdontograma} from '../dominio/captura-odontograma.js';
import {vistaPreviaCotizacionCaptura} from '../dominio/captura-cotizacion-registro.js';
import {copiarElementosCaptura} from '../dominio/captura-elementos.js';
import {registrarEntidadArchivo} from '../dominio/archivos.js';
import {materialPorOrden} from './logistica/base.js';
import {estadoMaterialesSql} from '../dominio/inventarios.js';
import {retenerPorMaterial} from '../dominio/espera-material.js';
import {reservarAlAprobar, cancelarOrdenInventario, ordenesSinAvance} from '../dominio/reservas.js';
import {demandSnapshot} from '../inventory.js';
import {almacenPredeterminado} from '../almacen.js';
import {SALDOS_CTE, bloquearCuenta, avanzarCuenta, comprobarSaldos, puedeEmitirNota} from '../dominio/finanzas.js';
import {porDecidir} from '../dominio/ingreso-neto.js';
import {crearCacheLectura,frescuraDeLista,congelarLectura} from '../dominio/salud-cache.js';
import {opcionesLista} from '../dominio/marca-autor.js';
import {crearTrazaFases} from '../dominio/p7-phase-trace.js';
import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';

// Órdenes en el tablero (personal del laboratorio, alcance laboratorio). La captura sigue en /ordenes (contrato v2,
// contextos comerciales); aquí se revisa, aprueba, incorpora, entrega y gestiona. El detalle clínico (`details`,
// instrucciones) NO se proyecta: su política de lectura interna sigue pendiente (SPEC-03 §12).
const LEER = ['ordenes.leer'];
const ECONOMIA = ['ordenes.economia', 'finanzas.leer'];
const verEconomia = auth => ECONOMIA.some(p => labScope(auth, p));
// TRV-05 y CLI-05 (David, 2026-10-05; H-06, REQ-02): exportar listados con el nombre del paciente exige un permiso explícito
// (061). En pantalla el nombre lo ve quien lee órdenes (fabrica o entrega); el CSV sin el permiso sale sin la columna.
const EXPORTAR_PACIENTES = 'ordenes.exportar_pacientes';
// Importe manual en pesos (DAT-03): hasta 12 enteros y 2 decimales (MONEY2, como Finanzas). Las columnas order_admin.amount
// y charges.amount son numeric(14,2): un tercer decimal nunca se redondea en silencio. AUD-27 (David, 2026-10-06; R5 de la
// revisión de la etapa 3): puede ser 0 (la orden se aprueba sin cargo: charges.amount > 0); los negativos y más de dos
// decimales se rechazan. El esquema solo exige un número decimal, con signo o sin él, sin exponente ni ceros a la izquierda
// y hasta 12 enteros (si no, 400); el signo y la escala se rechazan con 422 después de autorizar, como la cantidad (AUD-01).
const importeManual = z.string().max(40).regex(/^-?(?:0|[1-9][0-9]{0,11})(?:\.[0-9]+)?$/);
function validarImporteManual(v) {
  if (v.startsWith('-')) fail(422, 'DATOS_INVALIDOS', 'el importe manual no puede ser negativo');
  if (!MONEY2.test(v)) fail(422, 'DATOS_INVALIDOS', 'el importe manual admite como máximo 2 decimales');
}
// AUD-28: los conceptos sin precio, nombrados por su variante y su trabajo (o trabajo agregado al corregir), como texto para
// el rechazo y para la bitácora, igual que en la revisión de la web (acotado: la entrada de auditoría tiene un tamaño máximo).
const nombresSinPrecio = faltan => faltan.map(m => `${m.display_name} (trabajo ${m.position}${m.added ? ' agregado al corregir' : ''})`);
const conceptosSinPrecio = faltan => nombresSinPrecio(faltan).join(', ').slice(0, 2000);
// REQ-12 (H-26): sin estos ámbitos la aprobación aplicaba valores implícitos (segmento y sin redondeo; ningún estado del
// cliente bloquea). ERP-GUIA §1: sin configuración vigente, 409 CONFIGURACION_PENDIENTE.
const AJUSTES_APROBACION = ['comercial.precios', 'clientes.estados'];
async function ajustesPendientes(c, config) {
  const pendientes = [];
  for (const scope of AJUSTES_APROBACION) if (!(await currentSettings(c, config, scope))) pendientes.push(scope);
  return pendientes;
}
const idParam = z.strictObject({id: uuid});
const prioridad = z.enum(['normal', 'alta']);

// `materiales`: el estado de materiales de cada orden (una evaluación por reserva); la exportación no lo usa y lo omite (H-12).
// AUD-131 (aceptada por autorización previa de David, 2026-10-08, noche): con `materiales: 'abiertas'` (la lista) una orden
// entregada o cancelada no calcula su estado de materiales: sale `materials_status: null` («no aplica»; la lista ya la muestra
// entregada o cancelada). El detalle (`materiales: true`) lo sigue calculando, con las correcciones posteriores incluidas.
const baseSql = ({materiales = true, diaAlta = false,proyeccionD20=false,trabajosConjuntos=false} = {}) => `SELECT ${trabajosConjuntos?'co.position::text AS __order_position,':''}${diaAlta ? '(o.submitted_at AT TIME ZONE $4)::date::text AS submitted_day,' : ''}o.id AS order_id,o.capture_schema,oa.folio,oa.priority,oa.review_status,oa.incorporation_status,oa.committed_due_date::text AS committed_due_date,
  oa.revision::text AS revision,${isoText('o.submitted_at')} AS submitted_at,h.patient_reference,h.requested_due_date::text AS requested_due_date,
  ${isoText('h.received_at')} AS received_at,${isoText('oa.cancelled_at')} AS cancelled_at,oa.cancel_reason,
  d.id AS dentist_id,d.display_name AS dentist_name,cu.id AS customer_id,cu.display_name AS customer_name,cu.kind AS customer_kind,
  si.id AS site_id,si.code AS site_code,si.display_name AS site_name,${ESTADO_GENERAL_SQL} AS estado_general,
  coalesce(u.total,0) AS units_total,coalesce(u.entregadas,0) AS units_delivered,coalesce(u.listas,0) AS units_ready,coalesce(u.en_flujo,0) AS units_in_flow,coalesce(u.canceladas,0) AS units_cancelled,
  coalesce(u.estaciones,'{}') AS stations,${isoText('oa.delivered_at')} AS delivered_at,
  (SELECT ${isoText('ot.terminated_at')} FROM order_terminations ot WHERE ot.laboratory_id=o.laboratory_id AND ot.order_id=o.id) AS terminated_at,
  ${trabajosConjuntos ? "coalesce(cw.payload,'[]'::json)" : `(SELECT coalesce(json_agg(json_build_object('work_id',w.id,'position',w.position,'name',cv.display_name,'category',ci.category,'catalog_item_id',v.catalog_item_id,
     'quantity',v.quantity::text,'unit',v.unit,'line_code',(SELECT pl.code FROM catalog_item_routing r JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
       WHERE r.laboratory_id=v.laboratory_id AND r.catalog_item_id=v.catalog_item_id)) ORDER BY w.position),'[]') FROM works w
   JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)
   JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
   WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL)`} AS works,
  -- D1: antes de aprobar, la demanda congelada aún no compromete existencia («por reservar»).
  -- La demanda se busca solo para las órdenes sin aprobar ni cancelar, por su índice por orden: escrita como EXISTS, el
  -- planificador la volvía un conjunto con hash que leía el JSON de TODOS los eventos en cada lectura.
  ${materiales ? `CASE ${materiales === 'abiertas' ? 'WHEN oa.delivered_at IS NOT NULL OR oa.cancelled_at IS NOT NULL THEN NULL' : ''}
    WHEN oa.approved_at IS NULL AND oa.cancelled_at IS NULL AND (SELECT true FROM business_events e WHERE e.laboratory_id=o.laboratory_id
    AND e.order_id=o.id AND e.type='orden_enviada' AND jsonb_path_exists(e.content,'$.demand[*].lines[*]') LIMIT 1) THEN 'por-reservar'
    ELSE ${trabajosConjuntos ? `CASE
      WHEN (SELECT true FROM inventory_pending_demand pd WHERE pd.laboratory_id=o.laboratory_id AND pd.order_id=o.id LIMIT 1) THEN 'demanda-pendiente'
      WHEN cm.order_id IS NULL THEN 'sin-demanda' WHEN cm.faltante THEN 'incompleto'
      WHEN NOT cm.surtidas THEN 'reservado' WHEN cm.consumidas THEN 'consumido' ELSE 'surtido' END`
      : estadoMaterialesSql('o', 'sr.order_id=o.id',{proyeccionD20})} END AS materials_status,` : ''}
  oa.amount::text AS order_amount,cx.charge_id,cx.charge_folio,cx.amount::text AS charge_amount,cx.balance::text AS balance,cx.due_date::text AS due_date,
  CASE WHEN oa.cancelled_at IS NULL THEN false ELSE ${POR_DECIDIR_SQL} END AS por_decidir
 FROM orders o
 JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
 JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
 LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
 LEFT JOIN sites si ON (si.laboratory_id,si.id)=(oa.laboratory_id,oa.site_id)
 ${trabajosConjuntos ? 'JOIN corte_ordenes co ON co.order_id=o.id' : ''}
 ${trabajosConjuntos ? 'LEFT JOIN corte_trabajos cw ON cw.order_id=o.id' : ''}
 ${trabajosConjuntos ? 'LEFT JOIN corte_materiales cm ON cm.order_id=o.id' : ''}
 ${trabajosConjuntos ? 'LEFT JOIN corte_unidades u ON u.order_id=o.id' : UNIDADES_LATERAL}
 ${COBRO_LATERAL}`;
const BASE_SQL = baseSql();
const LISTA_SQL = baseSql({materiales: 'abiertas'});

// AUD-87 (David, 2026-10-08): `por_decidir` (orden cancelada antes de producción con saldo y sin «se cobra») solo sirve al estado
// de cobro: es información económica y nunca sale del servidor por sí sola; sin economía tampoco el estado (como hoy).
function proyectar(row, auth, today, tz, calendario = null) {
  const {publico, economico} = separarHechosOrden(row);
  return proyectarHechosOrden(publico, economico, verEconomia(auth), today, tz, calendario);
}

async function cargarOrden(c, config, orderId, {lock = false} = {}) {
  const row = (await c.query(`SELECT oa.*,oa.revision::text AS revision_text,o.customer_id,o.contract_version,o.capture_schema FROM order_admin oa
    JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id) WHERE oa.laboratory_id=$1 AND oa.order_id=$2 ${lock ? 'FOR UPDATE OF oa' : ''}`,
    [config.labId, orderId])).rows[0];
  if (!row) fail(404, 'NO_ENCONTRADO');
  // D2 (a): una orden cancelada ya no cambia (la base lo repite en guard_order_admin).
  if (lock && row.cancelled_at) fail(409, 'ORDEN_CANCELADA', `la orden ${row.folio} está cancelada`);
  return row;
}
// Una orden de Captura (captura-v1) se cotiza con el motor de Captura: todas sus líneas, la principal, su material y sus
// extras, cada una con su unidad de cobro (SPEC §7.5). El cotizador del tablero solo conoce un concepto por trabajo y dejaba
// fuera extras y materiales. Misma forma de respuesta que cotizar(); `line_kind` dice si la línea es concepto o material.
async function cotizarOrden(c, config, order) {
  if (order.capture_schema !== 'captura-v1') return cotizar(c, config, order.order_id);
  const {built, quote} = await vistaPreviaCotizacionCaptura(c, config, order.order_id);
  const posiciones = new Map((await c.query('SELECT id,position FROM works WHERE laboratory_id=$1 AND order_id=$2', [config.labId, order.order_id])).rows
    .map(w => [w.id, w.position]));
  const lines = quote.trabajos.flatMap(w => w.lineas.map(l => {
    const m = built.metadata.get(l.id);
    return {work_id: w.id, position: posiciones.get(w.id), catalog_item_id: m.catalog_item_id, display_name: m.display_name, line_kind: m.line_kind,
      quantity: m.quantity, unit: m.charge_unit, unit_price: l.precio_unitario, line_amount: l.neto, added: false};
  }));
  const nombres = new Map(lines.map(l => [l.work_id, l]));
  const missing = quote.pendientes.filter(p => p.codigo === 'PRECIOS_PENDIENTES').map(p => {
    const m = built.metadata.get(p.linea_id) ?? nombres.get(p.trabajo_id);
    return {work_id: p.trabajo_id, position: posiciones.get(p.trabajo_id), display_name: m?.display_name ?? null, added: false};
  });
  return {customer_id: built.order.customer_id, price_list_id: built.order.customer_list ?? built.defaultList,
    price_source: built.order.customer_list ? 'cliente' : 'predeterminada', discount_pct: '0',
    lines, missing_prices: missing, manual_charges_total: quote.cargos_manuales_total ?? '0.00',
    total: quote.estado === 'cotizada' ? quote.total : null, reglas_configuradas: true};
}
// La base solo acepta o devuelve una orden de Captura con los comandos de Captura (capture_guard_review): compromiso por trabajo,
// respuesta a la fecha deseada y cotización vigente. El tablero lo dice en vez de fallar dentro de la base.
function exigirOrdenDelTablero(order) {
  if (order.capture_schema === 'captura-v1') {
    fail(409, 'REVISION_EN_CAPTURA', `la orden ${order.folio} se capturó en Captura de orden: se acepta o se devuelve desde su revisión en Captura`);
  }
}
// Lo mismo para cancelar e incorporar: la base exige a una orden de Captura su historia de cancelación y sus operaciones de
// Captura, que solo escriben los comandos de Captura (antes salía un 503 «No se pudo confirmar si se guardó»).
// Un borrador de Captura o una orden cancelada no cuentan como «hay órdenes»: la misma regla en la lista, su corte y el panel.
const hayOrdenesRegistradas = async (c, config) => (await c.query(`SELECT EXISTS(SELECT 1 FROM orders o JOIN order_admin oa
  ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
  WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL) AS hay`, [config.labId])).rows[0].hay;
// Los eventos del anticipo llevan importes: a quien no ve la economía de las órdenes (ACC-03) se le entregan sin ellos.
const DATOS_CON_IMPORTE = ['total', 'descuento', 'quote_total', 'amount'];
const eventoSinImportes = e => {
  if (!/^(anticipo_|pago_anticipado_)/.test(e.type)) return e;
  const data = Object.fromEntries(Object.entries(e.data ?? {}).filter(([k]) => !DATOS_CON_IMPORTE.includes(k)));
  return {...e, detail: e.detail?.replace(/ por \$[\d,]+(\.\d+)?/g, '') ?? null, data};
};
// Un borrador de Captura aún no es una orden del laboratorio y una cancelada ya no cambia.
function ordenModificable(order) {
  if (order.review_status === 'borrador') fail(409, 'TRANSICION_INVALIDA', 'la orden sigue en borrador: se cambia desde Captura');
  if (order.cancelled_at) fail(409, 'ORDEN_CANCELADA', `la orden ${order.folio} está cancelada: ya no se cambia`);
}
function exigirAccionDelTablero(order, accion) {
  if (order.capture_schema === 'captura-v1') {
    fail(409, 'ACCION_EN_CAPTURA', `la orden ${order.folio} se capturó en Captura de orden: se ${accion} desde su página en Captura`);
  }
}
async function emitirDemandaAlAprobar(c, config, {orderId, order, actor, key}) {
  const previo = (await c.query("SELECT 1 FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' LIMIT 1",
    [config.labId, orderId])).rowCount;
  if (previo) return;
  const works = (await c.query(`SELECT w.id AS work_id,w.id AS client_work_key,v.work_revision::text AS work_revision,i.category,v.catalog_item_id,
    v.catalog_item_version,v.quantity::text AS quantity FROM works w
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_items i ON (i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [config.labId, orderId])).rows;
  const demand = await demandSnapshot(c, config, works);
  const contexto = (await c.query('SELECT capture_context_id FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, orderId])).rows[0].capture_context_id;
  const rev = (await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM business_events WHERE laboratory_id=$1 AND order_id=$2',
    [config.labId, orderId])).rows[0].revision;
  await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content)
    VALUES($1,$2,$3,$4,$5,'orden_enviada',$6,'2',$7)`, [config.labId, randomUUID(), orderId, actor, key, rev,
    {work_ids: works.map(w => w.work_id), demand, warehouse_id: await almacenPredeterminado(c, config, {requerido: true}), contract_version: '2',
      customer_id: order.customer_id, context_id: contexto}]);
}
function revisionEsperada(row, expected) {
  if (row.revision_text !== expected) fail(409, 'REVISION_CAMBIO', `la orden cambió (revisión vigente ${row.revision_text})`);
}

// R-185 (SPEC; DP26, David 2026-10-04: «en una orden cerrada no se puede hacer nada, ni chatear»; H-55): una orden entregada o
// cancelada no recibe notas internas, ni cambios de una nota, ni archivos que se suban o se retiren (409 ORDEN_CERRADA). La orden
// se lee FOR SHARE: una entrega o una cancelación en curso (FOR UPDATE de la orden) se espera y su resultado cuenta.
async function ordenAbierta(c, config, orderId) {
  const row = (await c.query('SELECT folio,cancelled_at,delivered_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR SHARE',
    [config.labId, orderId])).rows[0];
  if (!row) fail(404, 'NO_ENCONTRADO');
  if (row.cancelled_at || row.delivered_at) {
    fail(409, 'ORDEN_CERRADA', `la orden ${row.folio} está ${row.cancelled_at ? 'cancelada' : 'entregada'}: una orden cerrada no recibe notas ni archivos`);
  }
  return row;
}

// Conjunto operativo de la lista: lo no entregado ni cancelado + lo entregado o cancelado en los últimos `dias` días.
const listaOrdenes = (c, config, dias) => c.query(`${LISTA_SQL} WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND ((oa.delivered_at IS NULL AND oa.cancelled_at IS NULL)
  OR coalesce(oa.delivered_at,oa.cancelled_at)>clock_timestamp()-make_interval(days=>$2))
  ORDER BY o.submitted_at DESC,o.id`, [config.labId, dias]);

export async function leerOrdenesTablero(c, config, req, auth) {
    if (req.query?.consulta_id) {
      const q = parse(z.strictObject({consulta_id: uuid, cursor: cursorParam, limit: limitParam(100, 50)}), req.query);
      return expandirCorteOrdenes(await paginaConsulta(c, config, auth, 'ordenes', q,{decodeChunk:expandirBloqueOrdenes,
        leerBloques:(id,primero,n)=>bloquesDeVersion(c,config,id,primero,n)}));
    }
    const q = parse(z.strictObject({dias_historial: z.coerce.number().int().min(0).max(3650).optional().default(30),
      cobranza: z.literal('por-decidir').optional()}), req.query ?? {});
    if (q.cobranza && !verEconomia(auth)) throw new ApiError(403, 'NO_AUTORIZADO');
    const today = await labToday(c, config), calendario = await leerCalendarioPlazos(c, config, today);
    // Por decidir exige una orden cancelada: `oa.cancelled_at IS NOT NULL` solo acota antes de evaluar la definición.
    const rows = (q.cobranza
      ? await c.query(`${LISTA_SQL} WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NOT NULL AND ${POR_DECIDIR_SQL}
        ORDER BY o.submitted_at DESC,o.id`, [config.labId])
      : await listaOrdenes(c, config, q.dias_historial)).rows;
    // H-113 (restos de la etapa 6): `hay_ordenes` dice si el laboratorio tiene alguna orden, aunque quede fuera de la ventana:
    // la web solo dice «Todavía no hay órdenes» si de verdad no hay ninguna. Solo se consulta con la lista vacía (EXISTS, barato).
    const hayOrdenes = rows.length > 0
      || (await c.query(`SELECT EXISTS(SELECT 1 FROM orders o JOIN order_admin oa
        ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
        WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL) AS hay`, [config.labId])).rows[0].hay;
    return {items: rows.map(r => proyectar(r, auth, today, config.laboratoryTimezone, calendario)), truncated: false, today, economy_visible: verEconomia(auth),
      hay_ordenes: hayOrdenes};
}

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  // Refrescable (sprint 4a de P7): el productor usa el cliente que le da la caché; su proyección depende solo de la
  // faceta de economía, que forma parte de la clave.
  // LIS-30 (David, 2026-11-20): el corte de la lista acepta una foto de hasta 30 s para quien no acaba de escribir.
  const leerCorteOrdenes=crearCacheLectura({nombre:'corte_ordenes',limite:4,vigencia:value=>value.vence_ms,vigenciaDesde:value=>value.desde_ms,
    refrescables:app.lecturasRefrescables??null,...frescuraDeLista(config)});
  // Fuente privada común: el SQL no depende de la visibilidad económica.
  // La autorización y los cortes publicables siguen separados por permisos.
  const leerFuenteOrdenes=crearCacheLectura({nombre:'fuente_ordenes',limite:2,vigencia:value=>value.vence_ms,vigenciaDesde:value=>value.desde_ms});
  // El calentamiento comprueba conectividad, no ejecuta el historial completo veinte veces antes de escuchar.
  app.calentarConexion?.(c => c.query('SELECT id FROM orders WHERE laboratory_id=$1 LIMIT 1', [config.labId]));

  // H-55 (R-185): en una orden cerrada no se sube ni se retira ningún archivo. La subida lo comprueba al buscar la orden (`existe`);
  // el retiro, al registrar su evento en la orden (`alCambiar`), dentro de la misma transacción: el 409 la deshace.
  registrarEntidadArchivo('orden', {modulo: 'ordenes', leer: ['ordenes.leer', 'produccion.leer', 'calidad.leer'],
    subir: ['ordenes.gestionar', 'produccion.operar', 'calidad.inspeccionar'], retirar: ['ordenes.gestionar'],
    existe: async (c, cfg, id) => {
      if (!(await c.query('SELECT 1 FROM orders WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount) return false;
      await ordenAbierta(c, cfg, id);
      return true;
    },
    alCambiar: async (c, cfg, {entityId, actor, accion, fileName, attachmentId}) => {
      await ordenAbierta(c, cfg, entityId);
      await eventoOrden(c, cfg, {orderId: entityId, actor, type: `archivo_${accion}`, title: `Archivo ${accion}`,
        data: {attachment_id: attachmentId, file_name: fileName}});
    },
  });

  // Conjunto operativo: todo lo no entregado ni cancelado + lo entregado o cancelado en los últimos `dias_historial` días.
  // AUD-98 (David, 2026-10-08): con `cobranza=por-decidir` (el filtro Cobranza › Por decidir de Órdenes) la respuesta es, en
  // cambio, el conjunto de ese filtro sin ventana: todas las órdenes por decidir del laboratorio (POR_DECIDIR_SQL, la misma
  // definición de AUD-87), aunque se cancelaran hace más de `dias_historial` días. Es un filtro económico: solo para quien ve
  // importes; sin economía, 403 y no se aplica (filtrar por él diría qué órdenes están por decidir). Sin el parámetro, nada cambia.
  read('/api/v1/tablero/ordenes', LEER, (c, req, auth) => leerOrdenesTablero(c, config, req, auth));
  const filtrosConsulta = z.strictObject({
    dias_historial: z.coerce.number().int().min(0).max(3650).default(60), q: z.string().trim().max(200).default(''),
    estado: z.enum(['all', 'en-revision', 'aprobada', 'en-proceso', 'terminada', 'entregada', 'cancelada', 'historial']).default('all'),
    categoria: z.enum(['all', 'fija', 'removible', 'implantologia', 'barras', 'modelos', 'otros']).default('all'),
    prioridad: z.enum(['all', 'normal', 'alta']).default('all'), dentista: uuid.optional(),
    clinica: z.union([uuid, z.literal('independiente')]).optional(),
    cobranza: z.enum(['all', 'pagado', 'pendiente', 'vencido', 'por-decidir', 'sin-cargo']).default('all'),
    solo_prioritarias: z.boolean().default(false), solo_hoy: z.boolean().default(false), solo_atrasadas: z.boolean().default(false),
    ingreso: z.enum(['all', 'semana', 'mes']).default('all'),
  });
  // Corte compartido por generación, filtros y faceta de economía (caché refrescable). Lo usan el POST de corte y el
  // calentador de arranque (sprint 3 de P7), con la misma clave.
  // `opciones` ({foto, meta}): la foto de la lista y la hora de su instantánea (LIS-30); sin ellas, exacto.
  const corteCompartido=async(c,auth,q,trace=null,opciones={})=>{
      const today = await labToday(c, config), calendario = await leerCalendarioPlazos(c, config, today);
      const {ahora}=(await c.query('SELECT (extract(epoch FROM transaction_timestamp())*1000)::text AS ahora')).rows[0];
      trace?.mark('preparar_contexto');
      return leerCorteOrdenes(c,{lab:config.labId,tz:config.laboratoryTimezone,filtros:q,today,economia:verEconomia(auth),ahora},async c=>{
      const fuente=await leerFuenteOrdenes(c,{lab:config.labId,tz:config.laboratoryTimezone,filtros:q,today,ahora},async()=>{
      const bounds=(await c.query(`SELECT
        (extract(epoch FROM min(coalesce(delivered_at,cancelled_at)+make_interval(days=>$2)) FILTER(WHERE coalesce(delivered_at,cancelled_at)>transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS vence,
        (extract(epoch FROM max(coalesce(delivered_at,cancelled_at)+make_interval(days=>$2)) FILTER(WHERE coalesce(delivered_at,cancelled_at)<=transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS desde
        FROM order_admin WHERE laboratory_id=$1`,[config.labId,q.dias_historial])).rows[0];
      const {acceso}=(await c.query(`SELECT
        has_function_privilege(current_user,'public.health_material_valid(uuid)','EXECUTE')
        AND has_function_privilege(current_user,'public.health_material_fingerprint()','EXECUTE')
        AND has_table_privilege(current_user,'public.health_material_state','SELECT')
        AND has_table_privilege(current_user,'public.health_material_facts','SELECT') AS acceso`)).rows[0];
      const proyeccionD20=acceso && (await c.query('SELECT public.health_material_valid($1) AS valida',[config.labId])).rows[0].valida;
      await c.query('SET LOCAL plan_cache_mode = force_generic_plan');
      const sourceQuery={name:`ordenes-corte${proyeccionD20?'-d20':''}`,text:`WITH corte_ordenes AS MATERIALIZED (
        SELECT a.order_id,a.delivered_at,a.cancelled_at,row_number() OVER (ORDER BY o.submitted_at DESC,o.id) AS position
        FROM order_admin a JOIN orders o ON (o.laboratory_id,o.id)=(a.laboratory_id,a.order_id)
        WHERE a.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND (
          (a.delivered_at IS NULL AND a.cancelled_at IS NULL)
          OR coalesce(a.delivered_at,a.cancelled_at)>transaction_timestamp()-make_interval(days=>$2)
          OR ($3::boolean AND a.cancelled_at IS NOT NULL))),
        corte_materiales AS MATERIALIZED (
        SELECT sr.order_id,bool_or(sr.status='faltante') AS faltante,bool_and(sr.status='surtida') AS surtidas,
          bool_and(${proyeccionD20 ? 'hf.pending=0' : '(SELECT pending=0 FROM inventory_material_line(sr.laboratory_id,sr.work_id,sr.sku_id))'}
            AND NOT EXISTS(SELECT 1 FROM inventory_delivery_custody k WHERE k.laboratory_id=sr.laboratory_id
              AND k.work_id=sr.work_id AND k.pending+k.in_return+k.rejected>0)) AS consumidas
        FROM stock_reservations sr JOIN corte_ordenes co ON co.order_id=sr.order_id
        ${proyeccionD20 ? 'LEFT JOIN health_material_facts hf ON (hf.laboratory_id,hf.work_id,hf.sku_id)=(sr.laboratory_id,sr.work_id,sr.sku_id)' : ''}
        WHERE sr.laboratory_id=$1 AND sr.status<>'cancelada' AND co.delivered_at IS NULL AND co.cancelled_at IS NULL
        GROUP BY sr.order_id),
        corte_unidades AS MATERIALIZED (
        SELECT pu.order_id,count(*)::int AS total,count(*) FILTER (WHERE pu.status='entregada')::int AS entregadas,
          count(*) FILTER (WHERE pu.status='lista')::int AS listas,count(*) FILTER (WHERE pu.status='en_flujo')::int AS en_flujo,
          count(*) FILTER (WHERE pu.status='cancelada')::int AS canceladas,
          array_agg(DISTINCT st.code) FILTER (WHERE pu.status IN ('en_flujo','lista')) AS estaciones
        FROM production_units pu JOIN corte_ordenes co ON co.order_id=pu.order_id
        JOIN stations st ON (st.laboratory_id,st.id)=(pu.laboratory_id,pu.station_id)
        WHERE pu.laboratory_id=$1 GROUP BY pu.order_id),
        corte_trabajos AS MATERIALIZED (
        SELECT w.order_id,json_agg(json_build_array(w.id,w.position,cv.display_name,
          ci.category,v.catalog_item_id,v.quantity::text,v.unit,pl.code)
          ORDER BY w.position) AS payload
        FROM works w JOIN corte_ordenes co ON co.order_id=w.order_id
        JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)
        JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
        LEFT JOIN catalog_item_routing r ON (r.laboratory_id,r.catalog_item_id)=(v.laboratory_id,v.catalog_item_id)
        LEFT JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
        WHERE w.laboratory_id=$1 AND w.retired_at IS NULL GROUP BY w.order_id)
        ${baseSql({materiales: 'abiertas', diaAlta: true,proyeccionD20,trabajosConjuntos:true})} WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND (
        (oa.delivered_at IS NULL AND oa.cancelled_at IS NULL)
        OR coalesce(oa.delivered_at,oa.cancelled_at)>transaction_timestamp()-make_interval(days=>$2)
        OR ($3::boolean AND oa.cancelled_at IS NOT NULL AND ${POR_DECIDIR_SQL}))`, values:[config.labId, q.dias_historial, q.cobranza === 'por-decidir', config.laboratoryTimezone]};
      const rows = (await (trace ? trace.measure('ordenes_sql',()=>c.query(sourceQuery)) : c.query(sourceQuery))).rows;
      await c.query('SET LOCAL plan_cache_mode TO DEFAULT');
      // Ordenar referencias por el ordinal exacto evita volcar a disco el JSON
      // de miles de trabajos. PostgreSQL conserva desempates y microsegundos.
      for(const row of rows)row.__order_position=BigInt(row.__order_position);
      rows.sort((a,b)=>a.__order_position<b.__order_position?-1:a.__order_position>b.__order_position?1:0);
      for(const row of rows){
        delete row.__order_position;
        row.works=row.works.map(([work_id,position,name,category,catalog_item_id,quantity,unit,line_code])=>
          ({work_id,position,name,category,catalog_item_id,quantity,unit,line_code}));
      }
      // Captura: un borrador o una orden cancelada no cuentan como «hay órdenes».
      const hayOrdenes = rows.length > 0 || await hayOrdenesRegistradas(c, config);
      return congelarLectura({rows,hayOrdenes,vence_ms:bounds.vence===null?Infinity:Math.floor(Number(bounds.vence))-1,
        desde_ms:bounds.desde===null?-Infinity:Math.ceil(Number(bounds.desde))+1});
      });
      const proyectarComprimir=()=>{
      const candidates = fuente.rows.map(r => proyectar(r, auth, today, config.laboratoryTimezone, calendario));
      const items = candidates.filter(o => coincideOrden(o, q, today));
      const hayOrdenes = fuente.hayOrdenes;
      const data=compactarCorteOrdenes(items,{counts:contarOrdenes(candidates),today,economy_visible:verEconomia(auth),hay_ordenes:hayOrdenes});
      const encodedChunks=Array.from({length:Math.ceil(data.items.length/50)},(_,i)=>compactarBloqueOrdenes(data.items.slice(i*50,(i+1)*50)));
      return congelarLectura({...data,encodedChunks,vence_ms:fuente.vence_ms,desde_ms:fuente.desde_ms});
      };
      return trace ? trace.measure('proyectar_comprimir',proyectarComprimir) : proyectarComprimir();
      },opciones);
  };
  // Arranque (sprint 3 de P7): el corte con los filtros por defecto, con y sin economía, antes de aceptar peticiones.
  app.calentadoresLectura?.push(async c=>{
    const q=filtrosConsulta.parse({});
    for(const economia of [true,false])await corteCompartido(c,{user_id:null,grants:[{permission:'ordenes.leer',scope:'laboratorio'},
      ...(economia?[{permission:'ordenes.economia',scope:'laboratorio'}]:[])]},q);
  });
  command('/api/v1/tablero/ordenes/consultas', {
    name: 'consultarOrdenes', permissions: LEER, schema: filtrosConsulta, isolation: 'repeatable-read',
    authorize: ({auth, body}) => {if (body.cobranza !== 'all' && !verEconomia(auth)) throw new ApiError(403, 'NO_AUTORIZADO');},
    receipt: receiptFrom({operation_id: uuid, consulta_id: uuid, corte: z.string(), expires_at: z.string(), calculado_en: z.string()}),
    execute: async ({client: c, auth, body: q, key}) => {
      const trace=crearTrazaFases('orders_cut');
      try {
      // LIS-30: `calculado_en` es la hora de la instantánea del corte (hasta 30 s antes; exacta para quien acaba de escribir).
      const meta={};
      const compact=await corteCompartido(c,auth,q,trace,{...opcionesLista(config,auth.user_id),meta});
      const calculado_en=meta.calculado_en??new Date().toISOString();
      trace?.mark('resolver_corte');
      let cut;
      if(CORTE_BLOQUES_POR_ACTOR)cut=await guardarConsulta(c, config, auth, 'ordenes', q, {...compact,chunkSize:50,encodeChunk:compactarBloqueOrdenes,trace});
      else {
        // Sprint 4b: una versión por corte compartido; el primer actor la persiste y los demás solo la referencian.
        const version=versionDeCorte(compact,'ordenes');
        await persistirVersionLectura(c,config,version);
        trace?.mark('persistir_version');
        limpiarVersionesLectura(c,pool,config,version.id);
        cut=await guardarConsulta(c, config, auth, 'ordenes', q, {summary:compact.summary,bloques:{id:version.id,total:version.total},trace});
      }
      trace?.mark('guardar_consulta');
      return {status: 201, result: {operation_id: key, ...cut, calculado_en}};
      } finally {trace?.finish();}
    },
  });

  // Resumen del panel (P7 frescura, decisión de David 2026-10-17): una foto compartida por faceta de economía y día, con
  // atraso de hasta 1 minuto; el refrescador de lecturas la renueva por temporizador. Mismo cálculo que la lista de 60 días;
  // vence también cuando una orden entregada o cancelada sale de esa ventana.
  const leerResumenOrdenes=crearCacheLectura({nombre:'resumen_ordenes',limite:4,frescuraMs:config.frescura.panelMs,
    vigencia:value=>value.vence_ms,vigenciaDesde:value=>value.desde_ms,refrescables:app.lecturasRefrescables??null,
    calcular:async(c,{economia,today})=>{
      const calendario=await leerCalendarioPlazos(c,config,today);
      const bounds=(await c.query(`SELECT
        (extract(epoch FROM min(coalesce(delivered_at,cancelled_at)+make_interval(days=>$2)) FILTER(WHERE coalesce(delivered_at,cancelled_at)>clock_timestamp()-make_interval(days=>$2)))*1000)::text AS vence,
        (extract(epoch FROM max(coalesce(delivered_at,cancelled_at)+make_interval(days=>$2)) FILTER(WHERE coalesce(delivered_at,cancelled_at)<=clock_timestamp()-make_interval(days=>$2)))*1000)::text AS desde
        FROM order_admin WHERE laboratory_id=$1`,[config.labId,60])).rows[0];
      const rows=(await listaOrdenes(c,config,60)).rows;
      const hayOrdenes=rows.length>0||await hayOrdenesRegistradas(c,config);
      const items=rows.map(r=>{const {publico,economico}=separarHechosOrden(r);return proyectarHechosOrden(publico,economico,economia,today,config.laboratoryTimezone,calendario);});
      const centavos = v => {const [entero,decimal=''] = String(v).split('.'); return BigInt(entero)*100n+BigInt(decimal.padEnd(2,'0'));};
      const saldo = economia ? items.reduce((a,o)=>a+centavos(o.economy?.balance ?? o.economy?.amount ?? '0'),0n) : null;
      return congelarLectura({today,hay_ordenes:hayOrdenes,economy_visible:economia,
        counts:contarOrdenes(items),saldo:saldo===null ? null : `${saldo/100n}.${String(saldo%100n).padStart(2,'0')}`,
        vencido:economia ? items.filter(o=>o.economy?.payment_status==='vencido').length : null,
        vence_ms:bounds.vence===null?Infinity:Math.floor(Number(bounds.vence))-1,desde_ms:bounds.desde===null?-Infinity:Math.ceil(Number(bounds.desde))+1});
    }});
  // actualizar=1 (recarga manual del panel): lectura exacta al momento; recalcula solo si algo cambió desde la última foto.
  read('/api/v1/tablero/ordenes/resumen', LEER, async (c,req,auth) => {
    const q = parse(z.strictObject({actualizar: z.literal('1').optional()}),req.query ?? {});
    const meta = {};
    const {vence_ms:_v,desde_ms:_d,...resumen} = await leerResumenOrdenes(c,{lab:config.labId,tz:config.laboratoryTimezone,
      economia:verEconomia(auth),today:await labToday(c,config)},undefined,{exacta:q.actualizar==='1',meta});
    return {...resumen,calculado_en:meta.calculado_en ?? new Date().toISOString()};
  });

  read('/api/v1/tablero/ordenes/opciones', LEER, async (c) => {
    const dentists = (await c.query('SELECT d.id,d.display_name AS name,dp.code FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 ORDER BY d.display_name', [config.labId])).rows;
    const customers = (await c.query(`SELECT cu.id,cu.display_name AS name,cu.kind,cp.code,cp.status FROM customers cu
      LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 ORDER BY cu.display_name`, [config.labId])).rows;
    const sites = (await c.query('SELECT id,code,display_name AS name FROM sites WHERE laboratory_id=$1 AND active ORDER BY code', [config.labId])).rows;
    return {dentists, customers, sites};
  });

  read('/api/v1/tablero/ordenes/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const today = await labToday(c, config), calendario = await leerCalendarioPlazos(c, config, today);
    const row = (await c.query(`${BASE_SQL} WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, id])).rows[0];
    if (!row) throw new ApiError(404, 'NO_ENCONTRADO');
    const units = (await c.query(`SELECT pu.id,pu.code,pu.work_id,pu.status,pu.quality_status,pu.node_ordinal,${isoText('pu.entered_at')} AS entered_at,
      s.code AS station_code,s.label AS station_label,s.kind AS station_kind,r.code AS route_code,pu.route_version,pu.revision::text AS revision
      FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      JOIN production_routes r ON (r.laboratory_id,r.id)=(pu.laboratory_id,pu.route_id)
      WHERE pu.laboratory_id=$1 AND pu.order_id=$2 ORDER BY pu.unit_number`, [config.labId, id])).rows;
    const reviews = (await c.query(`SELECT r.outcome,r.observations,r.priority,r.committed_due_date::text AS committed_due_date,${isoText('r.at')} AS at,u.display_name AS actor
      FROM order_reviews r JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.actor_id) WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY r.at`, [config.labId, id])).rows;
    const deliveries = (await c.query(`SELECT d.id,${isoText('d.delivered_at')} AS delivered_at,d.received_by,d.evidence,d.source,u.display_name AS actor,
      (SELECT array_agg(pu.code ORDER BY pu.unit_number) FROM order_delivery_units du JOIN production_units pu ON (pu.laboratory_id,pu.id)=(du.laboratory_id,du.unit_id)
       WHERE du.laboratory_id=d.laboratory_id AND du.delivery_id=d.id) AS units
      FROM order_deliveries d JOIN users u ON (u.laboratory_id,u.id)=(d.laboratory_id,d.actor_id) WHERE d.laboratory_id=$1 AND d.order_id=$2 ORDER BY d.delivered_at`, [config.labId, id])).rows;
    const reservations = (await c.query(`SELECT sr.id,s.code AS sku_code,s.display_name AS sku_name,sr.quantity::text AS quantity,sr.fulfilled::text AS fulfilled,sr.unit,sr.status,sr.work_id
      FROM stock_reservations sr JOIN skus s ON (s.laboratory_id,s.id)=(sr.laboratory_id,sr.sku_id) WHERE sr.laboratory_id=$1 AND sr.order_id=$2 ORDER BY s.code`, [config.labId, id])).rows;
    // D1: demanda vigente de cada trabajo (055, inventory_work_demand: la misma que se reserva, con la resolución autorizada
    // aplicada). Solo sus líneas; lo que cubre material entregado por resolver no se reserva. Antes de aprobar no compromete
    // existencia.
    const demand = (await c.query(`SELECT w.id AS work_id,w.position,s.code AS sku_code,s.display_name AS sku_name,d.quantity::text AS quantity,d.unit
      FROM works w CROSS JOIN LATERAL inventory_work_demand(w.laboratory_id,w.id) d
      JOIN skus s ON (s.laboratory_id,s.id)=(w.laboratory_id,d.sku_id)
      WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL AND d.kind='linea' ORDER BY w.position,s.code`, [config.labId, id])).rows;
    const counts = (await c.query(`SELECT (SELECT count(*) FROM order_notes WHERE laboratory_id=$1 AND order_id=$2 AND status<>'archivada')::int AS notes,
      (SELECT count(*) FROM attachments WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2 AND withdrawn_at IS NULL)::int AS files`, [config.labId, id])).rows[0];
    const cancelacion = row.cancelled_at ? (await c.query(`SELECT u.display_name AS actor FROM order_admin oa JOIN users u ON (u.laboratory_id,u.id)=(oa.laboratory_id,oa.cancelled_by)
      WHERE oa.laboratory_id=$1 AND oa.order_id=$2`, [config.labId, id])).rows[0] : null;
    // «Lo que deja la clínica» (HR-1): piezas logísticas de la revisión vigente con el destino que Logística registró; no son detalle
    // clínico y se leen con el mismo permiso del detalle (ordenes.leer), igual que lo ve Logística en el despacho.
    const material_dejado = (await materialPorOrden(c, config, [id])).get(id).map(p => ({item_no: p.item_no, label: p.label, other_text: p.other_text,
      outcome: p.outcome ?? null, corregido: p.corregido, trabajos: p.trabajos}));
    const deCaptura = row.capture_schema === 'captura-v1';
    const detail = {...proyectar(row, auth, today, config.laboratoryTimezone, calendario), units, reviews, deliveries, reservations, demand, material_dejado, counts,
      cancellation: row.cancelled_at ? {at: row.cancelled_at, reason: row.cancel_reason, actor: cancelacion?.actor ?? null} : null,
      clinical_details: {status: 'pending_read_policy'}, puede: {
        revisar: labScope(auth, 'ordenes.revisar'), gestionar: labScope(auth, 'ordenes.gestionar'), entregar: labScope(auth, 'ordenes.gestionar') || labScope(auth, 'logistica.operar'),
        // AUD-04: tampoco una orden que llegó alguna vez a Terminada (terminated_at), aunque haya vuelto a producción.
        // Una orden de Captura se cancela y vuelve a revisión desde su página (exigirAccionDelTablero).
        cancelar: !deCaptura && labScope(auth, 'ordenes.cancelar') && !row.cancelled_at && !row.delivered_at && row.estado_general !== 'terminada' && !row.terminated_at,
        // AUD-06 (T19): regresar a revisión una orden devuelta por error.
        regresar_revision: !deCaptura && labScope(auth, 'ordenes.administrar') && !row.cancelled_at && row.review_status === 'requiere_correccion'}};
    if (verEconomia(auth)) {
      detail.economy.price_lines = (await c.query(`SELECT pl.work_id,cv.display_name,pl.quantity::text AS quantity,pl.unit_price::text AS unit_price,pl.line_amount::text AS line_amount
        FROM order_price_lines pl JOIN works w ON (w.laboratory_id,w.id)=(pl.laboratory_id,pl.work_id)
        JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
        WHERE pl.laboratory_id=$1 AND pl.order_id=$2 ORDER BY w.position`, [config.labId, id])).rows;
    }
    return detail;
  });

  read('/api/v1/tablero/ordenes/:id/actividad', [...LEER, 'produccion.leer'], async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    if (!(await c.query('SELECT 1 FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rowCount) throw new ApiError(404, 'NO_ENCONTRADO');
    const items = (await c.query(`SELECT e.id,e.kind,e.type,e.title,e.detail,${isoText('e.at')} AS at,u.display_name AS actor,s.label AS station,e.data
      FROM order_events e LEFT JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
      LEFT JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.station_id)
      WHERE e.laboratory_id=$1 AND e.order_id=$2 ORDER BY e.at DESC,e.id DESC LIMIT 501`, [config.labId, id])).rows;
    const visibles = items.slice(0, 500);
    return {items: verEconomia(auth) ? visibles : visibles.map(eventoSinImportes), truncated: items.length > 500};
  });

  read('/api/v1/tablero/ordenes/:id/cotizacion', ['ordenes.revisar'], async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const order = await cargarOrden(c, config, id);
    const quote = await cotizarOrden(c, config, order);
    const priority = order.priority;
    const sugerida = await sugerirCompromiso(c, config, id, priority);
    const credito = (await currentSettings(c, config, 'finanzas.credito'))?.payload ?? null;
    const today = await labToday(c, config);
    // overdue_charges: cargos del cliente con saldo y vencidos. AUD-72 (David, 2026-10-08): sin lo por decidir (orden cancelada
    // antes de producción con saldo y sin decisión «se cobra»; porDecidir, AUD-59 y AUD-69), que no es deuda vencida mientras
    // cobranza no decida, como en AUD-68; con «se cobra» vuelve a contar desde ese instante. Al aprobar rige lo mismo.
    const cliente = order.customer_id ? (await c.query(`SELECT cp.status,cp.credit_limit::text AS credit_limit,cp.credit_days,
      (SELECT coalesce(sum(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
        -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)),0)
       FROM charges ch WHERE ch.laboratory_id=cp.laboratory_id AND ch.customer_id=cp.customer_id)::text AS balance,
      (SELECT count(*) FROM charges ch WHERE ch.laboratory_id=cp.laboratory_id AND ch.customer_id=cp.customer_id AND ch.due_date<$3::date
        AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
          +coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)
        AND NOT ${porDecidir('ch.laboratory_id', 'ch.order_id', 'ch.id')})::int AS overdue_charges,
      (SELECT coalesce(sum(s.balance),0) FROM (SELECT ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
          -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0) AS balance
        FROM charges ch WHERE ch.laboratory_id=cp.laboratory_id AND ch.customer_id=cp.customer_id AND ${porDecidir('ch.laboratory_id', 'ch.order_id', 'ch.id')}) s
       WHERE s.balance>0)::numeric(14,2)::text AS por_decidir
      FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.customer_id=$2`, [config.labId, order.customer_id, today])).rows[0] ?? null : null;
    const rutas = (await c.query(`SELECT w.id AS work_id,w.position,r.route_id,pr.code AS route_code,pr.name AS route_name,pl.code AS line_code,
      EXISTS(SELECT 1 FROM route_versions rv WHERE rv.laboratory_id=pr.laboratory_id AND rv.route_id=pr.id AND rv.status='publicada') AS published
      FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      LEFT JOIN catalog_item_routing r ON (r.laboratory_id,r.catalog_item_id)=(v.laboratory_id,v.catalog_item_id)
      LEFT JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(r.laboratory_id,r.route_id)
      LEFT JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [config.labId, id])).rows;
    const economia = verEconomia(auth);
    // pending_settings: ámbitos sin configurar que impiden aprobar (H-26). manual_amount_allowed: el importe manual solo se
    // acepta si falta algún precio (FIN-16 d; H-24; AUD-28). missing_prices dice qué concepto no tiene precio (su trabajo,
    // o trabajo agregado al corregir, y su variante), también a quien no ve importes (AUD-28).
    // AUD-88 (David, 2026-10-08): `por_decidir`, el saldo por decidir del cliente (cargos de órdenes canceladas antes de producción
    // con saldo y sin «se cobra»; todo su saldo, vencido o no), es un importe: solo a quien ve la economía. Es informativo: no
    // bloquea ni cambia la política de crédito (AUD-72).
    return {order_id: id, review_status: order.review_status, revision: order.revision_text, priority, suggested_committed_due_date: sugerida,
      capture_schema: order.capture_schema ?? null,
      routes: rutas, customer: cliente ? {status: cliente.status, overdue_charges: cliente.overdue_charges,
        ...(economia ? {balance: cliente.balance, credit_limit: cliente.credit_limit, por_decidir: cliente.por_decidir} : {}), credit_days: cliente.credit_days} : null,
      credit_policy: credito, pending_settings: [...await ajustesPendientes(c, config), ...(credito ? [] : ['finanzas.credito'])],
      manual_amount_allowed: quote.missing_prices.length > 0 && order.capture_schema !== 'captura-v1',
      pricing: economia ? quote : {visible: false, missing_prices: quote.missing_prices}};
  });

  // Rutas de los trabajos para revisar o incorporar (bloque D, opción c): la propuesta del catálogo y las alternas vigentes
  // que declaró el laboratorio para cada variante (activas y con versión publicada). Un trabajo ya incorporado muestra su UP,
  // la ruta con que entró y, si se ajustó, la ruta original y el motivo.
  read('/api/v1/tablero/ordenes/:id/rutas', ['ordenes.revisar'], async (c, req) => {
    const {id} = parse(idParam, req.params);
    const order = await cargarOrden(c, config, id);
    const works = (await c.query(`SELECT w.id AS work_id,w.position,cv.display_name,v.catalog_item_id,r.route_id,pr.code AS route_code,pr.name AS route_name,
      pl.code AS line_code,pl.label AS line_label,(SELECT rv.version FROM route_versions rv WHERE rv.laboratory_id=pr.laboratory_id AND rv.route_id=pr.id AND rv.status='publicada') AS published_version,
      pu.code AS unit_code,pur.code AS unit_route_code,adj.reason AS adjustment_reason,adjc.code AS adjustment_catalog_route
      FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
      LEFT JOIN catalog_item_routing r ON (r.laboratory_id,r.catalog_item_id)=(v.laboratory_id,v.catalog_item_id)
      LEFT JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(r.laboratory_id,r.route_id)
      LEFT JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(w.laboratory_id,w.id)
      LEFT JOIN production_routes pur ON (pur.laboratory_id,pur.id)=(pu.laboratory_id,pu.route_id)
      LEFT JOIN work_route_adjustments adj ON (adj.laboratory_id,adj.work_id)=(w.laboratory_id,w.id)
      LEFT JOIN production_routes adjc ON (adjc.laboratory_id,adjc.id)=(adj.laboratory_id,adj.catalog_route_id)
      WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [config.labId, id])).rows;
    const alternas = (await c.query(`SELECT a.id,a.catalog_item_id,a.route_id,r.code,r.name,pl.code AS line_code,pl.label AS line_label,a.reason,
      (SELECT rv.version FROM route_versions rv WHERE rv.laboratory_id=r.laboratory_id AND rv.route_id=r.id AND rv.status='publicada') AS published_version
      FROM catalog_item_route_alternates a JOIN production_routes r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.route_id)
      JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      WHERE a.laboratory_id=$1 AND a.retired_at IS NULL AND r.active AND a.catalog_item_id=ANY($2::uuid[]) ORDER BY r.code`,
    [config.labId, [...new Set(works.map(w => w.catalog_item_id))]])).rows.filter(a => a.published_version !== null);
    return {order_id: id, revision: order.revision_text, review_status: order.review_status, incorporation_status: order.incorporation_status,
      works: works.map(w => ({work_id: w.work_id, position: w.position, display_name: w.display_name, catalog_item_id: w.catalog_item_id,
        incorporated: w.unit_code !== null,
        catalog: w.route_id ? {route_id: w.route_id, code: w.route_code, name: w.route_name, line_code: w.line_code, line_label: w.line_label,
          published: w.published_version !== null} : null,
        alternates: w.unit_code !== null ? [] : alternas.filter(a => a.catalog_item_id === w.catalog_item_id)
          .map(a => ({alternate_id: a.id, route_id: a.route_id, code: a.code, name: a.name, line_code: a.line_code, line_label: a.line_label,
            published_version: a.published_version, reason: a.reason})),
        unit: w.unit_code === null ? null : {code: w.unit_code, route_code: w.unit_route_code,
          adjustment: w.adjustment_reason === null ? null : {catalog_route_code: w.adjustment_catalog_route, reason: w.adjustment_reason}}}))};
  });

  // AUD-115 (David, 2026-10-08): el aviso «Orden … regresada a revisión» (AUD-105, T19) queda resuelto cuando la orden se aprueba o
  // se devuelve otra vez, con el mecanismo de AUD-96 (marcarLeidoParaTodos): leído para todos, también para quien reciba el
  // permiso después; no se borra nada. Solo los avisos de esa orden.
  const resolverRegresoARevision = (c, orderId) => marcarLeidoParaTodos(c, config, {kind: 'orden.regresada_revision', entity: 'orden', entityId: orderId});

  command('/api/v1/tablero/ordenes/:id/revision', {
    name: 'revisarOrden', params: idParam, permissions: ['ordenes.revisar'],
    schema: z.strictObject({expected_revision: revision, observations: textoCaptura(4000, mensajeObservacionesLargas).min(1)}),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), review_status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const order = await cargarOrden(c, config, params.id, {lock: true});
      revisionEsperada(order, body.expected_revision);
      if (order.review_status === 'revisada_conforme') fail(409, 'YA_APROBADA', 'la orden ya fue aprobada');
      // AUD-06 (David, 2026-10-06; R-187): se devuelve solo desde «En revisión»; una orden ya devuelta no se devuelve otra vez.
      if (order.review_status !== 'en_revision') fail(409, 'TRANSICION_INVALIDA', `la orden ${order.folio} ya está devuelta: espera la corrección`);
      exigirOrdenDelTablero(order);
      await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,observations,actor_id,operation_id) VALUES($1,$2,$3,'requiere_correccion',$4,$5,$6)`,
        [config.labId, randomUUID(), params.id, body.observations, auth.user_id, key]);
      await c.query(`UPDATE order_admin SET review_status='requiere_correccion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`, [config.labId, params.id]);
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'revision_con_observaciones', title: 'Revisión: requiere corrección', detail: body.observations});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: params.id, action: 'revision_requiere_correccion'});
      await resolverRegresoARevision(c, params.id);
      await notify(c, config, {kind: 'orden.requiere_correccion', severity: 'advertencia', module: 'orden', title: `Orden ${order.folio} requiere corrección`,
        body: body.observations.slice(0, 200), entity: 'orden', entityId: params.id, audience: 'ordenes.leer'});
      return {status: 200, result: {operation_id: key, order_id: params.id, review_status: 'requiere_correccion'}};
    },
  });

  command('/api/v1/tablero/ordenes/:id/aprobacion', {
    name: 'aprobarOrden', params: idParam, permissions: ['ordenes.revisar'],
    schema: z.strictObject({expected_revision: revision, priority: prioridad, committed_due_date: isoDate, site_id: uuid.nullable().optional().default(null),
      manual_amount: importeManual.optional(), manual_reason: motivoCaptura().min(1).optional(), incorporar: z.boolean().optional().default(false),
      rutas: z.array(z.strictObject({work_id: uuid, route_id: uuid, reason: motivoCaptura().min(1).optional()})).max(50).optional()})
      .refine(v => (v.manual_amount === undefined) === (v.manual_reason === undefined), 'importe manual exige motivo'),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), folio: z.string(), amount: z.string().nullable(), charge_folio: z.string().nullable(),
      due_date: z.string().nullable(), anticipos_aplicados: z.string(), units: z.array(z.object({unit_code: z.string(), station: z.string()})),
      reservations: z.object({reservadas: z.number(), faltantes: z.number(), en_curso: z.number(), lineas: z.number()})}),
    authorize: async ({auth, body}) => {
      if (body.manual_amount !== undefined && !verEconomia(auth)) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    execute: async ({client: c, auth, key, params, body}) => {
      if (body.manual_amount !== undefined) validarImporteManual(body.manual_amount);
      const order = await cargarOrden(c, config, params.id, {lock: true});
      revisionEsperada(order, body.expected_revision);
      if (order.review_status === 'revisada_conforme') fail(409, 'YA_APROBADA', 'la orden ya fue aprobada');
      // AUD-06 (David, 2026-10-06; R-187): se aprueba solo desde «En revisión»: una orden devuelta espera su corrección (o que
      // Administración la regrese a revisión, T19).
      if (order.review_status !== 'en_revision') {
        fail(409, 'TRANSICION_INVALIDA', `la orden ${order.folio} está devuelta: se aprueba cuando se corrige o cuando Administración la regresa a revisión`);
      }
      exigirOrdenDelTablero(order);
      if (!order.customer_id) fail(409, 'CLIENTE_REQUERIDO', 'la orden no tiene cliente responsable (contrato v1)');
      const today = await labToday(c, config);
      if (body.committed_due_date < today) fail(422, 'DATOS_INVALIDOS', 'la fecha compromiso no puede ser anterior a hoy');
      // H-26 (REQ-12): sin reglas de precio ni estados del cliente configurados no se aprueba (nada se aplica por omisión).
      const pendientes = await ajustesPendientes(c, config);
      if (pendientes.length) fail(409, 'CONFIGURACION_PENDIENTE', `el laboratorio no ha configurado ${pendientes.join(' ni ')} (Configuración)`);
      // A1 (auditoría a6d120d): la cuenta del cliente (la que bloquean pagos y notas de crédito) y su perfil se bloquean antes de
      // leer su estado y sus vencidos; el cargo de la orden toma después la misma cuenta. Orden: orden → cuenta → perfil.
      await bloquearCuenta(c, config, order.customer_id);
      const perfil = (await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2 FOR SHARE', [config.labId, order.customer_id])).rows[0];
      const estados = (await currentSettings(c, config, 'clientes.estados'))?.payload;
      if (perfil && estados?.[perfil.status]?.bloquea_aprobacion) fail(409, 'CLIENTE_BLOQUEADO', `cliente en estado ${perfil.status}`);
      const credito = (await currentSettings(c, config, 'finanzas.credito'))?.payload;
      if (!credito) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado finanzas.credito');
      // «Bloquear con vencido». AUD-72 (David, 2026-10-08): lo por decidir (orden cancelada antes de producción con saldo y sin
      // decisión «se cobra», AUD-59 y AUD-69) no es deuda vencida mientras cobranza no decida: no bloquea la aprobación, como en
      // AUD-68. Cualquier otro cargo vencido sigue bloqueando, y el de «se cobra» vuelve a bloquear desde la decisión.
      if (credito.bloquear_con_vencido) {
        const vencido = (await c.query(`SELECT 1 FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.due_date<$3::date
          AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
            +coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)
          AND NOT ${porDecidir('$1', 'ch.order_id', 'ch.id')} LIMIT 1`,
          [config.labId, order.customer_id, today])).rowCount;
        if (vencido) fail(409, 'CLIENTE_CON_VENCIDO', 'el cliente tiene cargos vencidos y la política bloquea nuevas aprobaciones');
      }
      if (body.site_id && !(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active', [config.labId, body.site_id])).rowCount) fail(422, 'DATOS_INVALIDOS', 'sede inexistente');
      const quote = await cotizar(c, config, params.id);
      let amount = quote.total, source = 'lista';
      if (body.manual_amount !== undefined) {
        // FIN-16 (d) (David, 2026-10-05) y AUD-28 (David, 2026-10-06; R7): el importe manual se conserva también en producción,
        // sin rama por entorno, con sus límites: solo cuando falta un precio (H-24, REQ-07), con motivo (el esquema lo exige),
        // con permiso de economía (authorize) y en la bitácora (importe, motivo y conceptos sin precio). Con todos los precios
        // manda la lista y se conserva su desglose. AUD-27: un importe manual de 0 aprueba la orden sin cargo.
        if (!quote.missing_prices.length) {
          fail(409, 'IMPORTE_MANUAL_NO_PERMITIDO', 'todos los trabajos tienen precio de lista: el importe manual solo se acepta cuando falta un precio');
        }
        amount = body.manual_amount; source = 'manual';
      } else if (amount === null) {
        // AUD-55 (David, 2026-10-07): quien no ve la economía de las órdenes no puede fijar el importe manual (AUD-28): el rechazo
        // le dice quién la aprueba, con el mismo texto que la revisión en la web. Quien la ve conserva el texto de siempre.
        // V-080: los dos textos de la SPEC (con y sin economía).
        fail(409, 'PRECIOS_PENDIENTES', textoPreciosFaltantes({conceptos: nombresSinPrecio(quote.missing_prices).join(', ').slice(0, 2000),
          n: quote.missing_prices.length, economia: verEconomia(auth)}));
      }
      await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,observations,priority,committed_due_date,actor_id,operation_id)
        VALUES($1,$2,$3,'conforme',$4,$5,$6,$7,$8)`, [config.labId, randomUUID(), params.id, body.manual_reason ?? null, body.priority, body.committed_due_date, auth.user_id, key]);
      for (const line of quote.lines) {
        await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,work_id,catalog_item_id,quantity,unit_price,line_amount) VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [config.labId, params.id, line.work_id, line.catalog_item_id, line.quantity, source === 'lista' ? line.unit_price : null, source === 'lista' ? line.line_amount : null]);
      }
      await c.query(`UPDATE order_admin SET review_status='revisada_conforme',priority=$3,committed_due_date=$4,site_id=$5,amount=$6,amount_source=$7,
        price_list_id=$8,discount_pct=$9,approved_at=clock_timestamp(),approved_by=$10,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,
        [config.labId, params.id, body.priority, body.committed_due_date, body.site_id, amount, source, quote.price_list_id, quote.discount_pct, auth.user_id]);
      let cargo = null;
      if (Number(amount) > 0) cargo = await crearCargoDeOrden(c, config, {orderId: params.id, customerId: order.customer_id, folio: order.folio, amount, actor: auth.user_id, operation: key});
      // Decisión 35 (David, 2026-10-21; R-178, CA-178): la ruta heredada ya no emite `orden_enviada` al crear; la demanda nace
      // aquí, al aprobar, con la forma de la aceptación de Captura. La orden que ya lo trae (anterior a la decisión) no lo repite.
      await emitirDemandaAlAprobar(c, config, {orderId: params.id, order, actor: auth.user_id, key});
      // D1 (David, 2026-10-04): la reserva de material nace al aprobar. Lo que Inventarios aún procesa lo reservará al procesarlo.
      const reservas = await reservarAlAprobar(c, config, {orderId: params.id});
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'orden_aprobada', title: 'Orden aprobada (revisión conforme)',
        detail: `Compromiso ${fechaDiaTexto(body.committed_due_date)} · prioridad ${body.priority}`, data: {amount_source: source, ...(cargo ? {charge: cargo.folio} : {}),
          reservas: {reservadas: reservas.reservadas, faltantes: reservas.faltantes, en_curso: reservas.en_curso}}});
      // AUD-28: con importe manual, la bitácora guarda también su motivo y qué conceptos no tenían precio (el importe, `amount`,
      // solo lo ve quien tiene la economía de las órdenes; el motivo ya se lee en las revisiones de la orden).
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: params.id, action: 'orden_aprobada',
        data: {amount, amount_source: source, charge: cargo?.folio ?? null, priority: body.priority, committed_due_date: body.committed_due_date,
          ...(source === 'manual' ? {manual_reason: body.manual_reason, sin_precio: conceptosSinPrecio(quote.missing_prices)} : {}),
          reservas: {reservadas: String(reservas.reservadas), faltantes: String(reservas.faltantes), en_curso: String(reservas.en_curso)}}});
      await notify(c, config, {kind: 'orden.aprobada', module: 'orden', title: `Orden ${order.folio} aprobada`, body: `Compromiso ${fechaDiaTexto(body.committed_due_date)}`,
        entity: 'orden', entityId: params.id, audience: 'produccion.leer'});
      await resolverRegresoARevision(c, params.id);
      let units = [];
      if (body.incorporar) units = await incorporar(c, auth, key, params.id, body.rutas);
      // El importe congelado solo a quien ve la economía de las órdenes (SPEC §3.3.1; H-07): Coordinación aprueba sin verlo y
      // el acuse le nombra el cargo sin su importe, como el aviso de la web.
      return {status: 200, result: {operation_id: key, order_id: params.id, folio: order.folio, amount: verEconomia(auth) ? amount : null, charge_folio: cargo?.folio ?? null,
        due_date: cargo?.due_date ?? null, anticipos_aplicados: String(cargo?.anticipos_aplicados.length ?? 0), units, reservations: reservas}};
    },
  });

  // AUD-06 (David, 2026-10-06; T19 de la SPEC): si el laboratorio devolvió una orden por error, Administración la regresa a revisión
  // (`ordenes.administrar`, 072) con motivo; queda en la actividad (evento estado_corregido) y en la bitácora. Solo desde «Devuelta».
  // AUD-105 (David, 2026-10-08): además, aviso interno «Orden … regresada a revisión» con el motivo para quien revisa órdenes
  // (ordenes.revisar), con su regla propia en el catálogo de avisos (orden.regresada_revision). Nada a la clínica ni fuera del
  // laboratorio: es un aviso del panel interno.
  command('/api/v1/tablero/ordenes/:id/regreso-revision', {
    name: 'regresarRevisionOrden', params: idParam, permissions: ['ordenes.administrar'],
    schema: z.strictObject({expected_revision: revision, reason: motivoCaptura().min(1)}),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), review_status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const order = await cargarOrden(c, config, params.id, {lock: true});
      exigirAccionDelTablero(order, 'regresa a revisión');
      revisionEsperada(order, body.expected_revision);
      if (order.review_status !== 'requiere_correccion') {
        fail(409, 'TRANSICION_INVALIDA', `solo una orden devuelta regresa a revisión (la orden ${order.folio} está ${order.review_status === 'en_revision' ? 'en revisión' : 'aprobada'})`);
      }
      const rev = (await c.query(`UPDATE order_admin SET review_status='en_revision',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text AS r`,
        [config.labId, params.id])).rows[0].r;
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'estado_corregido', title: 'Devolución anulada: regresa a revisión',
        detail: body.reason, data: {from: 'requiere_correccion', to: 'en_revision'}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: params.id, action: 'orden_regresada_a_revision',
        data: {folio: order.folio, reason: body.reason}});
      await notify(c, config, {kind: 'orden.regresada_revision', module: 'orden', title: `Orden ${order.folio} regresada a revisión`, body: body.reason,
        entity: 'orden', entityId: params.id, audience: 'ordenes.revisar'});
      return {status: 200, result: {operation_id: key, order_id: params.id, review_status: 'en_revision', revision: rev}};
    },
  });

  // D2 (a) (David, 2026-10-04): Coordinación cancela una orden abandonada (ordenes.cancelar), con motivo. Libera sus reservas con
  // acción registrada, deja por resolver el material entregado (causa «cancelacion») y avisa a Almacén en el momento; si la
  // orden ya tiene cargo, avisa a Finanzas, que decide la nota de crédito (el cargo no cambia aquí). Nada se libera solo.
  // D27, opción 1 (David, 2026-10-05): también se cancela una orden en producción. Sus unidades en flujo o listas pasan a
  // «cancelada» (salen del tablero, de Calidad y de Logística, con su historia), sus retrabajos abiertos se cancelan, sus partidas
  // de envíos abiertos salen del envío y el destajo de lo hecho se paga normal. Las unidades entregadas no se tocan. Una orden
  // entregada no se cancela, ni una «Terminada» (R-192, DEC-CAP-37: todas sus unidades listas o entregadas).
  command('/api/v1/tablero/ordenes/:id/cancelacion', {
    name: 'cancelarOrden', params: idParam, permissions: ['ordenes.cancelar'],
    schema: z.strictObject({expected_revision: revision, reason: motivoCaptura().min(1)}),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), folio: z.string(), status: z.string(), revision: z.string(),
      reservations_cancelled: z.array(z.object({sku_code: z.string(), quantity: z.string(), unit: z.string(), status: z.string(), position: z.number()})),
      material_to_resolve: z.array(z.object({position: z.number(), sku_code: z.string(), quantity: z.string(), unit: z.string()})),
      charge_folio: z.string().nullable(), credit_note: z.object({folio: z.string(), amount: z.string().nullable()}).nullable(),
      units_cancelled: z.array(z.object({code: z.string(), status: z.string(), station: z.string(), station_kind: z.string()})),
      reworks_cancelled: z.array(z.string()), shipments: z.array(z.object({unit: z.string(), shipment: z.string()}))}),
    execute: async ({client: c, auth, key, params, body}) => {
      // H-43: los envíos de sus partidas antes que la orden y sus unidades (orden de bloqueo de Logística).
      const enviosBloqueados = await bloquearEnviosDe(c, config, {orderId: params.id});
      const order = await cargarOrden(c, config, params.id, {lock: true});
      exigirAccionDelTablero(order, 'cancela');
      revisionEsperada(order, body.expected_revision);
      if (order.delivered_at) fail(409, 'TRANSICION_INVALIDA', 'una orden entregada no se cancela');
      // AUD-04 (David, 2026-10-06): una orden que llegó alguna vez a Terminada no se cancela, aunque una unidad lista haya vuelto a
      // producción (la base lo repite: guard_order_terminated_cancel, 072).
      if (await llegoATerminada(c, config, params.id)) {
        fail(409, 'ORDEN_TERMINADA', `la orden ${order.folio} llegó a terminada: ya no se cancela, aunque haya vuelto a producción`);
      }
      // D27: primero sus unidades en producción (y su salida de envíos abiertos y sus retrabajos), después el inventario y la orden.
      const up = await cancelarUnidadesDeOrden(c, config, {orderId: params.id, folio: order.folio, reason: body.reason, auth, key,
        incorporada: order.incorporation_status === 'incorporada', enviosBloqueados});
      const inv = await cancelarOrdenInventario(c, config, {orderId: params.id, folio: order.folio, reason: body.reason, auth, key});
      const rev = (await c.query(`UPDATE order_admin SET cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,cancel_operation_id=$5,revision=revision+1
        WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text AS r`, [config.labId, params.id, auth.user_id, body.reason, key])).rows[0].r;
      const cargo = (await c.query("SELECT id,folio,customer_id,created_by,operation_id FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden' ORDER BY created_at LIMIT 1",
        [config.labId, params.id])).rows[0] ?? null;
      // D28, opción 3 (David, 2026-10-05): si la orden no llegó a producción (sin unidades) y su cargo no tiene pagos, el saldo
      // queda en cero con una nota de crédito «orden cancelada» (DP7). Con pagos, o si llegó a producción, decide Finanzas (D27).
      // AUD-07 (David, 2026-10-06): antes, solo para el anticipo que aplicó el sistema al aprobar (crearCargoDeOrden: las
      // aplicaciones de la misma operación y de la misma persona que crearon el cargo), se desaplica lo que de él siga aplicado a
      // este cargo (aplicaciones negativas, nunca se borra nada) y vuelve a ser saldo a favor del cliente; si después ya no queda
      // nada aplicado, sale la nota automática por el saldo. Lo que aplicó una persona sigue como hoy: decide Finanzas (D28, por
      // decidir). Devolver dinero sigue siendo manual (FIN-04).
      let nota = null, desaplicados = [], sinNotaPorPermiso = false;
      if (cargo) {
        const conUnidades = (await c.query('SELECT EXISTS(SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2) AS x',
          [config.labId, params.id])).rows[0].x;
        if (!conUnidades) {
          await bloquearCuenta(c, config, cargo.customer_id);
          desaplicados = (await c.query(`SELECT a.payment_id,p.folio,least(coalesce(sum(a.amount) FILTER (WHERE a.operation_id=$3 AND a.applied_by=$4 AND a.amount>0),0),
              sum(a.amount))::numeric(14,2)::text AS amount
            FROM payment_applications a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id) WHERE a.laboratory_id=$1 AND a.charge_id=$2
            GROUP BY a.payment_id,p.folio,p.payment_number HAVING least(coalesce(sum(a.amount) FILTER (WHERE a.operation_id=$3 AND a.applied_by=$4 AND a.amount>0),0),sum(a.amount))>0
            ORDER BY p.payment_number`, [config.labId, cargo.id, cargo.operation_id, cargo.created_by])).rows;
          for (const d of desaplicados) {
            await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,-($5::numeric),$6,$7)',
              [config.labId, randomUUID(), d.payment_id, cargo.id, d.amount, auth.user_id, key]);
          }
          const saldo = (await c.query(`WITH ${SALDOS_CTE} SELECT applied::text AS applied,balance::text AS balance,balance>0 AS pendiente FROM saldos WHERE id=$2`,
            [config.labId, cargo.id])).rows[0];
          // P2-1 (David, 2026-12-08): «Solo alguien de Finanzas» emite la nota de crédito. Si quien cancela no puede acreditar
          // (cobranza y facturar, como «se acredita»), el saldo queda «por decidir» y Finanzas emite la nota o decide cobrarlo.
          sinNotaPorPermiso = Number(saldo.applied) === 0 && saldo.pendiente && !puedeEmitirNota(auth);
          if (Number(saldo.applied) === 0 && saldo.pendiente && !sinNotaPorPermiso) {
            const id = randomUUID();
            const folio = (await c.query(`INSERT INTO charge_credits(laboratory_id,id,charge_id,amount,reason,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)
              RETURNING folio`, [config.labId, id, cargo.id, saldo.balance, `Orden ${order.folio} cancelada antes de producción`.slice(0, 500), auth.user_id, key])).rows[0].folio;
            await comprobarSaldos(c);
            await avanzarCuenta(c, config, cargo.customer_id);
            nota = {folio, amount: saldo.balance};
          } else if (desaplicados.length) {
            await comprobarSaldos(c);
            await avanzarCuenta(c, config, cargo.customer_id);
          }
        }
      }
      const resumen = [inv.reservas.length ? `${inv.reservas.length} reserva(s) liberada(s): ${inv.reservas.map(r => `${r.sku_code} ${r.quantity} ${r.unit}`).join(', ')}` : null,
        inv.material.length ? `material entregado por resolver: ${inv.material.map(m => `trabajo ${m.position} ${m.sku_code} ${m.quantity} ${m.unit}`).join(', ')}` : null]
        .filter(Boolean).join(' · ');
      const unidadesTexto = up.units.length ? `${up.units.length} unidad(es) cancelada(s): ${up.units.map(u => `${u.code} (${u.station})`).join(', ')}` : null;
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'orden_cancelada', title: 'Orden cancelada',
        detail: [body.reason, unidadesTexto].filter(Boolean).join(' · ').slice(0, 1000),
        data: {reservas: inv.reservas.length, material: inv.material.length, ...(cargo ? {charge: cargo.folio} : {}),
          ...(up.units.length ? {units: up.units.map(u => u.code), reworks: up.reworks, shipments: up.shipments.map(s => s.shipment)} : {})}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: params.id, action: 'orden_cancelada',
        data: {folio: order.folio, reason: body.reason, reservations_cancelled: inv.reservas, material_to_resolve: inv.material, charge: cargo?.folio ?? null,
          credit_note: nota, anticipos_desaplicados: desaplicados.map(d => ({pago: d.folio, amount: d.amount})),
          units_cancelled: up.units.map(u => u.code), reworks_cancelled: up.reworks, shipments: up.shipments}});
      // Aviso inmediato a Almacén cuando la cancelación toca inventario (reservas liberadas o material por resolver).
      if (inv.reservas.length || inv.material.length) {
        await notify(c, config, {kind: 'inventario.orden_cancelada', severity: inv.material.length ? 'advertencia' : 'info', module: 'inventarios',
          title: `Orden ${order.folio} cancelada`.slice(0, 200), body: `${resumen}. Motivo: ${body.reason}`.slice(0, 2000), entity: 'orden', entityId: params.id,
          audience: 'inventario.surtir'});
      }
      if (cargo) {
        await notify(c, config, {kind: 'finanzas.orden_cancelada', severity: nota ? 'info' : 'advertencia', module: 'finanzas',
          title: `Orden ${order.folio} cancelada con cargo ${cargo.folio}`.slice(0, 200),
          body: `${desaplicados.length ? `El anticipo que el sistema aplicó al aprobar se desaplicó y vuelve a ser saldo a favor del cliente: ${desaplicados
            .map(d => `${d.folio} ${d.amount}`).join(', ')}. ` : ''}${nota ? `No llegó a producción y no ${desaplicados.length ? 'quedaron' : 'tenía'} pagos aplicados: la nota de crédito ${nota.folio} dejó el saldo en cero (${nota.amount}).`
            : sinNotaPorPermiso ? `No llegó a producción y no ${desaplicados.length ? 'quedaron' : 'tenía'} pagos aplicados: su saldo queda por decidir. Finanzas emite la nota de crédito («se acredita») o decide cobrarlo.`
            : desaplicados.length ? 'Queda lo que aplicó una persona: Finanzas decide si emite nota de crédito (total, parcial o ninguna).'
            : 'El cargo no cambió: Finanzas decide si emite nota de crédito (total, parcial o ninguna).'}${up.units.length
            ? ` La orden estaba en producción (${up.units.length} unidad(es)); el destajo de los pasos hechos se paga normal.` : ''} Motivo: ${body.reason}`.slice(0, 2000),
          entity: 'orden', entityId: params.id, audience: 'finanzas.cobranza'});
      }
      // D27: Logística sabe qué partidas salieron de sus envíos; Calidad, qué unidades y retrabajos dejaron su cola.
      if (up.shipments.length) {
        await notify(c, config, {kind: 'logistica.orden_cancelada', severity: 'advertencia', module: 'logistica',
          title: `Orden ${order.folio} cancelada: partidas retiradas de sus envíos`.slice(0, 200),
          body: `${up.shipments.map(s => `${s.unit} salió de ${s.shipment}`).join(', ')}. Motivo: ${body.reason}`.slice(0, 2000), entity: 'orden', entityId: params.id,
          audience: 'logistica.operar'});
      }
      const enCalidad = up.units.filter(u => u.station_kind === 'calidad');
      if (enCalidad.length || up.reworks.length) {
        await notify(c, config, {kind: 'calidad.orden_cancelada', severity: 'info', module: 'calidad',
          title: `Orden ${order.folio} cancelada: sale de Calidad`.slice(0, 200),
          body: [enCalidad.length ? `${enCalidad.map(u => u.code).join(', ')} ya no se inspecciona(n)` : null,
            up.reworks.length ? `retrabajo(s) cancelado(s): ${up.reworks.join(', ')}` : null, `Motivo: ${body.reason}`].filter(Boolean).join('. ').slice(0, 2000),
          entity: 'orden', entityId: params.id, audience: 'calidad.gestionar'});
      }
      return {status: 200, result: {operation_id: key, order_id: params.id, folio: order.folio, status: 'cancelada', revision: rev,
        // DEC-5 (revisión de aud8/dinero5): el importe de la nota solo a quien ve la economía de las órdenes, como el acuse de la
        // aprobación; Coordinación cancela sin verlo (el folio sí). La bitácora y el aviso a Finanzas ya lo filtran por permiso.
        reservations_cancelled: inv.reservas, material_to_resolve: inv.material, charge_folio: cargo?.folio ?? null,
        credit_note: nota && {folio: nota.folio, amount: verEconomia(auth) ? nota.amount : null},
        units_cancelled: up.units, reworks_cancelled: up.reworks, shipments: up.shipments}};
    },
  });

  // D2 (b) (David, 2026-10-04): órdenes aprobadas con material reservado que llevan los días configurados sin avance
  // (inventario.reservas). Nada se libera solo: la lista y el aviso son para que quien puede cancelar decida. Sin plazo
  // configurado la lista queda vacía y lo dice. El aviso lo dispara la evaluación: el botón o, si el laboratorio enciende su
  // tarea, el planificador (AUD-122).
  const SIN_AVANCE = ['ordenes.revisar', 'ordenes.cancelar'];
  async function sinAvance(c) {
    const ajuste = (await currentSettings(c, config, 'inventario.reservas'))?.payload ?? null;
    const today = await labToday(c, config);
    if (!ajuste) return {configured: false, dias_sin_avance: null, dias_habiles: false, today, items: []};
    // INV-12 (d): días hábiles con el calendario del laboratorio; sin calendario válido, naturales (`dias_habiles` lo dice).
    const calendario = await leerCalendarioPlazos(c, config, today);
    const items = await ordenesSinAvance(c, config, {dias: ajuste.dias_sin_avance, fecha: today, verPacientes: true, calendario});
    return {configured: true, dias_sin_avance: ajuste.dias_sin_avance, dias_habiles: Boolean(calendario), today, items};
  }
  read('/api/v1/tablero/ordenes/sin-avance', SIN_AVANCE, async (c, req, auth) => ({...await sinAvance(c), can_cancel: labScope(auth, 'ordenes.cancelar')}));

  // La evaluación de «Órdenes sin avance», compartida por su comando y por el planificador. AUD-122 (David, 2026-10-08): es una
  // tarea del planificador con su interruptor, apagado de fábrica; corre a nombre de la cuenta del sistema (AUD-121) y su
  // auditoría lleva además `bitacora` (origen planificador y quién lo encendió). Sin días configurados, el planificador la omite
  // (CONFIGURACION_PENDIENTE), como el botón. El botón y el planificador a la vez no repiten el aviso del día: toma un bloqueo
  // consultivo como el de Equipos (equipos.alertas) antes de buscar los avisos ya emitidos.
  async function evaluarOrdenesSinAvance({client: c, actor, key, bitacora = null}) {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('ordenes.sin_avance'))");
    const lectura = await sinAvance(c);
    if (!lectura.configured) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado los días sin avance (inventario.reservas)');
    let n = 0;
    for (const o of lectura.items) {
      const ya = (await c.query(`SELECT 1 FROM notifications WHERE laboratory_id=$1 AND kind='orden.sin_avance' AND entity_id=$2
        AND (created_at AT TIME ZONE $3)::date=$4::date LIMIT 1`, [config.labId, o.order_id, config.laboratoryTimezone, lectura.today])).rowCount;
      if (ya) continue;
      await notify(c, config, {kind: 'orden.sin_avance', severity: 'advertencia', module: 'orden', title: `Orden ${o.folio} sin avance hace ${o.dias} ${o.dias === 1 ? 'día' : 'días'}${o.dias_habiles ? (o.dias === 1 ? ' hábil' : ' hábiles') : ''}`.slice(0, 200),
        body: `${o.abiertas} reserva(s) abierta(s) (${o.articulos}). Último avance: ${o.ultimo_evento ?? 'movimiento de material'}. Coordinación decide si la cancela.`.slice(0, 2000),
        entity: 'orden', entityId: o.order_id, audience: 'ordenes.cancelar'});
      n += 1;
    }
    await audit(c, config, {actor, operation: key, module: 'ordenes', entity: 'orden', action: 'ordenes_sin_avance_evaluadas',
      data: {dias_sin_avance: String(lectura.dias_sin_avance), evaluadas: String(lectura.items.length), notificadas: String(n), ...(bitacora ?? {})}});
    return {evaluadas: String(lectura.items.length), notificadas: String(n)};
  }
  registrarTareaPlanificador(app, {id: 'ordenes.sin_avance', etiqueta: 'Órdenes sin avance', comando: 'evaluarOrdenesSinAvance', ejecutar: evaluarOrdenesSinAvance});

  command('/api/v1/tablero/ordenes/sin-avance/evaluacion', {
    name: 'evaluarOrdenesSinAvance', permissions: SIN_AVANCE,
    schema: z.strictObject({}),
    receipt: receiptFrom({operation_id: z.string(), evaluadas: z.string(), notificadas: z.string()}),
    execute: async ({client, auth, key}) => ({status: 200, result: {operation_id: key, ...(await evaluarOrdenesSinAvance({client, actor: auth.user_id, key}))}}),
  });

  // Incorporación: «Orden completa» exige todos los trabajos a la vez; «Por trabajos» admite un subconjunto.
  // Ajuste autorizado de la ruta (bloque D, opción c; decisión de David del 2026-10-05; SPEC-02 §9.4): una ruta distinta de
  // la propuesta por el catálogo solo se acepta si el laboratorio la declaró como alterna vigente de la variante, exige
  // motivo y una estación inicial activa. El ajuste queda registrado con la asignación original y la efectiva
  // (work_route_adjustments), en la actividad de la orden y en la auditoría. La facultad de ajustar no inventa compatibilidad.
  async function incorporar(c, auth, key, orderId, rutas) {
    const mode = (await c.query(`SELECT v.mode FROM incorporation_config ic JOIN incorporation_config_versions v
      ON (v.laboratory_id,v.config_revision)=(ic.laboratory_id,ic.config_revision) WHERE ic.laboratory_id=$1`, [config.labId])).rows[0]?.mode;
    if (!mode) fail(409, 'CONFIGURACION_PENDIENTE', 'modo de incorporación no configurado');
    const works = (await c.query(`SELECT w.id AS work_id,w.position,v.catalog_item_id,r.route_id AS default_route,r.line_id AS default_line,pr.code AS default_code,
      EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id) AS incorporated
      FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      LEFT JOIN catalog_item_routing r ON (r.laboratory_id,r.catalog_item_id)=(v.laboratory_id,v.catalog_item_id)
      LEFT JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(r.laboratory_id,r.route_id)
      WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [config.labId, orderId])).rows;
    const pendientes = works.filter(w => !w.incorporated);
    if (!pendientes.length) fail(409, 'YA_INCORPORADA', 'todos los trabajos ya están incorporados');
    const elegidos = rutas?.length ? rutas.map(r => r.work_id) : pendientes.map(w => w.work_id);
    if (mode === 'orden_completa' && (elegidos.length !== pendientes.length || pendientes.some(w => !elegidos.includes(w.work_id)))) {
      fail(409, 'INCORPORACION_COMPLETA_REQUERIDA', 'la configuración exige incorporar la orden completa');
    }
    if (rutas?.some(r => r.route_id) && !labScope(auth, 'ordenes.revisar')) fail(403, 'NO_AUTORIZADO');
    const lista = [];
    for (const workId of elegidos) {
      const w = pendientes.find(p => p.work_id === workId);
      if (!w) fail(422, 'DATOS_INVALIDOS', 'trabajo ajeno a la orden o ya incorporado');
      const pedida = rutas?.find(r => r.work_id === workId);
      // Sin ruta pedida, la ruta automática por metal y prueba (220) si el concepto la tiene.
      const automatica = !pedida?.route_id && w.default_route ? await rutaAutomaticaTrabajo(c, config, {workId, position: w.position, catalogItemId: w.catalog_item_id}) : null;
      const route = pedida?.route_id ?? automatica?.route_id ?? w.default_route;
      if (!route) fail(409, 'RUTA_NO_ASIGNADA', `el trabajo ${w.position} no tiene ruta asignada`);
      let ajuste = automatica;
      if (route !== w.default_route && !automatica) ajuste = await ajusteRutaManual(c, config, {w, route, reason: pedida.reason});
      lista.push({work_id: workId, route_id: route, position: w.position, catalog_item_id: w.catalog_item_id, default_route: w.default_route,
        default_line: w.default_line, default_code: w.default_code, ajuste});
    }
    const created = await incorporarTrabajos(c, config, {orderId, auth, operation: key, works: lista});
    await registrarAjustesRuta(c, config, {orderId, auth, key, lista, created});
    // David (2026-12-07): el material que falta no impide pasar a producción; las unidades esperan «Falta de material».
    await retenerPorMaterial(c, config, {orderId});
    const restantes = pendientes.length - lista.length;
    await c.query(`UPDATE order_admin SET incorporation_status=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,
      [config.labId, orderId, restantes ? 'parcial' : 'incorporada']);
    await eventoOrden(c, config, {orderId, actor: auth.user_id, type: 'orden_incorporada', title: restantes ? 'Incorporación parcial a producción' : 'Orden incorporada a producción',
      data: {units: created.map(u => u.code)}});
    await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: orderId, action: 'orden_incorporada', data: {units: created.map(u => u.code)}});
    return created.map(u => ({unit_code: u.code, station: u.station}));
  }

  command('/api/v1/tablero/ordenes/:id/incorporacion', {
    name: 'incorporarOrden', params: idParam, permissions: ['ordenes.revisar'],
    schema: z.strictObject({expected_revision: revision,
      rutas: z.array(z.strictObject({work_id: uuid, route_id: uuid.optional(), reason: motivoCaptura().min(1).optional()})).max(50).optional()}),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), units: z.array(z.object({unit_code: z.string(), station: z.string()}))}),
    execute: async ({client: c, auth, key, params, body}) => {
      const order = await cargarOrden(c, config, params.id, {lock: true});
      exigirAccionDelTablero(order, 'pasa a producción');
      revisionEsperada(order, body.expected_revision);
      if (order.review_status !== 'revisada_conforme') fail(409, 'REVISION_PENDIENTE', 'la orden debe estar aprobada antes de incorporarse');
      const units = await incorporar(c, auth, key, params.id, body.rutas?.map(r => ({work_id: r.work_id, route_id: r.route_id, reason: r.reason})));
      return {status: 200, result: {operation_id: key, order_id: params.id, units}};
    },
  });

  // Cambios controlados tras la aprobación: prioridad, sede y fecha compromiso, con motivo y trazabilidad (SPEC-02 v0.6).
  command('/api/v1/tablero/ordenes/:id/datos', {
    name: 'actualizarOrden', params: idParam, permissions: ['ordenes.gestionar', 'ordenes.revisar'],
    schema: z.strictObject({expected_revision: revision, priority: prioridad.optional(), committed_due_date: isoDate.optional(),
      site_id: uuid.nullable().optional(), reason: motivoCaptura().min(1)}).refine(v => v.priority || v.committed_due_date || v.site_id !== undefined, 'sin cambios'),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const order = await cargarOrden(c, config, params.id, {lock: true});
      ordenModificable(order);
      revisionEsperada(order, body.expected_revision);
      if (order.delivered_at) fail(409, 'ORDEN_ENTREGADA', 'la orden ya fue entregada');
      if (body.site_id && !(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active', [config.labId, body.site_id])).rowCount) fail(422, 'DATOS_INVALIDOS', 'sede inexistente');
      // Misma regla que al aprobar: una fecha compromiso nueva no puede quedar en el pasado.
      if (body.committed_due_date && body.committed_due_date < await labToday(c, config)) fail(422, 'DATOS_INVALIDOS', 'la fecha compromiso no puede ser anterior a hoy');
      const next = {priority: body.priority ?? order.priority, committed: body.committed_due_date ?? order.committed_due_date,
        site: body.site_id !== undefined ? body.site_id : order.site_id};
      const updated = (await c.query(`UPDATE order_admin SET priority=$3,committed_due_date=$4,site_id=$5,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text`,
        [config.labId, params.id, next.priority, next.committed, next.site])).rows[0];
      const cambios = {...(body.priority ? {priority: [order.priority, body.priority]} : {}),
        ...(body.committed_due_date ? {committed_due_date: [order.committed_due_date, body.committed_due_date]} : {}),
        ...(body.site_id !== undefined ? {site_id: [order.site_id, body.site_id]} : {})};
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'datos_actualizados', title: 'Datos de la orden actualizados', detail: body.reason, data: cambios});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: params.id, action: 'orden_actualizada', data: {...cambios, reason: body.reason}});
      return {status: 200, result: {operation_id: key, order_id: params.id, revision: updated.revision}};
    },
  });

  // Cambio controlado de fechas de la orden (SPEC-02 v0.6 y §9.5.2; SPEC-03 `registrarCambioCabecera`): fecha de recepción
  // declarada y fecha solicitada, también su retirada a nulo, antes o después de incorporar. Solo cambios administrativos:
  // cada trabajo vigente queda cubierto como «no afectado» con su justificación. Un cambio que afecte la fabricación no se
  // aplica por esta vía: su evaluación depende de decisiones pendientes (P7 y DEC-2). Mismos permisos que «Cambiar datos».
  command('/api/v1/tablero/ordenes/:id/cabecera', {
    name: 'registrarCambioCabecera', params: idParam, permissions: ['ordenes.gestionar', 'ordenes.revisar'],
    schema: z.strictObject({expected_revision: revision, received_at: z.iso.datetime({offset: true}).nullable().optional(),
      requested_due_date: isoDate.nullable().optional(), reason: motivoCaptura().min(1),
      coverage: z.array(z.strictObject({work_id: uuid, affected: z.boolean(), justification: textoCaptura(1000).min(1)})).min(1).max(50)})
      .refine(v => v.received_at !== undefined || v.requested_due_date !== undefined, 'sin cambios')
      .refine(v => new Set(v.coverage.map(x => x.work_id)).size === v.coverage.length, 'trabajo repetido'),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), change_id: z.string(), revision: z.string(), header_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const order = await cargarOrden(c, config, params.id, {lock: true});
      ordenModificable(order);
      revisionEsperada(order, body.expected_revision);
      if (order.delivered_at) fail(409, 'ORDEN_ENTREGADA', 'la orden ya fue entregada');
      const h = (await c.query(`SELECT o.header_revision::text AS header_revision,${isoText('h.received_at')} AS received_at,h.requested_due_date::text AS requested_due_date,to_char(h.requested_due_time,'HH24:MI') AS requested_due_time,
          h.patient_reference,h.requesting_dentist_id,h.origin_channel,h.origin_reference,h.received_at AS received_ts,h.instructions,h.dentition,h.customer_branch_id
        FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
        WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE OF o`, [config.labId, params.id])).rows[0];
      // Valores exactos: el instante se compara en la base, no como texto.
      const cambios = {};
      if (body.received_at !== undefined) {
        const igual = (await c.query('SELECT $1::timestamptz IS NOT DISTINCT FROM $2::timestamptz AS igual', [h.received_ts, body.received_at])).rows[0].igual;
        if (!igual) cambios.received_at = [h.received_at, body.received_at === null ? null : (await c.query(`SELECT ${isoText('$1::timestamptz')} AS t`, [body.received_at])).rows[0].t];
      }
      if (body.requested_due_date !== undefined && body.requested_due_date !== h.requested_due_date) cambios.requested_due_date = [h.requested_due_date, body.requested_due_date];
      if (!Object.keys(cambios).length) fail(422, 'SIN_CAMBIOS', 'las fechas no cambian');
      // H-92 (V-050 y V-051): la fecha que cambia se valida contra hoy del laboratorio; retirarla (nulo) siempre se admite.
      await validarFechasCabecera(c, config, {requestedDueDate: cambios.requested_due_date ? body.requested_due_date : null,
        receivedAt: cambios.received_at ? body.received_at : null});
      const trabajos = (await c.query('SELECT id,position,work_revision::text AS work_revision FROM works WHERE laboratory_id=$1 AND order_id=$2 AND retired_at IS NULL ORDER BY position',
        [config.labId, params.id])).rows;
      const cobertura = new Map(body.coverage.map(x => [x.work_id, x]));
      if (trabajos.length !== cobertura.size || trabajos.some(w => !cobertura.has(w.id))) {
        fail(422, 'COBERTURA_INCOMPLETA', 'cada trabajo vigente de la orden debe quedar cubierto, y ninguno ajeno');
      }
      const afectado = trabajos.find(w => cobertura.get(w.id).affected);
      if (afectado) fail(409, 'CAMBIO_PRODUCTIVO_PENDIENTE', `el trabajo ${afectado.position} se declara afectado: un cambio que altera la fabricación no se aplica por esta vía (pendiente de decisión: P7 y DEC-2)`);
      const nueva = String(BigInt(h.header_revision) + 1n);
      await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,origin_channel,origin_reference,
        received_at,requested_due_date,requested_due_time,instructions,dentition,customer_branch_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$13::time,$10,$11,$12)`, [config.labId, params.id, nueva, h.patient_reference, h.requesting_dentist_id,
        h.origin_channel, h.origin_reference, body.received_at !== undefined ? body.received_at : h.received_ts,
        body.requested_due_date !== undefined ? body.requested_due_date : h.requested_due_date, h.instructions, h.dentition, h.customer_branch_id,
        // La hora deseada (2026-10-19) acompaña a su fecha: se conserva si la fecha no cambia y se vacía si cambia.
        cambios.requested_due_date ? null : h.requested_due_time]);
      // CA-040 (copia de §5.3): en una orden de Captura la versión nueva conserva estados de diente (implantes con sistema y conexión) y elementos enviados.
      if (h.dentition) {
        await copiarEstadosOdontograma(c, config, {orderId: params.id, fromRevision: h.header_revision, toRevision: nueva});
        await copiarElementosCaptura(c, config, {orderId: params.id, fromHeader: h.header_revision, toHeader: nueva});
      }
      await c.query('UPDATE orders SET revision=revision+1,header_revision=$3 WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id, nueva]);
      const changeId = randomUUID();
      await c.query(`INSERT INTO order_header_changes(laboratory_id,id,order_id,base_header_revision,header_revision,classification,changes,reason,expected_revision,actor_id,operation_id)
        VALUES($1,$2,$3,$4,$5,'administrativa',$6,$7,$8,$9,$10)`, [config.labId, changeId, params.id, h.header_revision, nueva, cambios, body.reason, body.expected_revision,
        auth.user_id, key]);
      for (const w of trabajos) {
        await c.query(`INSERT INTO order_header_change_works(laboratory_id,change_id,work_id,work_revision,affected,justification) VALUES($1,$2,$3,$4,false,$5)`,
          [config.labId, changeId, w.id, w.work_revision, cobertura.get(w.id).justification]);
      }
      const updated = (await c.query('UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text', [config.labId, params.id])).rows[0];
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'cabecera_actualizada', title: 'Fechas de la orden actualizadas (cambio administrativo)',
        detail: body.reason, data: {...cambios, change_id: changeId}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: params.id, action: 'cambio_cabecera',
        data: {change_id: changeId, ...cambios, classification: 'administrativa', reason: body.reason}});
      return {status: 200, result: {operation_id: key, order_id: params.id, change_id: changeId, revision: updated.revision, header_revision: nueva}};
    },
  });

  command('/api/v1/tablero/ordenes/:id/entrega', {
    name: 'entregarOrden', params: idParam, permissions: ['ordenes.gestionar', 'logistica.operar'],
    schema: z.strictObject({unit_ids: z.array(uuid).min(1).max(50).optional(), received_by: shortText(160), evidence: optionalText(500), motivo_pruebas: motivoCaptura().optional()}),
    receipt: receiptFrom({operation_id: z.string(), order_id: z.string(), delivery_id: z.string(), units: z.array(z.string()), order_delivered: z.boolean(),
      reservations_released: z.number()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const order = await cargarOrden(c, config, params.id, {lock: true});
      if (order.review_status !== 'revisada_conforme') fail(409, 'REVISION_PENDIENTE');
      // Bloquea las UP ANTES de buscar envíos: si una consolidación de Logística las está tomando (FOR SHARE y la clave
      // foránea de la partida), el tablero espera a que confirme y entonces ya ve el envío. Sin este orden, una
      // consolidación confirmada entre la consulta y el bloqueo dejaba entregar una UP recién consolidada.
      await c.query(`SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND ($3::uuid[] IS NULL OR id=ANY($3::uuid[]))
        ORDER BY unit_number FOR UPDATE`, [config.labId, params.id, body.unit_ids ?? null]);
      // Una UP consolidada en un envío logístico vigente se entrega desde Logística (custodia, acuse y evidencia).
      const enEnvio = (await c.query(`SELECT pu.code,s.code AS envio FROM logistics_shipment_units su
        JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(su.laboratory_id,su.shipment_id)
        JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        WHERE su.laboratory_id=$1 AND pu.order_id=$2 AND su.removed_at IS NULL AND s.status IN ('abierta','resguardo','en_ruta')
          AND ($3::uuid[] IS NULL OR su.unit_id=ANY($3::uuid[]))`, [config.labId, params.id, body.unit_ids ?? null])).rows;
      if (enEnvio.length) fail(409, 'UNIDAD_EN_ENVIO_LOGISTICO', enEnvio.map(x => `${x.code} está en ${x.envio}`).join(', '));
      // Decisión de David (2026-10-22): una orden con material del dentista en su revisión vigente no se entrega aquí; se entrega por
      // Logística (envío), que registra por pieza si se regresa o va en el trabajo. Sin piezas, la entrega directa sigue igual.
      const conMaterial = (await c.query(`SELECT EXISTS(SELECT 1 FROM orders o JOIN order_sent_items e ON (e.laboratory_id,e.order_id,e.header_revision)=(o.laboratory_id,o.id,o.header_revision)
        WHERE o.laboratory_id=$1 AND o.id=$2) AS hay`, [config.labId, params.id])).rows[0].hay;
      if (conMaterial) fail(409, 'MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO', 'Esta orden trae material del dentista: se entrega por Logística (envío) para registrar si se regresa o va en el trabajo.');
      const r = await entregarUnidades(c, config, {orderId: params.id, auth, operation: key, unitIds: body.unit_ids ?? null, recibe: body.received_by, evidencia: body.evidence, motivoPruebas: body.motivo_pruebas});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: params.id, action: 'entrega_registrada', data: {units: r.units, received_by: body.received_by}});
      if (r.order_delivered) await notify(c, config, {kind: 'orden.entregada', module: 'orden', title: `Orden ${order.folio} entregada`, entity: 'orden', entityId: params.id, audience: 'ordenes.leer'});
      return {status: 200, result: {operation_id: key, order_id: params.id, ...r}};
    },
  });

  // Notas internas (privadas del laboratorio). H-55 (R-185): en una orden cerrada no se crean, no se editan ni cambian de estado.
  const nota = z.strictObject({
    body: textoCaptura(4000, n => `La nota interna admite hasta 4,000 caracteres; lleva ${n}.`).min(1), category: z.enum(['operativa', 'calidad', 'logistica', 'inventarios', 'coordinacion']),
    type: z.enum(['aviso', 'tarea', 'recordatorio', 'incidencia']), priority: z.enum(['baja', 'normal', 'alta', 'critica']),
    responsible_user_id: uuid.nullable().optional().default(null), due_date: isoDate.nullable().optional().default(null),
    links: z.record(z.enum(['partida', 'estacion', 'incidencia', 'logistica', 'inventario', 'movimiento']), z.string().trim().min(1).max(80)).optional().default({}),
    mentions: z.array(uuid).max(20).optional().default([]),
  });
  const NOTAS_LEER = [...LEER, 'produccion.leer'], NOTAS_ESCRIBIR = ['ordenes.gestionar', 'produccion.operar', 'calidad.inspeccionar'];
  read('/api/v1/tablero/ordenes/:id/notas', NOTAS_LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const items = (await c.query(`SELECT n.id,n.body,n.category,n.type,n.priority,n.status,n.responsible_user_id,r.display_name AS responsible,n.due_date::text AS due_date,
      n.links,n.mentions,${isoText('n.created_at')} AS created_at,cb.display_name AS created_by,${isoText('n.updated_at')} AS updated_at,ub.display_name AS updated_by,n.revision::text AS revision
      FROM order_notes n JOIN users cb ON (cb.laboratory_id,cb.id)=(n.laboratory_id,n.created_by) JOIN users ub ON (ub.laboratory_id,ub.id)=(n.laboratory_id,n.updated_by)
      LEFT JOIN users r ON (r.laboratory_id,r.id)=(n.laboratory_id,n.responsible_user_id)
      WHERE n.laboratory_id=$1 AND n.order_id=$2 ORDER BY n.created_at DESC`, [config.labId, id])).rows;
    return {items};
  });
  async function validarUsuarios(c, ids) {
    if (!ids.length) return;
    const found = (await c.query('SELECT count(*)::int AS n FROM users WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND active', [config.labId, ids])).rows[0].n;
    if (found !== new Set(ids).size) fail(422, 'DATOS_INVALIDOS', 'responsable o mención inexistente');
  }
  command('/api/v1/tablero/ordenes/:id/notas', {
    name: 'guardarNotaOrden', params: idParam, permissions: NOTAS_ESCRIBIR, schema: nota,
    receipt: receiptFrom({operation_id: z.string(), note_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await ordenAbierta(c, config, params.id);
      await validarUsuarios(c, [...(body.responsible_user_id ? [body.responsible_user_id] : []), ...body.mentions]);
      const id = randomUUID();
      await c.query(`INSERT INTO order_notes(laboratory_id,id,order_id,body,category,type,priority,responsible_user_id,due_date,links,mentions,created_by,updated_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)`, [config.labId, id, params.id, body.body, body.category, body.type, body.priority,
        body.responsible_user_id, body.due_date, body.links, body.mentions, auth.user_id]);
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'nota_creada', title: `Nota interna (${body.type})`, detail: body.body.slice(0, 200)});
      return {status: 201, result: {operation_id: key, note_id: id, revision: '1'}};
    },
  });
  const notaParams = z.strictObject({id: uuid, noteId: uuid});
  command('/api/v1/tablero/ordenes/:id/notas/:noteId', {
    name: 'guardarNotaOrden', params: notaParams, permissions: NOTAS_ESCRIBIR, schema: nota.extend({expected_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), note_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await ordenAbierta(c, config, params.id);
      const cur = (await c.query('SELECT revision::text AS revision,status FROM order_notes WHERE laboratory_id=$1 AND id=$2 AND order_id=$3 FOR UPDATE', [config.labId, params.noteId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la nota cambió (revisión vigente ${cur.revision})`);
      if (cur.status === 'archivada') fail(409, 'NOTA_ARCHIVADA', 'una nota archivada no se edita');
      await validarUsuarios(c, [...(body.responsible_user_id ? [body.responsible_user_id] : []), ...body.mentions]);
      const r = (await c.query(`UPDATE order_notes SET body=$3,category=$4,type=$5,priority=$6,responsible_user_id=$7,due_date=$8,links=$9,mentions=$10,updated_by=$11,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, params.noteId, body.body, body.category, body.type, body.priority,
        body.responsible_user_id, body.due_date, body.links, body.mentions, auth.user_id])).rows[0];
      return {status: 200, result: {operation_id: key, note_id: params.noteId, revision: r.revision}};
    },
  });
  command('/api/v1/tablero/ordenes/:id/notas/:noteId/estado', {
    name: 'cambiarEstadoNotaOrden', params: notaParams, permissions: NOTAS_ESCRIBIR,
    schema: z.strictObject({expected_revision: revision, status: z.enum(['resuelta', 'cancelada', 'archivada'])}),
    receipt: receiptFrom({operation_id: z.string(), note_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await ordenAbierta(c, config, params.id);
      const cur = (await c.query('SELECT revision::text AS revision,status FROM order_notes WHERE laboratory_id=$1 AND id=$2 AND order_id=$3 FOR UPDATE', [config.labId, params.noteId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la nota cambió (revisión vigente ${cur.revision})`);
      const ok = (cur.status === 'abierta') || (['resuelta', 'cancelada'].includes(cur.status) && body.status === 'archivada');
      if (!ok) fail(409, 'TRANSICION_INVALIDA', `${cur.status} → ${body.status} no permitido`);
      const r = (await c.query('UPDATE order_notes SET status=$3,updated_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
        [config.labId, params.noteId, body.status, auth.user_id])).rows[0];
      await eventoOrden(c, config, {orderId: params.id, actor: auth.user_id, type: 'nota_estado', title: `Nota ${body.status}`});
      return {status: 200, result: {operation_id: key, note_id: params.noteId, status: body.status, revision: r.revision}};
    },
  });

  // Exportación CSV (Excel la abre directamente). Los importes solo con permiso de economía (ACC-03) y la columna Paciente solo
  // con `ordenes.exportar_pacientes` (TRV-05 y CLI-05; H-06): sin él, el archivo sale sin esa columna. El ajuste
  // seguridad.privacidad.permitir_exportacion no interviene: su efecto no está decidido. Las celdas que empiezan con
  // = + - @ se neutralizan para evitar inyección de fórmulas.
  // Sin el estado de materiales, que el archivo no lleva (H-12). `dia_desde` y `dia_hasta` (opcionales, día de alta en la zona del
  // laboratorio) acotan la exportación; sin ellos sale como siempre.
  let exportando = false;
  app.get('/api/v1/tablero/ordenes.csv', {config:{acceso:{sesion:'permiso de lectura del tablero; la columna Paciente exige su permiso de exportación'}}}, async (req, reply) => {
    let artifact, acquired = false;
    try {
      artifact = await readOnly(pool, async c => {
        const auth = await authFor(c, config, req.cookies.innovatech_session);
        requireAny(auth, ...LEER);
        const q = parse(z.strictObject({dia_desde: z.iso.date().optional(), dia_hasta: z.iso.date().optional()}), req.query ?? {});
        if (q.dia_desde && q.dia_hasta && q.dia_desde > q.dia_hasta) fail(400, 'DATOS_INVALIDOS', 'El intervalo de fechas es inválido.');
        if (exportando) fail(429, 'EXPORTACION_EN_CURSO', 'Hay otra exportación en curso; inténtalo al terminar.');
        exportando = true; acquired = true;
        const today = await labToday(c, config), calendario = await leerCalendarioPlazos(c, config, today);
        const economia = verEconomia(auth), pacientes = labScope(auth, EXPORTAR_PACIENTES);
        await c.query(`DECLARE ordenes_csv NO SCROLL CURSOR FOR ${baseSql({materiales: false})} WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL
          AND ($2::date IS NULL OR o.submitted_at>=($2::date::timestamp AT TIME ZONE $4))
          AND ($3::date IS NULL OR o.submitted_at<(($3::date+1)::timestamp AT TIME ZONE $4))
          ORDER BY o.submitted_at DESC,o.id`, [config.labId, q.dia_desde ?? null, q.dia_hasta ?? null, config.laboratoryTimezone]);
        const fmtIngreso = new Intl.DateTimeFormat('sv-SE', {timeZone: config.laboratoryTimezone});
        async function* filas() {
          for (;;) {
            if (req.raw.aborted) throw new Error('Exportación interrumpida por el cliente');
            const batch = (await c.query('FETCH FORWARD 500 FROM ordenes_csv')).rows;
            if (!batch.length) break;
            for (const row of batch) {
              const r = proyectar(row, auth, today, config.laboratoryTimezone, calendario);
              yield [r.folio, ...(pacientes ? [r.patient_reference] : []), r.dentist_name, r.customer_name,
                r.works.map(w => `${w.name} x${w.quantity}`).join(' | '), r.priority, r.estado_general,
                fmtIngreso.format(new Date(r.submitted_at)), r.committed_due_date,
                `${r.units_delivered}/${r.units_total}`, ...(economia ? [r.economy.amount, r.economy.balance, r.economy.payment_status] : [])];
            }
          }
        }
        const head = ['Folio', ...(pacientes ? ['Paciente'] : []), 'Dentista', 'Cliente', 'Trabajos', 'Prioridad', 'Estado', 'Ingreso', 'Compromiso', 'Unidades',
          ...(economia ? ['Importe', 'Saldo', 'Cobranza'] : [])];
        const csv = await prepararCsv(head, filas());
        artifact = csv;
        await c.query('CLOSE ordenes_csv');
        return {...csv, today, pacientes, actor: auth.user_id, filtros: q};
      });
      // A3 (auditoría a6d120d): la exportación con la columna Paciente deja su rastro (quién, cuándo, cuál, filtros y filas, sin
      // los datos) antes de entregar el archivo. Si el rastro no se guarda, el archivo no sale.
      if (artifact.pacientes) await pool.query(`INSERT INTO patient_data_exports(laboratory_id,id,actor_id,export_name,filters,row_count,request_id)
        VALUES($1,$2,$3,'tablero_ordenes_csv',$4,$5,$6)`, [config.labId, randomUUID(), artifact.actor, JSON.stringify(artifact.filtros), artifact.rows, req.id]);
      // readOnly ya confirmó y liberó la conexión: una descarga lenta no ocupa el pool.
      reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="ordenes-${artifact.today}.csv"`)
        .header('Content-Length', String(artifact.bytes)).header('X-Export-Rows', String(artifact.rows)).header('X-Content-SHA256', artifact.sha256);
      return reply.send(artifact.abrir());
    } catch (e) {await artifact?.limpiar().catch(() => {}); throw e;}
    finally {if (acquired) exportando = false;}
  });
}
