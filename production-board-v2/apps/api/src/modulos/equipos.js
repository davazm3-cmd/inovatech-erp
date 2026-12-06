import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, fail, audit, notify, currentSettings, requireSettings,
  labToday, isoText, atText, guarded, isoDate, quantity, cursorFor, page, AT, INT, cursorParam, limitParam} from '../comun.js';
import {registrarEntidadArchivo} from '../dominio/archivos.js';
import {registrarTareaPlanificador} from '../planificador.js';
import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';

// Equipos del laboratorio (027). Catálogo con baja lógica, ficha técnica, planes preventivos con periodicidad configurable,
// órdenes de trabajo (preventivas/correctivas) con cierre con evidencia, refacciones y costos como líneas append-only,
// registro de uso, bloqueos productivos con UP afectadas calculadas, historial append-only, alertas derivadas con avisos
// (notify) deduplicados, vida útil y estimación OPERATIVA (no contable) con configuración versionada.
// Reglas de autorización: leer = equipos.leer; escribir = equipos.gestionar; importes (costo de adquisición, costos de
// mantenimiento, estimaciones) solo con finanzas.leer o finanzas.activos, en lectura y en escritura.
const LEER = ['equipos.leer'];
const GESTIONAR = ['equipos.gestionar'];
const ECONOMIA = ['finanzas.leer', 'finanzas.activos'];
const PRODUCCION = ['produccion.leer', 'ordenes.leer'];
const verEconomia = auth => ECONOMIA.some(p => labScope(auth, p));
const verProduccion = auth => PRODUCCION.some(p => labScope(auth, p));

// ── Parámetros ────────────────────────────────────────────────────────────────────────────────────
const idParam = z.strictObject({id: uuid});
const ref = uuid.nullable().optional().default(null);
const fecha = isoDate.nullable().optional().default(null);
const instante = z.iso.datetime({offset: true}).nullable().optional().default(null);
// Texto opcional: '' o ausente → null (la base exige 1..n caracteres cuando hay valor).
const textoOpc = max => z.union([z.string().trim().max(max), z.null()]).optional().transform(v => (v ? v : null));
const AMOUNT = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
const importe = z.string().max(15).regex(AMOUNT);
const HOURS = /^-?(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$/;
const tipoCodigo = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);
const codigoEquipo = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/);
const checklistItem = z.strictObject({id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), label: z.string().trim().min(1).max(200)});
const checklist = z.array(checklistItem).max(40).refine(v => new Set(v.map(i => i.id)).size === v.length, 'ids de checklist repetidos');
const severidad = z.enum(['alta', 'media', 'baja']);
// CX-06 (N6/COM, David, 2026-11-28): sin «servicio externo»: todo mantenimiento va con distribuidor o fabricante; se captura como «otro».
const lineaSchema = z.strictObject({concept: z.enum(['refaccion', 'mano_obra', 'otro']), description: shortText(200),
  quantity: quantity.refine(v => /[1-9]/.test(v), 'cantidad no positiva').nullable().optional().default(null), amount: importe.nullable().optional().default(null)})
  .refine(v => v.concept === 'refaccion' || v.amount !== null, 'los conceptos distintos de refacción exigen importe');

const equipoCampos = {
  code: codigoEquipo, name: shortText(160), type_code: tipoCodigo,
  site_id: ref, station_id: ref, responsible_staff_id: ref,
  location: textoOpc(200), brand: textoOpc(120), model: textoOpc(120), serial_number: textoOpc(120), supplier: textoOpc(160),
  purchase_date: fecha, installation_date: fecha, warranty_end: fecha,
  useful_life_years: z.number().int().min(1).max(50).nullable().optional().default(null),
  notes: textoOpc(2000),
  // undefined = sin cambio (edición) / sin dato (alta). Exige permiso económico cuando viene en el cuerpo.
  acquisition_cost: importe.nullable().optional(),
};
const fechasCoherentes = v => !v.purchase_date || !v.installation_date || v.installation_date >= v.purchase_date;
const equipoAlta = z.strictObject(equipoCampos).refine(fechasCoherentes, 'la instalación no puede ser anterior a la compra');
// Edición = reemplazo completo de la ficha: todas las claves son obligatorias (salvo el importe) para que un cuerpo parcial no borre datos.
const completo = (schema, opcionales = []) => z.preprocess(raw => (raw && typeof raw === 'object' && !Array.isArray(raw)
  && Object.keys(schema.shape ?? {}).some(k => !opcionales.includes(k) && !Object.hasOwn(raw, k)) ? {...raw, cuerpo_incompleto: true} : raw), schema);
const equipoEdicionBase = z.strictObject({...equipoCampos, expected_revision: revision});
const equipoEdicion = completo(equipoEdicionBase, ['acquisition_cost']).refine(fechasCoherentes, 'la instalación no puede ser anterior a la compra');
const planCampos = {
  name: shortText(120), frequency_unit: z.enum(['dias', 'semanas', 'meses']), frequency_value: z.number().int().min(1).max(1000),
  cycles_threshold: z.number().int().min(1).max(100000000).nullable().optional().default(null),
  hours_threshold: z.string().max(12).regex(/^(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$/).refine(v => /[1-9]/.test(v), 'umbral no positivo').nullable().optional().default(null),
  checklist,
};

// ── Fragmentos SQL ────────────────────────────────────────────────────────────────────────────────
const VIGENTE = b => `${b}.released_at IS NULL AND ${b}.starts_at<=clock_timestamp() AND (${b}.ends_at IS NULL OR ${b}.ends_at>clock_timestamp())`;
// Estado operativo DERIVADO (precedencia retirado > bloqueado > fallando > mantenimiento > disponible).
const ESTADO = e => `CASE WHEN ${e}.retired_at IS NOT NULL THEN 'retirado'
  WHEN EXISTS(SELECT 1 FROM equipment_blocks b WHERE b.laboratory_id=${e}.laboratory_id AND b.equipment_id=${e}.id AND ${VIGENTE('b')}) THEN 'bloqueado'
  WHEN EXISTS(SELECT 1 FROM equipment_work_orders w WHERE w.laboratory_id=${e}.laboratory_id AND w.equipment_id=${e}.id AND w.kind='correctivo'
    AND w.origin='falla' AND w.status IN ('abierta','en_proceso')) THEN 'fallando'
  WHEN EXISTS(SELECT 1 FROM equipment_work_orders w WHERE w.laboratory_id=${e}.laboratory_id AND w.equipment_id=${e}.id AND w.status='en_proceso') THEN 'mantenimiento'
  ELSE 'disponible' END`;
// Próximo servicio a partir de una fecha y la periodicidad del plan.
const SIGUIENTE = (fechaSql, p) => `(${fechaSql} + CASE ${p}.frequency_unit WHEN 'dias' THEN make_interval(days=>${p}.frequency_value)
  WHEN 'semanas' THEN make_interval(weeks=>${p}.frequency_value) ELSE make_interval(months=>${p}.frequency_value) END)::date`;
// Uso que cuenta desde el último servicio del plan: días posteriores, o el mismo día si se registró después del cierre.
const DESDE_SERVICIO = `(p.last_done_on IS NULL OR r.used_on>p.last_done_on OR (r.used_on=p.last_done_on AND p.last_service_at IS NOT NULL AND r.created_at>p.last_service_at))`;
// $1 = laboratorio, $2 = hoy (fecha del laboratorio).
const EQUIPO_SQL = `SELECT e.id,e.code,e.name,e.type_code,t.label AS type_label,t.active AS type_active,${ESTADO('e')} AS status,
  e.site_id,si.code AS site_code,si.display_name AS site_name,e.station_id,st.code AS station_code,st.label AS station_label,
  e.responsible_staff_id,sm.display_name AS responsible_name,e.location,e.brand,e.model,e.serial_number,e.supplier,
  e.purchase_date::text AS purchase_date,e.installation_date::text AS installation_date,e.warranty_end::text AS warranty_end,
  CASE WHEN e.warranty_end IS NULL THEN 'sin_dato' WHEN e.warranty_end>=$2::date THEN 'vigente' ELSE 'vencida' END AS warranty_status,
  e.useful_life_years,e.wear_level,${isoText('e.wear_assessed_at')} AS wear_assessed_at,e.wear_note,
  e.replacement_target_date::text AS replacement_target_date,e.replacement_note,e.notes,
  ${isoText('e.retired_at')} AS retired_at,e.retirement_reason,e.revision::text AS revision,${isoText('e.created_at')} AS created_at,
  e.acquisition_cost::text AS acquisition_cost,
  (SELECT min(p.next_due_on)::text FROM equipment_maintenance_plans p WHERE p.laboratory_id=e.laboratory_id AND p.equipment_id=e.id AND p.active) AS next_due_on,
  (SELECT max(p.last_done_on)::text FROM equipment_maintenance_plans p WHERE p.laboratory_id=e.laboratory_id AND p.equipment_id=e.id) AS last_done_on,
  (SELECT count(*) FROM equipment_maintenance_plans p WHERE p.laboratory_id=e.laboratory_id AND p.equipment_id=e.id AND p.active)::int AS plans_active,
  (SELECT count(*) FROM equipment_work_orders w WHERE w.laboratory_id=e.laboratory_id AND w.equipment_id=e.id AND w.status IN ('abierta','en_proceso'))::int AS open_work_orders,
  (SELECT json_build_object('id',b.id,'code',b.code,'reason',b.reason,'starts_at',${isoText('b.starts_at')},'ends_at',${isoText('b.ends_at')},'revision',b.revision::text)
    FROM equipment_blocks b WHERE b.laboratory_id=e.laboratory_id AND b.equipment_id=e.id AND ${VIGENTE('b')} ORDER BY b.starts_at DESC LIMIT 1) AS active_block
 FROM equipment e
 JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(e.laboratory_id,e.type_catalog,e.type_code)
 LEFT JOIN sites si ON (si.laboratory_id,si.id)=(e.laboratory_id,e.site_id)
 LEFT JOIN stations st ON (st.laboratory_id,st.id)=(e.laboratory_id,e.station_id)
 LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(e.laboratory_id,e.responsible_staff_id)`;
const sinEconomia = (rows, auth, keys) => {
  if (!verEconomia(auth)) for (const r of rows) for (const k of keys) delete r[k];
  return rows;
};

// Notificación por severidad de falla (audiencia equipos.leer; una regla configurada puede deshabilitar el tipo).
// B3 (David, 2026-12-05): la falla de severidad alta también es advertencia (naranja); el rojo queda para el bloqueo.
const SEVERIDAD_AVISO = {alta: 'advertencia', media: 'advertencia', baja: 'info'};
const NIVEL_ORDEN = {alta: 0, media: 1, baja: 2};

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  const lab = config.labId;

  registrarEntidadArchivo('equipo', {modulo: 'equipos', leer: LEER, subir: GESTIONAR, retirar: GESTIONAR,
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM equipment WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1});
  // Evidencia de órdenes de mantenimiento (cierre con evidencia). No se adjunta a órdenes canceladas.
  registrarEntidadArchivo('equipo_ot', {modulo: 'equipos', leer: LEER, subir: GESTIONAR, retirar: GESTIONAR,
    existe: async (c, cfg, id) => (await c.query("SELECT 1 FROM equipment_work_orders WHERE laboratory_id=$1 AND id=$2 AND status<>'cancelada'",
      [cfg.labId, id])).rowCount === 1});

  // ── Utilidades de comandos ──────────────────────────────────────────────────────────────────────
  async function equipoBloqueado(c, id, expected) {
    const e = (await c.query(`SELECT e.*,e.revision::text AS revision_text FROM equipment e WHERE e.laboratory_id=$1 AND e.id=$2 FOR UPDATE`, [lab, id])).rows[0];
    if (!e) fail(404, 'NO_ENCONTRADO');
    if (expected !== undefined && e.revision_text !== expected) fail(409, 'REVISION_CAMBIO', `el equipo cambió (revisión vigente ${e.revision_text})`);
    return e;
  }
  const enServicio = e => {if (e.retired_at) fail(409, 'EQUIPO_RETIRADO', 'el equipo está dado de baja');};
  async function evento(c, ev) {
    await c.query(`INSERT INTO equipment_events(laboratory_id,id,equipment_id,type,title,description,work_order_id,block_id,reported_by_staff_id,actor_id,operation_id,data)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [lab, randomUUID(), ev.equipmentId, ev.type, ev.title.slice(0, 200), ev.description ?? null,
      ev.workOrderId ?? null, ev.blockId ?? null, ev.reportedBy ?? null, ev.actor, ev.operation, ev.data ?? {}]);
  }
  // Referencias activas (solo cuando cambian: un elemento desactivado después no invalida al equipo que ya lo usa).
  async function personalActivo(c, id) {
    if (id && !(await c.query('SELECT 1 FROM staff_members WHERE laboratory_id=$1 AND id=$2 AND active', [lab, id])).rowCount) {
      fail(422, 'DATOS_INVALIDOS', 'personal inexistente o inactivo');
    }
  }
  async function referenciasEquipo(c, body, previo = {}) {
    if (body.type_code !== previo.type_code && !(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_equipo' AND code=$2 AND active",
      [lab, body.type_code])).rowCount) fail(422, 'DATOS_INVALIDOS', 'tipo de equipo inexistente o inactivo');
    if (body.site_id && body.site_id !== previo.site_id && !(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active', [lab, body.site_id])).rowCount) {
      fail(422, 'DATOS_INVALIDOS', 'sede inexistente o inactiva');
    }
    if (body.station_id && body.station_id !== previo.station_id && !(await c.query('SELECT 1 FROM stations WHERE laboratory_id=$1 AND id=$2 AND active', [lab, body.station_id])).rowCount) {
      fail(422, 'DATOS_INVALIDOS', 'estación inexistente o inactiva');
    }
    if (body.responsible_staff_id !== previo.responsible_staff_id) await personalActivo(c, body.responsible_staff_id);
  }
  const economiaEnCuerpo = (auth, present) => {if (present && !verEconomia(auth)) throw new ApiError(403, 'NO_AUTORIZADO');};
  async function ordenBloqueada(c, id, expected) {
    const w = (await c.query(`SELECT w.*,w.revision::text AS revision_text,e.code AS equipment_code,e.name AS equipment_name,e.retired_at,
      p.name AS plan_name FROM equipment_work_orders w JOIN equipment e ON (e.laboratory_id,e.id)=(w.laboratory_id,w.equipment_id)
      LEFT JOIN equipment_maintenance_plans p ON (p.laboratory_id,p.id)=(w.laboratory_id,w.plan_id)
      WHERE w.laboratory_id=$1 AND w.id=$2 FOR UPDATE OF w`, [lab, id])).rows[0];
    if (!w) fail(404, 'NO_ENCONTRADO');
    if (expected !== undefined && w.revision_text !== expected) fail(409, 'REVISION_CAMBIO', `la orden cambió (revisión vigente ${w.revision_text})`);
    return w;
  }
  async function insertarLinea(c, {workOrderId, linea, actor, operation}) {
    const id = randomUUID();
    await c.query(`INSERT INTO equipment_work_order_lines(laboratory_id,id,work_order_id,concept,description,quantity,amount,recorded_by,operation_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [lab, id, workOrderId, linea.concept, linea.description, linea.quantity, linea.amount, actor, operation]);
    return id;
  }
  // Bloqueo nuevo del equipo en su estación (copiada al registrar). Rechaza solapes con otro bloqueo no liberado.
  async function crearBloqueo(c, {e, reason, startsAt, endsAt, reportedBy, workOrderId, actor, operation, omitirSiSolapa = false}) {
    const start = startsAt ?? (await c.query(`SELECT ${isoText('clock_timestamp()')} AS t`)).rows[0].t;
    if (endsAt && !(await c.query('SELECT $1::timestamptz>$2::timestamptz AND $1::timestamptz>clock_timestamp() AS ok', [endsAt, start])).rows[0].ok) {
      fail(422, 'DATOS_INVALIDOS', 'la vigencia debe terminar después del inicio y en el futuro');
    }
    const solape = (await c.query(`SELECT code FROM equipment_blocks WHERE laboratory_id=$1 AND equipment_id=$2 AND released_at IS NULL
      AND (ends_at IS NULL OR ends_at>$3::timestamptz) AND ($4::timestamptz IS NULL OR starts_at<$4::timestamptz) LIMIT 1`, [lab, e.id, start, endsAt])).rows[0];
    if (solape && omitirSiSolapa) return null;
    if (solape) fail(409, 'BLOQUEO_VIGENTE', `el equipo ya tiene el bloqueo ${solape.code} sin liberar en ese periodo`);
    const id = randomUUID();
    const b = (await c.query(`INSERT INTO equipment_blocks(laboratory_id,id,equipment_id,station_id,work_order_id,reason,reported_by_staff_id,starts_at,ends_at,created_by,operation_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING code,starts_at<=clock_timestamp() AS activo`,
      [lab, id, e.id, e.station_id, workOrderId ?? null, reason, reportedBy ?? null, start, endsAt ?? null, actor, operation])).rows[0];
    const afectadas = e.station_id ? (await c.query("SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND station_id=$2 AND status IN ('en_flujo','lista')",
      [lab, e.station_id])).rows[0].n : 0;
    await evento(c, {equipmentId: e.id, type: 'bloqueo', title: `Bloqueo productivo ${b.code}${b.activo ? '' : ' (programado)'}`, description: reason, blockId: id,
      workOrderId, reportedBy, actor, operation, data: {block_code: b.code, unidades_afectadas: String(afectadas), estacion: e.station_id}});
    await notify(c, config, {kind: 'equipos.bloqueo', severity: b.activo ? 'critica' : 'advertencia', module: 'equipos',
      title: `${e.code} bloqueado (${b.code})${b.activo ? '' : ' · programado'}`, body: `${reason.slice(0, 300)}${afectadas ? ` · ${afectadas} UP en la estación` : ''}`,
      entity: 'equipo', entityId: e.id, audience: 'equipos.leer'});
    return {id, code: b.code, afectadas};
  }

  // ── Alertas derivadas ─────────────────────────────────────────────────────────────────────────
  // Calendario (vencido / próximo según `equipos.mantenimiento`), uso (umbral del plan), fallas abiertas y bloqueos vigentes.
  async function calcularAlertas(c, cfg, today, equipmentId = null) {
    const avisoPct = cfg?.umbral_uso_aviso_pct ?? null;
    const planes = (await c.query(`SELECT p.id AS plan_id,p.name AS plan_name,p.next_due_on::text AS next_due_on,p.last_done_on::text AS last_done_on,
      coalesce(extract(epoch FROM p.last_service_at)::bigint::text,p.last_done_on::text,'inicio') AS serie,
      (p.next_due_on-$2::date) AS days_to_due,p.cycles_threshold,p.hours_threshold::text AS hours_threshold,
      e.id AS equipment_id,e.code,e.name,e.type_code,u.hours::text AS hours_since,u.cycles AS cycles_since,
      greatest(CASE WHEN p.hours_threshold IS NULL THEN NULL ELSE u.hours*100/p.hours_threshold END,
               CASE WHEN p.cycles_threshold IS NULL THEN NULL ELSE u.cycles::numeric*100/p.cycles_threshold END) AS uso_pct_n,
      round(greatest(CASE WHEN p.hours_threshold IS NULL THEN NULL ELSE u.hours*100/p.hours_threshold END,
               CASE WHEN p.cycles_threshold IS NULL THEN NULL ELSE u.cycles::numeric*100/p.cycles_threshold END),1)::text AS uso_pct
      FROM equipment_maintenance_plans p JOIN equipment e ON (e.laboratory_id,e.id)=(p.laboratory_id,p.equipment_id)
      CROSS JOIN LATERAL (SELECT coalesce(sum(r.hours),0) AS hours,coalesce(sum(r.cycles),0)::int AS cycles FROM equipment_usage_records r
        WHERE r.laboratory_id=p.laboratory_id AND r.equipment_id=p.equipment_id AND ${DESDE_SERVICIO}) u
      WHERE p.laboratory_id=$1 AND p.active AND e.retired_at IS NULL AND ($3::uuid IS NULL OR e.id=$3)`, [lab, today, equipmentId])).rows;
    // Niveles de uso evaluados en numeric (sin flotantes): umbral alcanzado (100 %) o aviso configurado.
    const nivelesUso = new Map((await c.query(`SELECT x.id,(x.pct>=100) AS umbral,($2::numeric IS NOT NULL AND x.pct>=$2::numeric) AS aviso
      FROM unnest($1::uuid[],$3::numeric[]) AS x(id,pct)`, [planes.map(p => p.plan_id), avisoPct, planes.map(p => p.uso_pct_n)])).rows.map(r => [r.id, r]));
    const out = [];
    for (const p of planes) {
      const base = {equipment_id: p.equipment_id, equipment_code: p.code, equipment_name: p.name, type_code: p.type_code, plan_id: p.plan_id};
      if (p.days_to_due < 0) {
        out.push({...base, key: `cal:${p.plan_id}:vencido:${p.next_due_on}`, level: 'alta', origin: 'calendario', kind: 'vencido', date: p.next_due_on,
          text: `Mantenimiento «${p.plan_name}» vencido desde ${fechaDiaTexto(p.next_due_on)} (${-p.days_to_due} día(s)).`});
      } else if (cfg?.recordatorio_activo && p.days_to_due <= cfg.dias_recordatorio) {
        out.push({...base, key: `cal:${p.plan_id}:proximo:${p.next_due_on}`, level: 'media', origin: 'calendario', kind: 'proximo', date: p.next_due_on,
          text: p.days_to_due === 0 ? `Mantenimiento «${p.plan_name}» programado para hoy.` : `Mantenimiento «${p.plan_name}» programado para ${fechaDiaTexto(p.next_due_on)} (en ${p.days_to_due} día(s)).`});
      }
      const nivel = nivelesUso.get(p.plan_id);
      if (nivel && (nivel.umbral || nivel.aviso)) {
        const detalle = [p.cycles_threshold ? `${p.cycles_since}/${p.cycles_threshold} ciclos` : null, p.hours_threshold ? `${p.hours_since}/${p.hours_threshold} h` : null].filter(Boolean).join(' · ');
        const serie = p.serie;
        out.push({...base, key: `uso:${p.plan_id}:${serie}:${nivel.umbral ? 'umbral' : 'aviso'}`, level: nivel.umbral ? 'alta' : 'media', origin: 'uso',
          kind: nivel.umbral ? 'umbral' : 'aviso', date: today, uso_pct: p.uso_pct,
          text: `${nivel.umbral ? 'Umbral de uso alcanzado' : 'Uso próximo al umbral'} del plan «${p.plan_name}» (${detalle}).`});
      }
    }
    const fallas = (await c.query(`SELECT w.id,w.code AS wo_code,w.title,w.severity,w.origin,w.status,(w.created_at AT TIME ZONE $2)::date::text AS fecha,
      e.id AS equipment_id,e.code,e.name,e.type_code FROM equipment_work_orders w JOIN equipment e ON (e.laboratory_id,e.id)=(w.laboratory_id,w.equipment_id)
      WHERE w.laboratory_id=$1 AND w.kind='correctivo' AND w.origin IN ('falla','incidencia') AND w.status IN ('abierta','en_proceso') AND e.retired_at IS NULL
        AND ($3::uuid IS NULL OR e.id=$3)`, [lab, config.laboratoryTimezone, equipmentId])).rows;
    for (const f of fallas) {
      out.push({equipment_id: f.equipment_id, equipment_code: f.code, equipment_name: f.name, type_code: f.type_code, work_order_id: f.id,
        key: `ot:${f.id}`, level: f.severity, origin: 'falla', kind: f.origin, date: f.fecha,
        text: `${f.origin === 'falla' ? 'Falla' : 'Incidencia'} abierta: ${f.title} (${f.wo_code}, ${f.status === 'en_proceso' ? 'en proceso' : 'abierta'}).`});
    }
    const bloqueos = (await c.query(`SELECT b.id,b.code AS block_code,b.reason,(b.starts_at AT TIME ZONE $2)::date::text AS fecha,e.id AS equipment_id,e.code,e.name,e.type_code
      FROM equipment_blocks b JOIN equipment e ON (e.laboratory_id,e.id)=(b.laboratory_id,b.equipment_id)
      WHERE b.laboratory_id=$1 AND ${VIGENTE('b')} AND ($3::uuid IS NULL OR e.id=$3)`, [lab, config.laboratoryTimezone, equipmentId])).rows;
    for (const b of bloqueos) {
      out.push({equipment_id: b.equipment_id, equipment_code: b.code, equipment_name: b.name, type_code: b.type_code, block_id: b.id,
        key: `blq:${b.id}`, level: 'alta', origin: 'bloqueo', kind: 'bloqueo', date: b.fecha, text: `Bloqueo productivo ${b.block_code}: ${b.reason}`});
    }
    return out.sort((a, b) => NIVEL_ORDEN[a.level] - NIVEL_ORDEN[b.level] || String(a.date).localeCompare(String(b.date)));
  }
  // Emite notify() una sola vez por clave de alerta de calendario/uso (las fallas y bloqueos avisan al registrarse).
  async function emitirAvisos(c, alertas, actor, operation) {
    const candidatas = alertas.filter(a => a.origin === 'calendario' || a.origin === 'uso');
    if (!candidatas.length) return 0;
    await c.query("SELECT pg_advisory_xact_lock(hashtext('equipos.alertas'))");
    const ya = new Set((await c.query('SELECT alert_key FROM equipment_alert_notices WHERE laboratory_id=$1 AND alert_key=ANY($2::text[])',
      [lab, candidatas.map(a => a.key)])).rows.map(r => r.alert_key));
    let nuevas = 0;
    for (const a of candidatas) {
      if (ya.has(a.key)) continue;
      const kind = a.origin === 'uso' ? 'equipos.uso_umbral' : a.kind === 'vencido' ? 'equipos.mantenimiento_vencido' : 'equipos.mantenimiento_proximo';
      // B3 (David, 2026-12-05): la alerta alta de mantenimiento es advertencia (naranja); el rojo queda para el bloqueo.
      const notificationId = await notify(c, config, {kind, severity: 'advertencia', module: 'equipos',
        title: `${a.equipment_code} · ${a.origin === 'uso' ? 'uso de mantenimiento' : a.kind === 'vencido' ? 'mantenimiento vencido' : 'mantenimiento próximo'}`,
        body: a.text, entity: 'equipo', entityId: a.equipment_id, audience: 'equipos.leer'});
      await c.query('INSERT INTO equipment_alert_notices(laboratory_id,alert_key,equipment_id,notification_id,actor_id,operation_id) VALUES($1,$2,$3,$4,$5,$6)',
        [lab, a.key, a.equipment_id, notificationId, actor, operation]);
      nuevas += 1;
    }
    return nuevas;
  }

  // ── Lecturas ─────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/equipos/catalogos', LEER, async (c) => {
    const tipos = (await c.query("SELECT code,label,active,ordinal FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_equipo' ORDER BY ordinal,label", [lab])).rows;
    const sedes = (await c.query('SELECT id,code,display_name,active FROM sites WHERE laboratory_id=$1 ORDER BY code', [lab])).rows;
    const estaciones = (await c.query('SELECT id,code,label,kind,active FROM stations WHERE laboratory_id=$1 ORDER BY ordinal,code', [lab])).rows;
    const personal = (await c.query(`SELECT id,employee_code,display_name,position,operational_roles,active FROM staff_members WHERE laboratory_id=$1
      ORDER BY active DESC,display_name`, [lab])).rows;
    const ajustes = {};
    for (const scope of ['equipos.mantenimiento', 'equipos.vida_util']) {
      const s = await currentSettings(c, config, scope);
      ajustes[scope] = s ? {revision: s.revision, payload: s.payload} : null;
    }
    return {tipos, sedes, estaciones, personal, ajustes, today: await labToday(c, config)};
  });

  read('/api/v1/equipos', LEER, async (c, req, auth) => {
    parse(z.strictObject({}), req.query ?? {});
    const today = await labToday(c, config);
    const items = sinEconomia((await c.query(`${EQUIPO_SQL} WHERE e.laboratory_id=$1 ORDER BY e.code`, [lab, today])).rows, auth, ['acquisition_cost']);
    return {today, economy_visible: verEconomia(auth), items};
  });

  read('/api/v1/equipos/resumen', LEER, async (c) => {
    const today = await labToday(c, config);
    const eq = (await c.query(`SELECT x.status,x.type_code,x.type_label,count(*)::int AS n FROM (${EQUIPO_SQL} WHERE e.laboratory_id=$1) x GROUP BY 1,2,3`, [lab, today])).rows;
    const porEstado = s => eq.filter(r => r.status === s).reduce((a, r) => a + r.n, 0);
    const cfg = (await currentSettings(c, config, 'equipos.mantenimiento'))?.payload ?? null;
    const alertas = await calcularAlertas(c, cfg, today);
    const proximo = (await c.query(`SELECT e.code,e.name,p.name AS plan_name,p.next_due_on::text AS next_due_on,p.next_due_on<$2::date AS vencido
      FROM equipment_maintenance_plans p JOIN equipment e ON (e.laboratory_id,e.id)=(p.laboratory_id,p.equipment_id)
      WHERE p.laboratory_id=$1 AND p.active AND e.retired_at IS NULL ORDER BY p.next_due_on,e.code LIMIT 1`, [lab, today])).rows[0] ?? null;
    const horas = (await c.query(`SELECT e.type_code,coalesce(sum(r.hours),0)::text AS horas_30d,coalesce(sum(r.cycles),0)::int AS ciclos_30d
      FROM equipment e LEFT JOIN equipment_usage_records r ON (r.laboratory_id,r.equipment_id)=(e.laboratory_id,e.id) AND r.used_on>$2::date-30
      WHERE e.laboratory_id=$1 AND e.retired_at IS NULL GROUP BY e.type_code`, [lab, today])).rows;
    const tipos = new Map();
    for (const r of eq) if (r.status !== 'retirado') tipos.set(r.type_code, {type_code: r.type_code, type_label: r.type_label, equipos: (tipos.get(r.type_code)?.equipos ?? 0) + r.n});
    for (const h of horas) Object.assign(tipos.get(h.type_code) ?? {}, {horas_30d: h.horas_30d, ciclos_30d: h.ciclos_30d});
    const ordenes = (await c.query("SELECT count(*)::int AS n FROM equipment_work_orders WHERE laboratory_id=$1 AND status IN ('abierta','en_proceso')", [lab])).rows[0].n;
    const operativos = eq.filter(r => r.status !== 'retirado').reduce((a, r) => a + r.n, 0);
    return {today, configuracion_pendiente: !cfg, registrados: operativos, retirados: porEstado('retirado'), disponibles: porEstado('disponible'),
      en_mantenimiento: porEstado('mantenimiento'), con_falla: porEstado('fallando'), bloqueados: porEstado('bloqueado'),
      mttos_vencidos: alertas.filter(a => a.origin === 'calendario' && a.kind === 'vencido').length,
      mttos_proximos: alertas.filter(a => a.origin === 'calendario' && a.kind === 'proximo').length,
      alertas_total: alertas.length, alertas_criticas: alertas.filter(a => a.level === 'alta').length, ordenes_abiertas: ordenes,
      fallas_abiertas: alertas.filter(a => a.origin === 'falla').length,
      // Las 4 alertas más severas (mismo orden que la vista Alertas) para el panel lateral.
      alertas_recientes: alertas.slice(0, 4).map(a => ({key: a.key, level: a.level, origin: a.origin, equipment_code: a.equipment_code, text: a.text})),
      bloqueos_vigentes: alertas.filter(a => a.origin === 'bloqueo').length, proximo_mantenimiento: proximo,
      por_tipo: [...tipos.values()].map(t => ({horas_30d: '0', ciclos_30d: 0, ...t})), disponibilidad: {disponibles: porEstado('disponible'), operativos}};
  });

  read('/api/v1/equipos/planes', LEER, async (c, req) => {
    const q = parse(z.strictObject({equipo_id: uuid.optional()}), req.query ?? {});
    const today = await labToday(c, config);
    const cfg = (await currentSettings(c, config, 'equipos.mantenimiento'))?.payload ?? null;
    const items = (await c.query(`SELECT p.id,p.equipment_id,e.code AS equipment_code,p.name,p.frequency_unit,p.frequency_value,p.cycles_threshold,
      p.hours_threshold::text AS hours_threshold,p.checklist,p.last_done_on::text AS last_done_on,p.next_due_on::text AS next_due_on,p.active,
      p.revision::text AS revision,(p.next_due_on-$2::date) AS days_to_due,u.hours::text AS hours_since,u.cycles AS cycles_since,
      CASE WHEN p.hours_threshold IS NULL THEN NULL ELSE least(100,round(u.hours*100/p.hours_threshold))::int END AS hours_pct,
      CASE WHEN p.cycles_threshold IS NULL THEN NULL ELSE least(100,round(u.cycles::numeric*100/p.cycles_threshold))::int END AS cycles_pct,
      (SELECT json_build_object('id',w.id,'code',w.code,'status',w.status,'scheduled_for',w.scheduled_for::text,'revision',w.revision::text)
        FROM equipment_work_orders w WHERE w.laboratory_id=p.laboratory_id AND w.plan_id=p.id AND w.status IN ('abierta','en_proceso')) AS open_work_order
      FROM equipment_maintenance_plans p JOIN equipment e ON (e.laboratory_id,e.id)=(p.laboratory_id,p.equipment_id)
      CROSS JOIN LATERAL (SELECT coalesce(sum(r.hours),0) AS hours,coalesce(sum(r.cycles),0)::int AS cycles FROM equipment_usage_records r
        WHERE r.laboratory_id=p.laboratory_id AND r.equipment_id=p.equipment_id AND ${DESDE_SERVICIO}) u
      WHERE p.laboratory_id=$1 AND ($3::uuid IS NULL OR p.equipment_id=$3) ORDER BY e.code,p.active DESC,p.next_due_on`, [lab, today, q.equipo_id ?? null])).rows;
    for (const p of items) {
      p.calendar_status = !p.active ? null : p.days_to_due < 0 ? 'vencido' : cfg?.recordatorio_activo && p.days_to_due <= cfg.dias_recordatorio ? 'proximo' : 'al_dia';
    }
    return {today, aviso_pct: cfg?.umbral_uso_aviso_pct ?? null, configuracion_pendiente: !cfg, items};
  });

  read('/api/v1/equipos/ordenes', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({equipo_id: uuid.optional(), estado: z.enum(['abiertas', 'cerradas', 'todas']).optional().default('todas'),
      limit: limitParam(500, 200)}), req.query ?? {});
    const economia = verEconomia(auth);
    const items = (await c.query(`SELECT w.id,w.code,w.equipment_id,e.code AS equipment_code,e.name AS equipment_name,e.type_code,w.plan_id,p.name AS plan_name,
      w.kind,w.origin,w.severity,w.title,w.description,w.scheduled_for::text AS scheduled_for,w.assigned_staff_id,sa.display_name AS assigned_name,
      rp.display_name AS reported_by_name,w.status,w.checklist,w.checklist_results,w.resolution,uo.display_name AS opened_by_name,
      ${isoText('w.created_at')} AS created_at,${isoText('w.started_at')} AS started_at,${isoText('w.closed_at')} AS closed_at,w.closed_on::text AS closed_on,
      uc.display_name AS closed_by_name,${isoText('w.cancelled_at')} AS cancelled_at,w.cancel_reason,w.revision::text AS revision,
      (SELECT count(*) FROM attachments a WHERE a.laboratory_id=w.laboratory_id AND a.entity='equipo_ot' AND a.entity_id=w.id AND a.withdrawn_at IS NULL
        AND ($4::boolean OR a.visibility<>'comercial'))::int AS evidence_count,
      (SELECT coalesce(json_agg(json_build_object('id',l.id,'concept',l.concept,'description',l.description,'quantity',l.quantity::text,'amount',l.amount::text,'has_amount',l.amount IS NOT NULL,
         'reverses_line_id',l.reverses_line_id,'reason',l.reason,'recorded_by',ul.display_name,'created_at',${isoText('l.created_at')},
         'reversed',EXISTS(SELECT 1 FROM equipment_work_order_lines r WHERE r.laboratory_id=l.laboratory_id AND r.reverses_line_id=l.id)) ORDER BY l.created_at,l.id),'[]')
        FROM equipment_work_order_lines l JOIN users ul ON (ul.laboratory_id,ul.id)=(l.laboratory_id,l.recorded_by)
        WHERE l.laboratory_id=w.laboratory_id AND l.work_order_id=w.id) AS lines,
      (SELECT sum(l.amount)::text FROM equipment_work_order_lines l WHERE l.laboratory_id=w.laboratory_id AND l.work_order_id=w.id) AS total_cost,
      (SELECT count(*) FROM equipment_work_order_lines l WHERE l.laboratory_id=w.laboratory_id AND l.work_order_id=w.id AND l.amount IS NULL
        AND l.reverses_line_id IS NULL AND NOT EXISTS(SELECT 1 FROM equipment_work_order_lines r WHERE r.laboratory_id=l.laboratory_id AND r.reverses_line_id=l.id))::int AS lines_without_cost,
      (SELECT json_agg(json_build_object('id',b.id,'code',b.code,'revision',b.revision::text)) FROM equipment_blocks b
        WHERE b.laboratory_id=w.laboratory_id AND b.work_order_id=w.id AND b.released_at IS NULL) AS open_blocks
      FROM equipment_work_orders w JOIN equipment e ON (e.laboratory_id,e.id)=(w.laboratory_id,w.equipment_id)
      LEFT JOIN equipment_maintenance_plans p ON (p.laboratory_id,p.id)=(w.laboratory_id,w.plan_id)
      LEFT JOIN staff_members sa ON (sa.laboratory_id,sa.id)=(w.laboratory_id,w.assigned_staff_id)
      LEFT JOIN staff_members rp ON (rp.laboratory_id,rp.id)=(w.laboratory_id,w.reported_by_staff_id)
      JOIN users uo ON (uo.laboratory_id,uo.id)=(w.laboratory_id,w.opened_by)
      LEFT JOIN users uc ON (uc.laboratory_id,uc.id)=(w.laboratory_id,w.closed_by)
      WHERE w.laboratory_id=$1 AND ($2::uuid IS NULL OR w.equipment_id=$2)
        AND ($3='todas' OR ($3='abiertas' AND w.status IN ('abierta','en_proceso')) OR ($3='cerradas' AND w.status IN ('cerrada','cancelada')))
      ORDER BY (w.status IN ('abierta','en_proceso')) DESC,w.created_at DESC LIMIT $5`, [lab, q.equipo_id ?? null, q.estado, economia, q.limit])).rows;
    if (!economia) for (const w of items) {delete w.total_cost; for (const l of w.lines) delete l.amount;}
    return {economy_visible: economia, items};
  });

  read('/api/v1/equipos/historial', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({equipo_id: uuid.optional(), tipo: z.enum(['alta', 'edicion', 'falla', 'incidencia', 'orden_abierta', 'orden_iniciada', 'mantenimiento',
      'reparacion', 'orden_cerrada', 'orden_cancelada', 'bloqueo', 'liberacion', 'plan', 'reprogramacion', 'vida_util', 'baja', 'reactivacion']).optional(),
      estado: z.enum(['abierta', 'en_proceso', 'resuelta', 'cancelada']).optional(), q: z.string().trim().max(120).optional(), cursor: cursorParam,
      limit: limitParam(100, 40)}), req.query ?? {});
    const codec = cursorFor({route: 'equipos.historial', equipo: q.equipo_id, tipo: q.tipo, estado: q.estado, q: q.q});
    const after = codec.decode(q.cursor, [AT, INT]);
    const estado = q.estado === 'resuelta' ? 'cerrada' : q.estado ?? null;
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, m => `\\${m}`)}%` : null;
    const rows = (await c.query(`SELECT ev.id,'HIS-'||lpad(ev.event_number::text,greatest(4,length(ev.event_number::text)),'0') AS folio,ev.type,ev.title,ev.description,${isoText('ev.at')} AS at,
      (ev.at AT TIME ZONE $9)::date::text AS fecha,e.id AS equipment_id,e.code AS equipment_code,e.name AS equipment_name,e.type_code,
      coalesce(rs.display_name,wr.display_name) AS reported_by,u.display_name AS actor,w.id AS work_order_id,w.code AS work_order_code,w.status AS work_order_status,
      w.kind AS work_order_kind,w.resolution,b.id AS block_id,b.code AS block_code,
      (SELECT json_agg(json_build_object('id',a.id,'file_name',a.file_name) ORDER BY a.uploaded_at) FROM attachments a WHERE a.laboratory_id=ev.laboratory_id
        AND a.entity='equipo_ot' AND a.entity_id=w.id AND a.withdrawn_at IS NULL AND ($10::boolean OR a.visibility<>'comercial')) AS evidencias,
      (SELECT json_agg(l.description||coalesce(' ×'||trim(trailing '.' FROM trim(trailing '0' FROM l.quantity::text)),'') ORDER BY l.created_at)
        FROM equipment_work_order_lines l WHERE l.laboratory_id=ev.laboratory_id AND l.work_order_id=w.id AND l.concept='refaccion' AND l.reverses_line_id IS NULL
        AND NOT EXISTS(SELECT 1 FROM equipment_work_order_lines r WHERE r.laboratory_id=l.laboratory_id AND r.reverses_line_id=l.id)) AS repuestos,
      ev.data,${atText('ev.at')} AS k_at,ev.event_number::text AS k_n
      FROM equipment_events ev JOIN equipment e ON (e.laboratory_id,e.id)=(ev.laboratory_id,ev.equipment_id)
      JOIN users u ON (u.laboratory_id,u.id)=(ev.laboratory_id,ev.actor_id)
      LEFT JOIN staff_members rs ON (rs.laboratory_id,rs.id)=(ev.laboratory_id,ev.reported_by_staff_id)
      LEFT JOIN equipment_work_orders w ON (w.laboratory_id,w.id)=(ev.laboratory_id,ev.work_order_id)
      LEFT JOIN staff_members wr ON (wr.laboratory_id,wr.id)=(w.laboratory_id,w.reported_by_staff_id)
      LEFT JOIN equipment_blocks b ON (b.laboratory_id,b.id)=(ev.laboratory_id,ev.block_id)
      WHERE ev.laboratory_id=$1 AND ($2::uuid IS NULL OR ev.equipment_id=$2) AND ($3::text IS NULL OR ev.type=$3)
        AND ($4::text IS NULL OR w.status=$4) AND ($5::text IS NULL OR ev.title ILIKE $5 OR ev.description ILIKE $5 OR coalesce(rs.display_name,wr.display_name,'') ILIKE $5
          OR e.code ILIKE $5 OR e.name ILIKE $5)
        AND ($6::timestamptz IS NULL OR (ev.at,ev.event_number)<($6::timestamptz,$7::bigint))
      ORDER BY ev.at DESC,ev.event_number DESC LIMIT $8`, [lab, q.equipo_id ?? null, q.tipo ?? null, estado, like, after?.[0] ?? null, after?.[1] ?? null, q.limit + 1,
      config.laboratoryTimezone, verEconomia(auth)])).rows;
    return page(rows, q.limit, codec, r => [r.k_at, r.k_n], ['k_at', 'k_n']);
  });

  read('/api/v1/equipos/uso', LEER, async (c) => {
    const today = await labToday(c, config);
    const items = (await c.query(`SELECT e.id,e.code,e.name,e.type_code,${ESTADO('e')} AS status,e.station_id,st.code AS station_code,st.label AS station_label,
      u.hours_total::text AS hours_total,u.cycles_total,u.hours_30d::text AS hours_30d,u.cycles_30d,u.last_used_on::text AS last_used_on,u.records,
      (SELECT sm.display_name FROM equipment_usage_records r JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.operator_staff_id)
        WHERE r.laboratory_id=e.laboratory_id AND r.equipment_id=e.id ORDER BY r.used_on DESC,r.created_at DESC LIMIT 1) AS last_operator,
      p.salidas_total,p.salidas_30d,${isoText('p.ultima_salida_at')} AS ultima_salida_at,
      (SELECT sm.display_name FROM production_unit_events ev JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(ev.laboratory_id,ev.technician_staff_id)
        WHERE ev.laboratory_id=e.laboratory_id AND ev.from_station_id=e.station_id AND ev.type='salida' ORDER BY ev.at DESC LIMIT 1) AS ultimo_tecnico,
      (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=e.laboratory_id AND pu.station_id=e.station_id AND pu.status IN ('en_flujo','lista'))::int AS en_estacion
      FROM equipment e LEFT JOIN stations st ON (st.laboratory_id,st.id)=(e.laboratory_id,e.station_id)
      CROSS JOIN LATERAL (SELECT coalesce(sum(r.hours),0) AS hours_total,coalesce(sum(r.cycles),0)::int AS cycles_total,
        coalesce(sum(r.hours) FILTER (WHERE r.used_on>$2::date-30),0) AS hours_30d,coalesce(sum(r.cycles) FILTER (WHERE r.used_on>$2::date-30),0)::int AS cycles_30d,
        max(r.used_on) AS last_used_on,count(*)::int AS records FROM equipment_usage_records r WHERE r.laboratory_id=e.laboratory_id AND r.equipment_id=e.id) u
      LEFT JOIN LATERAL (SELECT count(*)::int AS salidas_total,count(*) FILTER (WHERE (ev.at AT TIME ZONE $3)::date>$2::date-30)::int AS salidas_30d,max(ev.at) AS ultima_salida_at
        FROM production_unit_events ev WHERE ev.laboratory_id=e.laboratory_id AND ev.from_station_id=e.station_id AND ev.type='salida') p ON e.station_id IS NOT NULL
      WHERE e.laboratory_id=$1 ORDER BY e.code`, [lab, today, config.laboratoryTimezone])).rows;
    return {today, items};
  });

  read('/api/v1/equipos/uso/registros', LEER, async (c, req) => {
    const q = parse(z.strictObject({equipo_id: uuid, limit: limitParam(200, 50)}), req.query ?? {});
    const items = (await c.query(`SELECT r.id,r.kind,r.used_on::text AS used_on,r.hours::text AS hours,r.cycles,sm.display_name AS operator,r.note,
      u.display_name AS recorded_by,${isoText('r.created_at')} AS created_at FROM equipment_usage_records r
      JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.recorded_by) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.operator_staff_id)
      WHERE r.laboratory_id=$1 AND r.equipment_id=$2 ORDER BY r.used_on DESC,r.created_at DESC LIMIT $3`, [lab, q.equipo_id, q.limit])).rows;
    return {items};
  });

  read('/api/v1/equipos/alertas', LEER, async (c) => {
    const today = await labToday(c, config);
    const cfg = (await currentSettings(c, config, 'equipos.mantenimiento'))?.payload ?? null;
    const items = await calcularAlertas(c, cfg, today);
    const avisos = new Set((await c.query('SELECT alert_key FROM equipment_alert_notices WHERE laboratory_id=$1 AND alert_key=ANY($2::text[])',
      [lab, items.map(a => a.key)])).rows.map(r => r.alert_key));
    for (const a of items) a.notified = a.origin === 'calendario' || a.origin === 'uso' ? avisos.has(a.key) : true;
    const ultimo = (await c.query(`SELECT ${isoText('max(created_at)')} AS at,count(*)::int AS total FROM equipment_alert_notices WHERE laboratory_id=$1`, [lab])).rows[0];
    return {today, configuracion_pendiente: !cfg, dias_recordatorio: cfg?.recordatorio_activo ? cfg.dias_recordatorio : null, items,
      avisos: {ultimo_at: ultimo.at, total: ultimo.total, pendientes: items.filter(a => !a.notified).length}};
  });

  read('/api/v1/equipos/bloqueos', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['activo', 'programado', 'vencido', 'liberado']).optional(), equipo_id: uuid.optional()}), req.query ?? {});
    const items = (await c.query(`SELECT * FROM (SELECT b.id,b.code,b.equipment_id,e.code AS equipment_code,e.name AS equipment_name,e.type_code,e.site_id AS equipment_site_id,
      si.code AS equipment_site_code,b.station_id,st.code AS station_code,st.label AS station_label,st.block_stops AS station_block_stops,b.work_order_id,w.code AS work_order_code,w.status AS work_order_status,
      w.revision::text AS work_order_revision,b.reason,rp.display_name AS reported_by,${isoText('b.starts_at')} AS starts_at,${isoText('b.ends_at')} AS ends_at,
      ${isoText('b.released_at')} AS released_at,ur.display_name AS released_by,b.release_note,${isoText('b.created_at')} AS created_at,uc.display_name AS created_by,
      b.revision::text AS revision,CASE WHEN b.released_at IS NOT NULL THEN 'liberado' WHEN b.starts_at>clock_timestamp() THEN 'programado'
        WHEN b.ends_at IS NOT NULL AND b.ends_at<=clock_timestamp() THEN 'vencido' ELSE 'activo' END AS estado,b.starts_at AS k_start
      FROM equipment_blocks b JOIN equipment e ON (e.laboratory_id,e.id)=(b.laboratory_id,b.equipment_id)
      LEFT JOIN sites si ON (si.laboratory_id,si.id)=(e.laboratory_id,e.site_id)
      LEFT JOIN stations st ON (st.laboratory_id,st.id)=(b.laboratory_id,b.station_id)
      LEFT JOIN equipment_work_orders w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.work_order_id)
      LEFT JOIN staff_members rp ON (rp.laboratory_id,rp.id)=(b.laboratory_id,b.reported_by_staff_id)
      LEFT JOIN users ur ON (ur.laboratory_id,ur.id)=(b.laboratory_id,b.released_by)
      JOIN users uc ON (uc.laboratory_id,uc.id)=(b.laboratory_id,b.created_by)
      WHERE b.laboratory_id=$1 AND ($3::uuid IS NULL OR b.equipment_id=$3)) x WHERE ($2::text IS NULL OR x.estado=$2)
      ORDER BY (x.estado='activo') DESC,(x.estado='programado') DESC,x.k_start DESC LIMIT 300`, [lab, q.estado ?? null, q.equipo_id ?? null])).rows;
    // UP afectadas: unidades no entregadas que hoy están en la estación bloqueada (no atribuidas a una máquina concreta).
    const estaciones = [...new Set(items.filter(b => (b.estado === 'activo' || b.estado === 'programado') && b.station_id).map(b => b.station_id))];
    const unidades = estaciones.length ? (await c.query(`SELECT pu.id AS unit_id,pu.code,pu.station_id,pu.order_id,oa.folio,cv.display_name AS work_name,cu.display_name AS customer_name,
      oa.site_id,si.code AS site_code,oa.priority,oa.committed_due_date::text AS committed_due_date,pu.status,${isoText('pu.entered_at')} AS entered_at
      FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      LEFT JOIN sites si ON (si.laboratory_id,si.id)=(oa.laboratory_id,oa.site_id)
      JOIN works wk ON (wk.laboratory_id,wk.id)=(pu.laboratory_id,pu.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(wk.laboratory_id,wk.id,wk.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      WHERE pu.laboratory_id=$1 AND pu.station_id=ANY($2::uuid[]) AND pu.status IN ('en_flujo','lista') ORDER BY oa.committed_due_date NULLS LAST,pu.unit_number`,
      [lab, estaciones])).rows : [];
    const detalle = verProduccion(auth);
    for (const b of items) {
      delete b.k_start;
      if (!(b.estado === 'activo' || b.estado === 'programado') || !b.station_id) {b.unidades_afectadas = null; b.misma_sede = null; b.unidades = []; continue;}
      const us = unidades.filter(u => u.station_id === b.station_id);
      b.unidades_afectadas = us.length;
      b.misma_sede = b.equipment_site_id ? us.filter(u => u.site_id === b.equipment_site_id).length : null;
      b.unidades = detalle ? us.map(({station_id, site_id, ...u}) => ({...u, misma_sede: b.equipment_site_id ? site_id === b.equipment_site_id : null})) : [];
    }
    const activos = items.filter(b => b.estado === 'activo');
    const afectadas = new Set(unidades.filter(u => activos.some(b => b.station_id === u.station_id)).map(u => u.unit_id));
    return {detalle_unidades: detalle, activos: activos.length, unidades_afectadas: afectadas.size, items};
  });

  // Vida útil: estimación OPERATIVA con `equipos.vida_util` (sin reglas fiscales). Años usados desde la compra (o instalación).
  async function vidaUtil(c, today, cfg) {
    return (await c.query(`WITH base AS (SELECT e.id,e.code,e.name,e.type_code,e.brand,e.model,${ESTADO('e')} AS status,e.retired_at,
       coalesce(e.purchase_date,e.installation_date) AS acquired_on,coalesce(e.useful_life_years,$3::int) AS life_years,
       CASE WHEN e.useful_life_years IS NOT NULL THEN 'equipo' WHEN $3::int IS NOT NULL THEN 'configuracion' END AS life_source,
       e.wear_level,e.wear_assessed_at,e.wear_note,e.replacement_target_date,e.replacement_note,e.acquisition_cost,e.revision
      FROM equipment e WHERE e.laboratory_id=$1),
     calc AS (SELECT b.*,CASE WHEN b.acquired_on IS NULL THEN NULL ELSE round(greatest(0,($2::date-b.acquired_on))::numeric/365.25,1) END AS years_used FROM base b)
     SELECT x.id,x.code,x.name,x.type_code,x.brand,x.model,x.status,x.acquired_on::text AS acquired_on,extract(year FROM x.acquired_on)::int AS acquired_year,
      x.life_years,x.life_source,x.years_used::text AS years_used,
      CASE WHEN x.years_used IS NULL OR x.life_years IS NULL THEN NULL ELSE greatest(0,x.life_years-x.years_used)::text END AS years_remaining,
      CASE WHEN x.years_used IS NULL OR x.life_years IS NULL THEN NULL ELSE least(100,round(x.years_used*100/x.life_years))::int END AS life_pct,
      x.wear_level,${isoText('x.wear_assessed_at')} AS wear_assessed_at,x.wear_note,x.replacement_target_date::text AS replacement_target_date,x.replacement_note,
      x.revision::text AS revision,x.retired_at IS NOT NULL AS retired,
      (x.years_used IS NOT NULL AND x.life_years IS NOT NULL AND x.years_used>=x.life_years) AS vida_superada,
      (x.years_used IS NOT NULL AND x.life_years IS NOT NULL AND $4::numeric IS NOT NULL AND x.years_used*100/x.life_years>=$4::numeric) AS sobre_umbral,
      (coalesce($5::boolean,false) AND x.wear_level='alto') AS desgaste_alto,
      x.acquisition_cost::text AS acquisition_cost,
      CASE WHEN coalesce($6::boolean,false) AND x.acquisition_cost IS NOT NULL AND x.years_used IS NOT NULL AND x.life_years IS NOT NULL
        THEN round(x.acquisition_cost*least(1,x.years_used/x.life_years),2)::text END AS consumo_estimado,
      CASE WHEN coalesce($6::boolean,false) AND x.acquisition_cost IS NOT NULL AND x.years_used IS NOT NULL AND x.life_years IS NOT NULL
        THEN (x.acquisition_cost-round(x.acquisition_cost*least(1,x.years_used/x.life_years),2))::text END AS remanente_estimado,
      CASE WHEN coalesce($6::boolean,false) AND x.acquisition_cost IS NOT NULL AND x.life_years IS NOT NULL AND x.retired_at IS NULL
        THEN round(x.acquisition_cost/(x.life_years*12),2)::text END AS reserva_mensual_estimada
     FROM calc x ORDER BY x.code`, [lab, today, cfg?.vida_util_default_anios ?? null, cfg?.umbral_evaluar_pct ?? null,
      cfg?.evaluar_con_desgaste_alto ?? null, cfg?.estimacion_reposicion ?? null])).rows.map(r => {
      const motivos = [];
      let recommendation = null;
      if (cfg) {
        if (r.retired) {recommendation = 'reponer'; motivos.push('Equipo dado de baja.');}
        else if (r.life_years === null || r.years_used === null) motivos.push('Faltan la fecha de compra/instalación o la vida útil para estimar.');
        else if (r.vida_superada) {recommendation = 'reponer'; motivos.push(`Vida útil estimada superada (${r.years_used} de ${r.life_years} años).`);}
        else {
          if (r.sobre_umbral) motivos.push(`Vida útil consumida ${r.life_pct} % (umbral de evaluación ${cfg.umbral_evaluar_pct} %).`);
          if (r.desgaste_alto) motivos.push('Desgaste evaluado como alto.');
          recommendation = motivos.length ? 'evaluar' : 'continuar';
          if (!motivos.length) motivos.push(`Dentro de la vida útil estimada (${r.life_pct} % consumida).`);
        }
      } else motivos.push('Configuración de vida útil pendiente (Configuración → Equipos y activos).');
      const {vida_superada, sobre_umbral, desgaste_alto, ...rest} = r;
      return {...rest, recommendation, motivos};
    });
  }

  read('/api/v1/equipos/vida-util', LEER, async (c, req, auth) => {
    const today = await labToday(c, config);
    const cfg = (await currentSettings(c, config, 'equipos.vida_util'))?.payload ?? null;
    const items = sinEconomia(await vidaUtil(c, today, cfg), auth, ['acquisition_cost', 'consumo_estimado', 'remanente_estimado', 'reserva_mensual_estimada']);
    return {today, configuracion_pendiente: !cfg, config: cfg, economy_visible: verEconomia(auth), items};
  });

  // Financiero: costos REALES registrados en órdenes de mantenimiento + estimación operativa (no contable). Solo con permiso económico.
  read('/api/v1/equipos/financiero', [...ECONOMIA], async (c, req, auth) => {
    if (!labScope(auth, 'equipos.leer')) throw new ApiError(403, 'NO_AUTORIZADO');
    const q = parse(z.strictObject({meses: z.coerce.number().int().min(1).max(60).optional().default(12)}), req.query ?? {});
    const today = await labToday(c, config);
    const cfg = (await currentSettings(c, config, 'equipos.vida_util'))?.payload ?? null;
    const vida = new Map((await vidaUtil(c, today, cfg)).map(v => [v.id, v]));
    const costos = (await c.query(`SELECT e.id,
      coalesce(sum(l.amount) FILTER (WHERE (l.created_at AT TIME ZONE $3)::date>($2::date-make_interval(months=>$4))::date),0)::text AS periodo,
      coalesce(sum(l.amount) FILTER (WHERE w.kind='preventivo' AND (l.created_at AT TIME ZONE $3)::date>($2::date-make_interval(months=>$4))::date),0)::text AS preventivo,
      coalesce(sum(l.amount) FILTER (WHERE w.kind='correctivo' AND (l.created_at AT TIME ZONE $3)::date>($2::date-make_interval(months=>$4))::date),0)::text AS correctivo,
      coalesce(sum(l.amount),0)::text AS historico,
      count(DISTINCT w.id) FILTER (WHERE w.status='cerrada' AND w.closed_on>($2::date-make_interval(months=>$4))::date)::int AS ordenes_cerradas,
      count(l.id) FILTER (WHERE l.amount IS NULL AND l.reverses_line_id IS NULL AND NOT EXISTS(SELECT 1 FROM equipment_work_order_lines r
        WHERE r.laboratory_id=l.laboratory_id AND r.reverses_line_id=l.id))::int AS lineas_sin_costo
      FROM equipment e LEFT JOIN equipment_work_orders w ON (w.laboratory_id,w.equipment_id)=(e.laboratory_id,e.id)
      LEFT JOIN equipment_work_order_lines l ON (l.laboratory_id,l.work_order_id)=(w.laboratory_id,w.id)
      WHERE e.laboratory_id=$1 GROUP BY e.id`, [lab, today, config.laboratoryTimezone, q.meses])).rows;
    const items = costos.map(r => {
      const v = vida.get(r.id);
      return {id: r.id, code: v.code, name: v.name, type_code: v.type_code, status: v.status, retired: v.retired, acquisition_cost: v.acquisition_cost,
        costo_periodo: r.periodo, preventivo_periodo: r.preventivo, correctivo_periodo: r.correctivo, costo_historico: r.historico,
        ordenes_cerradas_periodo: r.ordenes_cerradas, lineas_sin_costo: r.lineas_sin_costo, recommendation: v.recommendation,
        consumo_estimado: v.consumo_estimado, remanente_estimado: v.remanente_estimado, reserva_mensual_estimada: v.reserva_mensual_estimada};
    }).sort((a, b) => a.code.localeCompare(b.code));
    // Totales en numeric de PostgreSQL (parque activo: sin equipos retirados, salvo el costo histórico).
    const activos = items.filter(i => !i.retired);
    const totales = (await c.query(`SELECT coalesce(sum(x.adq),0)::text AS adquisicion,coalesce(sum(x.per),0)::text AS costo_periodo,
      coalesce(sum(x.prev),0)::text AS preventivo_periodo,coalesce(sum(x.corr),0)::text AS correctivo_periodo,coalesce(sum(x.rem),0)::text AS remanente_estimado,
      coalesce(sum(x.res),0)::text AS reserva_mensual_estimada,count(x.adq)::int AS con_costo_adquisicion
      FROM unnest($1::numeric[],$2::numeric[],$3::numeric[],$4::numeric[],$5::numeric[],$6::numeric[]) AS x(adq,per,prev,corr,rem,res)`,
      [activos.map(i => i.acquisition_cost), activos.map(i => i.costo_periodo), activos.map(i => i.preventivo_periodo), activos.map(i => i.correctivo_periodo),
        activos.map(i => i.remanente_estimado), activos.map(i => i.reserva_mensual_estimada)])).rows[0];
    return {today, meses: q.meses, configuracion_pendiente: !cfg, estimacion_activa: Boolean(cfg?.estimacion_reposicion), totales: {...totales, equipos: activos.length}, items};
  });

  read('/api/v1/equipos/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const today = await labToday(c, config);
    const item = sinEconomia((await c.query(`${EQUIPO_SQL} WHERE e.laboratory_id=$1 AND e.id=$3`, [lab, today, id])).rows, auth, ['acquisition_cost'])[0];
    if (!item) throw new ApiError(404, 'NO_ENCONTRADO');
    return {today, economy_visible: verEconomia(auth), item};
  });

  // ── Comandos: catálogo ─────────────────────────────────────────────────────────────────────────
  const equipoReceipt = receiptFrom({operation_id: z.string(), equipment_id: z.string(), equipment_code: z.string(), revision: z.string(), changed: z.array(z.string())});

  command('/api/v1/equipos', {
    name: 'crearEquipo', permissions: GESTIONAR, schema: equipoAlta, receipt: equipoReceipt,
    authorize: async ({auth, body}) => economiaEnCuerpo(auth, body.acquisition_cost !== undefined && body.acquisition_cost !== null),
    execute: async ({client: c, auth, key, body}) => {
      await referenciasEquipo(c, body, {});
      const id = randomUUID();
      await guarded({equipment_code_unique: [409, 'CODIGO_DUPLICADO', 'ya existe un equipo con ese código']}, () => c.query(`INSERT INTO equipment(laboratory_id,id,code,name,
        type_code,site_id,station_id,responsible_staff_id,location,brand,model,serial_number,supplier,purchase_date,installation_date,warranty_end,acquisition_cost,
        useful_life_years,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [lab, id, body.code, body.name, body.type_code, body.site_id, body.station_id, body.responsible_staff_id, body.location, body.brand, body.model,
          body.serial_number, body.supplier, body.purchase_date, body.installation_date, body.warranty_end, body.acquisition_cost ?? null, body.useful_life_years,
          body.notes, auth.user_id]));
      await evento(c, {equipmentId: id, type: 'alta', title: `Alta de equipo ${body.code}`, description: body.name, actor: auth.user_id, operation: key,
        data: {code: body.code, type_code: body.type_code}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'equipo', entityId: id, action: 'equipo_creado', data: {code: body.code}});
      return {status: 201, result: {operation_id: key, equipment_id: id, equipment_code: body.code, revision: '1', changed: []}};
    },
  });

  const CAMPOS_EDITABLES = ['code', 'name', 'type_code', 'site_id', 'station_id', 'responsible_staff_id', 'location', 'brand', 'model', 'serial_number', 'supplier',
    'purchase_date', 'installation_date', 'warranty_end', 'useful_life_years', 'notes'];
  command('/api/v1/equipos/:id', {
    name: 'actualizarEquipo', params: idParam, permissions: GESTIONAR, schema: equipoEdicion, receipt: equipoReceipt,
    authorize: async ({auth, body}) => economiaEnCuerpo(auth, body.acquisition_cost !== undefined),
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id, body.expected_revision);
      const actual = (await c.query(`SELECT code,name,type_code,site_id,station_id,responsible_staff_id,location,brand,model,serial_number,supplier,
        purchase_date::text AS purchase_date,installation_date::text AS installation_date,warranty_end::text AS warranty_end,useful_life_years,notes,
        acquisition_cost::text AS acquisition_cost FROM equipment WHERE laboratory_id=$1 AND id=$2`, [lab, e.id])).rows[0];
      const changed = CAMPOS_EDITABLES.filter(k => (actual[k] ?? null) !== (body[k] ?? null));
      const costoCambia = body.acquisition_cost !== undefined
        && !(await c.query('SELECT $1::numeric IS NOT DISTINCT FROM $2::numeric AS igual', [actual.acquisition_cost, body.acquisition_cost])).rows[0].igual;
      if (!changed.length && !costoCambia) return {status: 200, result: {operation_id: key, equipment_id: e.id, equipment_code: e.code, revision: e.revision_text, changed: []}};
      await referenciasEquipo(c, body, actual);
      const r = (await guarded({equipment_code_unique: [409, 'CODIGO_DUPLICADO', 'ya existe un equipo con ese código']}, () => c.query(`UPDATE equipment SET
        code=$3,name=$4,type_code=$5,site_id=$6,station_id=$7,responsible_staff_id=$8,location=$9,brand=$10,model=$11,serial_number=$12,supplier=$13,
        purchase_date=$14,installation_date=$15,warranty_end=$16,useful_life_years=$17,notes=$18,
        acquisition_cost=CASE WHEN $19::boolean THEN $20::numeric ELSE acquisition_cost END,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [lab, e.id, body.code, body.name, body.type_code, body.site_id, body.station_id,
        body.responsible_staff_id, body.location, body.brand, body.model, body.serial_number, body.supplier, body.purchase_date, body.installation_date,
        body.warranty_end, body.useful_life_years, body.notes, costoCambia, body.acquisition_cost ?? null]))).rows[0];
      const campos = [...changed, ...(costoCambia ? ['acquisition_cost'] : [])];
      // El historial no guarda importes: solo los nombres de los campos cambiados.
      await evento(c, {equipmentId: e.id, type: 'edicion', title: `Ficha técnica actualizada (${campos.length} campo(s))`, actor: auth.user_id, operation: key,
        data: {campos}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'equipo', entityId: e.id, action: 'equipo_actualizado', data: {campos}});
      return {status: 200, result: {operation_id: key, equipment_id: e.id, equipment_code: body.code, revision: r.revision, changed: campos}};
    },
  });

  const motivoSchema = z.strictObject({expected_revision: revision, reason: shortText(500)});
  command('/api/v1/equipos/:id/baja', {
    name: 'retirarEquipo', params: idParam, permissions: GESTIONAR, schema: motivoSchema, receipt: equipoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id, body.expected_revision);
      enServicio(e);
      const pend = (await c.query(`SELECT (SELECT count(*) FROM equipment_work_orders WHERE laboratory_id=$1 AND equipment_id=$2 AND status IN ('abierta','en_proceso'))::int AS ordenes,
        (SELECT count(*) FROM equipment_blocks WHERE laboratory_id=$1 AND equipment_id=$2 AND released_at IS NULL AND (ends_at IS NULL OR ends_at>clock_timestamp()))::int AS bloqueos`,
        [lab, e.id])).rows[0];
      if (pend.ordenes || pend.bloqueos) fail(409, 'EQUIPO_CON_PENDIENTES', `cierre o cancela ${pend.ordenes} orden(es) y libera ${pend.bloqueos} bloqueo(s) antes de la baja`);
      const r = (await c.query(`UPDATE equipment SET retired_at=clock_timestamp(),retired_by=$3,retirement_reason=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [lab, e.id, auth.user_id, body.reason])).rows[0];
      await evento(c, {equipmentId: e.id, type: 'baja', title: `Baja de equipo ${e.code}`, description: body.reason, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'equipo', entityId: e.id, action: 'equipo_retirado', data: {reason: body.reason}});
      return {status: 200, result: {operation_id: key, equipment_id: e.id, equipment_code: e.code, revision: r.revision, changed: ['retired_at']}};
    },
  });

  command('/api/v1/equipos/:id/reactivacion', {
    name: 'reactivarEquipo', params: idParam, permissions: GESTIONAR, schema: motivoSchema, receipt: equipoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id, body.expected_revision);
      if (!e.retired_at) fail(409, 'EQUIPO_EN_SERVICIO', 'el equipo no está dado de baja');
      const r = (await c.query(`UPDATE equipment SET retired_at=NULL,retired_by=NULL,retirement_reason=NULL,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [lab, e.id])).rows[0];
      await evento(c, {equipmentId: e.id, type: 'reactivacion', title: `Reactivación de equipo ${e.code}`, description: body.reason, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'equipo', entityId: e.id, action: 'equipo_reactivado', data: {reason: body.reason}});
      return {status: 200, result: {operation_id: key, equipment_id: e.id, equipment_code: e.code, revision: r.revision, changed: ['retired_at']}};
    },
  });

  command('/api/v1/equipos/:id/vida-util', {
    name: 'evaluarVidaUtilEquipo', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, wear_level: z.enum(['bajo', 'moderado', 'alto']), wear_note: textoOpc(1000),
      replacement_target_date: fecha, replacement_note: textoOpc(1000)}),
    receipt: equipoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id, body.expected_revision);
      const r = (await c.query(`UPDATE equipment SET wear_level=$3,wear_assessed_at=clock_timestamp(),wear_note=$4,replacement_target_date=$5,replacement_note=$6,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [lab, e.id, body.wear_level, body.wear_note, body.replacement_target_date, body.replacement_note])).rows[0];
      await evento(c, {equipmentId: e.id, type: 'vida_util', title: `Evaluación de vida útil: desgaste ${body.wear_level}`,
        description: [body.wear_note, body.replacement_target_date ? `Reposición planificada para ${fechaDiaTexto(body.replacement_target_date)}` : null, body.replacement_note].filter(Boolean).join(' · ') || null,
        actor: auth.user_id, operation: key, data: {wear_level: body.wear_level, replacement_target_date: body.replacement_target_date}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'equipo', entityId: e.id, action: 'vida_util_evaluada',
        data: {wear_level: body.wear_level, replacement_target_date: body.replacement_target_date}});
      return {status: 200, result: {operation_id: key, equipment_id: e.id, equipment_code: e.code, revision: r.revision, changed: ['wear_level']}};
    },
  });

  // ── Comandos: planes preventivos ─────────────────────────────────────────────────────────────
  const planReceipt = receiptFrom({operation_id: z.string(), plan_id: z.string(), revision: z.string(), next_due_on: z.string()});
  const planDuplicado = {equipment_plans_name_unique: [409, 'PLAN_DUPLICADO', 'el equipo ya tiene un plan con ese nombre']};

  command('/api/v1/equipos/:id/planes', {
    name: 'crearPlanMantenimiento', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({...planCampos, next_due_on: isoDate, last_done_on: fecha}).refine(v => !v.last_done_on || v.last_done_on <= v.next_due_on, 'el último servicio no puede ser posterior al próximo'),
    receipt: planReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id);
      enServicio(e);
      const today = await labToday(c, config);
      if (body.last_done_on && body.last_done_on > today) fail(422, 'DATOS_INVALIDOS', 'el último servicio no puede estar en el futuro');
      const id = randomUUID();
      await guarded(planDuplicado, () => c.query(`INSERT INTO equipment_maintenance_plans(laboratory_id,id,equipment_id,name,frequency_unit,frequency_value,cycles_threshold,
        hours_threshold,checklist,last_done_on,next_due_on,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [lab, id, e.id, body.name, body.frequency_unit,
        body.frequency_value, body.cycles_threshold, body.hours_threshold, JSON.stringify(body.checklist), body.last_done_on, body.next_due_on, auth.user_id]));
      await evento(c, {equipmentId: e.id, type: 'plan', title: `Plan preventivo «${body.name}» creado`, description: `Cada ${body.frequency_value} ${body.frequency_unit}; próximo ${fechaDiaTexto(body.next_due_on)}`,
        actor: auth.user_id, operation: key, data: {plan_id: id, frequency: `${body.frequency_value} ${body.frequency_unit}`, next_due_on: body.next_due_on}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'plan_mantenimiento', entityId: id, action: 'plan_creado', data: {equipment: e.code}});
      return {status: 201, result: {operation_id: key, plan_id: id, revision: '1', next_due_on: body.next_due_on}};
    },
  });

  async function planBloqueado(c, id, expected) {
    const p = (await c.query(`SELECT p.*,p.revision::text AS revision_text,p.next_due_on::text AS next_due_text,e.code AS equipment_code,e.retired_at
      FROM equipment_maintenance_plans p JOIN equipment e ON (e.laboratory_id,e.id)=(p.laboratory_id,p.equipment_id)
      WHERE p.laboratory_id=$1 AND p.id=$2 FOR UPDATE OF p`, [lab, id])).rows[0];
    if (!p) fail(404, 'NO_ENCONTRADO');
    if (p.revision_text !== expected) fail(409, 'REVISION_CAMBIO', `el plan cambió (revisión vigente ${p.revision_text})`);
    if (p.retired_at) fail(409, 'EQUIPO_RETIRADO', 'el equipo está dado de baja');
    return p;
  }

  command('/api/v1/equipos/planes/:id', {
    name: 'actualizarPlanMantenimiento', params: idParam, permissions: GESTIONAR,
    schema: completo(z.strictObject({...planCampos, expected_revision: revision, active: z.boolean()})), receipt: planReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await planBloqueado(c, params.id, body.expected_revision);
      const r = (await guarded(planDuplicado, () => c.query(`UPDATE equipment_maintenance_plans SET name=$3,frequency_unit=$4,frequency_value=$5,cycles_threshold=$6,
        hours_threshold=$7,checklist=$8,active=$9,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text,next_due_on::text`,
        [lab, p.id, body.name, body.frequency_unit, body.frequency_value, body.cycles_threshold, body.hours_threshold, JSON.stringify(body.checklist), body.active]))).rows[0];
      await evento(c, {equipmentId: p.equipment_id, type: 'plan', title: `Plan preventivo «${body.name}» actualizado${body.active ? '' : ' (inactivo)'}`,
        description: `Cada ${body.frequency_value} ${body.frequency_unit}`, actor: auth.user_id, operation: key, data: {plan_id: p.id, active: body.active}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'plan_mantenimiento', entityId: p.id, action: 'plan_actualizado', data: {active: body.active}});
      return {status: 200, result: {operation_id: key, plan_id: p.id, revision: r.revision, next_due_on: r.next_due_on}};
    },
  });

  command('/api/v1/equipos/planes/:id/reprogramacion', {
    name: 'reprogramarMantenimiento', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, next_due_on: isoDate, reason: shortText(500)}), receipt: planReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await planBloqueado(c, params.id, body.expected_revision);
      if (!p.active) fail(409, 'PLAN_INACTIVO', 'el plan está inactivo');
      if (body.next_due_on < await labToday(c, config)) fail(422, 'DATOS_INVALIDOS', 'la nueva fecha no puede ser anterior a hoy');
      if (body.next_due_on === p.next_due_text) fail(422, 'SIN_CAMBIOS', 'la fecha es la misma');
      const r = (await c.query(`UPDATE equipment_maintenance_plans SET next_due_on=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
        [lab, p.id, body.next_due_on])).rows[0];
      await evento(c, {equipmentId: p.equipment_id, type: 'reprogramacion', title: `Mantenimiento «${p.name}» reprogramado: ${fechaDiaTexto(p.next_due_text)} → ${fechaDiaTexto(body.next_due_on)}`,
        description: body.reason, actor: auth.user_id, operation: key, data: {plan_id: p.id, from: p.next_due_text, to: body.next_due_on}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'plan_mantenimiento', entityId: p.id, action: 'mantenimiento_reprogramado',
        data: {from: p.next_due_text, to: body.next_due_on}});
      return {status: 200, result: {operation_id: key, plan_id: p.id, revision: r.revision, next_due_on: body.next_due_on}};
    },
  });

  // ── Comandos: órdenes de trabajo ─────────────────────────────────────────────────────────────
  const ordenReceipt = receiptFrom({operation_id: z.string(), work_order_id: z.string(), work_order_code: z.string(), status: z.string(), revision: z.string(),
    block_id: z.string().nullable(), block_code: z.string().nullable(), next_due_on: z.string().nullable(), blocks_released: z.string()});
  const unaAbierta = {equipment_work_orders_one_open_per_plan: [409, 'ORDEN_ABIERTA_EXISTE', 'el plan ya tiene una orden abierta o en proceso']};

  command('/api/v1/equipos/:id/ordenes', {
    name: 'abrirOrdenMantenimiento', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({kind: z.enum(['preventivo', 'correctivo']), plan_id: ref, title: shortText(200), description: textoOpc(4000), scheduled_for: fecha,
      assigned_staff_id: ref}).refine(v => v.kind === 'preventivo' || !v.plan_id, 'el plan solo aplica a órdenes preventivas'),
    receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id);
      enServicio(e);
      await personalActivo(c, body.assigned_staff_id);
      let plan = null;
      if (body.plan_id) {
        plan = (await c.query('SELECT id,name,checklist,active FROM equipment_maintenance_plans WHERE laboratory_id=$1 AND id=$2 AND equipment_id=$3', [lab, body.plan_id, e.id])).rows[0];
        if (!plan || !plan.active) fail(422, 'DATOS_INVALIDOS', 'plan inexistente, inactivo o de otro equipo');
      }
      const id = randomUUID();
      const w = (await guarded(unaAbierta, () => c.query(`INSERT INTO equipment_work_orders(laboratory_id,id,equipment_id,plan_id,kind,origin,title,description,scheduled_for,
        assigned_staff_id,checklist,opened_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING code`, [lab, id, e.id, plan?.id ?? null, body.kind,
        plan ? 'plan' : 'manual', body.title, body.description, body.scheduled_for, body.assigned_staff_id, JSON.stringify(plan?.checklist ?? []), auth.user_id, key]))).rows[0];
      await evento(c, {equipmentId: e.id, type: 'orden_abierta', title: `Orden ${w.code} abierta: ${body.title}`, description: body.description, workOrderId: id,
        actor: auth.user_id, operation: key, data: {kind: body.kind, scheduled_for: body.scheduled_for, plan_id: plan?.id ?? null}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'orden_mantenimiento', entityId: id, action: 'orden_abierta', data: {code: w.code, kind: body.kind}});
      return {status: 201, result: {operation_id: key, work_order_id: id, work_order_code: w.code, status: 'abierta', revision: '1', block_id: null, block_code: null,
        next_due_on: null, blocks_released: '0'}};
    },
  });

  command('/api/v1/equipos/:id/fallas', {
    name: 'registrarFallaEquipo', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({origin: z.enum(['falla', 'incidencia']), severity: severidad, title: shortText(200), description: textoOpc(4000),
      reported_by_staff_id: ref, assigned_staff_id: ref, bloquear: z.boolean().optional().default(false), motivo_bloqueo: textoOpc(1000), fin_bloqueo: instante}),
    receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id);
      enServicio(e);
      const cfg = (await requireSettings(c, config, 'equipos.mantenimiento')).payload;
      await personalActivo(c, body.reported_by_staff_id);
      await personalActivo(c, body.assigned_staff_id);
      const id = randomUUID();
      const w = (await c.query(`INSERT INTO equipment_work_orders(laboratory_id,id,equipment_id,kind,origin,severity,title,description,assigned_staff_id,reported_by_staff_id,
        opened_by,operation_id) VALUES($1,$2,$3,'correctivo',$4,$5,$6,$7,$8,$9,$10,$11) RETURNING code`, [lab, id, e.id, body.origin, body.severity, body.title,
        body.description, body.assigned_staff_id, body.reported_by_staff_id, auth.user_id, key])).rows[0];
      await evento(c, {equipmentId: e.id, type: body.origin, title: body.title, description: body.description, workOrderId: id, reportedBy: body.reported_by_staff_id,
        actor: auth.user_id, operation: key, data: {severity: body.severity, work_order_code: w.code}});
      await notify(c, config, {kind: 'equipos.falla', severity: SEVERIDAD_AVISO[body.severity], module: 'equipos',
        title: `${e.code} · ${body.origin === 'falla' ? 'falla' : 'incidencia'} reportada (${w.code})`, body: body.title, entity: 'equipo', entityId: e.id, audience: 'equipos.leer'});
      let bloqueo = null;
      const automatico = cfg.bloquear_en_falla_critica && body.origin === 'falla' && body.severity === 'alta';
      if (body.bloquear || automatico) {
        // Si otro bloqueo sin liberar ya cubre el periodo, no se duplica (ni se rechaza la falla): la falla queda ligada a su orden.
        bloqueo = await crearBloqueo(c, {e, reason: body.motivo_bloqueo ?? `${body.origin === 'falla' ? 'Falla' : 'Incidencia'}: ${body.title}`,
          startsAt: null, endsAt: body.fin_bloqueo, reportedBy: body.reported_by_staff_id, workOrderId: id, actor: auth.user_id, operation: key, omitirSiSolapa: true});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'orden_mantenimiento', entityId: id, action: `${body.origin}_registrada`,
        data: {code: w.code, severity: body.severity, block: bloqueo?.code ?? null, automatico: Boolean(automatico && bloqueo)}});
      return {status: 201, result: {operation_id: key, work_order_id: id, work_order_code: w.code, status: 'abierta', revision: '1', block_id: bloqueo?.id ?? null,
        block_code: bloqueo?.code ?? null, next_due_on: null, blocks_released: '0'}};
    },
  });

  command('/api/v1/equipos/ordenes/:id/inicio', {
    name: 'iniciarOrdenMantenimiento', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, assigned_staff_id: uuid.nullable().optional()}), receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const w = await ordenBloqueada(c, params.id, body.expected_revision);
      if (w.status !== 'abierta') fail(409, 'TRANSICION_INVALIDA', `${w.status} → en_proceso no permitido`);
      if (w.retired_at) fail(409, 'EQUIPO_RETIRADO', 'el equipo está dado de baja');
      if (body.assigned_staff_id) await personalActivo(c, body.assigned_staff_id);
      const r = (await c.query(`UPDATE equipment_work_orders SET status='en_proceso',started_at=clock_timestamp(),started_by=$3,
        assigned_staff_id=CASE WHEN $4::boolean THEN $5::uuid ELSE assigned_staff_id END,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
        [lab, w.id, auth.user_id, body.assigned_staff_id !== undefined, body.assigned_staff_id ?? null])).rows[0];
      await evento(c, {equipmentId: w.equipment_id, type: 'orden_iniciada', title: `Orden ${w.code} en proceso`, workOrderId: w.id, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'orden_mantenimiento', entityId: w.id, action: 'orden_iniciada', data: {code: w.code}});
      return {status: 200, result: {operation_id: key, work_order_id: w.id, work_order_code: w.code, status: 'en_proceso', revision: r.revision, block_id: null,
        block_code: null, next_due_on: null, blocks_released: '0'}};
    },
  });

  command('/api/v1/equipos/ordenes/:id/cancelacion', {
    name: 'cancelarOrdenMantenimiento', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, reason: shortText(500)}), receipt: ordenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const w = await ordenBloqueada(c, params.id, body.expected_revision);
      if (!['abierta', 'en_proceso'].includes(w.status)) fail(409, 'TRANSICION_INVALIDA', `${w.status} → cancelada no permitido`);
      const r = (await c.query(`UPDATE equipment_work_orders SET status='cancelada',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [lab, w.id, auth.user_id, body.reason])).rows[0];
      await evento(c, {equipmentId: w.equipment_id, type: 'orden_cancelada', title: `Orden ${w.code} cancelada`, description: body.reason, workOrderId: w.id,
        actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'orden_mantenimiento', entityId: w.id, action: 'orden_cancelada', data: {code: w.code}});
      return {status: 200, result: {operation_id: key, work_order_id: w.id, work_order_code: w.code, status: 'cancelada', revision: r.revision, block_id: null,
        block_code: null, next_due_on: null, blocks_released: '0'}};
    },
  });

  command('/api/v1/equipos/ordenes/:id/cierre', {
    name: 'cerrarOrdenMantenimiento', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, resolution: shortText(4000),
      checklist_results: z.array(z.strictObject({id: z.string().max(40), checked: z.boolean()})).max(40).optional().default([]),
      lineas: z.array(lineaSchema).max(30).optional().default([]), liberar_bloqueos: z.boolean().optional().default(false)}),
    receipt: ordenReceipt,
    authorize: async ({auth, body}) => economiaEnCuerpo(auth, body.lineas.some(l => l.amount !== null)),
    execute: async ({client: c, auth, key, params, body}) => {
      const w = await ordenBloqueada(c, params.id, body.expected_revision);
      if (!['abierta', 'en_proceso'].includes(w.status)) fail(409, 'TRANSICION_INVALIDA', `${w.status} → cerrada no permitido`);
      const cfg = (await requireSettings(c, config, 'equipos.mantenimiento')).payload;
      if (cfg.exigir_evidencia_cierre && !(await c.query(`SELECT 1 FROM attachments WHERE laboratory_id=$1 AND entity='equipo_ot' AND entity_id=$2 AND withdrawn_at IS NULL`,
        [lab, w.id])).rowCount) fail(422, 'EVIDENCIA_REQUERIDA', 'adjunta al menos un archivo de evidencia antes de cerrar la orden');
      const ids = new Set((w.checklist ?? []).map(i => i.id));
      if (body.checklist_results.some(r => !ids.has(r.id)) || new Set(body.checklist_results.map(r => r.id)).size !== body.checklist_results.length) {
        fail(422, 'DATOS_INVALIDOS', 'resultado de checklist ajeno a la orden o repetido');
      }
      for (const linea of body.lineas) await insertarLinea(c, {workOrderId: w.id, linea, actor: auth.user_id, operation: key});
      const today = await labToday(c, config);
      const r = (await c.query(`UPDATE equipment_work_orders SET status='cerrada',started_at=coalesce(started_at,clock_timestamp()),started_by=coalesce(started_by,$3),
        closed_at=clock_timestamp(),closed_by=$3,closed_on=$4,resolution=$5,checklist_results=$6,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
        [lab, w.id, auth.user_id, today, body.resolution, JSON.stringify(body.checklist_results)])).rows[0];
      let nextDue = null;
      if (w.plan_id) {
        // Cerrar una orden preventiva del plan registra el servicio y recalcula el próximo con la periodicidad del plan.
        nextDue = (await c.query(`UPDATE equipment_maintenance_plans p SET last_done_on=$3::date,last_service_at=clock_timestamp(),next_due_on=${SIGUIENTE('$3::date', 'p')},revision=p.revision+1
          WHERE p.laboratory_id=$1 AND p.id=$2 RETURNING p.next_due_on::text AS d`, [lab, w.plan_id, today])).rows[0].d;
      }
      const tipo = w.kind === 'preventivo' ? 'mantenimiento' : w.origin === 'manual' ? 'orden_cerrada' : 'reparacion';
      await evento(c, {equipmentId: w.equipment_id, type: tipo, title: `${tipo === 'mantenimiento' ? 'Mantenimiento' : tipo === 'reparacion' ? 'Reparación' : 'Orden'} ${w.code}: ${w.plan_name ?? w.title}`,
        description: body.resolution, workOrderId: w.id, actor: auth.user_id, operation: key,
        data: {checklist: `${body.checklist_results.filter(x => x.checked).length}/${(w.checklist ?? []).length}`, lineas: String(body.lineas.length), next_due_on: nextDue}});
      let liberados = 0;
      if (body.liberar_bloqueos) {
        const abiertos = (await c.query('SELECT id,code FROM equipment_blocks WHERE laboratory_id=$1 AND work_order_id=$2 AND released_at IS NULL FOR UPDATE', [lab, w.id])).rows;
        for (const b of abiertos) {
          await c.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=$3,release_note=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
            [lab, b.id, auth.user_id, `Liberado al cerrar ${w.code}: ${body.resolution}`.slice(0, 1000)]);
          await evento(c, {equipmentId: w.equipment_id, type: 'liberacion', title: `Bloqueo ${b.code} liberado`, description: body.resolution, blockId: b.id, workOrderId: w.id,
            actor: auth.user_id, operation: key});
          liberados += 1;
        }
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'orden_mantenimiento', entityId: w.id, action: 'orden_cerrada',
        data: {code: w.code, lineas: String(body.lineas.length), bloqueos_liberados: String(liberados)}});
      return {status: 200, result: {operation_id: key, work_order_id: w.id, work_order_code: w.code, status: 'cerrada', revision: r.revision, block_id: null,
        block_code: null, next_due_on: nextDue, blocks_released: String(liberados)}};
    },
  });

  // Refacciones y costos: quien gestiona equipos registra piezas; los importes exigen permiso económico. Finanzas (finanzas.activos)
  // puede valorar órdenes sin gestionar equipos, siempre con importe.
  const costoReceipt = receiptFrom({operation_id: z.string(), line_id: z.string(), work_order_id: z.string()});
  command('/api/v1/equipos/ordenes/:id/costos', {
    name: 'registrarCostoMantenimiento', params: idParam, permissions: ['equipos.gestionar', 'finanzas.activos'], schema: lineaSchema, receipt: costoReceipt,
    authorize: async ({auth, body}) => {
      if (!labScope(auth, 'equipos.leer') && !labScope(auth, 'equipos.gestionar')) throw new ApiError(403, 'NO_AUTORIZADO');
      economiaEnCuerpo(auth, body.amount !== null);
      if (!labScope(auth, 'equipos.gestionar') && body.amount === null) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    execute: async ({client: c, auth, key, params, body}) => {
      const w = await ordenBloqueada(c, params.id);
      if (w.status === 'cancelada') fail(409, 'ORDEN_CANCELADA', 'la orden está cancelada');
      const id = await insertarLinea(c, {workOrderId: w.id, linea: body, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'costo_mantenimiento', entityId: id, action: 'costo_registrado',
        data: {work_order: w.code, concept: body.concept, con_importe: body.amount !== null}});
      return {status: 201, result: {operation_id: key, line_id: id, work_order_id: w.id}};
    },
  });

  command('/api/v1/equipos/ordenes/:id/costos/:lineId/anulacion', {
    name: 'anularCostoMantenimiento', params: z.strictObject({id: uuid, lineId: uuid}), permissions: ['equipos.gestionar', 'finanzas.activos'],
    schema: z.strictObject({reason: shortText(500)}), receipt: costoReceipt,
    authorize: async ({client: c, auth, params}) => {
      const l = (await c.query('SELECT amount IS NOT NULL AS con_importe FROM equipment_work_order_lines WHERE laboratory_id=$1 AND id=$2 AND work_order_id=$3', [lab, params.lineId, params.id])).rows[0];
      if (!labScope(auth, 'equipos.leer') && !labScope(auth, 'equipos.gestionar')) throw new ApiError(403, 'NO_AUTORIZADO');
      if (!l) throw new ApiError(404, 'NO_ENCONTRADO');
      economiaEnCuerpo(auth, l.con_importe);
      if (!labScope(auth, 'equipos.gestionar') && !l.con_importe) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    execute: async ({client: c, auth, key, params, body}) => {
      const w = await ordenBloqueada(c, params.id);
      const l = (await c.query(`SELECT l.id,l.reverses_line_id,EXISTS(SELECT 1 FROM equipment_work_order_lines r WHERE r.laboratory_id=l.laboratory_id AND r.reverses_line_id=l.id) AS anulada
        FROM equipment_work_order_lines l WHERE l.laboratory_id=$1 AND l.id=$2 AND l.work_order_id=$3`, [lab, params.lineId, w.id])).rows[0];
      if (l.reverses_line_id) fail(409, 'LINEA_DE_ANULACION', 'una anulación no se anula');
      if (l.anulada) fail(409, 'LINEA_ANULADA', 'la línea ya fue anulada');
      const id = randomUUID();
      // Contramovimiento: mismos concepto/cantidad e importe opuesto, calculado en PostgreSQL.
      await c.query(`INSERT INTO equipment_work_order_lines(laboratory_id,id,work_order_id,concept,description,quantity,amount,reverses_line_id,reason,recorded_by,operation_id)
        SELECT laboratory_id,$3,work_order_id,concept,description,quantity,-amount,id,$4,$5,$6 FROM equipment_work_order_lines WHERE laboratory_id=$1 AND id=$2`,
        [lab, l.id, id, body.reason, auth.user_id, key]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'costo_mantenimiento', entityId: l.id, action: 'costo_anulado',
        data: {work_order: w.code, reversal: id, reason: body.reason}});
      return {status: 201, result: {operation_id: key, line_id: id, work_order_id: w.id}};
    },
  });

  // ── Comandos: uso, bloqueos y alertas ────────────────────────────────────────────────────────
  command('/api/v1/equipos/:id/uso', {
    name: 'registrarUsoEquipo', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({kind: z.enum(['registro', 'ajuste']).optional().default('registro'), used_on: isoDate,
      hours: z.string().max(13).regex(HOURS).optional().default('0'), cycles: z.number().int().min(-10000000).max(10000000).optional().default(0),
      operator_staff_id: ref, note: textoOpc(1000)})
      .refine(v => /[1-9]/.test(v.hours) || v.cycles !== 0, 'registra horas o ciclos')
      .refine(v => v.kind === 'ajuste' || (!v.hours.startsWith('-') && v.cycles >= 0), 'un registro no admite valores negativos')
      .refine(v => v.kind === 'registro' || v.note, 'un ajuste exige motivo'),
    receipt: receiptFrom({operation_id: z.string(), usage_id: z.string(), avisos: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      // A1 (auditoría a6d120d): el equipo con bloqueo compartido; una baja simultánea espera o ya se ve aquí.
      const e = (await c.query('SELECT id,code,retired_at FROM equipment WHERE laboratory_id=$1 AND id=$2 FOR SHARE', [lab, params.id])).rows[0];
      if (!e) fail(404, 'NO_ENCONTRADO');
      enServicio(e);
      const today = await labToday(c, config);
      if (body.used_on > today) fail(422, 'DATOS_INVALIDOS', 'la fecha de uso no puede estar en el futuro');
      await personalActivo(c, body.operator_staff_id);
      const id = randomUUID();
      await c.query(`INSERT INTO equipment_usage_records(laboratory_id,id,equipment_id,kind,used_on,hours,cycles,operator_staff_id,note,recorded_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [lab, id, e.id, body.kind, body.used_on, body.hours, body.cycles, body.operator_staff_id, body.note, auth.user_id, key]);
      // Si el uso cruza un umbral del plan, avisa en la misma transacción (solo con la configuración vigente).
      const cfg = (await currentSettings(c, config, 'equipos.mantenimiento'))?.payload ?? null;
      const avisos = cfg ? await emitirAvisos(c, (await calcularAlertas(c, cfg, today, e.id)).filter(a => a.origin === 'uso'), auth.user_id, key) : 0;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'uso_equipo', entityId: id, action: `uso_${body.kind}`,
        data: {equipment: e.code, hours: body.hours, cycles: String(body.cycles), used_on: body.used_on}});
      return {status: 201, result: {operation_id: key, usage_id: id, avisos: String(avisos)}};
    },
  });

  const bloqueoReceipt = receiptFrom({operation_id: z.string(), block_id: z.string(), block_code: z.string(), revision: z.string(), unidades_afectadas: z.string()});
  command('/api/v1/equipos/:id/bloqueos', {
    name: 'registrarBloqueoEquipo', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({reason: shortText(1000), starts_at: instante, ends_at: instante, reported_by_staff_id: ref, work_order_id: ref}),
    receipt: bloqueoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const e = await equipoBloqueado(c, params.id);
      enServicio(e);
      await personalActivo(c, body.reported_by_staff_id);
      if (body.work_order_id && !(await c.query(`SELECT 1 FROM equipment_work_orders WHERE laboratory_id=$1 AND id=$2 AND equipment_id=$3 AND status IN ('abierta','en_proceso')`,
        [lab, body.work_order_id, e.id])).rowCount) fail(422, 'DATOS_INVALIDOS', 'la orden no existe, no es de este equipo o ya no está abierta');
      if (body.starts_at && (await c.query('SELECT $1::timestamptz<clock_timestamp()-interval \'1 day\' AS pasado', [body.starts_at])).rows[0].pasado) {
        fail(422, 'DATOS_INVALIDOS', 'el inicio del bloqueo no puede ser retroactivo más de un día');
      }
      const b = await crearBloqueo(c, {e, reason: body.reason, startsAt: body.starts_at, endsAt: body.ends_at, reportedBy: body.reported_by_staff_id,
        workOrderId: body.work_order_id, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'bloqueo_equipo', entityId: b.id, action: 'bloqueo_registrado',
        data: {code: b.code, equipment: e.code, unidades_afectadas: String(b.afectadas)}});
      return {status: 201, result: {operation_id: key, block_id: b.id, block_code: b.code, revision: '1', unidades_afectadas: String(b.afectadas)}};
    },
  });

  command('/api/v1/equipos/bloqueos/:id/liberacion', {
    name: 'liberarBloqueoEquipo', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, note: shortText(1000)}), receipt: bloqueoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const b = (await c.query(`SELECT b.id,b.code,b.equipment_id,b.work_order_id,b.released_at,b.revision::text AS revision FROM equipment_blocks b
        WHERE b.laboratory_id=$1 AND b.id=$2 FOR UPDATE`, [lab, params.id])).rows[0];
      if (!b) fail(404, 'NO_ENCONTRADO');
      if (b.released_at) fail(409, 'BLOQUEO_LIBERADO', 'el bloqueo ya fue liberado');
      if (b.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el bloqueo cambió (revisión vigente ${b.revision})`);
      const r = (await c.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=$3,release_note=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [lab, b.id, auth.user_id, body.note])).rows[0];
      await evento(c, {equipmentId: b.equipment_id, type: 'liberacion', title: `Bloqueo ${b.code} liberado`, description: body.note, blockId: b.id,
        workOrderId: b.work_order_id, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'equipos', entity: 'bloqueo_equipo', entityId: b.id, action: 'bloqueo_liberado', data: {code: b.code}});
      return {status: 200, result: {operation_id: key, block_id: b.id, block_code: b.code, revision: r.revision, unidades_afectadas: '0'}};
    },
  });

  // Evalúa las alertas de calendario y uso y emite los avisos pendientes (una vez por alerta). La interfaz lo invoca al abrir
  // Alertas (usuarios que gestionan) y el registro de uso evalúa su propio equipo. AUD-100: también lo corre el planificador
  // (planificador.js); AUD-121: a nombre de la cuenta del sistema, y su auditoría lleva además `bitacora` (origen planificador y
  // quién lo encendió).
  const notificarAlertasEquipos = async ({client: c, actor, key, bitacora = null}) => {
    const cfg = (await requireSettings(c, config, 'equipos.mantenimiento')).payload;
    const today = await labToday(c, config);
    const alertas = (await calcularAlertas(c, cfg, today)).filter(a => a.origin === 'calendario' || a.origin === 'uso');
    const nuevas = await emitirAvisos(c, alertas, actor, key);
    await audit(c, config, {actor, operation: key, module: 'equipos', entity: 'alertas_equipos', action: 'alertas_evaluadas',
      data: {evaluadas: String(alertas.length), nuevas: String(nuevas), ...(bitacora ?? {})}});
    return {evaluadas: String(alertas.length), nuevas: String(nuevas)};
  };
  registrarTareaPlanificador(app, {id: 'equipos.alertas', etiqueta: 'Alertas de Equipos', comando: 'notificarAlertasEquipos', ejecutar: notificarAlertasEquipos});
  command('/api/v1/equipos/alertas/avisos', {
    name: 'notificarAlertasEquipos', permissions: GESTIONAR, schema: z.strictObject({}),
    receipt: receiptFrom({operation_id: z.string(), evaluadas: z.string(), nuevas: z.string()}),
    execute: async ({client, auth, key}) => ({status: 200, result: {operation_id: key, ...(await notificarAlertasEquipos({client, actor: auth.user_id, key}))}}),
  });
}
