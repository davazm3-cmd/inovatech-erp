import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, requireAny, labScope, revision, shortText, fail, audit, notify, currentSettings, requireSettings,
  labToday, isoText, atText, cursorFor, page, cursorParam, limitParam, AT, ID, KEY} from '../comun.js';
import {MONEY2} from './finanzas.js';
// V-314 (SPEC, texto literal): `permitir_independientes` apagada.
const TEXTO_INDEPENDIENTES_NO_PERMITIDOS = 'Este laboratorio no da de alta dentistas independientes como clientes. Da de alta una clínica o cambia la configuración de Clientes.';
import {ESTADO_GENERAL_SQL, UNIDADES_LATERAL, COBRO_LATERAL, POR_DECIDIR_SQL} from '../dominio/ordenes.js';
import {registrarEntidadArchivo} from '../dominio/archivos.js';
import {movimientosIngreso, resumenCanceladas, fechaNota, ETIQUETA_POR_DECIDIR} from '../dominio/ingreso-neto.js';
import {ESTADOS, CANALES, ESPECIALIDADES, CLASIFICACIONES, VISIBILIDAD, QUIEN_CREA, QUIEN_APRUEBA, ESTADOS_ORDEN, blank, texto, correo, telefono,
  codigo, zona, unicos, contacto, preferencias, fold, foldText, ORDENES_SQL, TRABAJO_SQL, CATEGORIAS_SQL, CARGOS_SQL, dinero, estadoCobro,
  estadoParaClinica, sql, transicionPermitida, clientesExistentes, dentistaRepetido} from '../dominio/crm.js';

// Dentistas: CRM de clínicas (cuentas matriz) y doctores. Directorios, fichas, alta/edición, vínculos N:M, contactos,
// preferencias, notas y alertas (append-only), archivos, historial y estadísticas DERIVADOS de órdenes reales, estado de
// cuenta (lectura de CxC, solo con permiso económico) y vista previa INTERNA del portal de clínica (sin acceso externo).
// customers, dentists y customer_dentists solo cambian por las funciones controladas crm_* (021).
// Permisos: dentistas.leer (lecturas, incluidas notas y alertas: personal interno), dentistas.gestionar (alta, edición,
// estado, contactos, portal, vínculos, preferencias y archivos), dentistas.notas (registrar notas/alertas y resolver
// alertas) y ordenes.economia | finanzas.leer (importes, saldos y condiciones comerciales).
const LEER = ['dentistas.leer'];
const GESTIONAR = ['dentistas.gestionar'];
const NOTAS = ['dentistas.notas'];
const ECONOMIA = ['ordenes.economia', 'finanzas.leer'];
const verEconomia = auth => ECONOMIA.some(p => labScope(auth, p));
const idParam = z.strictObject({id: uuid});
// Órdenes que lista la vista previa del portal; los conteos por estado siempre son de todas.
const LISTA_PORTAL = 500;
const busqueda = z.string().trim().max(100).optional();

// Avance (0–100) de una orden (alias o, oa) a partir de la posición de sus UP en la ruta. Solo vista previa interna.
const AVANCE_SQL = `(SELECT CASE WHEN oa.delivered_at IS NOT NULL THEN 100 WHEN count(w.id)=0 THEN 0 ELSE round(avg(CASE WHEN pu.id IS NULL THEN 0
   WHEN pu.status IN ('lista','entregada') THEN 100
   ELSE least(99,100.0*pu.node_ordinal/greatest((SELECT max(n.ordinal) FROM route_nodes n WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id
     AND n.version=pu.route_version),1)) END))::int END
 FROM works w LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id
   AND w.retired_at IS NULL)`;

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  const lab = config.labId;
  if (!/^[A-Za-z_]+(\/[A-Za-z_+-]+)+$/.test(config.laboratoryTimezone)) throw new Error('Zona horaria del laboratorio inválida');
  // Fecha del laboratorio de un instante (zona IANA del servidor, validada arriba).
  const fecha = col => `((${col}) AT TIME ZONE '${config.laboratoryTimezone}')::date`;
  // CA-128: en órdenes de captura la puntualidad se mide por trabajo entregado (su UP) contra el compromiso propio de ese trabajo;
  // en las heredadas, por orden contra su fecha compromiso. Requiere el CTE `ord` y el laboratorio en $1.
  const PUNTUALIDAD = `(count(*) FILTER (WHERE capture_schema IS DISTINCT FROM 'captura-v1' AND delivered_at IS NOT NULL AND committed_due_date IS NOT NULL)
      + (SELECT count(*) FROM production_units pu JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id)
         WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NOT NULL AND wa.committed_due_date IS NOT NULL
           AND pu.order_id IN (SELECT order_id FROM ord WHERE capture_schema='captura-v1')))::int`;
  const PUNTUALIDAD_OK = `(count(*) FILTER (WHERE capture_schema IS DISTINCT FROM 'captura-v1' AND delivered_at IS NOT NULL AND committed_due_date IS NOT NULL AND ${fecha('delivered_at')}<=committed_due_date)
      + (SELECT count(*) FROM production_units pu JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id)
         WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NOT NULL AND wa.committed_due_date IS NOT NULL AND ${fecha('pu.delivered_at')}<=wa.committed_due_date
           AND pu.order_id IN (SELECT order_id FROM ord WHERE capture_schema='captura-v1')))::int`;
  const inicioAnio = p => `date_trunc('year',${p}::date)::date`;
  // Facturado = ingreso neto con el cálculo único de dominio/ingreso-neto.js (AUD-25), el mismo de Inteligencia y de Finanzas ›
  // Rentabilidad: cada cargo en su fecha de emisión, cada nota de crédito en su propia fecha (no reexpresa periodos ya
  // informados) y sin las órdenes canceladas antes de producción, que se informan aparte («canceladas», R-194). La cancelada en
  // producción cuenta por lo que no se acredite y también se informa aparte («canceladas en producción», AUD-37). Saldos,
  // vencido y estado de cuenta siguen siendo los de CxC (CARGOS_SQL): cuentan todos los cargos y notas; también los «cargos del
  // mes» y las «notas de crédito del mes» de la cuenta del cliente (AUD-56, cuentaDeCliente). AUD-73 (David, 2026-10-08;
  // Dentistas igual que Finanzas, AUD-68): lo por decidir (CARGOS_SQL.por_decidir) sigue en el saldo, pero sale de los vencidos,
  // de la alerta «Saldo vencido con el laboratorio» y del estado de cobro, y se informa aparte; en el portal, la clínica lo ve
  // dentro de su saldo como «en revisión». `tzp` es el marcador ($n) de la zona del laboratorio.
  const tz = config.laboratoryTimezone;
  const ingreso = (tzp, desde = 'NULL', hasta = 'NULL') => movimientosIngreso({lab: '$1', tz: tzp, desde, hasta});
  // Movimientos de ingreso de órdenes atribuidos al doctor solicitante de la orden (una nota de cargo no tiene doctor).
  const ingresoDoctor = mov => `SELECT m.*,h.requesting_dentist_id AS dentist_id FROM (${mov}) m JOIN orders o ON (o.laboratory_id,o.id)=($1,m.order_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)`;
  // Canceladas del año en curso (fecha de su cancelación); `donde`/`args` filtran por cliente (marcadores desde $5). Devuelve
  // las dos partes de la economía: canceladas_anio (antes de producción, fuera del facturado) y canceladas_en_produccion_anio
  // (dentro del facturado por su neto, AUD-37).
  const canceladasAnio = async (c, today, donde = 'true', args = []) => {
    const k = await resumenCanceladas(c, {lab, tz, desde: `${today.slice(0, 4)}-01-01`, hasta: today, donde, args});
    return {canceladas_anio: {ordenes: k.canceladas.ordenes, importe: k.canceladas.importe}, canceladas_en_produccion_anio: k.en_produccion};
  };

  registrarEntidadArchivo('cliente', {modulo: 'dentistas', leer: LEER, subir: GESTIONAR, retirar: GESTIONAR,
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM customers WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1});
  registrarEntidadArchivo('dentista', {modulo: 'dentistas', leer: LEER, subir: GESTIONAR, retirar: GESTIONAR,
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM dentists WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1});

  // ── Utilidades internas ───────────────────────────────────────────────────────────────────────────────────
  async function clienteBase(c, id, {lock = false} = {}) {
    const row = (await c.query(`SELECT id,kind,display_name,active FROM customers WHERE laboratory_id=$1 AND id=$2 ${lock ? 'FOR SHARE' : ''}`, [lab, id])).rows[0];
    if (!row) fail(404, 'NO_ENCONTRADO', 'cliente inexistente');
    return row;
  }
  async function dentistaBase(c, id, {lock = false} = {}) {
    const row = (await c.query(`SELECT id,display_name,active FROM dentists WHERE laboratory_id=$1 AND id=$2 ${lock ? 'FOR SHARE' : ''}`, [lab, id])).rows[0];
    if (!row) fail(404, 'NO_ENCONTRADO', 'dentista inexistente');
    return row;
  }
  // Perfil bloqueado con revisión esperada; sin perfil la revisión vigente es '0'.
  async function perfilCliente(c, id, expected) {
    const p = (await c.query('SELECT status,revision::text AS revision,site_id,zone_code,price_list_id FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2 FOR UPDATE', [lab, id])).rows[0] ?? null;
    const actual = p?.revision ?? '0';
    if (expected !== undefined && actual !== expected) fail(409, 'REVISION_CAMBIO', `el cliente cambió (revisión vigente ${actual})`);
    return p;
  }
  async function perfilDentista(c, id, expected) {
    const p = (await c.query('SELECT revision::text AS revision,preferences,preferred_channel FROM dentist_profiles WHERE laboratory_id=$1 AND dentist_id=$2 FOR UPDATE', [lab, id])).rows[0] ?? null;
    const actual = p?.revision ?? '0';
    if (expected !== undefined && actual !== expected) fail(409, 'REVISION_CAMBIO', `la ficha del dentista cambió (revisión vigente ${actual})`);
    return p;
  }
  async function validarReferencias(c, {sede_id, zona: zonaCode, lista_precios_id}) {
    if (sede_id && !(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active', [lab, sede_id])).rowCount) fail(422, 'DATOS_INVALIDOS', 'sede inexistente o inactiva');
    if (zonaCode && !(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='zonas' AND code=$2 AND active", [lab, zonaCode])).rowCount) {
      fail(422, 'DATOS_INVALIDOS', 'zona inexistente en el catálogo');
    }
    if (lista_precios_id && !(await c.query('SELECT 1 FROM price_lists WHERE laboratory_id=$1 AND id=$2 AND active', [lab, lista_precios_id])).rowCount) {
      fail(422, 'DATOS_INVALIDOS', 'lista de precios inexistente o inactiva');
    }
  }
  async function transiciones(c) {return (await requireSettings(c, config, 'clientes.transiciones')).payload;}
  async function exigirCupoContactos(c, customerId) {
    const n = (await c.query('SELECT count(*)::int AS n FROM customer_contacts WHERE laboratory_id=$1 AND customer_id=$2 AND active', [lab, customerId])).rows[0].n;
    if (n >= 50) fail(409, 'LIMITE_CONTACTOS', 'máximo 50 contactos activos por cliente');
  }
  async function insertarContacto(c, customerId, ct) {
    const id = randomUUID();
    await c.query(`INSERT INTO customer_contacts(laboratory_id,id,customer_id,name,role_label,phone,email,is_billing,is_primary) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [lab, id, customerId, ct.nombre, ct.rol ?? null, ct.telefono ?? null, ct.email ?? null, !!ct.es_facturacion, !!ct.es_principal]);
    return id;
  }
  async function crearCuentaIndependiente(c, auth, key, dentistId, cuenta, datos) {
    const indep = (await requireSettings(c, config, 'clientes.independientes')).payload;
    if (!indep.permitir_independientes) throw new ApiError(422, 'OPCION_NO_DISPONIBLE', TEXTO_INDEPENDIENTES_NO_PERMITIDOS);
    const cfg = await transiciones(c);
    if (!cfg.estados_iniciales.includes(cuenta.estado)) fail(422, 'ESTADO_INICIAL_NO_PERMITIDO', `estado inicial ${cuenta.estado} no admitido por la configuración`);
    await rechazarRepetido(c, cuenta); // la misma regla que las clínicas: repetida, después no se podría editar ninguna de las dos fichas
    const cid = randomUUID();
    // CX-09 (David, 2026-11-28): el tipo «laboratorio» solo segmenta (odontólogos con fresadora que piden solo el diseño); es una
    // cuenta propia como la independiente, sin lista de precios ni segmento de precio propios.
    await sql(c, 'SELECT created FROM public.crm_upsert_customer($1,$2,$3,$4,$5,true)', [auth.user_id, key, cid, cuenta.tipo === 'laboratorio' ? 'laboratorio' : 'independent_dentist', cuenta.nombre]);
    // Cuenta propia del dentista independiente (el técnico es un dentista más, migración 232).
    await sql(c, `INSERT INTO customer_profiles(laboratory_id,customer_id,code,status,phone,email,preferred_channels) VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [lab, cid, cuenta.codigo ?? null, cuenta.estado, datos.telefono ?? null, datos.email ?? null, datos.canal ? [datos.canal] : []]);
    await c.query('INSERT INTO customer_portal_settings(laboratory_id,customer_id) VALUES($1,$2)', [lab, cid]);
    await sql(c, 'SELECT changed FROM public.crm_set_dentist_link($1,$2,$3,$4,true)', [auth.user_id, key, cid, dentistId]);
    return cid;
  }
  // Resumen económico de un cliente (solo se llama con permiso de economía). Saldos de CxC; facturado del año e histórico con el
  // cálculo único de ingreso (AUD-25) y las canceladas del año aparte (antes y en producción, AUD-37).
  // AUD-56 (David, 2026-10-07): «cargos del mes» y «notas de crédito del mes» son la cuenta del cliente, no el ingreso del
  // laboratorio: los cargos que se le emitieron en el mes (fecha de emisión; sin restar notas ni excluir canceladas) y, aparte,
  // las notas de crédito registradas en el mes sobre sus cargos (fecha del laboratorio, fechaNota), cada uno con su importe. Nunca
  // un neto que pueda salir negativo. Los usan la vista previa del portal y el estado de cuenta de Dentistas.
  // AUD-73 (David, 2026-10-08; Dentistas igual que Finanzas, AUD-68): el vencido y los cargos vencidos no cuentan lo por decidir
  // (CARGOS_SQL.por_decidir), y con ellos tampoco el estado de cobro. Sigue en el saldo y se informa aparte: `por_decidir` (todo su
  // saldo, vencido o no) y `cargos_por_decidir`. Así saldo = sin vencer + vencido + por decidir, como en Finanzas › Cuentas por
  // cobrar.
  async function cuentaDeCliente(c, customerId, today, {movimientos = 100} = {}) {
    const r = (await c.query(`WITH x AS (${CARGOS_SQL} AND ch.customer_id=$2)
      SELECT count(*)::int AS cargos,${dinero('sum(balance)')} AS saldo,${dinero('sum(balance) FILTER (WHERE due_date<$3::date AND balance>0 AND NOT por_decidir)')} AS vencido,
        count(*) FILTER (WHERE due_date<$3::date AND balance>0 AND NOT por_decidir)::int AS cargos_vencidos,
        ${dinero('sum(balance) FILTER (WHERE por_decidir)')} AS por_decidir,count(*) FILTER (WHERE por_decidir)::int AS cargos_por_decidir FROM x`,
    [lab, customerId, today])).rows[0];
    Object.assign(r, (await c.query(`SELECT ${dinero(`sum(m.importe) FILTER (WHERE m.fecha>=${inicioAnio('$3')})`)} AS facturado_anio,${dinero('sum(m.importe)')} AS facturado_total
      FROM (${ingreso('$4', 'NULL', '$3')}) m WHERE m.customer_id=$2`, [lab, customerId, today, tz])).rows[0]);
    Object.assign(r, (await c.query(`SELECT ${dinero(`(SELECT sum(ch.amount) FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2
          AND ch.issued_on BETWEEN date_trunc('month',$3::date)::date AND $3::date)`)} AS cargos_mes,
        ${dinero(`(SELECT sum(x.amount) FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
          WHERE x.laboratory_id=$1 AND ch.customer_id=$2 AND ${fechaNota('x', '$4')} BETWEEN date_trunc('month',$3::date)::date AND $3::date)`)} AS notas_credito_mes`,
    [lab, customerId, today, tz])).rows[0]);
    Object.assign(r, await canceladasAnio(c, today, 'k.customer_id=$5', [customerId]));
    const pago = (await c.query(`SELECT folio,received_on::text AS fecha,amount::text AS monto,method AS metodo FROM payments
      WHERE laboratory_id=$1 AND customer_id=$2 AND reversed_at IS NULL ORDER BY received_on DESC,payment_number DESC LIMIT 1`, [lab, customerId])).rows[0] ?? null;
    const movs = movimientos <= 0 ? [] : (await c.query(`SELECT tipo,fecha,folio,concepto,monto,orden_folio FROM (
        SELECT 'cargo' AS tipo,ch.issued_on::text AS fecha,ch.created_at AS orden,ch.folio,ch.concept AS concepto,ch.amount::text AS monto,oa.folio AS orden_folio
          FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.customer_id=$2
        UNION ALL SELECT 'pago',p.received_on::text,p.created_at,p.folio,'Pago ('||p.method||')'||coalesce(' · '||p.reference,''),(-p.amount)::text,NULL
          FROM payments p WHERE p.laboratory_id=$1 AND p.customer_id=$2
        UNION ALL SELECT 'reverso',${fecha('p.reversed_at')}::text,p.reversed_at,p.folio,'Reverso de pago · '||p.reversal_reason,p.amount::text,NULL
          FROM payments p WHERE p.laboratory_id=$1 AND p.customer_id=$2 AND p.reversed_at IS NOT NULL
        UNION ALL SELECT 'nota_credito',${fecha('x.created_at')}::text,x.created_at,x.folio,'Nota de crédito · '||x.reason,(-x.amount)::text,ch.folio
          FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id) WHERE x.laboratory_id=$1 AND ch.customer_id=$2
      ) m ORDER BY fecha DESC,orden DESC LIMIT $3`, [lab, customerId, movimientos + 1])).rows;
    return {...r, estado_cobro: estadoCobro(r), ultimo_pago: pago, movimientos: movs.slice(0, movimientos), movimientos_recortados: movs.length > movimientos};
  }
  // Economía de todo el laboratorio (Resumen y Estado de cuenta): saldos de CxC; facturado del año e histórico con el cálculo
  // único de ingreso (AUD-25) y las canceladas del año aparte (antes y en producción, AUD-37). AUD-73: el vencido y los clientes
  // con vencido no cuentan lo por decidir; su parte vencida va aparte en `vencido_por_decidir`, como en el Resumen de Finanzas:
  // vencido + vencido por decidir = todo lo vencido (lo que se mostraba antes).
  async function economiaGeneral(c, today) {
    const {vpd_monto: monto, vpd_cargos: cargos, vpd_clientes: clientes, ...e} = (await c.query(`WITH x AS (${CARGOS_SQL}) SELECT ${dinero('sum(balance)')} AS saldo,
        ${dinero('sum(balance) FILTER (WHERE due_date<$2::date AND balance>0 AND NOT por_decidir)')} AS vencido,
        count(DISTINCT customer_id) FILTER (WHERE due_date<$2::date AND balance>0 AND NOT por_decidir)::int AS clientes_con_vencido,
        ${dinero('sum(balance) FILTER (WHERE due_date<$2::date AND por_decidir)')} AS vpd_monto,count(*) FILTER (WHERE due_date<$2::date AND por_decidir)::int AS vpd_cargos,
        count(DISTINCT customer_id) FILTER (WHERE due_date<$2::date AND por_decidir)::int AS vpd_clientes FROM x`, [lab, today])).rows[0];
    e.vencido_por_decidir = {etiqueta: ETIQUETA_POR_DECIDIR, monto, cargos, clientes};
    Object.assign(e, (await c.query(`SELECT ${dinero(`sum(m.importe) FILTER (WHERE m.fecha>=${inicioAnio('$2')})`)} AS facturado_anio,
        ${dinero('sum(m.importe)')} AS facturado_total FROM (${ingreso('$3', 'NULL', '$2')}) m`, [lab, today, tz])).rows[0]);
    return {...e, ...(await canceladasAnio(c, today))};
  }

  // ARR-06 (David, 2026-11-09): los selectores de doctor buscan en el servidor, con límite, en vez de cargar todos.
  const buscarDentistas = z.strictObject({q: busqueda, ids: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(,[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){0,49}$/).optional(),
    solo_activos: z.enum(['true', 'false']).optional().default('false'), excluir_cliente: uuid.optional(),
    // DP30 (R-18): para vincular solo se ofrecen doctores sin cliente activo; el disparador 104 rechazaría el resto.
    sin_cliente: z.enum(['true', 'false']).optional().default('false'), limit: limitParam(50, 20)});
  read('/api/v1/dentistas/buscar', LEER, async (c, req) => {
    const q = parse(buscarDentistas, req.query ?? {});
    const term = q.q ? foldText(q.q) || null : null;
    const ids = q.ids ? q.ids.split(',') : null;
    const rows = (await c.query(`SELECT d.id,d.display_name AS nombre,d.active AS activo,dp.code AS codigo,dp.specialty AS especialidad,
        coalesce((SELECT json_agg(json_build_object('cliente_id',cu.id,'nombre',cu.display_name,'tipo',cu.kind) ORDER BY lower(cu.display_name))
          FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
          WHERE cd.laboratory_id=d.laboratory_id AND cd.dentist_id=d.id AND cd.active),'[]') AS vinculos
      FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
      WHERE d.laboratory_id=$1 AND ($2::uuid[] IS NULL OR d.id=ANY($2)) AND ($3::boolean IS NOT TRUE OR d.active)
        AND ($4::uuid IS NULL OR NOT EXISTS(SELECT 1 FROM customer_dentists x WHERE x.laboratory_id=d.laboratory_id AND x.dentist_id=d.id AND x.customer_id=$4 AND x.active))
        AND ($5::text IS NULL OR strpos(${fold("concat_ws(' ',d.display_name,dp.code)")},$5)>0)
        AND ($7::boolean IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM customer_dentists y WHERE y.laboratory_id=d.laboratory_id AND y.dentist_id=d.id AND y.active))
      ORDER BY lower(d.display_name),d.id LIMIT $6`, [lab, ids, q.solo_activos === 'true', q.excluir_cliente ?? null, term, q.limit, q.sin_cliente === 'true'])).rows;
    return {items: rows};
  });

  // ── Opciones de formularios y filtros ────────────────────────────────────────────────────────────────────
  read('/api/v1/dentistas/opciones', LEER, async (c, req, auth) => {
    const eco = verEconomia(auth);
    const ajuste = async scope => (await currentSettings(c, config, scope))?.payload ?? null;
    const listas = eco ? (await c.query('SELECT id,code,name,is_default FROM price_lists WHERE laboratory_id=$1 AND active ORDER BY name', [lab])).rows : [];
    const sedes = (await c.query('SELECT id,code,display_name AS name FROM sites WHERE laboratory_id=$1 AND active ORDER BY code', [lab])).rows;
    const catalogo = (await c.query(`SELECT catalog_key,code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND active
      AND catalog_key IN ('zonas','tipos_archivo_cliente') ORDER BY catalog_key,ordinal,code`, [lab])).rows;
    const clientes = (await c.query(`SELECT cu.id,cu.display_name AS nombre,cu.kind AS tipo,cu.active AS activo,cp.code AS codigo,cp.status AS estado FROM customers cu
      LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 ORDER BY cu.kind,lower(cu.display_name),cu.id`, [lab])).rows;
    return {economia_visible: eco, puede: {gestionar: labScope(auth, 'dentistas.gestionar'), notas: labScope(auth, 'dentistas.notas'), economia: eco},
      estados: await ajuste('clientes.estados'), transiciones: await ajuste('clientes.transiciones'), independientes: await ajuste('clientes.independientes'),
      matriz: await ajuste('clientes.matriz'), listas_precios: listas, sedes,
      zonas: catalogo.filter(x => x.catalog_key === 'zonas').map(({catalog_key, ...x}) => x),
      categorias_archivo: catalogo.filter(x => x.catalog_key === 'tipos_archivo_cliente').map(({catalog_key, ...x}) => x),
      clientes, catalogos: {estados: ESTADOS, canales: CANALES, especialidades: ESPECIALIDADES, segmentos_doctor: CLASIFICACIONES,
        visibilidad: VISIBILIDAD, quien_crea: QUIEN_CREA, quien_aprueba: QUIEN_APRUEBA, estados_orden: ESTADOS_ORDEN}};
  });

  // ── Resumen del módulo (pestaña Resumen, contadores de pestañas) ─────────────────────────────────────────
  read('/api/v1/dentistas/resumen', LEER, async (c, req, auth) => {
    const today = await labToday(c, config);
    const eco = verEconomia(auth);
    const porEstado = (await c.query(`SELECT coalesce(cp.status,'sin_perfil') AS estado,count(*)::int AS n,
        (array_agg(cu.display_name ORDER BY lower(cu.display_name)))[1:3] AS nombres
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.kind='clinic' GROUP BY 1`, [lab])).rows;
    const clientes = (await c.query(`SELECT count(*) FILTER (WHERE kind='clinic')::int AS clinicas,count(*) FILTER (WHERE kind='independent_dentist')::int AS independientes,
      count(*) FILTER (WHERE kind='laboratorio')::int AS laboratorios
      FROM customers WHERE laboratory_id=$1`, [lab])).rows[0];
    const doctores = (await c.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE d.active)::int AS activos,
        count(*) FILTER (WHERE dp.classification='riesgo')::int AS en_riesgo,
        count(*) FILTER (WHERE EXISTS(SELECT 1 FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
          JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
          WHERE cd.laboratory_id=d.laboratory_id AND cd.dentist_id=d.id AND cd.active AND cu.kind='clinic' AND cp.status='activo'))::int AS en_clinicas_activas,
        count(*) FILTER (WHERE EXISTS(SELECT 1 FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
          WHERE cd.laboratory_id=d.laboratory_id AND cd.dentist_id=d.id AND cd.active AND cu.kind='independent_dentist'))::int AS independientes
      FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1`, [lab])).rows[0];
    const especialidades = (await c.query(`SELECT coalesce(dp.specialty,'sin_especialidad') AS especialidad,count(*)::int AS n FROM dentists d
      LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 GROUP BY 1 ORDER BY 2 DESC,1`, [lab])).rows;
    const ordenes = (await c.query(`WITH ord AS (${ORDENES_SQL}) SELECT count(*)::int AS total,count(*) FILTER (WHERE ord.estado_general NOT IN ('entregada','cancelada'))::int AS activas,
        count(*) FILTER (WHERE ord.estado_general NOT IN ('entregada','cancelada') AND cu.kind='clinic')::int AS activas_clinicas,
        count(*) FILTER (WHERE ord.estado_general NOT IN ('entregada','cancelada') AND cu.kind='independent_dentist')::int AS activas_independientes
      FROM ord LEFT JOIN customers cu ON cu.laboratory_id=$1 AND cu.id=ord.customer_id`, [lab])).rows[0];
    // Facturación del año por doctor solicitante: ingreso neto del año de sus órdenes (AUD-25); sin economía no se calcula.
    const top = (await c.query(`WITH ord AS (${ORDENES_SQL}),
      cnt AS (SELECT dentist_id,count(*) FILTER (WHERE ${fecha('submitted_at')}>=${inicioAnio('$2')})::int AS ordenes_anio FROM ord GROUP BY dentist_id),
      fac AS (SELECT dentist_id,sum(importe) AS anio FROM (${ingresoDoctor(ingreso('$3', inicioAnio('$2'), '$2'))}) f WHERE $4::boolean GROUP BY dentist_id)
      SELECT d.id,d.display_name AS nombre,dp.specialty AS especialidad,coalesce(cnt.ordenes_anio,0) AS ordenes_anio,coalesce(fac.anio,0) AS fact_num,
        ${dinero('fac.anio')} AS facturado_anio
      FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
      LEFT JOIN cnt ON cnt.dentist_id=d.id LEFT JOIN fac ON fac.dentist_id=d.id WHERE d.laboratory_id=$1
      ORDER BY ${eco ? 'fact_num DESC,' : ''}ordenes_anio DESC,lower(d.display_name) LIMIT 5`, [lab, today, tz, eco])).rows
      .map(({fact_num, facturado_anio, ...r}) => (eco ? {...r, facturado_anio} : r));
    const alertasDe = (entidad, alias) => `coalesce((SELECT json_agg(json_build_object('id',n.id,'severidad',n.severity,'texto',n.body) ORDER BY n.created_at DESC)
      FROM crm_notes n WHERE n.laboratory_id=${alias}.laboratory_id AND n.entity='${entidad}' AND n.entity_id=${alias}.id AND n.kind='alerta' AND n.resolved_at IS NULL),'[]')`;
    const riesgoDoctores = (await c.query(`SELECT d.id,d.display_name AS nombre,dp.classification AS segmento,${alertasDe('dentista', 'd')} AS alertas
      FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
      WHERE d.laboratory_id=$1 AND (dp.classification='riesgo' OR EXISTS(SELECT 1 FROM crm_notes n WHERE n.laboratory_id=d.laboratory_id AND n.entity='dentista'
        AND n.entity_id=d.id AND n.kind='alerta' AND n.resolved_at IS NULL)) ORDER BY lower(d.display_name) LIMIT 20`, [lab])).rows;
    const riesgoClientes = (await c.query(`SELECT cu.id,cu.display_name AS nombre,cu.kind AS tipo,cp.status AS estado,${alertasDe('cliente', 'cu')} AS alertas
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND EXISTS(SELECT 1 FROM crm_notes n WHERE n.laboratory_id=cu.laboratory_id AND n.entity='cliente' AND n.entity_id=cu.id
        AND n.kind='alerta' AND n.resolved_at IS NULL) ORDER BY lower(cu.display_name) LIMIT 20`, [lab])).rows;
    const conteos = (await c.query(`SELECT (SELECT count(*) FROM crm_notes WHERE laboratory_id=$1)::int AS notas,
        (SELECT count(*) FROM crm_notes WHERE laboratory_id=$1 AND kind='alerta' AND resolved_at IS NULL)::int AS alertas_abiertas,
        (SELECT count(*) FROM attachments WHERE laboratory_id=$1 AND entity IN ('cliente','dentista') AND withdrawn_at IS NULL AND ($2::boolean OR visibility<>'comercial'))::int AS archivos`,
      [lab, eco])).rows[0];
    let economia = {visible: false};
    if (eco) economia = {visible: true, ...(await economiaGeneral(c, today))};
    const estados = Object.fromEntries([...ESTADOS, 'sin_perfil'].map(k => {
      const row = porEstado.find(r => r.estado === k);
      return [k, {n: row?.n ?? 0, nombres: row?.nombres ?? []}];
    }));
    return {today, economia_visible: eco, clinicas: {total: clientes.clinicas, por_estado: estados}, independientes: clientes.independientes, laboratorios: clientes.laboratorios,
      doctores, especialidades, ordenes, top_doctores: top, riesgo: {doctores: riesgoDoctores, clientes: riesgoClientes},
      conteos: {clinicas: clientes.clinicas, doctores: doctores.total, historial: ordenes.total, notas: conteos.notas, archivos: conteos.archivos,
        alertas_abiertas: conteos.alertas_abiertas}, economia};
  });

  // ── Directorio de clientes (clínicas; también cuentas de doctores independientes) ─────────────────────────
  const listaClientes = z.strictObject({q: busqueda, estado: z.enum(ESTADOS).optional(), tipo: z.enum(['clinica', 'independiente', 'laboratorio', 'todos']).optional().default('clinica'),
    cursor: cursorParam, limit: limitParam(100, 60)});
  read('/api/v1/dentistas/clientes', LEER, async (c, req, auth) => {
    const q = parse(listaClientes, req.query ?? {});
    const eco = verEconomia(auth);
    const today = await labToday(c, config);
    const term = q.q ? foldText(q.q) || null : null;
    const codec = cursorFor({ruta: 'dentistas.clientes', q: term, estado: q.estado, tipo: q.tipo, limit: q.limit});
    const cur = codec.decode(q.cursor, [KEY, ID]);
    const kinds = q.tipo === 'clinica' ? ['clinic'] : q.tipo === 'independiente' ? ['independent_dentist'] : q.tipo === 'laboratorio' ? ['laboratorio'] : ['clinic', 'independent_dentist', 'laboratorio'];
    const filtro = `($3::text IS NULL OR cp.status=$3)
      AND ($4::text IS NULL OR strpos(${fold("concat_ws(' ',cu.display_name,cp.code,cp.legal_name,cp.address,cp.email,cp.phone)")},$4)>0)`;
    const rows = (await c.query(`WITH ord AS (${ORDENES_SQL}),
      agg AS (SELECT customer_id,count(*) FILTER (WHERE estado_general NOT IN ('entregada','cancelada'))::int AS activas,count(*)::int AS total,max(submitted_at) AS ultima FROM ord GROUP BY customer_id),
      lnk AS (SELECT customer_id,count(*) FILTER (WHERE active)::int AS doctores FROM customer_dentists WHERE laboratory_id=$1 GROUP BY customer_id),
      alr AS (SELECT entity_id,count(*)::int AS n FROM crm_notes WHERE laboratory_id=$1 AND entity='cliente' AND kind='alerta' AND resolved_at IS NULL GROUP BY entity_id),
      eco AS (SELECT customer_id,count(*)::int AS cargos,sum(balance) AS saldo,sum(balance) FILTER (WHERE due_date<$5::date AND balance>0 AND NOT por_decidir) AS vencido,
        sum(balance) FILTER (WHERE por_decidir) AS por_decidir FROM (${CARGOS_SQL}) x GROUP BY customer_id)
      SELECT cu.id,cu.kind AS tipo,cu.display_name AS nombre,cu.active AS activo,cp.code AS codigo,cp.legal_name AS razon_social,cp.status AS estado,cp.address AS direccion,
        cp.phone AS telefono,cp.email,cp.schedule AS horario,coalesce(cp.preferred_channels,'{}') AS canales,coalesce(l.doctores,0) AS doctores,
        coalesce(a.activas,0) AS ordenes_activas,coalesce(a.total,0) AS ordenes_total,${fecha('a.ultima')}::text AS ultima_orden,coalesce(al.n,0) AS alertas,
        coalesce(e.cargos,0) AS cargos,${dinero('e.saldo')} AS saldo,${dinero('e.vencido')} AS vencido,${dinero('e.por_decidir')} AS por_decidir,lower(cu.display_name) AS sort_key
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      LEFT JOIN agg a ON a.customer_id=cu.id LEFT JOIN lnk l ON l.customer_id=cu.id LEFT JOIN alr al ON al.entity_id=cu.id LEFT JOIN eco e ON e.customer_id=cu.id
      WHERE cu.laboratory_id=$1 AND cu.kind=ANY($2::text[]) AND ${filtro} AND ($6::text IS NULL OR (lower(cu.display_name),cu.id)>($6::text,$7::uuid))
      ORDER BY lower(cu.display_name),cu.id LIMIT $8`, [lab, kinds, q.estado ?? null, term, today, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const totals = (await c.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE ${filtro})::int AS filtrados FROM customers cu
      LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.kind=ANY($2::text[])`,
      [lab, kinds, q.estado ?? null, term])).rows[0];
    const res = page(rows, q.limit, codec, r => [r.sort_key, r.id], ['sort_key']);
    // AUD-73: el vencido y el estado de cobro sin lo por decidir, que va aparte (`por_decidir`, todo su saldo).
    res.items = res.items.map(({cargos, saldo, vencido, por_decidir, ...r}) => ({...r,
      economia: eco ? {visible: true, saldo, vencido, por_decidir, estado_cobro: estadoCobro({cargos, saldo, vencido})} : {visible: false}}));
    return {...res, ...totals, economia_visible: eco, today};
  });

  read('/api/v1/dentistas/clientes/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const eco = verEconomia(auth);
    const today = await labToday(c, config);
    const base = (await c.query(`SELECT cu.id,cu.kind AS tipo,cu.display_name AS nombre,cu.active AS activo,${isoText('cu.created_at')} AS creado,
        cp.code AS codigo,cp.legal_name AS razon_social,cp.status AS estado,cp.address AS direccion,cp.phone AS telefono,cp.email,cp.schedule AS horario,
        coalesce(cp.preferred_channels,'{}') AS canales,cp.price_list_id,pl.code AS price_list_code,pl.name AS price_list_name,cp.credit_days,cp.credit_limit::text AS credit_limit,
        cp.site_id,si.code AS site_code,si.display_name AS site_name,cp.zone_code,coalesce(cp.revision::text,'0') AS revision
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      LEFT JOIN price_lists pl ON (pl.laboratory_id,pl.id)=(cp.laboratory_id,cp.price_list_id)
      LEFT JOIN sites si ON (si.laboratory_id,si.id)=(cp.laboratory_id,cp.site_id)
      WHERE cu.laboratory_id=$1 AND cu.id=$2`, [lab, id])).rows[0];
    if (!base) throw new ApiError(404, 'NO_ENCONTRADO');
    const contactos = (await c.query(`SELECT id,name AS nombre,role_label AS rol,phone AS telefono,email,is_billing AS es_facturacion,is_primary AS es_principal,
      active AS activo,revision::text AS revision FROM customer_contacts WHERE laboratory_id=$1 AND customer_id=$2
      ORDER BY active DESC,is_primary DESC,lower(name),id`, [lab, id])).rows;
    const doctores = (await c.query(`WITH ord AS (${ORDENES_SQL} AND o.customer_id=$2)
      SELECT d.id,d.display_name AS nombre,d.active AS dentista_activo,dp.code AS codigo,dp.specialty AS especialidad,dp.classification AS segmento,cd.active AS vinculo_activo,
        (SELECT count(*) FROM ord WHERE ord.dentist_id=d.id AND ord.estado_general NOT IN ('entregada','cancelada'))::int AS casos_activos,
        (SELECT ${fecha('max(ord.submitted_at)')}::text FROM ord WHERE ord.dentist_id=d.id) AS ultima_orden
      FROM customer_dentists cd JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
      LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
      WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 ORDER BY cd.active DESC,lower(d.display_name),d.id`, [lab, id])).rows;
    const portal = (await c.query(`SELECT ps.who_creates_orders AS quien_crea,ps.who_approves_charges AS quien_aprueba,ps.visibility AS visibilidad,
        ps.billing_contact_id AS responsable_id,ps.revision::text AS revision FROM customer_portal_settings ps WHERE ps.laboratory_id=$1 AND ps.customer_id=$2`, [lab, id])).rows[0] ?? null;
    const ordenes = (await c.query(`WITH ord AS (${ORDENES_SQL} AND o.customer_id=$2)
      SELECT count(*) FILTER (WHERE estado_general NOT IN ('entregada','cancelada'))::int AS activas,count(*)::int AS total,${fecha('max(submitted_at)')}::text AS ultima,
        count(*) FILTER (WHERE submitted_at>clock_timestamp()-interval '90 days')::int AS ultimos_90_dias FROM ord`, [lab, id])).rows[0];
    const alertas = (await c.query(`SELECT count(*)::int AS n FROM crm_notes WHERE laboratory_id=$1 AND entity='cliente' AND entity_id=$2 AND kind='alerta'
      AND resolved_at IS NULL`, [lab, id])).rows[0].n;
    const estados = (await currentSettings(c, config, 'clientes.estados'))?.payload ?? null;
    const {price_list_id, price_list_code, price_list_name, credit_days, credit_limit, ...general} = base;
    let economia = {visible: false};
    if (eco) {
      const cuenta = await cuentaDeCliente(c, id, today, {movimientos: 0});
      const {movimientos, ...resto} = cuenta;
      economia = {visible: true, ...resto};
    }
    return {...general,
      condiciones: eco ? {visible: true,
        lista_precios: price_list_id ? {id: price_list_id, code: price_list_code, name: price_list_name} : null, dias_credito: credit_days, limite_credito: credit_limit} : {visible: false},
      estado_info: base.estado ? estados?.[base.estado] ?? null : null, contactos, doctores, portal, ordenes, alertas_abiertas: alertas, economia, today,
      puede: {gestionar: labScope(auth, 'dentistas.gestionar'), notas: labScope(auth, 'dentistas.notas'), economia: eco}};
  });

  // ── Vista previa INTERNA del portal de clínica (lo que vería la clínica según su configuración) ───────────
  read('/api/v1/dentistas/clientes/:id/portal', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const eco = verEconomia(auth), pacientes = labScope(auth, 'ordenes.leer');
    const today = await labToday(c, config);
    const cli = (await c.query(`SELECT cu.id,cu.kind AS tipo,cu.display_name AS nombre,cp.code AS codigo,cp.status AS estado,cp.credit_limit::text AS limite_credito,
      cp.credit_days AS dias_credito FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.id=$2`, [lab, id])).rows[0];
    if (!cli) throw new ApiError(404, 'NO_ENCONTRADO');
    if (cli.tipo !== 'clinic') fail(409, 'NO_ES_CLINICA', 'la vista de portal aplica solo a clínicas');
    const cfg = (await c.query(`SELECT who_creates_orders AS quien_crea,who_approves_charges AS quien_aprueba,visibility AS visibilidad,billing_contact_id AS responsable_id,
      revision::text AS revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2`, [lab, id])).rows[0] ?? null;
    const responsable = cfg?.responsable_id ? (await c.query(`SELECT id,name AS nombre,role_label AS rol,phone AS telefono,email FROM customer_contacts
      WHERE laboratory_id=$1 AND id=$2`, [lab, cfg.responsable_id])).rows[0] ?? null : null;
    const ve = Object.fromEntries(VISIBILIDAD.map(k => [k, !!cfg?.visibilidad?.includes(k)]));
    const verCuenta = ve.estado_cuenta && eco;
    const doctores = (await c.query(`SELECT d.id,d.display_name AS nombre,dp.specialty AS especialidad,cd.active AS vinculo_activo FROM customer_dentists cd
      JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id) LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
      WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 ORDER BY cd.active DESC,lower(d.display_name)`, [lab, id])).rows;
    // «Órdenes» = trabajos en curso; «Historial» = trabajos entregados. Lo no habilitado no sale del servidor.
    // AUD-106: `estado_externo` separa «Devuelta», «Aceptada» y «En revisión» (estadoParaClinica, R-188), como la captura.
    // AUD-73: `saldo_en_revision` marca la orden cuyo saldo está por decidir (cancelada antes de producción, sin «se cobra»; POR_DECIDIR_SQL).
    // Se listan hasta LISTA_PORTAL: primero las que siguen en el laboratorio. Los conteos por estado cuentan todas.
    const filas = (ve.ordenes || ve.historial) ? (await c.query(`SELECT x.* FROM (SELECT o.submitted_at AS recibida,o.id AS order_id,oa.folio,h.patient_reference,d.id AS dentist_id,d.display_name AS dentist_name,
        ${ESTADO_GENERAL_SQL} AS estado_general,oa.review_status,${fecha('o.submitted_at')}::text AS ingreso,${fecha('oa.delivered_at')}::text AS entrega,
        ${CATEGORIAS_SQL} AS categorias,${TRABAJO_SQL} AS trabajo,${AVANCE_SQL} AS avance,oa.amount::text AS monto,cx.balance::text AS saldo,cx.due_date::text AS vence,
        ${POR_DECIDIR_SQL} AS saldo_en_revision
      FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
      ${UNIDADES_LATERAL} ${COBRO_LATERAL}
      WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL ORDER BY (oa.delivered_at IS NULL) DESC,o.submitted_at DESC,o.id LIMIT ${LISTA_PORTAL}) x
      ORDER BY x.recibida DESC,x.order_id`, [lab, id])).rows : [];
    const ordenes = filas.filter(r => (['entregada', 'cancelada'].includes(r.estado_general) ? ve.historial : ve.ordenes))
      .map(({recibida: _, patient_reference, monto, saldo, vence, saldo_en_revision: enRevision, review_status, ...r}) => ({
        ...r, paciente: pacientes ? patient_reference : null, estado_externo: estadoParaClinica(r.estado_general, review_status),
        requiere_correccion: review_status === 'requiere_correccion',
        ...(verCuenta ? {monto, saldo, vence, saldo_en_revision: enRevision} : {})}));
    const conteos = {por_estado: {}, correcciones: 0, total: 0};
    if (ve.ordenes || ve.historial) {
      for (const g of (await c.query(`SELECT ${ESTADO_GENERAL_SQL} AS estado_general,oa.review_status,count(*)::int AS n
        FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) ${UNIDADES_LATERAL}
        WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL GROUP BY 1,2`, [lab, id])).rows) {
        if (!(g.estado_general === 'entregada' ? ve.historial : ve.ordenes)) continue;
        const k = estadoParaClinica(g.estado_general, g.review_status);
        conteos.por_estado[k] = (conteos.por_estado[k] ?? 0) + g.n;
        conteos.total += g.n;
        if (g.review_status === 'requiere_correccion') conteos.correcciones += g.n;
      }
    }
    let tipos = null;
    if (ve.tipos_trabajo) {
      // AUD-39 (David, 2026-10-07): sin las órdenes canceladas (ni sus trabajos ni su importe de lista). Las no aprobadas siguen.
      tipos = (await c.query(`SELECT ci.category AS categoria,count(*)::int AS trabajos,count(DISTINCT w.order_id)::int AS ordenes,
          ${dinero('sum(qw.subtotal)')} AS monto
        FROM works w JOIN orders o ON (o.laboratory_id,o.id)=(w.laboratory_id,w.order_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(w.laboratory_id,w.order_id)
        JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)
        LEFT JOIN order_quote_works qw ON (qw.laboratory_id,qw.order_id,qw.quote_revision,qw.work_id)=
          (w.laboratory_id,w.order_id,coalesce(oa.frozen_quote_revision,oa.current_quote_revision),w.id)
        WHERE w.laboratory_id=$1 AND o.customer_id=$2 AND o.submitted_at IS NOT NULL AND w.retired_at IS NULL
          AND oa.cancelled_at IS NULL
        GROUP BY ci.category ORDER BY 2 DESC,1`, [lab, id])).rows.map(({monto, ...t}) => (verCuenta ? {...t, monto} : t));
    }
    // AUD-73 (David, 2026-10-08): la clínica ve lo por decidir dentro de su saldo como «en revisión» (`saldo_en_revision` y
    // `cargos_en_revision`), nunca como vencido: el vencido, sus cargos y la alerta «Saldo vencido con el laboratorio» no lo cuentan.
    let cuenta = null;
    if (verCuenta) {
      const {por_decidir: enRevision, cargos_por_decidir: cargosEnRevision, ...resto} = await cuentaDeCliente(c, id, today, {movimientos: 50});
      cuenta = {...resto, saldo_en_revision: enRevision, cargos_en_revision: cargosEnRevision, limite_credito: cli.limite_credito, dias_credito: cli.dias_credito};
    }
    // Saldo por doctor solicitante (numeric en PostgreSQL), solo si la economía es visible. AUD-89 (David, 2026-10-08): además,
    // la parte de ese saldo que está en revisión (por decidir, CARGOS_SQL.por_decidir), solo de los doctores que la tienen:
    // `saldos_en_revision_por_doctor`, para decir «incluye $Y de saldo en revisión» junto al saldo del doctor.
    const porDoctor = verCuenta ? (await c.query(`WITH x AS (${CARGOS_SQL} AND ch.customer_id=$2 AND ch.kind='orden')
      SELECT h.requesting_dentist_id AS dentist_id,${dinero('sum(x.balance)')} AS saldo,${dinero('sum(x.balance) FILTER (WHERE x.por_decidir)')} AS en_revision
      FROM x JOIN orders o ON o.laboratory_id=$1 AND o.id=x.order_id
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) GROUP BY 1`, [lab, id])).rows : null;
    const saldosDoctor = porDoctor ? Object.fromEntries(porDoctor.map(r => [r.dentist_id, r.saldo])) : null;
    const enRevisionDoctor = porDoctor ? Object.fromEntries(porDoctor.filter(r => Number(r.en_revision) > 0).map(r => [r.dentist_id, r.en_revision])) : null;
    const alertas = [];
    if (ve.alertas) {
      for (const o of ordenes) {
        if (o.requiere_correccion) alertas.push({nivel: 'advertencia', tipo: 'correccion', order_id: o.order_id, titulo: `Corrección solicitada · ${o.folio}`, detalle: `${o.dentist_name} · ${o.trabajo ?? ''}`});
        else if (o.estado_general === 'terminada') alertas.push({nivel: 'info', tipo: 'lista', order_id: o.order_id, titulo: `Lista para entrega · ${o.folio}`, detalle: `${o.dentist_name} · ${o.trabajo ?? ''}`});
        else if (o.estado_general === 'entregada' && o.entrega && o.entrega >= new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10)) {
          alertas.push({nivel: 'ok', tipo: 'entregada', order_id: o.order_id, titulo: `Trabajo entregado · ${o.folio}`, detalle: `${o.dentist_name} · ${o.entrega}`});
        }
      }
      const enRevision = conteos.por_estado.en_revision ?? 0;
      if (enRevision) alertas.push({nivel: 'info', tipo: 'revision', titulo: `${enRevision} ${enRevision === 1 ? 'orden' : 'órdenes'} en revisión del laboratorio`, detalle: 'Pendientes de aprobación por el laboratorio'});
      if (cuenta && Number(cuenta.vencido) > 0) alertas.unshift({nivel: 'critica', tipo: 'vencido', titulo: 'Saldo vencido con el laboratorio', detalle: `${cuenta.cargos_vencidos} cargo(s) vencido(s)`, importe: cuenta.vencido});
      else if (cuenta && Number(cuenta.saldo) > 0) {
        alertas.unshift({nivel: 'info', tipo: 'saldo', titulo: 'Saldo pendiente con el laboratorio', detalle: 'Cargos autorizados por pagar', importe: cuenta.saldo,
          ...(Number(cuenta.saldo_en_revision) > 0 ? {saldo_en_revision: cuenta.saldo_en_revision} : {})});
      }
    }
    return {today, cliente: {id: cli.id, codigo: cli.codigo, nombre: cli.nombre, estado: cli.estado}, configurado: !!cfg,
      configuracion: cfg ? {...cfg, responsable} : null, ve, economia_interna: eco, pacientes_visibles: pacientes, cuenta_visible: verCuenta,
      doctores, ordenes, conteos, ordenes_recortadas: ordenes.length < conteos.total, tipos, cuenta, saldos_por_doctor: saldosDoctor, saldos_en_revision_por_doctor: enRevisionDoctor, alertas,
      puede: {gestionar: labScope(auth, 'dentistas.gestionar')}};
  });

  // ── Directorio de doctores ──────────────────────────────────────────────────────────────────────────────
  const listaDoctores = z.strictObject({q: busqueda, especialidad: z.enum([...ESPECIALIDADES, 'sin_especialidad']).optional(),
    segmento: z.enum([...CLASIFICACIONES, 'sin_segmento']).optional(), cliente: z.union([uuid, z.enum(['independientes', 'sin_vinculo'])]).optional(),
    con_alertas: z.enum(['1']).optional(), cursor: cursorParam, limit: limitParam(100, 60)});
  read('/api/v1/dentistas/doctores', LEER, async (c, req, auth) => {
    const q = parse(listaDoctores, req.query ?? {});
    const eco = verEconomia(auth);
    const today = await labToday(c, config);
    const term = q.q ? foldText(q.q) || null : null;
    const codec = cursorFor({ruta: 'dentistas.doctores', q: term, especialidad: q.especialidad, segmento: q.segmento, cliente: q.cliente, con_alertas: q.con_alertas, limit: q.limit});
    const cur = codec.decode(q.cursor, [KEY, ID]);
    const modos = ['independientes', 'sin_vinculo'], clienteId = q.cliente && !modos.includes(q.cliente) ? q.cliente : null, clienteModo = modos.includes(q.cliente) ? q.cliente : null;
    const filtro = `($3::text IS NULL OR coalesce(dp.specialty,'sin_especialidad')=$3) AND ($4::text IS NULL OR coalesce(dp.classification,'sin_segmento')=$4)
      AND ($5::uuid IS NULL OR EXISTS(SELECT 1 FROM customer_dentists x WHERE x.laboratory_id=d.laboratory_id AND x.dentist_id=d.id AND x.customer_id=$5 AND x.active))
      AND ($6::text IS NULL OR ($6='independientes' AND EXISTS(SELECT 1 FROM customer_dentists x JOIN customers xc ON (xc.laboratory_id,xc.id)=(x.laboratory_id,x.customer_id)
          WHERE x.laboratory_id=d.laboratory_id AND x.dentist_id=d.id AND x.active AND xc.kind='independent_dentist'))
        OR ($6='sin_vinculo' AND NOT EXISTS(SELECT 1 FROM customer_dentists x WHERE x.laboratory_id=d.laboratory_id AND x.dentist_id=d.id AND x.active)))
      AND ($7::boolean IS NOT TRUE OR EXISTS(SELECT 1 FROM crm_notes n WHERE n.laboratory_id=d.laboratory_id AND n.entity='dentista' AND n.entity_id=d.id
        AND n.kind='alerta' AND n.resolved_at IS NULL))
      AND ($8::text IS NULL OR strpos(${fold("concat_ws(' ',d.display_name,dp.code,dp.email,dp.phone)")},$8)>0)`;
    const params = [lab, today, q.especialidad ?? null, q.segmento ?? null, clienteId, clienteModo, q.con_alertas === '1', term];
    const rows = (await c.query(`WITH ord AS (${ORDENES_SQL}),
      agg AS (SELECT dentist_id,count(*) FILTER (WHERE estado_general NOT IN ('entregada','cancelada'))::int AS activas,count(*)::int AS total,max(submitted_at) AS ultima,
        count(*) FILTER (WHERE submitted_at>clock_timestamp()-interval '90 days')::int AS recientes,
        count(*) FILTER (WHERE ${fecha('submitted_at')}>=${inicioAnio('$2')})::int AS anio FROM ord GROUP BY dentist_id),
      alr AS (SELECT entity_id,count(*)::int AS n FROM crm_notes WHERE laboratory_id=$1 AND entity='dentista' AND kind='alerta' AND resolved_at IS NULL GROUP BY entity_id),
      lnk AS (SELECT cd.dentist_id,json_agg(json_build_object('cliente_id',cu.id,'nombre',cu.display_name,'tipo',cu.kind,'estado',cp.status,'activo',cd.active)
          ORDER BY cd.active DESC,cu.kind,lower(cu.display_name)) AS vinculos
        FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
        LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cd.laboratory_id=$1 GROUP BY cd.dentist_id),
      fac AS (SELECT dentist_id,sum(importe) FILTER (WHERE fecha>=${inicioAnio('$2')}) AS anio,sum(importe) AS total
        FROM (${ingresoDoctor(ingreso('$12', 'NULL', '$2'))}) f WHERE $13::boolean GROUP BY dentist_id)
      SELECT d.id,d.display_name AS nombre,d.active AS activo,dp.code AS codigo,dp.specialty AS especialidad,dp.phone AS telefono,dp.email,dp.preferred_channel AS canal,
        dp.classification AS segmento,coalesce(dp.preferences,'{}') AS preferencias,coalesce(dp.revision::text,'0') AS revision,coalesce(l.vinculos,'[]') AS vinculos,
        coalesce(a.activas,0) AS casos_activos,coalesce(a.total,0) AS ordenes_total,coalesce(a.recientes,0) AS ordenes_90_dias,coalesce(a.anio,0) AS ordenes_anio,
        ${fecha('a.ultima')}::text AS ultima_orden,coalesce(al.n,0) AS alertas,${dinero('f.anio')} AS facturado_anio,${dinero('f.total')} AS facturado_total,
        lower(d.display_name) AS sort_key
      FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
      LEFT JOIN agg a ON a.dentist_id=d.id LEFT JOIN alr al ON al.entity_id=d.id LEFT JOIN lnk l ON l.dentist_id=d.id LEFT JOIN fac f ON f.dentist_id=d.id
      WHERE d.laboratory_id=$1 AND ${filtro} AND ($9::text IS NULL OR (lower(d.display_name),d.id)>($9::text,$10::uuid))
      ORDER BY lower(d.display_name),d.id LIMIT $11`, [...params, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1, tz, eco])).rows;
    const totals = (await c.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE ${filtro})::int AS filtrados FROM dentists d
      LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND $2::date IS NOT NULL`, params)).rows[0];
    const res = page(rows, q.limit, codec, r => [r.sort_key, r.id], ['sort_key']);
    res.items = res.items.map(({facturado_anio, facturado_total, ...r}) => ({...r, economia: eco ? {visible: true, facturado_anio, facturado_total} : {visible: false}}));
    return {...res, ...totals, economia_visible: eco, today};
  });

  read('/api/v1/dentistas/doctores/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const eco = verEconomia(auth);
    const today = await labToday(c, config);
    const base = (await c.query(`SELECT d.id,d.display_name AS nombre,d.active AS activo,dp.code AS codigo,dp.specialty AS especialidad,dp.phone AS telefono,dp.email,
        dp.preferred_channel AS canal,dp.classification AS segmento,coalesce(dp.preferences,'{}') AS preferencias,coalesce(dp.revision::text,'0') AS revision
      FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND d.id=$2`, [lab, id])).rows[0];
    if (!base) throw new ApiError(404, 'NO_ENCONTRADO');
    const vinculos = (await c.query(`SELECT cu.id AS cliente_id,cu.display_name AS nombre,cu.kind AS tipo,cp.code AS codigo,cp.status AS estado,cd.active AS activo
      FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
      LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cd.laboratory_id=$1 AND cd.dentist_id=$2 ORDER BY cd.active DESC,cu.kind,lower(cu.display_name)`, [lab, id])).rows;
    const alertas = (await c.query(`SELECT n.id,n.severity AS severidad,n.body AS texto,${isoText('n.created_at')} AS creada,u.display_name AS autor FROM crm_notes n
      JOIN users u ON (u.laboratory_id,u.id)=(n.laboratory_id,n.author_id)
      WHERE n.laboratory_id=$1 AND n.entity='dentista' AND n.entity_id=$2 AND n.kind='alerta' AND n.resolved_at IS NULL ORDER BY n.created_at DESC`, [lab, id])).rows;
    const est = (await c.query(`WITH ord AS (${ORDENES_SQL} AND h.requesting_dentist_id=$2)
      SELECT count(*)::int AS ordenes_total,count(*) FILTER (WHERE ${fecha('submitted_at')}>=${inicioAnio('$3')})::int AS ordenes_anio,
        count(*) FILTER (WHERE submitted_at>clock_timestamp()-interval '90 days')::int AS ordenes_90_dias,
        count(*) FILTER (WHERE estado_general NOT IN ('entregada','cancelada'))::int AS casos_activos,${fecha('max(submitted_at)')}::text AS ultima_orden,
        count(*) FILTER (WHERE delivered_at IS NOT NULL)::int AS entregadas,
        round(avg(extract(epoch FROM delivered_at-submitted_at)/86400) FILTER (WHERE delivered_at IS NOT NULL),1)::text AS entrega_promedio_dias,
        ${PUNTUALIDAD} AS entregadas_con_compromiso,
        ${PUNTUALIDAD_OK} AS entregadas_a_tiempo,
        (SELECT count(DISTINCT pu.order_id) FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.order_id IN (SELECT order_id FROM ord))::int AS ordenes_incorporadas,
        (SELECT count(*) FROM reworks r WHERE r.laboratory_id=$1 AND r.order_id IN (SELECT order_id FROM ord))::int AS retrabajos,
        (SELECT count(DISTINCT r.order_id) FROM reworks r WHERE r.laboratory_id=$1 AND r.order_id IN (SELECT order_id FROM ord))::int AS ordenes_con_retrabajo
      FROM ord`, [lab, id, today])).rows[0];
    est.tasa_retrabajo = est.ordenes_incorporadas ? (Math.round((est.ordenes_con_retrabajo / est.ordenes_incorporadas) * 1000) / 10).toFixed(1) : null;
    const casos = (await c.query(`SELECT o.id AS order_id,oa.folio,${fecha('o.submitted_at')}::text AS fecha,${ESTADO_GENERAL_SQL} AS estado_general,
        ${TRABAJO_SQL} AS trabajo,cu.id AS cliente_id,cu.display_name AS cliente,cu.kind AS cliente_tipo
      FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id) ${UNIDADES_LATERAL}
      WHERE o.laboratory_id=$1 AND h.requesting_dentist_id=$2 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL ORDER BY o.submitted_at DESC,o.id LIMIT 20`, [lab, id])).rows;
    let economia = {visible: false};
    if (eco) {
      // Saldo de sus órdenes: CxC. Facturación (año e histórica), órdenes con cargo y promedio: ingreso neto de sus órdenes con
      // el cálculo único (AUD-25), sin las canceladas antes de producción (AUD-37), con lo que cobranza decidió cobrar de ellas
      // (AUD-71); promedio = facturación histórica de sus órdenes con cargo (sin lo decidido «se cobra», como en Estadísticas) ÷
      // órdenes con cargo.
      const e = (await c.query(`WITH x AS (${CARGOS_SQL} AND ch.kind='orden'), ord AS (SELECT o.id FROM orders o
          JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
          WHERE o.laboratory_id=$1 AND h.requesting_dentist_id=$2)
        SELECT ${dinero('sum(x.balance)')} AS saldo_ordenes FROM x WHERE x.order_id IN (SELECT id FROM ord)`, [lab, id])).rows[0];
      Object.assign(e, (await c.query(`WITH f AS (${ingresoDoctor(ingreso('$4', 'NULL', '$3'))}) SELECT count(*) FILTER (WHERE f.es_cargo=1)::int AS ordenes_con_cargo,
          ${dinero(`sum(f.importe) FILTER (WHERE f.fecha>=${inicioAnio('$3')})`)} AS facturado_anio,${dinero('sum(f.importe)')} AS facturado_total,
          CASE WHEN count(*) FILTER (WHERE f.es_cargo=1)>0 THEN round(coalesce(sum(f.importe) FILTER (WHERE f.kind='orden'),0)/count(*) FILTER (WHERE f.es_cargo=1),2)::text END AS promedio_orden
        FROM f WHERE f.dentist_id=$2`, [lab, id, today, tz])).rows[0]);
      economia = {visible: true, ...e};
    }
    return {...base, vinculos, cuenta_independiente: vinculos.find(v => ['independent_dentist', 'laboratorio'].includes(v.tipo) && v.activo) ?? null, alertas, estadisticas: est, casos,
      economia, today, puede: {gestionar: labScope(auth, 'dentistas.gestionar'), notas: labScope(auth, 'dentistas.notas'), economia: eco}};
  });

  // ── Historial de órdenes por cliente y doctor (proyección operativa, sin importes ni datos del paciente) ─────
  const listaHistorial = z.strictObject({q: busqueda, cliente: z.union([uuid, z.literal('independientes')]).optional(), dentista: uuid.optional(),
    estado: z.enum(ESTADOS_ORDEN).optional(), cursor: cursorParam, limit: limitParam(100, 50)});
  read('/api/v1/dentistas/historial', LEER, async (c, req) => {
    const q = parse(listaHistorial, req.query ?? {});
    const term = q.q ? foldText(q.q) || null : null;
    const codec = cursorFor({ruta: 'dentistas.historial', q: term, cliente: q.cliente, dentista: q.dentista, estado: q.estado, limit: q.limit});
    const cur = codec.decode(q.cursor, [AT, ID]);
    const clienteId = q.cliente && q.cliente !== 'independientes' ? q.cliente : null;
    const cte = `WITH ord AS (SELECT o.id AS order_id,oa.folio,o.submitted_at,o.customer_id,cu.display_name AS cliente,cu.kind AS cliente_tipo,
        h.requesting_dentist_id AS dentista_id,d.display_name AS dentista,${ESTADO_GENERAL_SQL} AS estado_general,oa.delivered_at,oa.committed_due_date,${TRABAJO_SQL} AS trabajo
      FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
      LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id) ${UNIDADES_LATERAL} WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL)`;
    const filtro = `($2::uuid IS NULL OR customer_id=$2) AND ($3::boolean IS NOT TRUE OR cliente_tipo='independent_dentist') AND ($4::uuid IS NULL OR dentista_id=$4)
      AND ($5::text IS NULL OR estado_general=$5) AND ($6::text IS NULL OR strpos(${fold("concat_ws(' ',folio,trabajo,dentista,cliente)")},$6)>0)`;
    const params = [lab, clienteId, q.cliente === 'independientes', q.dentista ?? null, q.estado ?? null, term];
    const rows = (await c.query(`${cte} SELECT order_id,folio,${isoText('submitted_at')} AS ingreso,${fecha('submitted_at')}::text AS fecha,customer_id AS cliente_id,cliente,
        cliente_tipo,dentista_id,dentista,estado_general,${fecha('delivered_at')}::text AS entrega,committed_due_date::text AS compromiso,trabajo,${atText('submitted_at')} AS cursor_at
      FROM ord WHERE ${filtro} AND ($7::timestamptz IS NULL OR (submitted_at,order_id)<($7::timestamptz,$8::uuid))
      ORDER BY submitted_at DESC,order_id DESC LIMIT $9`, [...params, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const totals = (await c.query(`${cte} SELECT count(*)::int AS total,count(*) FILTER (WHERE ${filtro})::int AS filtrados FROM ord`, params)).rows[0];
    return {...page(rows, q.limit, codec, r => [r.cursor_at, r.order_id], ['cursor_at']), ...totals};
  });

  // ── Estadísticas DERIVADAS de órdenes, calidad y (con permiso) CxC ────────────────────────────────────────
  const consultaEstadisticas = z.strictObject({periodo: z.enum(['30d', '90d', 'anio', '12m', 'todo']).optional().default('anio'), cliente: uuid.optional(), dentista: uuid.optional()});
  read('/api/v1/dentistas/estadisticas', LEER, async (c, req, auth) => {
    const q = parse(consultaEstadisticas, req.query ?? {});
    const eco = verEconomia(auth);
    const today = await labToday(c, config);
    const desde = (await c.query(`SELECT CASE $2::text WHEN '30d' THEN ($1::date-29) WHEN '90d' THEN ($1::date-89) WHEN 'anio' THEN ${inicioAnio('$1')}
      WHEN '12m' THEN (date_trunc('month',$1::date)-interval '11 months')::date ELSE NULL END::text AS d`, [today, q.periodo])).rows[0].d;
    const cte = `WITH ord AS (${ORDENES_SQL} AND ($2::date IS NULL OR ${fecha('o.submitted_at')}>=$2::date) AND ($3::uuid IS NULL OR o.customer_id=$3)
      AND ($4::uuid IS NULL OR h.requesting_dentist_id=$4))`;
    const params = [lab, desde, q.cliente ?? null, q.dentista ?? null];
    const ordenes = (await c.query(`${cte} SELECT count(*)::int AS total,count(*) FILTER (WHERE estado_general='entregada')::int AS entregadas,
        count(*) FILTER (WHERE estado_general NOT IN ('entregada','cancelada'))::int AS activas,
        coalesce((SELECT json_object_agg(t.estado_general,t.n) FROM (SELECT estado_general,count(*)::int AS n FROM ord GROUP BY 1) t),'{}') AS por_estado
      FROM ord`, params)).rows[0];
    const categorias = (await c.query(`${cte} SELECT ci.category AS categoria,count(*)::int AS trabajos,count(DISTINCT w.order_id)::int AS ordenes
      FROM works w JOIN ord ON ord.order_id=w.order_id JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id) WHERE w.laboratory_id=$1 AND w.retired_at IS NULL GROUP BY 1 ORDER BY 2 DESC,1`,
    params)).rows;
    const meses = (await c.query(`${cte} SELECT to_char(${fecha('submitted_at')},'YYYY-MM') AS mes,count(*)::int AS ordenes,
        count(*) FILTER (WHERE estado_general='entregada')::int AS entregadas FROM ord GROUP BY 1 ORDER BY 1`, params)).rows;
    const entrega = (await c.query(`${cte} SELECT count(*) FILTER (WHERE delivered_at IS NOT NULL)::int AS entregadas,
        round(avg(extract(epoch FROM delivered_at-submitted_at)/86400) FILTER (WHERE delivered_at IS NOT NULL),1)::text AS promedio_dias,
        ${PUNTUALIDAD} AS con_compromiso,
        ${PUNTUALIDAD_OK} AS a_tiempo FROM ord`, params)).rows[0];
    entrega.tasa_a_tiempo = entrega.con_compromiso ? (Math.round((entrega.a_tiempo / entrega.con_compromiso) * 1000) / 10).toFixed(1) : null;
    const calidad = (await c.query(`${cte}, up AS (SELECT pu.id,pu.order_id FROM production_units pu JOIN ord ON ord.order_id=pu.order_id WHERE pu.laboratory_id=$1)
      SELECT (SELECT count(*) FROM up)::int AS unidades,(SELECT count(DISTINCT order_id) FROM up)::int AS ordenes_incorporadas,
        (SELECT count(*) FROM reworks r WHERE r.laboratory_id=$1 AND r.unit_id IN (SELECT id FROM up))::int AS retrabajos,
        (SELECT count(DISTINCT r.unit_id) FROM reworks r WHERE r.laboratory_id=$1 AND r.unit_id IN (SELECT id FROM up))::int AS unidades_con_retrabajo,
        (SELECT count(*) FROM quality_inspections qi WHERE qi.laboratory_id=$1 AND qi.unit_id IN (SELECT id FROM up))::int AS inspecciones,
        (SELECT count(*) FROM quality_inspections qi WHERE qi.laboratory_id=$1 AND qi.unit_id IN (SELECT id FROM up) AND qi.outcome='rechazada')::int AS rechazos`, params)).rows[0];
    calidad.tasa_retrabajo = calidad.unidades ? (Math.round((calidad.unidades_con_retrabajo / calidad.unidades) * 1000) / 10).toFixed(1) : null;
    calidad.tasa_rechazo = calidad.inspecciones ? (Math.round((calidad.rechazos / calidad.inspecciones) * 1000) / 10).toFixed(1) : null;
    // Facturado del periodo (AUD-25): el cálculo único de ingreso neto, cargos y notas de crédito con fecha en el periodo (del
    // inicio del periodo a hoy), sin las órdenes canceladas antes de producción (AUD-37), con los mismos filtros de cliente y
    // doctor (la nota de cargo no tiene doctor). Las órdenes se siguen contando por su fecha de envío; el facturado, por la
    // fecha de cada documento.
    const paramsEco = [...params, tz, today];
    const facturas = `mf AS (SELECT m.*,h.requesting_dentist_id AS dentist_id FROM (${ingreso('$5', '$2', '$6')}) m
      LEFT JOIN orders o ON (o.laboratory_id,o.id)=($1,m.order_id)
      LEFT JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      WHERE ($3::uuid IS NULL OR m.customer_id=$3) AND ($4::uuid IS NULL OR h.requesting_dentist_id=$4))`;
    // Ranking por doctor o por cliente: los que tienen órdenes en el periodo o (con economía) facturado en el periodo.
    const ranking = async (clave, tabla, extra) => (await c.query(`${cte}${eco ? `, ${facturas}` : ''},
      n AS (SELECT ${clave} AS k,count(*)::int AS ordenes,count(*) FILTER (WHERE estado_general='entregada')::int AS entregadas FROM ord GROUP BY ${clave})
      ${eco ? `, f AS (SELECT ${clave} AS k,sum(importe) AS neto FROM mf WHERE ${clave} IS NOT NULL GROUP BY ${clave})` : ''}
      SELECT t.id,t.display_name AS nombre${extra},coalesce(n.ordenes,0) AS ordenes,coalesce(n.entregadas,0) AS entregadas
        ${eco ? `,${dinero('f.neto')} AS facturado,coalesce(f.neto,0) AS fnum` : ''}
      FROM (SELECT k FROM n ${eco ? 'UNION SELECT k FROM f' : ''}) ks JOIN ${tabla} t ON (t.laboratory_id,t.id)=($1,ks.k)
      LEFT JOIN n ON n.k=ks.k ${eco ? 'LEFT JOIN f ON f.k=ks.k' : ''}
      ORDER BY ${eco ? 'fnum DESC,' : ''}ordenes DESC,lower(t.display_name) LIMIT 10`, eco ? paramsEco : params)).rows.map(({fnum, ...r}) => r);
    const topDoctores = q.dentista ? [] : await ranking('dentist_id', 'dentists', '');
    const topClientes = q.cliente ? [] : await ranking('customer_id', 'customers', ',t.kind AS tipo');
    let economia = {visible: false};
    if (eco) {
      // Saldo: CxC de los cargos de las órdenes enviadas en el periodo (todas sus notas). Promedio por orden = facturado de
      // órdenes del periodo ÷ cargos de orden emitidos en el periodo.
      const e = (await c.query(`${cte}, x AS (${CARGOS_SQL} AND ch.kind='orden' AND ch.order_id IN (SELECT order_id FROM ord))
        SELECT ${dinero('sum(balance)')} AS saldo FROM x`, params)).rows[0];
      Object.assign(e, (await c.query(`WITH ${facturas}
        SELECT ${dinero('sum(importe)')} AS facturado,count(*) FILTER (WHERE es_cargo=1 AND kind='orden')::int AS ordenes_con_cargo,
          CASE WHEN count(*) FILTER (WHERE es_cargo=1 AND kind='orden')>0
            THEN round(coalesce(sum(importe) FILTER (WHERE kind='orden'),0)/count(*) FILTER (WHERE es_cargo=1 AND kind='orden'),2)::text END AS promedio_orden,
          coalesce((SELECT json_agg(json_build_object('mes',p.mes,'facturado',p.facturado) ORDER BY p.mes) FROM (SELECT to_char(fecha,'YYYY-MM') AS mes,
            ${dinero('sum(importe)')} AS facturado FROM mf GROUP BY 1) p),'[]') AS por_mes FROM mf`, paramsEco)).rows[0]);
      // Canceladas del periodo (fecha de su cancelación), con los mismos filtros: las de antes de producción no cuentan como
      // facturado (R-194); las de en producción sí, por su neto, y se muestran aparte (AUD-37). AUD-71 y AUD-81: lo que cobranza
      // decidió cobrar en el periodo de canceladas antes de producción, menos lo revertido, ya está en el facturado; aparte
      // (`canceladas_se_cobra`, por la fecha de cada decisión y reversión).
      const k = await resumenCanceladas(c, {lab, tz, desde, hasta: today, args: [q.cliente ?? null, q.dentista ?? null],
        donde: `($5::uuid IS NULL OR k.customer_id=$5) AND ($6::uuid IS NULL OR EXISTS(SELECT 1 FROM orders o JOIN order_header_versions h
          ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=k.order_id AND h.requesting_dentist_id=$6))`});
      economia = {visible: true, ...e, canceladas: {ordenes: k.canceladas.ordenes, importe: k.canceladas.importe}, canceladas_en_produccion: k.en_produccion,
        canceladas_se_cobra: k.se_cobra};
    }
    return {today, periodo: q.periodo, desde, hasta: today, ordenes, categorias, meses, entrega, calidad, top_doctores: topDoctores, top_clientes: topClientes,
      economia, definiciones: {
        ordenes: 'Órdenes enviadas en el periodo (fecha de envío, zona del laboratorio); estado derivado igual que el tablero.',
        entrega_promedio: 'Días naturales entre el envío y la entrega registrada.',
        a_tiempo: 'Entregas cuya fecha (zona del laboratorio) no supera la fecha compromiso confirmada: por trabajo entregado contra su propio compromiso en las órdenes de captura y por orden en las heredadas.',
        retrabajo: 'Unidades de producción con al menos un retrabajo / unidades incorporadas.',
        facturado: 'Cargos emitidos en el periodo menos notas de crédito registradas en el periodo, cada uno en su fecha (una nota no cambia un periodo ya informado); '
          + 'las órdenes canceladas antes de producción no cuentan en ningún periodo y las canceladas en producción cuentan por lo que no se acredite; '
          + 'las dos se muestran aparte, en el periodo de su cancelación. Lo que cobranza decide cobrar de una cancelada antes de producción cuenta '
          + 'desde el día de la decisión, aparte, y una reversión lo resta desde la suya. Solo con permiso de economía.',
      }};
  });

  // ── Estado de cuenta (lectura de CxC; solo ordenes.economia | finanzas.leer) ─────────────────────────────
  read('/api/v1/dentistas/estado-cuenta', LEER, async (c, req, auth) => {
    requireAny(auth, ...ECONOMIA);
    const today = await labToday(c, config);
    const kpis = await economiaGeneral(c, today);
    // Por cliente: saldos de CxC; facturación del año e histórica con el cálculo único de ingreso (AUD-25). AUD-73: el vencido y el
    // estado de cobro sin lo por decidir, que va aparte (`por_decidir`, todo su saldo).
    const clientes = (await c.query(`WITH x AS (${CARGOS_SQL}),
      e AS (SELECT customer_id,count(*)::int AS cargos,sum(balance) AS saldo,sum(balance) FILTER (WHERE due_date<$2::date AND balance>0 AND NOT por_decidir) AS vencido,
        sum(balance) FILTER (WHERE por_decidir) AS por_decidir FROM x GROUP BY customer_id),
      f AS (SELECT customer_id,sum(importe) FILTER (WHERE fecha>=${inicioAnio('$2')}) AS anio,sum(importe) AS total FROM (${ingreso('$3', 'NULL', '$2')}) m GROUP BY customer_id),
      l AS (SELECT customer_id,count(*) FILTER (WHERE active)::int AS doctores FROM customer_dentists WHERE laboratory_id=$1 GROUP BY customer_id),
      p AS (SELECT customer_id,max(received_on) AS ultimo FROM payments WHERE laboratory_id=$1 AND reversed_at IS NULL GROUP BY customer_id)
      SELECT cu.id,cu.display_name AS nombre,cu.kind AS tipo,cp.code AS codigo,cp.status AS estado,cp.credit_limit::text AS limite_credito,cp.credit_days AS dias_credito,
        coalesce(l.doctores,0) AS doctores,coalesce(e.cargos,0) AS cargos,${dinero('f.anio')} AS facturado_anio,${dinero('f.total')} AS facturado_total,
        ${dinero('e.saldo')} AS saldo,${dinero('e.vencido')} AS vencido,${dinero('e.por_decidir')} AS por_decidir,p.ultimo::text AS ultimo_pago
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      LEFT JOIN e ON e.customer_id=cu.id LEFT JOIN f ON f.customer_id=cu.id LEFT JOIN l ON l.customer_id=cu.id LEFT JOIN p ON p.customer_id=cu.id
      WHERE cu.laboratory_id=$1 ORDER BY coalesce(e.saldo,0) DESC,lower(cu.display_name),cu.id`, [lab, today, tz])).rows
      .map(r => ({...r, estado_cobro: estadoCobro(r)}));
    // Por doctor solicitante: facturación de sus órdenes con el mismo cálculo (las notas de cargo no tienen doctor).
    const doctores = (await c.query(`WITH ord AS (SELECT o.id,h.requesting_dentist_id AS dentist_id,o.submitted_at FROM orders o
        JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM order_admin oa WHERE (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) AND oa.cancelled_at IS NOT NULL)),
      cnt AS (SELECT dentist_id,count(*) FILTER (WHERE ${fecha('submitted_at')}>=${inicioAnio('$2')})::int AS ordenes_anio FROM ord GROUP BY dentist_id),
      fac AS (SELECT dentist_id,sum(importe) FILTER (WHERE fecha>=${inicioAnio('$2')}) AS anio,sum(importe) AS total FROM (${ingresoDoctor(ingreso('$3', 'NULL', '$2'))}) f
        GROUP BY dentist_id)
      SELECT d.id,d.display_name AS nombre,dp.code AS codigo,coalesce(cnt.ordenes_anio,0) AS ordenes_anio,
        ${dinero('fac.anio')} AS facturado_anio,${dinero('fac.total')} AS facturado_total,coalesce(fac.anio,0) AS fnum,
        (SELECT string_agg(cu.display_name,', ' ORDER BY lower(cu.display_name)) FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
          WHERE cd.laboratory_id=$1 AND cd.dentist_id=d.id AND cd.active) AS clientes
      FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
      LEFT JOIN cnt ON cnt.dentist_id=d.id LEFT JOIN fac ON fac.dentist_id=d.id
      WHERE d.laboratory_id=$1 ORDER BY fnum DESC,lower(d.display_name)`, [lab, today, tz])).rows.map(({fnum, ...r}) => r);
    return {today, kpis, clientes, doctores};
  });

  read('/api/v1/dentistas/estado-cuenta/clientes/:id', LEER, async (c, req, auth) => {
    requireAny(auth, ...ECONOMIA);
    const {id} = parse(idParam, req.params);
    const today = await labToday(c, config);
    const cli = (await c.query(`SELECT cu.id,cu.display_name AS nombre,cu.kind AS tipo,cp.code AS codigo,cp.status AS estado,cp.credit_limit::text AS limite_credito,
      cp.credit_days AS dias_credito FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.id=$2`, [lab, id])).rows[0];
    if (!cli) throw new ApiError(404, 'NO_ENCONTRADO');
    const cuenta = await cuentaDeCliente(c, id, today, {movimientos: 200});
    // AUD-73: el cargo por decidir tiene su propio estado («por_decidir»), no «vencido» ni «pendiente», como en Finanzas.
    const cargos = (await c.query(`WITH x AS (${CARGOS_SQL} AND ch.customer_id=$2) SELECT x.id,x.folio,x.concept AS concepto,x.issued_on::text AS emitido,
        x.due_date::text AS vence,x.amount::text AS monto,x.credited::numeric(14,2)::text AS notas_credito,x.balance::numeric(14,2)::text AS saldo,oa.folio AS orden_folio,
        CASE WHEN x.balance<=0 THEN 'pagado' WHEN x.por_decidir THEN 'por_decidir' WHEN x.due_date<$3::date THEN 'vencido' ELSE 'pendiente' END AS estado
      FROM x LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,x.order_id) ORDER BY x.issued_on DESC,x.created_at DESC LIMIT 201`, [lab, id, today])).rows;
    // Doctores que ordenaron para este cliente, con la facturación de esas órdenes (cálculo único de ingreso, AUD-25).
    const doctores = (await c.query(`WITH ord AS (SELECT o.id,h.requesting_dentist_id AS dentist_id,o.submitted_at FROM orders o
        JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND o.submitted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM order_admin oa WHERE (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) AND oa.cancelled_at IS NOT NULL)),
      -- También los doctores que solo tienen canceladas: si una se facturó, está en el facturado del cliente.
      fac AS (SELECT dentist_id,sum(importe) FILTER (WHERE fecha>=${inicioAnio('$3')}) AS anio,sum(importe) AS total FROM (${ingresoDoctor(ingreso('$4', 'NULL', '$3'))}) f
        WHERE f.customer_id=$2 GROUP BY dentist_id)
      SELECT d.id,d.display_name AS nombre,count(*) FILTER (WHERE ${fecha('ord.submitted_at')}>=${inicioAnio('$3')})::int AS ordenes_anio,
        ${dinero('max(fac.anio)')} AS facturado_anio,${dinero('max(fac.total)')} AS facturado_total
      FROM ord FULL JOIN fac ON fac.dentist_id=ord.dentist_id JOIN dentists d ON (d.laboratory_id,d.id)=($1,coalesce(ord.dentist_id,fac.dentist_id))
      GROUP BY d.id,d.display_name ORDER BY coalesce(max(fac.total),0) DESC,lower(d.display_name)`, [lab, id, today, tz])).rows;
    return {today, cliente: cli, resumen: (({movimientos, ...r}) => r)(cuenta), movimientos: cuenta.movimientos, cargos: cargos.slice(0, 200), cargos_recortados: cargos.length > 200, doctores};
  });

  // ── Notas internas y alertas CRM (append-only; nunca visibles en el portal) ──────────────────────────────
  const listaNotas = z.strictObject({q: busqueda, entidad: z.enum(['cliente', 'dentista']).optional(), entidad_id: uuid.optional(),
    tipo: z.enum(['nota', 'alerta']).optional(), estado: z.enum(['abiertas', 'resueltas']).optional(), cursor: cursorParam, limit: limitParam(100, 50)});
  read('/api/v1/dentistas/notas', LEER, async (c, req, auth) => {
    const q = parse(listaNotas, req.query ?? {});
    const term = q.q ? foldText(q.q) || null : null;
    const codec = cursorFor({ruta: 'dentistas.notas', q: term, entidad: q.entidad, entidad_id: q.entidad_id, tipo: q.tipo, estado: q.estado, limit: q.limit});
    const cur = codec.decode(q.cursor, [AT, ID]);
    const from = `FROM crm_notes n LEFT JOIN customers cu ON n.entity='cliente' AND (cu.laboratory_id,cu.id)=(n.laboratory_id,n.entity_id)
      LEFT JOIN dentists d ON n.entity='dentista' AND (d.laboratory_id,d.id)=(n.laboratory_id,n.entity_id)
      JOIN users au ON (au.laboratory_id,au.id)=(n.laboratory_id,n.author_id) LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=(n.laboratory_id,n.resolved_by)`;
    const filtro = `n.laboratory_id=$1 AND ($2::text IS NULL OR n.entity=$2) AND ($3::uuid IS NULL OR n.entity_id=$3) AND ($4::text IS NULL OR n.kind=$4)
      AND ($5::text IS NULL OR ($5='abiertas' AND n.kind='alerta' AND n.resolved_at IS NULL) OR ($5='resueltas' AND n.resolved_at IS NOT NULL))
      AND ($6::text IS NULL OR strpos(${fold("concat_ws(' ',n.body,cu.display_name,d.display_name,au.display_name)")},$6)>0)`;
    const params = [lab, q.entidad ?? null, q.entidad_id ?? null, q.tipo ?? null, q.estado ?? null, term];
    const rows = (await c.query(`SELECT n.id,n.entity AS entidad,n.entity_id AS entidad_id,coalesce(cu.display_name,d.display_name) AS entidad_nombre,cu.kind AS cliente_tipo,
        n.kind AS tipo,n.severity AS severidad,n.body AS texto,${isoText('n.created_at')} AS creada,au.display_name AS autor,${isoText('n.resolved_at')} AS resuelta,
        ru.display_name AS resuelta_por,${atText('n.created_at')} AS cursor_at
      ${from} WHERE ${filtro} AND ($7::timestamptz IS NULL OR (n.created_at,n.id)<($7::timestamptz,$8::uuid)) ORDER BY n.created_at DESC,n.id DESC LIMIT $9`,
      [...params, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const totals = (await c.query(`SELECT count(*)::int AS filtrados,(SELECT count(*) FROM crm_notes WHERE laboratory_id=$1)::int AS total ${from} WHERE ${filtro}`, params)).rows[0];
    return {...page(rows, q.limit, codec, r => [r.cursor_at, r.id], ['cursor_at']), ...totals,
      puede: {registrar: labScope(auth, 'dentistas.notas')}};
  });

  command('/api/v1/dentistas/notas', {
    name: 'registrarNotaCrm', permissions: NOTAS,
    schema: z.strictObject({entidad: z.enum(['cliente', 'dentista']), entidad_id: uuid, tipo: z.enum(['nota', 'alerta']),
      severidad: z.enum(['info', 'advertencia', 'critica']).optional(), texto: shortText(4000)})
      .refine(v => (v.tipo === 'alerta') === (v.severidad !== undefined), 'la severidad es obligatoria en una alerta y no aplica a una nota'),
    receipt: receiptFrom({operation_id: z.string(), note_id: z.string(), tipo: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const ent = body.entidad === 'cliente' ? await clienteBase(c, body.entidad_id) : await dentistaBase(c, body.entidad_id);
      const id = randomUUID();
      await c.query(`INSERT INTO crm_notes(laboratory_id,id,entity,entity_id,kind,severity,body,author_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [lab, id, body.entidad, body.entidad_id, body.tipo, body.severidad ?? null, body.texto, auth.user_id, key]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: body.entidad, entityId: body.entidad_id,
        action: body.tipo === 'alerta' ? 'alerta_registrada' : 'nota_registrada', data: {note_id: id, severidad: body.severidad ?? null}});
      if (body.tipo === 'alerta' && body.severidad !== 'info') {
        await notify(c, config, {kind: 'dentistas.alerta', severity: body.severidad, module: 'dentistas', title: `Alerta CRM · ${ent.display_name}`,
          body: body.texto.slice(0, 200), entity: body.entidad, entityId: body.entidad_id, audience: 'dentistas.leer'});
      }
      return {status: 201, result: {operation_id: key, note_id: id, tipo: body.tipo}};
    },
  });

  command('/api/v1/dentistas/notas/:id/resolucion', {
    name: 'resolverAlertaCrm', params: idParam, permissions: NOTAS, schema: z.strictObject({}),
    receipt: receiptFrom({operation_id: z.string(), note_id: z.string(), resuelta: z.string()}),
    execute: async ({client: c, auth, key, params}) => {
      const n = (await c.query('SELECT kind,entity,entity_id,resolved_at FROM crm_notes WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, params.id])).rows[0];
      if (!n) fail(404, 'NO_ENCONTRADO');
      if (n.kind !== 'alerta') fail(409, 'NO_ES_ALERTA', 'solo una alerta se resuelve; las notas son de solo alta');
      if (n.resolved_at) fail(409, 'ALERTA_RESUELTA', 'la alerta ya fue resuelta');
      const r = (await c.query(`UPDATE crm_notes SET resolved_at=clock_timestamp(),resolved_by=$3 WHERE laboratory_id=$1 AND id=$2 RETURNING ${isoText('resolved_at')} AS resuelta`,
        [lab, params.id, auth.user_id])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: n.entity, entityId: n.entity_id, action: 'alerta_resuelta', data: {note_id: params.id}});
      return {status: 200, result: {operation_id: key, note_id: params.id, resuelta: r.resuelta}};
    },
  });

  // ── Archivos de clientes y dentistas (metadatos; la subida y la descarga reautorizada están en /api/v1/archivos) ─
  const listaArchivos = z.strictObject({q: busqueda, entidad: z.enum(['cliente', 'dentista']).optional(), entidad_id: uuid.optional(),
    categoria: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).optional(), incluir_retirados: z.enum(['0', '1']).optional(), cursor: cursorParam, limit: limitParam(100, 60)});
  read('/api/v1/dentistas/archivos', LEER, async (c, req, auth) => {
    const q = parse(listaArchivos, req.query ?? {});
    const eco = verEconomia(auth);
    const term = q.q ? foldText(q.q) || null : null;
    const codec = cursorFor({ruta: 'dentistas.archivos', q: term, entidad: q.entidad, entidad_id: q.entidad_id, categoria: q.categoria, retirados: q.incluir_retirados, limit: q.limit});
    const cur = codec.decode(q.cursor, [AT, ID]);
    const from = `FROM attachments a LEFT JOIN customers cu ON a.entity='cliente' AND (cu.laboratory_id,cu.id)=(a.laboratory_id,a.entity_id)
      LEFT JOIN dentists d ON a.entity='dentista' AND (d.laboratory_id,d.id)=(a.laboratory_id,a.entity_id)
      JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.uploaded_by)
      LEFT JOIN tech_catalog_items tc ON tc.laboratory_id=a.laboratory_id AND tc.catalog_key='tipos_archivo_cliente' AND tc.code=a.category`;
    const filtro = `a.laboratory_id=$1 AND a.entity IN ('cliente','dentista') AND ($2::text IS NULL OR a.entity=$2) AND ($3::uuid IS NULL OR a.entity_id=$3)
      AND ($4::text IS NULL OR a.category=$4) AND ($5::boolean OR a.withdrawn_at IS NULL) AND ($6::boolean OR a.visibility<>'comercial')
      AND ($7::text IS NULL OR strpos(${fold("concat_ws(' ',a.file_name,cu.display_name,d.display_name,tc.label)")},$7)>0)`;
    const params = [lab, q.entidad ?? null, q.entidad_id ?? null, q.categoria ?? null, q.incluir_retirados === '1', eco, term];
    const rows = (await c.query(`SELECT a.id,a.entity AS entidad,a.entity_id AS entidad_id,coalesce(cu.display_name,d.display_name) AS entidad_nombre,cu.kind AS cliente_tipo,
        a.file_name AS nombre,a.media_type,a.byte_size::text AS byte_size,a.visibility AS visibilidad,a.category AS categoria,tc.label AS categoria_label,
        ${isoText('a.uploaded_at')} AS subido,u.display_name AS subido_por,${isoText('a.withdrawn_at')} AS retirado,a.withdraw_reason AS motivo_retiro,
        ${atText('a.uploaded_at')} AS cursor_at
      ${from} WHERE ${filtro} AND ($8::timestamptz IS NULL OR (a.uploaded_at,a.id)<($8::timestamptz,$9::uuid)) ORDER BY a.uploaded_at DESC,a.id DESC LIMIT $10`,
      [...params, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const totals = (await c.query(`SELECT count(*)::int AS filtrados ${from} WHERE ${filtro}`, params)).rows[0];
    return {...page(rows, q.limit, codec, r => [r.cursor_at, r.id], ['cursor_at']), ...totals, economia_visible: eco,
      puede: {subir: labScope(auth, 'dentistas.gestionar'), retirar: labScope(auth, 'dentistas.gestionar')}};
  });

  // ── Comandos de clientes ───────────────────────────────────────────────────────────────────────────────
  // Límite de crédito en pesos con hasta 2 decimales, como su columna numeric(14,2): un tercer decimal se rechaza, nunca se
  // redondea en silencio (H-22, auditoría del 2026-10-06).
  const condiciones = z.strictObject({lista_precios_id: uuid.nullable(),
    dias_credito: z.number().int().min(0).max(365).nullable(), limite_credito: z.string().max(15).regex(MONEY2).nullable()});
  const datosCliente = {nombre: z.string().trim().min(1).max(200), codigo, razon_social: texto(200), direccion: texto(500), telefono, email: correo,
    horario: texto(200), canales: unicos(z.enum(CANALES)).max(4).optional().default([]), sede_id: uuid.nullable().optional().default(null), zona};
  // Las condiciones comerciales (lista, crédito) son economía: solo con ordenes.economia | finanzas.leer.
  const autorizarCondiciones = async ({auth, body}) => {if (body.condiciones && !verEconomia(auth)) throw new ApiError(403, 'NO_AUTORIZADO');};
  // Misma regla de repetidos que la importación desde Excel (pendiente 4, David 2026-10-22).
  const rechazarRepetido = async (c, body, excluir = null) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`importarClientes:${lab}`]); // la misma cola que la importación
    const ya = await clientesExistentes(c, lab, excluir);
    if (ya.codigoRepetido(body.codigo)) fail(409, 'CODIGO_DUPLICADO', 'ya existe un cliente con ese código');
    if (ya.nombreRepetido(body.nombre)) fail(409, 'NOMBRE_DUPLICADO', 'ya existe un cliente con ese nombre');
  };

  command('/api/v1/dentistas/clientes', {
    name: 'guardarCliente', permissions: GESTIONAR,
    schema: z.strictObject({...datosCliente, estado: z.enum(ESTADOS), contactos: z.array(contacto).max(20).optional().default([]),
      responsable: contacto.omit({es_facturacion: true, es_principal: true}).nullable().optional().default(null),
      dentistas: unicos(uuid).max(200).optional().default([]),
      portal: z.strictObject({visibilidad: unicos(z.enum(VISIBILIDAD)).max(5), quien_crea: z.enum(QUIEN_CREA), quien_aprueba: z.enum(QUIEN_APRUEBA)}),
      condiciones: condiciones.optional()}),
    receipt: receiptFrom({operation_id: z.string(), customer_id: z.string(), codigo: z.string().nullable(), revision: z.string(), dentistas_vinculados: z.string()}),
    authorize: autorizarCondiciones,
    execute: async ({client: c, auth, key, body}) => {
      const cfg = await transiciones(c);
      if (!cfg.estados_iniciales.includes(body.estado)) fail(422, 'ESTADO_INICIAL_NO_PERMITIDO', `estado inicial ${body.estado} no admitido por la configuración`);
      const cond = body.condiciones ?? {lista_precios_id: null, dias_credito: null, limite_credito: null};
      await validarReferencias(c, {sede_id: body.sede_id, zona: body.zona, lista_precios_id: cond.lista_precios_id});
      await rechazarRepetido(c, body);
      const dentistas = body.dentistas.length ? (await c.query('SELECT id,active FROM dentists WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, body.dentistas])).rows : [];
      if (dentistas.length !== body.dentistas.length) fail(422, 'DENTISTA_INEXISTENTE', 'algún dentista no existe');
      if (dentistas.some(d => !d.active)) fail(409, 'DENTISTA_INACTIVO', 'no se vinculan dentistas inactivos');
      const id = randomUUID();
      await sql(c, "SELECT created FROM public.crm_upsert_customer($1,$2,$3,'clinic',$4,true)", [auth.user_id, key, id, body.nombre]);
      await sql(c, `INSERT INTO customer_profiles(laboratory_id,customer_id,code,legal_name,status,address,phone,email,schedule,preferred_channels,price_list_id,
        credit_days,credit_limit,site_id,zone_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [lab, id, body.codigo ?? null, body.razon_social ?? null, body.estado, body.direccion ?? null, body.telefono ?? null, body.email ?? null, body.horario ?? null,
        body.canales, cond.lista_precios_id, cond.dias_credito, cond.limite_credito, body.sede_id, body.zona ?? null]);
      let billing = null;
      for (const ct of body.contactos) {
        const cid = await insertarContacto(c, id, ct);
        if (ct.es_facturacion && !billing) billing = cid;
      }
      if (body.responsable) billing = await insertarContacto(c, id, {...body.responsable, es_facturacion: true, es_principal: false});
      await c.query(`INSERT INTO customer_portal_settings(laboratory_id,customer_id,who_creates_orders,who_approves_charges,visibility,billing_contact_id)
        VALUES($1,$2,$3,$4,$5,$6)`, [lab, id, body.portal.quien_crea, body.portal.quien_aprueba, body.portal.visibilidad, billing]);
      for (const d of body.dentistas) await sql(c, 'SELECT changed FROM public.crm_set_dentist_link($1,$2,$3,$4,true)', [auth.user_id, key, id, d]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'cliente', entityId: id, action: 'cliente_creado',
        data: {tipo: 'clinic', codigo: body.codigo ?? null, estado: body.estado, contactos: String(body.contactos.length + (body.responsable ? 1 : 0)),
          dentistas: String(body.dentistas.length), condiciones: !!body.condiciones}});
      return {status: 201, result: {operation_id: key, customer_id: id, codigo: body.codigo ?? null, revision: '1', dentistas_vinculados: String(body.dentistas.length)}};
    },
  });

  command('/api/v1/dentistas/clientes/:id', {
    name: 'guardarCliente', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, ...datosCliente, condiciones: condiciones.optional()}),
    receipt: receiptFrom({operation_id: z.string(), customer_id: z.string(), revision: z.string()}),
    authorize: autorizarCondiciones,
    execute: async ({client: c, auth, key, params, body}) => {
      const cu = await clienteBase(c, params.id, {lock: true});
      const perfil = await perfilCliente(c, params.id, body.expected_revision);
      const cond = body.condiciones;
      // Solo se valida lo que cambia: una sede, zona o lista ya asignada que después se desactivó no impide corregir el resto de la ficha.
      const nueva = (valor, actual) => (valor && valor !== actual ? valor : null);
      await validarReferencias(c, {sede_id: nueva(body.sede_id, perfil?.site_id), zona: nueva(body.zona, perfil?.zone_code), lista_precios_id: nueva(cond?.lista_precios_id, perfil?.price_list_id)});
      await rechazarRepetido(c, body, params.id);
      if (cu.display_name !== body.nombre) await sql(c, 'SELECT created FROM public.crm_upsert_customer($1,$2,$3,$4,$5,$6)', [auth.user_id, key, params.id, cu.kind, body.nombre, cu.active]);
      const values = [lab, params.id, body.codigo ?? null, body.razon_social ?? null, body.direccion ?? null, body.telefono ?? null, body.email ?? null, body.horario ?? null,
        body.canales, body.sede_id, body.zona ?? null, !!cond, cond?.lista_precios_id ?? null, cond?.dias_credito ?? null, cond?.limite_credito ?? null];
      const rev = perfil
        ? (await sql(c, `UPDATE customer_profiles SET code=$3,legal_name=$4,address=$5,phone=$6,email=$7,schedule=$8,preferred_channels=$9,site_id=$10,zone_code=$11,
            price_list_id=CASE WHEN $12::boolean THEN $13::uuid ELSE price_list_id END,
            credit_days=CASE WHEN $12::boolean THEN $14::int ELSE credit_days END,credit_limit=CASE WHEN $12::boolean THEN $15::numeric ELSE credit_limit END,
            revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2 RETURNING revision::text AS revision`, values)).rows[0].revision
        // Cliente sin perfil comercial (creado fuera de este módulo): se crea con el estado por defecto de la tabla (021).
        : (await sql(c, `INSERT INTO customer_profiles(laboratory_id,customer_id,code,legal_name,address,phone,email,schedule,preferred_channels,site_id,zone_code,
            price_list_id,credit_days,credit_limit) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING revision::text AS revision`,
          [...values.slice(0, 11), ...values.slice(12)])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'cliente', entityId: params.id, action: 'cliente_editado',
        data: {revision: rev, nombre_cambiado: cu.display_name !== body.nombre, condiciones: !!cond}});
      return {status: 200, result: {operation_id: key, customer_id: params.id, revision: rev}};
    },
  });

  command('/api/v1/dentistas/clientes/:id/estado', {
    name: 'cambiarEstadoClienteCrm', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, estado: z.enum(ESTADOS), motivo: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), customer_id: z.string(), estado: z.string(), estado_anterior: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cu = await clienteBase(c, params.id, {lock: true});
      const perfil = await perfilCliente(c, params.id, body.expected_revision);
      if (!perfil) fail(409, 'PERFIL_INEXISTENTE', 'el cliente no tiene perfil comercial; edita su ficha primero');
      if (perfil.status === body.estado) fail(409, 'SIN_CAMBIO', `el cliente ya está en estado ${body.estado}`);
      const cfg = await transiciones(c);
      if (!transicionPermitida(cfg, perfil.status, body.estado)) fail(409, 'TRANSICION_INVALIDA', `${perfil.status} → ${body.estado} no permitido por la configuración vigente`);
      const rev = (await sql(c, 'UPDATE customer_profiles SET status=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2 RETURNING revision::text AS revision',
        [lab, params.id, body.estado])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'cliente', entityId: params.id, action: 'estado_cambiado',
        data: {de: perfil.status, a: body.estado, motivo: body.motivo}});
      await notify(c, config, {kind: 'cliente.estado', severity: ['suspendido', 'inactivo'].includes(body.estado) ? 'advertencia' : 'info', module: 'dentistas',
        title: `${cu.display_name}: ${perfil.status} → ${body.estado}`, body: body.motivo.slice(0, 200), entity: 'cliente', entityId: params.id, audience: 'dentistas.leer'});
      return {status: 200, result: {operation_id: key, customer_id: params.id, estado: body.estado, estado_anterior: perfil.status, revision: rev}};
    },
  });

  command('/api/v1/dentistas/clientes/:id/contactos', {
    name: 'guardarContactoCliente', params: idParam, permissions: GESTIONAR, schema: contacto,
    receipt: receiptFrom({operation_id: z.string(), customer_id: z.string(), contact_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await clienteBase(c, params.id, {lock: true});
      await exigirCupoContactos(c, params.id);
      const id = await insertarContacto(c, params.id, body);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'cliente', entityId: params.id, action: 'contacto_agregado', data: {contact_id: id}});
      return {status: 201, result: {operation_id: key, customer_id: params.id, contact_id: id, revision: '1'}};
    },
  });

  command('/api/v1/dentistas/clientes/:id/contactos/:contactId', {
    name: 'guardarContactoCliente', params: z.strictObject({id: uuid, contactId: uuid}), permissions: GESTIONAR,
    schema: contacto.extend({expected_revision: revision, activo: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), customer_id: z.string(), contact_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await clienteBase(c, params.id, {lock: true});
      const cur = (await c.query('SELECT revision::text AS revision,active FROM customer_contacts WHERE laboratory_id=$1 AND id=$2 AND customer_id=$3 FOR UPDATE',
        [lab, params.contactId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO', 'contacto inexistente');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el contacto cambió (revisión vigente ${cur.revision})`);
      if (body.activo && !cur.active) await exigirCupoContactos(c, params.id);
      if (!body.activo) {
        const resp = (await c.query('SELECT 1 FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 AND billing_contact_id=$3', [lab, params.id, params.contactId])).rowCount;
        if (resp) fail(409, 'CONTACTO_RESPONSABLE', 'es el responsable financiero del portal; asigna otro antes de desactivarlo');
      }
      const r = (await c.query(`UPDATE customer_contacts SET name=$3,role_label=$4,phone=$5,email=$6,is_billing=$7,is_primary=$8,active=$9,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS revision`, [lab, params.contactId, body.nombre, body.rol ?? null, body.telefono ?? null,
        body.email ?? null, body.es_facturacion, body.es_principal, body.activo])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'cliente', entityId: params.id,
        action: cur.active && !body.activo ? 'contacto_desactivado' : 'contacto_editado', data: {contact_id: params.contactId, revision: r.revision}});
      return {status: 200, result: {operation_id: key, customer_id: params.id, contact_id: params.contactId, revision: r.revision}};
    },
  });

  command('/api/v1/dentistas/clientes/:id/portal/configuracion', {
    name: 'guardarPortalCliente', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, visibilidad: unicos(z.enum(VISIBILIDAD)).max(5), quien_crea: z.enum(QUIEN_CREA),
      quien_aprueba: z.enum(QUIEN_APRUEBA), responsable_id: uuid.nullable()}),
    receipt: receiptFrom({operation_id: z.string(), customer_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await clienteBase(c, params.id, {lock: true});
      const cur = (await c.query('SELECT revision::text AS revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 FOR UPDATE', [lab, params.id])).rows[0];
      const actual = cur?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la configuración del portal cambió (revisión vigente ${actual})`);
      if (body.responsable_id && !(await c.query('SELECT 1 FROM customer_contacts WHERE laboratory_id=$1 AND id=$2 AND customer_id=$3 AND active',
        [lab, body.responsable_id, params.id])).rowCount) fail(422, 'DATOS_INVALIDOS', 'el responsable debe ser un contacto activo del cliente');
      const args = [lab, params.id, body.quien_crea, body.quien_aprueba, body.visibilidad, body.responsable_id];
      const rev = cur
        ? (await c.query(`UPDATE customer_portal_settings SET who_creates_orders=$3,who_approves_charges=$4,visibility=$5,billing_contact_id=$6,revision=revision+1
            WHERE laboratory_id=$1 AND customer_id=$2 RETURNING revision::text AS revision`, args)).rows[0].revision
        : (await c.query(`INSERT INTO customer_portal_settings(laboratory_id,customer_id,who_creates_orders,who_approves_charges,visibility,billing_contact_id)
            VALUES($1,$2,$3,$4,$5,$6) RETURNING revision::text AS revision`, args)).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'cliente', entityId: params.id, action: 'portal_configurado',
        data: {visibilidad: body.visibilidad, quien_crea: body.quien_crea, quien_aprueba: body.quien_aprueba, responsable_id: body.responsable_id}});
      return {status: 200, result: {operation_id: key, customer_id: params.id, revision: rev}};
    },
  });

  // Vínculo dentista ↔ cliente (N:M). Desvincular no transfiere ni reescribe órdenes (orders.customer_id es inmutable).
  command('/api/v1/dentistas/vinculos', {
    name: 'vincularDentista', permissions: GESTIONAR,
    schema: z.strictObject({cliente_id: uuid, dentista_id: uuid, activo: z.boolean()}),
    receipt: receiptFrom({operation_id: z.string(), cliente_id: z.string(), dentista_id: z.string(), activo: z.boolean(), cambio: z.boolean()}),
    execute: async ({client: c, auth, key, body}) => {
      const cu = await clienteBase(c, body.cliente_id, {lock: true});
      const d = await dentistaBase(c, body.dentista_id, {lock: true});
      if (body.activo) {
        if (!d.active) fail(409, 'DENTISTA_INACTIVO', 'no se vinculan dentistas inactivos');
        if (['independent_dentist', 'laboratorio'].includes(cu.kind) && (await c.query(`SELECT 1 FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id<>$3 AND active`,
          [lab, body.cliente_id, body.dentista_id])).rowCount) fail(409, 'CUENTA_INDEPENDIENTE_OCUPADA', 'la cuenta independiente pertenece a otro dentista');
      }
      const r = (await sql(c, 'SELECT changed FROM public.crm_set_dentist_link($1,$2,$3,$4,$5)', [auth.user_id, key, body.cliente_id, body.dentista_id, body.activo])).rows[0];
      if (r.changed) {
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'dentista', entityId: body.dentista_id,
          action: body.activo ? 'vinculo_activado' : 'vinculo_desactivado', data: {cliente_id: body.cliente_id}});
      }
      return {status: 200, result: {operation_id: key, cliente_id: body.cliente_id, dentista_id: body.dentista_id, activo: body.activo, cambio: r.changed}};
    },
  });

  // ── Comandos de dentistas ──────────────────────────────────────────────────────────────────────────────
  const datosDentista = {nombre: z.string().trim().min(1).max(160), codigo, especialidad: blank(z.enum(ESPECIALIDADES)), telefono, email: correo,
    canal: blank(z.enum(CANALES)), segmento: blank(z.enum(CLASIFICACIONES))};
  const cuentaIndependiente = z.strictObject({nombre: z.string().trim().min(1).max(200), codigo, estado: z.enum(ESTADOS),
    tipo: z.enum(['independiente', 'laboratorio']).optional().default('independiente')});

  const rechazarDentistaRepetido = async (c, nombre, excluir = null) => {
    if (await dentistaRepetido(c, lab, nombre, excluir)) fail(409, 'NOMBRE_DUPLICADO', 'ya existe un doctor con ese nombre; si es la misma persona, asócialo a la clínica desde su ficha');
  };

  command('/api/v1/dentistas/doctores', {
    name: 'guardarDentista', permissions: GESTIONAR,
    schema: z.strictObject({...datosDentista, clinicas: unicos(uuid).max(50).optional().default([]), cuenta_independiente: cuentaIndependiente.nullable().optional().default(null)}),
    receipt: receiptFrom({operation_id: z.string(), dentist_id: z.string(), customer_id: z.string().nullable(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      // «Aceptar doctores sin clínica» (clientes.independientes.permitir_independientes): apagado, el doctor se registra en al
      // menos una clínica. La cuenta propia, también rechazada en ese caso, la valida crearCuentaIndependiente.
      if (!body.clinicas.length && !body.cuenta_independiente && !(await requireSettings(c, config, 'clientes.independientes')).payload.permitir_independientes) {
        throw new ApiError(422, 'OPCION_NO_DISPONIBLE', TEXTO_INDEPENDIENTES_NO_PERMITIDOS);
      }
      const clinicas = body.clinicas.length ? (await c.query('SELECT id,kind FROM customers WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, body.clinicas])).rows : [];
      if (clinicas.length !== body.clinicas.length || clinicas.some(x => x.kind !== 'clinic')) fail(422, 'DATOS_INVALIDOS', 'alguna clínica no existe o no es clínica');
      await rechazarDentistaRepetido(c, body.nombre);
      const id = randomUUID();
      await sql(c, 'SELECT created FROM public.crm_upsert_dentist($1,$2,$3,$4,true)', [auth.user_id, key, id, body.nombre]);
      await sql(c, `INSERT INTO dentist_profiles(laboratory_id,dentist_id,code,specialty,phone,email,preferred_channel,classification) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        [lab, id, body.codigo ?? null, body.especialidad ?? null, body.telefono ?? null, body.email ?? null, body.canal ?? null, body.segmento ?? null]);
      for (const cl of body.clinicas) await sql(c, 'SELECT changed FROM public.crm_set_dentist_link($1,$2,$3,$4,true)', [auth.user_id, key, cl, id]);
      const customerId = body.cuenta_independiente ? await crearCuentaIndependiente(c, auth, key, id, body.cuenta_independiente, body) : null;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'dentista', entityId: id, action: 'dentista_creado',
        data: {codigo: body.codigo ?? null, clinicas: String(body.clinicas.length), cuenta_independiente: customerId}});
      return {status: 201, result: {operation_id: key, dentist_id: id, customer_id: customerId, revision: '1'}};
    },
  });

  command('/api/v1/dentistas/doctores/:id', {
    name: 'guardarDentista', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, ...datosDentista}),
    receipt: receiptFrom({operation_id: z.string(), dentist_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const d = await dentistaBase(c, params.id, {lock: true});
      const perfil = await perfilDentista(c, params.id, body.expected_revision);
      if (d.display_name !== body.nombre) {
        await rechazarDentistaRepetido(c, body.nombre, params.id); // solo al cambiarlo: dos homónimos anteriores se pueden seguir editando
        await sql(c, 'SELECT created FROM public.crm_upsert_dentist($1,$2,$3,$4,$5)', [auth.user_id, key, params.id, body.nombre, d.active]);
      }
      const values = [lab, params.id, body.codigo ?? null, body.especialidad ?? null, body.telefono ?? null, body.email ?? null, body.canal ?? null, body.segmento ?? null];
      const rev = perfil
        ? (await sql(c, `UPDATE dentist_profiles SET code=$3,specialty=$4,phone=$5,email=$6,preferred_channel=$7,classification=$8,revision=revision+1
            WHERE laboratory_id=$1 AND dentist_id=$2 RETURNING revision::text AS revision`, values)).rows[0].revision
        : (await sql(c, `INSERT INTO dentist_profiles(laboratory_id,dentist_id,code,specialty,phone,email,preferred_channel,classification)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING revision::text AS revision`, values)).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'dentista', entityId: params.id, action: 'dentista_editado',
        data: {revision: rev, nombre_cambiado: d.display_name !== body.nombre}});
      return {status: 200, result: {operation_id: key, dentist_id: params.id, revision: rev}};
    },
  });

  command('/api/v1/dentistas/doctores/:id/preferencias', {
    name: 'guardarPreferenciasDentista', params: idParam, permissions: GESTIONAR,
    schema: preferencias.extend({expected_revision: revision, canal: blank(z.enum(CANALES))}),
    receipt: receiptFrom({operation_id: z.string(), dentist_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await dentistaBase(c, params.id, {lock: true});
      const perfil = await perfilDentista(c, params.id, body.expected_revision);
      const prefs = {tecnicas: body.tecnicas, entrega: body.entrega, comunicacion: body.comunicacion};
      const rev = perfil
        ? (await c.query(`UPDATE dentist_profiles SET preferences=$3,preferred_channel=$4,revision=revision+1 WHERE laboratory_id=$1 AND dentist_id=$2
            RETURNING revision::text AS revision`, [lab, params.id, prefs, body.canal ?? null])).rows[0].revision
        : (await c.query(`INSERT INTO dentist_profiles(laboratory_id,dentist_id,preferences,preferred_channel) VALUES($1,$2,$3,$4) RETURNING revision::text AS revision`,
          [lab, params.id, prefs, body.canal ?? null])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'dentista', entityId: params.id, action: 'preferencias_guardadas',
        data: {revision: rev, tecnicas: String(body.tecnicas.length)}});
      return {status: 200, result: {operation_id: key, dentist_id: params.id, revision: rev}};
    },
  });

  command('/api/v1/dentistas/doctores/:id/cuenta-independiente', {
    name: 'guardarDentista', params: idParam, permissions: GESTIONAR, schema: cuentaIndependiente,
    receipt: receiptFrom({operation_id: z.string(), dentist_id: z.string(), customer_id: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const d = await dentistaBase(c, params.id, {lock: true});
      if (!d.active) fail(409, 'DENTISTA_INACTIVO', 'el dentista está inactivo');
      if ((await c.query(`SELECT 1 FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
        WHERE cd.laboratory_id=$1 AND cd.dentist_id=$2 AND cd.active AND cu.kind IN ('independent_dentist','laboratorio')`, [lab, params.id])).rowCount) {
        fail(409, 'CUENTA_EXISTENTE', 'el dentista ya tiene una cuenta independiente activa');
      }
      const perfil = (await c.query('SELECT phone,email,preferred_channel FROM dentist_profiles WHERE laboratory_id=$1 AND dentist_id=$2', [lab, params.id])).rows[0] ?? {};
      const cid = await crearCuentaIndependiente(c, auth, key, params.id, body, {telefono: perfil.phone, email: perfil.email, canal: perfil.preferred_channel});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'dentista', entityId: params.id, action: 'cuenta_independiente_creada',
        data: {customer_id: cid, estado: body.estado}});
      return {status: 201, result: {operation_id: key, dentist_id: params.id, customer_id: cid}};
    },
  });
}
