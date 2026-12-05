import {guardarConsulta, paginaConsulta} from '../consultas-lectura.js';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, optionalText, fail, audit, notify, currentSettings, isoText, cursorParam, limitParam} from '../comun.js';
import {unidadParaActualizar, eventoUnidad, avanzarUnidad, regresarUnidad, nodosRuta, bloquearEnviosDe} from '../dominio/flujo.js';
import {eventoOrden} from '../dominio/ordenes.js';
import {registrarEntidadArchivo} from '../dominio/archivos.js';
import {RESERVA_SATISFECHA_SQL} from '../dominio/inventarios.js';

// Calidad sobre la UP. Cada inspección es un intento inmutable; liberar exige los criterios obligatorios de la versión
// vigente del checklist (configuración del laboratorio). Rechazar registra una NC y deja la UP rechazada en Calidad;
// el retrabajo la regresa a una estación de su ruta y al volver a Calidad se inspecciona de nuevo.
const LEER = ['calidad.leer', 'produccion.leer'];
const idParam = z.strictObject({id: uuid});
const ncSchema = z.strictObject({severity: z.enum(['menor', 'mayor', 'critica']), category_code: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).optional(),
  description: shortText(4000)});
// AUD-15 (David, 2026-10-06; H-90, migración 074): el folio de una no conformidad (NC-AAAA-NNN) toma el año en la hora del
// laboratorio y reinicia cada año. La base lo calcula con la zona que le fija la API en la transacción (la de su configuración,
// nunca la del navegador). Los folios internos pueden tener huecos: no son fiscales.
const fijarZonaLaboratorio = (c, config) => c.query("SELECT set_config('innovatech.zona_laboratorio',$1,true)", [config.laboratoryTimezone]);
const itemSchema = z.strictObject({id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), label: z.string().trim().min(1).max(200),
  type: z.enum(['check', 'text']), required: z.boolean()});

// Materiales del trabajo de la UP: completos si no hay demanda, o si la demanda de cada artículo está satisfecha por consumo
// registrado (040: surtir solo entrega a la custodia de producción; consumir —directo o desde la custodia— es lo que la
// satisface, menos lo inutilizado por retrabajo). Una reserva atendida por una unidad abierta cuenta como satisfecha: el
// consumo por rendimiento nunca completa una unidad entera (DEF-INV-08; la demanda en fracción sigue pendiente de decisión,
// DEC-INV-4). Además, ningún material entregado al trabajo puede seguir pendiente de evaluación o de baja (041).
// H-13 (FUN-01, auditoría del 2026-10-06): una demanda que Inventarios aún no procesa (en curso, en reintento o en cuarentena;
// vista inventory_pending_demand, 055) no es «sin demanda»: los materiales están incompletos hasta que se procese.
async function materialesCompletos(c, config, unit) {
  const r = (await c.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE ${RESERVA_SATISFECHA_SQL})::int AS atendidas,
    (SELECT count(*) FROM inventory_delivery_custody k WHERE k.laboratory_id=$1 AND k.work_id=$2 AND (k.pending>0 OR k.rejected>0))::int AS por_evaluar,
    EXISTS(SELECT 1 FROM inventory_pending_demand pd WHERE pd.laboratory_id=$1 AND pd.work_id=$2) AS demanda_pendiente
    FROM stock_reservations sr WHERE sr.laboratory_id=$1 AND sr.work_id=$2 AND sr.status<>'cancelada'`, [config.labId, unit.work_id])).rows[0];
  return {completos: !r.demanda_pendiente && r.total === r.atendidas && r.por_evaluar === 0, demandaPendiente: r.demanda_pendiente};
}

// Los filtros y totales se aplican al conjunto completo del mismo corte autorizado.
function coincideCalidad(r, f) {
  if (f.unit_id && r.unit_id !== f.unit_id) return false;
  const pendiente = !['cerrada','completado'].includes(r.status);
  if ((f.solo_pendientes || ['pendientes','activos'].includes(f.estado)) && !pendiente) return false;
  if (!['all','pendientes','activos'].includes(f.estado) && r.status !== f.estado) return false;
  if (f.severidad && f.severidad !== 'all' && r.severity !== f.severidad) return false;
  if (f.origen && f.origen !== 'all' && r.origin !== f.origen) return false;
  const normal = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return !f.q || [r.code,r.folio,r.unit_code,r.description,r.reason].some(v => normal(v).includes(normal(f.q)));
}

export async function leerNoConformidades(c, config, req, auth, completa = false) {
    if (req.query?.consulta_id) {
      const q = parse(z.strictObject({consulta_id: uuid, cursor: cursorParam, limit: limitParam(50,50)}), req.query);
      return paginaConsulta(c, config, auth, 'no-conformidades', q);
    }
    const q = parse(z.strictObject({estado: z.enum(['abierta', 'en_revision', 'cerrada']).optional(), unit_id: uuid.optional()}), req.query ?? {});
    const items = (await c.query(`SELECT x.id,x.code,x.severity,x.category_code,x.description,x.status,x.resolution,${isoText('x.created_at')} AS created_at,
      ${isoText('x.closed_at')} AS closed_at,x.revision::text AS revision,pu.id AS unit_id,pu.work_id,pu.code AS unit_code,oa.folio,s.code AS station_code,s.label AS station_label,
      u.display_name AS detected_by,cb.display_name AS closed_by,(oa.cancelled_at IS NOT NULL) AS order_cancelled,
      ${isoText('x.reopened_at')} AS reopened_at,rb.display_name AS reopened_by,x.reopen_reason,
      (SELECT r.code FROM reworks r WHERE r.laboratory_id=x.laboratory_id AND r.nonconformity_id=x.id ORDER BY r.created_at DESC LIMIT 1) AS rework_code
      FROM nonconformities x JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(x.laboratory_id,x.order_id) JOIN stations s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.station_id)
      JOIN users u ON (u.laboratory_id,u.id)=(x.laboratory_id,x.detected_by) LEFT JOIN users cb ON (cb.laboratory_id,cb.id)=(x.laboratory_id,x.closed_by)
      LEFT JOIN users rb ON (rb.laboratory_id,rb.id)=(x.laboratory_id,x.reopened_by)
      WHERE x.laboratory_id=$1 AND ($2::text IS NULL OR x.status=$2) AND ($3::uuid IS NULL OR x.unit_id=$3) ORDER BY x.created_at DESC,x.id ${completa ? '' : 'LIMIT 501'}`,
      [config.labId, q.estado ?? null, q.unit_id ?? null])).rows;
    return {items:completa ? items : items.slice(0,500),truncated:!completa && items.length>500,consulta_path:'/api/v1/calidad/no-conformidades/consultas'};
}

export async function leerRetrabajos(c, config, req, auth, completa = false) {
    if (req.query?.consulta_id) {
      const q = parse(z.strictObject({consulta_id: uuid, cursor: cursorParam, limit: limitParam(50,50)}), req.query);
      return paginaConsulta(c, config, auth, 'retrabajos', q);
    }
    const q = parse(z.strictObject({estado: z.enum(['pendiente', 'en_proceso', 'completado']).optional(), unit_id: uuid.optional()}), req.query ?? {});
    const items = (await c.query(`SELECT r.id,r.code,r.origin,r.reason,r.status,${isoText('r.created_at')} AS created_at,${isoText('r.started_at')} AS started_at,
      ${isoText('r.completed_at')} AS completed_at,r.revision::text AS revision,pu.id AS unit_id,pu.code AS unit_code,oa.folio,s.code AS station_code,s.label AS station_label,
      x.code AS nc_code,sm.display_name AS assigned_to,u.display_name AS created_by
      FROM reworks r JOIN production_units pu ON (pu.laboratory_id,pu.id)=(r.laboratory_id,r.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
      JOIN stations s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.station_id) LEFT JOIN nonconformities x ON (x.laboratory_id,x.id)=(r.laboratory_id,r.nonconformity_id)
      LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.assigned_staff_id) JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.created_by)
      WHERE r.laboratory_id=$1 AND ($2::text IS NULL OR r.status=$2) AND ($3::uuid IS NULL OR r.unit_id=$3) ORDER BY r.created_at DESC,r.id ${completa ? '' : 'LIMIT 501'}`,
      [config.labId, q.estado ?? null, q.unit_id ?? null])).rows;
    return {items:completa ? items : items.slice(0,500),truncated:!completa && items.length>500,consulta_path:'/api/v1/calidad/retrabajos/consultas'};
}

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  registrarEntidadArchivo('unidad', {modulo: 'calidad', leer: ['calidad.leer', 'produccion.leer', 'ordenes.leer'],
    subir: ['calidad.inspeccionar', 'produccion.operar'], retirar: ['calidad.gestionar'],
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1,
  });


  const paginaReceipt = receiptFrom({operation_id: uuid, consulta_id: uuid, corte: z.string(), expires_at: z.string()});

  command('/api/v1/calidad/no-conformidades/consultas', {
    name: 'consultarNoConformidades', permissions: LEER, isolation: 'repeatable-read',
    schema: z.strictObject({estado: z.enum(['all','pendientes','abierta','en_revision','cerrada']).default('all'), unit_id: uuid.optional(),
      q: z.string().trim().max(200).default(''), severidad: z.enum(['all','menor','mayor','critica']).default('all'), solo_pendientes: z.boolean().default(false)}),
    receipt: paginaReceipt,
    execute: async ({client: c, auth, body: filters, key}) => {
      const base = (await c.query(`SELECT x.id,x.code,x.severity,x.category_code,x.description,x.status,x.resolution,${isoText('x.created_at')} AS created_at,
      ${isoText('x.closed_at')} AS closed_at,x.revision::text AS revision,pu.id AS unit_id,pu.work_id,pu.code AS unit_code,pu.status AS unit_status,oa.folio,s.code AS station_code,s.label AS station_label,
      u.display_name AS detected_by,cb.display_name AS closed_by,(oa.cancelled_at IS NOT NULL) AS order_cancelled,
      ${isoText('x.reopened_at')} AS reopened_at,rb.display_name AS reopened_by,x.reopen_reason,
      (SELECT r.code FROM reworks r WHERE r.laboratory_id=x.laboratory_id AND r.nonconformity_id=x.id ORDER BY r.created_at DESC LIMIT 1) AS rework_code
      FROM nonconformities x JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(x.laboratory_id,x.order_id) JOIN stations s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.station_id)
      JOIN users u ON (u.laboratory_id,u.id)=(x.laboratory_id,x.detected_by) LEFT JOIN users cb ON (cb.laboratory_id,cb.id)=(x.laboratory_id,x.closed_by)
      LEFT JOIN users rb ON (rb.laboratory_id,rb.id)=(x.laboratory_id,x.reopened_by)
      WHERE x.laboratory_id=$1 ORDER BY x.created_at DESC,x.id`, [config.labId])).rows;
      const items = base.filter(r => coincideCalidad(r, filters));
      const pendientes = base.filter(r => r.status !== 'cerrada');
      const resumen = {registros: base.length, pendientes: pendientes.length,
        unidades_activas: new Set(pendientes.filter(r => ['en_flujo','lista'].includes(r.unit_status)).map(r => r.unit_id)).size};
      const cut = await guardarConsulta(c, config, auth, 'no-conformidades', filters, {items, summary: resumen});
      return {status: 201, result: {operation_id: key, ...cut}};
    },
  });

  command('/api/v1/calidad/retrabajos/consultas', {
    name: 'consultarRetrabajos', permissions: LEER, isolation: 'repeatable-read',
    schema: z.strictObject({estado: z.enum(['all','activos','pendiente','en_proceso','completado']).default('all'), unit_id: uuid.optional(),
      q: z.string().trim().max(200).default(''), origen: z.enum(['all','no-conformidad','inspeccion','solicitud-clinica','regreso-tablero']).default('all'), solo_pendientes: z.boolean().default(false)}),
    receipt: paginaReceipt,
    execute: async ({client: c, auth, body: filters, key}) => {
      const base = (await c.query(`SELECT r.id,r.code,r.origin,r.reason,r.status,${isoText('r.created_at')} AS created_at,${isoText('r.started_at')} AS started_at,
      ${isoText('r.completed_at')} AS completed_at,r.revision::text AS revision,pu.id AS unit_id,pu.code AS unit_code,pu.status AS unit_status,oa.folio,s.code AS station_code,s.label AS station_label,
      x.code AS nc_code,sm.display_name AS assigned_to,u.display_name AS created_by
      FROM reworks r JOIN production_units pu ON (pu.laboratory_id,pu.id)=(r.laboratory_id,r.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
      JOIN stations s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.station_id) LEFT JOIN nonconformities x ON (x.laboratory_id,x.id)=(r.laboratory_id,r.nonconformity_id)
      LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.assigned_staff_id) JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.created_by)
      WHERE r.laboratory_id=$1 ORDER BY r.created_at DESC,r.id`, [config.labId])).rows;
      const items = base.filter(r => coincideCalidad(r, filters));
      const pendientes = base.filter(r => r.status !== 'completado');
      const resumen = {registros: base.length, pendientes: pendientes.length,
        unidades_activas: new Set(pendientes.filter(r => ['en_flujo','lista'].includes(r.unit_status)).map(r => r.unit_id)).size};
      const now = (await c.query('SELECT transaction_timestamp() AS now')).rows[0].now.getTime();
      const cerrados = base.filter(r => r.status === 'completado');
      resumen.retrabajos = {abiertos: pendientes.length, cerrados: cerrados.length, total: base.length,
        porCausa: Object.entries(base.reduce((a,r) => {a[r.origin]=(a[r.origin]||0)+1; return a;}, {})).sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])),
        horas: pendientes.reduce((a,r) => a+(now-new Date(r.created_at).getTime())/3600000,0),
        promedioCierre: cerrados.length ? cerrados.reduce((a,r) => a+(new Date(r.completed_at)-new Date(r.created_at))/3600000,0)/cerrados.length : null};
      // CA-205/R-205: la repetición (orden nueva ligada a un trabajo entregado) se cuenta aparte del retrabajo (misma UP, antes de entregar);
      // no suma a `retrabajos`. Sin periodo propio: igual que `retrabajos`, cuenta todo el historial. Motivo tal como quedó guardado.
      const reps = (await c.query(`SELECT reason_code,reason_label,count(*)::int AS n FROM order_repetitions WHERE laboratory_id=$1
        GROUP BY reason_code,reason_label ORDER BY count(*) DESC,reason_code`, [config.labId])).rows;
      // (decisión de David, 2026-10-21 · 43) También por mes (zona del laboratorio) y por motivo; cada repetición cuenta 1, sin pesar el trato de cobro.
      const repsMes = (await c.query(`SELECT to_char(date_trunc('month',at AT TIME ZONE $2),'YYYY-MM') AS mes,reason_code,reason_label,count(*)::int AS n
        FROM order_repetitions WHERE laboratory_id=$1 GROUP BY 1,reason_code,reason_label ORDER BY 1 DESC,count(*) DESC,reason_code`, [config.labId, config.laboratoryTimezone])).rows;
      const porMes = [];
      for (const r of repsMes) {
        let m = porMes.find(x => x.mes === r.mes);
        if (!m) { m = {mes: r.mes, total: 0, porMotivo: []}; porMes.push(m); }
        m.total += r.n; m.porMotivo.push({reason_code: r.reason_code, reason_label: r.reason_label, total: r.n});
      }
      resumen.repeticiones = {total: reps.reduce((a,r) => a+r.n,0), porMotivo: reps.map(r => ({reason_code: r.reason_code, reason_label: r.reason_label, total: r.n})), porMes};
      const cut = await guardarConsulta(c, config, auth, 'retrabajos', filters, {items, summary: resumen});
      return {status: 201, result: {operation_id: key, ...cut}};
    },
  });
  read('/api/v1/calidad/checklists', LEER, async (c) => {
    const items = (await c.query(`SELECT q.id,q.code,q.name,q.active,q.current_version,q.revision::text AS revision,pl.code AS line_code,v.items,v.reason,${isoText('v.created_at')} AS version_at
      FROM quality_checklists q JOIN quality_checklist_versions v ON (v.laboratory_id,v.checklist_id,v.version)=(q.laboratory_id,q.id,q.current_version)
      LEFT JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(q.laboratory_id,q.line_id) WHERE q.laboratory_id=$1 ORDER BY q.code`, [config.labId])).rows;
    return {items};
  });

  command('/api/v1/calidad/checklists/:id/version', {
    name: 'guardarChecklist', params: idParam, permissions: ['calidad.configurar'],
    schema: z.strictObject({expected_revision: revision, items: z.array(itemSchema).min(1).max(50), reason: shortText(500)})
      .refine(v => new Set(v.items.map(i => i.id)).size === v.items.length, 'ids de criterio repetidos'),
    receipt: receiptFrom({operation_id: z.string(), checklist_id: z.string(), version: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query('SELECT current_version,revision::text AS revision FROM quality_checklists WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el checklist cambió (revisión vigente ${cur.revision})`);
      const next = cur.current_version + 1;
      await c.query('INSERT INTO quality_checklist_versions(laboratory_id,checklist_id,version,items,reason,created_by) VALUES($1,$2,$3,$4,$5,$6)',
        [config.labId, params.id, next, JSON.stringify(body.items), body.reason, auth.user_id]);
      await c.query('UPDATE quality_checklists SET current_version=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id, next]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'checklist', entityId: params.id, action: 'checklist_versionado', data: {version: String(next), reason: body.reason}});
      return {status: 200, result: {operation_id: key, checklist_id: params.id, version: String(next)}};
    },
  });

  read('/api/v1/calidad/unidades/:id/inspecciones', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const items = (await c.query(`SELECT qi.id,qi.attempt,qi.outcome,qi.results,qi.extra_items,qi.notes,qi.materials_complete,qi.materials_justification,
      qi.checklist_id,qi.checklist_version,${isoText('qi.at')} AS at,u.display_name AS inspector
      FROM quality_inspections qi JOIN users u ON (u.laboratory_id,u.id)=(qi.laboratory_id,qi.inspector_id) WHERE qi.laboratory_id=$1 AND qi.unit_id=$2 ORDER BY qi.attempt`, [config.labId, id])).rows;
    return {items};
  });

  command('/api/v1/calidad/unidades/:id/inspeccion', {
    name: 'inspeccionarUnidad', params: idParam, permissions: ['calidad.inspeccionar'],
    schema: z.strictObject({
      expected_revision: revision, checklist_id: uuid, checklist_version: z.number().int().min(1),
      results: z.array(z.strictObject({item_id: z.string().max(40), checked: z.boolean().optional(), value: z.string().max(500).optional()})).max(60),
      extra_items: z.array(z.strictObject({label: z.string().trim().min(1).max(200), checked: z.boolean(), value: z.string().max(500).optional()})).max(20).optional().default([]),
      outcome: z.enum(['aprobada', 'rechazada']), notes: optionalText(4000), materials_justification: optionalText(500), nc: ncSchema.optional(),
    }).refine(v => v.outcome === 'aprobada' || v.nc, 'rechazar exige registrar la no conformidad'),
    receipt: receiptFrom({operation_id: z.string(), unit_id: z.string(), attempt: z.string(), outcome: z.string(), nc_code: z.string().nullable(),
      station: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const unit = await unidadParaActualizar(c, config, params.id, body.expected_revision);
      if (unit.station_kind !== 'calidad') fail(409, 'NO_ESTA_EN_CALIDAD', 'la unidad no está en la estación de Calidad');
      if (unit.quality_status !== 'pendiente') fail(409, 'INSPECCION_YA_DECIDIDA', `decisión vigente: ${unit.quality_status}`);
      const cl = (await c.query(`SELECT q.current_version,q.active,v.items FROM quality_checklists q JOIN quality_checklist_versions v
        ON (v.laboratory_id,v.checklist_id,v.version)=(q.laboratory_id,q.id,q.current_version) WHERE q.laboratory_id=$1 AND q.id=$2`, [config.labId, body.checklist_id])).rows[0];
      if (!cl || !cl.active) fail(422, 'DATOS_INVALIDOS', 'checklist inexistente o inactivo');
      if (cl.current_version !== body.checklist_version) fail(409, 'CHECKLIST_CAMBIO', 'el checklist cambió; recarga la inspección');
      const byId = new Map(body.results.map(r => [r.item_id, r]));
      if (body.results.some(r => !cl.items.some(i => i.id === r.item_id))) fail(422, 'DATOS_INVALIDOS', 'criterio ajeno al checklist');
      const faltantes = cl.items.filter(i => i.required && !(i.type === 'check' ? byId.get(i.id)?.checked === true : byId.get(i.id)?.value?.trim()));
      if (body.outcome === 'aprobada' && faltantes.length) fail(422, 'CRITERIOS_INCOMPLETOS', `faltan criterios obligatorios: ${faltantes.map(i => i.label).join(', ')}`);
      const politica = (await currentSettings(c, config, 'calidad.no_conformidades'))?.payload;
      const {completos: materiales, demandaPendiente} = await materialesCompletos(c, config, unit);
      if (body.outcome === 'aprobada' && !materiales) {
        const motivo = demandaPendiente ? 'Inventarios aún no procesa la demanda de material del trabajo (en curso, en reintento o en cuarentena)'
          : 'la trazabilidad de materiales está incompleta';
        if (politica?.materiales_incompletos === 'bloquear') fail(409, 'MATERIALES_INCOMPLETOS', motivo);
        if (!body.materials_justification) fail(422, 'JUSTIFICACION_REQUERIDA', `${demandaPendiente ? motivo : 'materiales incompletos'}: registra la justificación`);
      }
      const attempt = (await c.query('SELECT coalesce(max(attempt),0)+1 AS a FROM quality_inspections WHERE laboratory_id=$1 AND unit_id=$2', [config.labId, unit.id])).rows[0].a;
      const inspectionId = randomUUID();
      await c.query(`INSERT INTO quality_inspections(laboratory_id,id,unit_id,attempt,checklist_id,checklist_version,results,extra_items,outcome,notes,materials_complete,materials_justification,inspector_id,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [config.labId, inspectionId, unit.id, attempt, body.checklist_id, body.checklist_version,
        JSON.stringify(body.results), JSON.stringify(body.extra_items), body.outcome, body.notes, materiales, body.materials_justification, auth.user_id, key]);
      let ncCode = null;
      if (body.outcome === 'rechazada') {
        if (politica?.exigir_causa && !body.nc.category_code) fail(422, 'CAUSA_REQUERIDA', 'la configuración exige la categoría de la no conformidad');
        await fijarZonaLaboratorio(c, config);
        ncCode = (await c.query(`INSERT INTO nonconformities(laboratory_id,id,unit_id,order_id,inspection_id,severity,category_code,description,station_id,detected_by,operation_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING code`, [config.labId, randomUUID(), unit.id, unit.order_id, inspectionId, body.nc.severity,
          body.nc.category_code ?? null, body.nc.description, unit.station_id, auth.user_id, key])).rows[0].code;
        await c.query(`UPDATE production_units SET quality_status='rechazada',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, unit.id]);
        await eventoUnidad(c, config, unit, {type: 'calidad_rechazada', fromNode: unit.node_ordinal, fromStation: unit.station_id, actor: auth.user_id, operation: key,
          data: {attempt: String(attempt), nc: ncCode, severity: body.nc.severity}});
        // B3 (David, 2026-12-05): el rechazo deja la unidad bloqueada (quality_status 'rechazada'), así que su aviso es crítico (rojo).
        await notify(c, config, {kind: 'calidad.rechazo', severity: 'critica', module: 'calidad',
          title: `${unit.code} rechazada en inspección (${ncCode})`, body: body.nc.description.slice(0, 200), entity: 'unidad', entityId: unit.id, audience: 'calidad.leer'});
      } else {
        await c.query(`UPDATE production_units SET quality_status='aprobada',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, unit.id]);
        await eventoUnidad(c, config, unit, {type: 'calidad_aprobada', fromNode: unit.node_ordinal, fromStation: unit.station_id, actor: auth.user_id, operation: key,
          data: {attempt: String(attempt)}});
      }
      await eventoOrden(c, config, {orderId: unit.order_id, actor: auth.user_id, type: body.outcome === 'aprobada' ? 'calidad_liberada' : 'calidad_rechazada',
        title: body.outcome === 'aprobada' ? `${unit.code} liberada por Calidad` : `${unit.code} rechazada (${ncCode})`, stationId: unit.station_id, unitId: unit.id});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'unidad', entityId: unit.id, action: `inspeccion_${body.outcome}`,
        data: {attempt: String(attempt), nc: ncCode}});
      // Liberar en Calidad lleva la UP al siguiente nodo (Entrega) si la configuración del tablero lo indica.
      const tablero = (await currentSettings(c, config, 'produccion.tablero'))?.payload;
      if (body.outcome === 'aprobada' && tablero?.avance_automatico_al_liberar) {
        const fresh = await unidadParaActualizar(c, config, unit.id);
        const nodes = await nodosRuta(c, config, fresh.route_id, fresh.route_version);
        if (nodes.some(n => n.ordinal > fresh.node_ordinal)) {
          try { await avanzarUnidad(c, config, {unit: fresh, auth, operation: key}); }
          catch (error) {
            // La inspección queda aprobada. El pase a Entrega lo confirma una persona
            // desde Producción, con la lista vigente de pruebas y un motivo. Si la estación siguiente está bloqueada (DEC-4), igual:
            // un supervisor fuerza la entrada desde el tablero.
            if (error.code !== 'AVISO_SIN_MOTIVO' && error.code !== 'ESTACION_BLOQUEADA') throw error;
          }
        }
      }
      const after = (await c.query(`SELECT s.code AS station,pu.status FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
        WHERE pu.laboratory_id=$1 AND pu.id=$2`, [config.labId, unit.id])).rows[0];
      return {status: 200, result: {operation_id: key, unit_id: unit.id, attempt: String(attempt), outcome: body.outcome, nc_code: ncCode, station: after.station, status: after.status}};
    },
  });

  // AUD-10 (H-98): cada no conformidad dice si su orden está cancelada (se cerró sola con «Orden cancelada») y su última reapertura.
  read('/api/v1/calidad/no-conformidades', LEER, (c, req, auth) => leerNoConformidades(c, config, req, auth));
  command('/api/v1/calidad/no-conformidades', {
    name: 'registrarNoConformidad', permissions: ['calidad.inspeccionar', 'calidad.gestionar'],
    schema: ncSchema.extend({unit_id: uuid}),
    receipt: receiptFrom({operation_id: z.string(), nc_id: z.string(), nc_code: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      // La NC puede registrar un defecto después de entregar: la UP conserva el vínculo
      // inmutable al trabajo original, aunque ya no sea una unidad activa en producción.
      const unit = await unidadParaActualizar(c, config, body.unit_id, undefined, {allowDelivered: true, allowHold: true});
      const politica = (await currentSettings(c, config, 'calidad.no_conformidades'))?.payload;
      if (politica?.exigir_causa && !body.category_code) fail(422, 'CAUSA_REQUERIDA', 'la configuración exige la categoría de la no conformidad');
      const id = randomUUID();
      await fijarZonaLaboratorio(c, config);
      const code = (await c.query(`INSERT INTO nonconformities(laboratory_id,id,unit_id,order_id,severity,category_code,description,station_id,detected_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING code`, [config.labId, id, unit.id, unit.order_id, body.severity, body.category_code ?? null,
        body.description, unit.station_id, auth.user_id, key])).rows[0].code;
      await eventoOrden(c, config, {orderId: unit.order_id, actor: auth.user_id, type: 'nc_registrada', title: `No conformidad ${code}`, detail: body.description.slice(0, 200), unitId: unit.id});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'no_conformidad', entityId: id, action: 'nc_registrada', data: {code, severity: body.severity}});
      return {status: 201, result: {operation_id: key, nc_id: id, nc_code: code}};
    },
  });

  command('/api/v1/calidad/no-conformidades/:id/estado', {
    name: 'cambiarEstadoNoConformidad', params: idParam, permissions: ['calidad.gestionar'],
    schema: z.strictObject({expected_revision: revision, status: z.enum(['abierta', 'en_revision', 'cerrada']), resolution: optionalText(4000)})
      .refine(v => v.status !== 'cerrada' || v.resolution, 'cerrar exige la resolución'),
    receipt: receiptFrom({operation_id: z.string(), nc_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query('SELECT status,revision::text AS revision,code FROM nonconformities WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la no conformidad cambió (revisión vigente ${cur.revision})`);
      const allowed = {abierta: ['en_revision', 'cerrada'], en_revision: ['abierta', 'cerrada']};
      if (!allowed[cur.status]?.includes(body.status)) fail(409, 'TRANSICION_INVALIDA', `${cur.status} → ${body.status} no permitido`);
      const closing = body.status === 'cerrada';
      // Instante de cierre con el reloj de la base (no el del proceso), como el resto de marcas de tiempo.
      const r = (await c.query(`UPDATE nonconformities SET status=$3,resolution=$4,closed_by=$5,closed_at=CASE WHEN $6::boolean THEN clock_timestamp() ELSE NULL END,
        revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
        [config.labId, params.id, body.status, closing ? body.resolution : null, closing ? auth.user_id : null, closing])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'no_conformidad', entityId: params.id, action: `nc_${body.status}`, data: {code: cur.code}});
      return {status: 200, result: {operation_id: key, nc_id: params.id, status: body.status, revision: r.revision}};
    },
  });

  // AUD-10 (David, 2026-10-06; H-98, migración 074): Calidad reabre una no conformidad cerrada, también la que se cerró sola al
  // cancelarse su orden, con motivo. Queda abierta, sin resolución ni cierre; la fila guarda quién, cuándo y por qué la reabrió, y
  // la bitácora, la resolución y el cierre anteriores.
  command('/api/v1/calidad/no-conformidades/:id/reapertura', {
    name: 'reabrirNoConformidad', params: idParam, permissions: ['calidad.gestionar'],
    schema: z.strictObject({expected_revision: revision, reason: shortText(1000)}),
    receipt: receiptFrom({operation_id: z.string(), nc_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query(`SELECT x.status,x.revision::text AS revision,x.code,x.order_id,x.unit_id,x.resolution,x.closed_by,${isoText('x.closed_at')} AS closed_at
        FROM nonconformities x WHERE x.laboratory_id=$1 AND x.id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la no conformidad cambió (revisión vigente ${cur.revision})`);
      if (cur.status !== 'cerrada') fail(409, 'TRANSICION_INVALIDA', `solo se reabre una no conformidad cerrada (${cur.code} está ${cur.status})`);
      const r = (await c.query(`UPDATE nonconformities SET status='abierta',resolution=NULL,closed_by=NULL,closed_at=NULL,reopened_at=clock_timestamp(),reopened_by=$3,
        reopen_reason=$4,reopen_operation_id=$5,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
      [config.labId, params.id, auth.user_id, body.reason, key])).rows[0];
      await eventoOrden(c, config, {orderId: cur.order_id, actor: auth.user_id, type: 'nc_reabierta', title: `No conformidad ${cur.code} reabierta`,
        detail: body.reason.slice(0, 200), unitId: cur.unit_id});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'no_conformidad', entityId: params.id, action: 'nc_reabierta',
        data: {code: cur.code, reason: body.reason, previous_resolution: cur.resolution, previous_closed_by: cur.closed_by, previous_closed_at: cur.closed_at}});
      return {status: 200, result: {operation_id: key, nc_id: params.id, status: 'abierta', revision: r.revision}};
    },
  });

  // LOG-04 (David, 2026-11-30, DV-1130-07; migración 238): cada bulto que Logística devuelve desde ruta queda aquí por revisar. Calidad
  // lo marca revisado con una nota. Esto no decide qué hacer con el bulto (el estado «Resguardo» sigue pendiente de David).
  read('/api/v1/calidad/devoluciones', LEER, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum(['pendiente', 'revisado', 'retenido', 'activo']).optional()}), req.query ?? {});
    const items = (await c.query(`SELECT x.id,x.status,x.outcome,x.reason,x.resolution,x.release_note,${isoText('x.released_at')} AS released_at,${isoText('x.created_at')} AS created_at,${isoText('x.reviewed_at')} AS reviewed_at,
      x.revision::text AS revision,p.code AS package_code,sh.code AS shipment_code,d.code AS dispatch_code,rb.display_name AS reviewed_by
      FROM logistics_return_reviews x JOIN logistics_packages p ON (p.laboratory_id,p.id)=(x.laboratory_id,x.package_id)
      JOIN logistics_shipments sh ON (sh.laboratory_id,sh.id)=(x.laboratory_id,x.shipment_id) JOIN logistics_dispatches d ON (d.laboratory_id,d.id)=(x.laboratory_id,x.dispatch_id)
      LEFT JOIN users rb ON (rb.laboratory_id,rb.id)=(x.laboratory_id,x.reviewed_by)
      WHERE x.laboratory_id=$1 AND ($2::text IS NULL OR x.status=$2 OR ($2='retenido' AND x.outcome='retener' AND x.released_at IS NULL) OR ($2='activo' AND (x.status='pendiente' OR (x.outcome='retener' AND x.released_at IS NULL)))) ORDER BY x.created_at DESC,x.id LIMIT 501`, [config.labId, q.estado ?? null])).rows;
    return {items: items.slice(0, 500), truncated: items.length > 500};
  });
  command('/api/v1/calidad/devoluciones/:id/revision', {
    name: 'revisarDevolucion', params: idParam, permissions: ['calidad.gestionar'],
    schema: z.strictObject({expected_revision: revision, outcome: z.enum(['liberar', 'retener']), resolution: shortText(2000)}),
    receipt: receiptFrom({operation_id: z.string(), review_id: z.string(), status: z.string(), outcome: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query(`SELECT x.status,x.revision::text AS revision,x.shipment_id,p.code AS package_code FROM logistics_return_reviews x
        JOIN logistics_packages p ON (p.laboratory_id,p.id)=(x.laboratory_id,x.package_id) WHERE x.laboratory_id=$1 AND x.id=$2 FOR UPDATE OF x`, [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la devolución cambió (revisión vigente ${cur.revision})`);
      if (cur.status !== 'pendiente') fail(409, 'DEVOLUCION_REVISADA', 'la devolución ya fue revisada');
      const r = (await c.query(`UPDATE logistics_return_reviews SET status='revisado',outcome=$5,resolution=$3,reviewed_by=$4,reviewed_at=clock_timestamp(),revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, params.id, body.resolution, auth.user_id, body.outcome])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'devolucion', entityId: params.id, action: 'devolucion_revisada',
        data: {package: cur.package_code, outcome: body.outcome}});
      return {status: 200, result: {operation_id: key, review_id: params.id, status: 'revisado', outcome: body.outcome, revision: r.revision}};
    },
  });

  // Solo Calidad libera un retenido, una sola vez y con nota (David, 2026-12-01, DV-1201-01). Logística no puede.
  command('/api/v1/calidad/devoluciones/:id/liberacion', {
    name: 'liberarDevolucionRetenida', params: idParam, permissions: ['calidad.gestionar'],
    schema: z.strictObject({expected_revision: revision, note: shortText(2000)}),
    receipt: receiptFrom({operation_id: z.string(), review_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query(`SELECT x.status,x.outcome,x.released_at,x.revision::text AS revision,p.code AS package_code FROM logistics_return_reviews x
        JOIN logistics_packages p ON (p.laboratory_id,p.id)=(x.laboratory_id,x.package_id) WHERE x.laboratory_id=$1 AND x.id=$2 FOR UPDATE OF x`, [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la devolución cambió (revisión vigente ${cur.revision})`);
      if (cur.outcome !== 'retener' || cur.released_at) fail(409, 'DEVOLUCION_NO_RETENIDA', 'solo se libera una devolución retenida que no se ha liberado');
      const r = (await c.query(`UPDATE logistics_return_reviews SET release_note=$3,released_by=$4,released_at=clock_timestamp(),revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, params.id, body.note, auth.user_id])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'devolucion', entityId: params.id, action: 'devolucion_liberada_tras_retener',
        data: {package: cur.package_code}});
      return {status: 200, result: {operation_id: key, review_id: params.id, revision: r.revision}};
    },
  });

  read('/api/v1/calidad/retrabajos', LEER, (c, req, auth) => leerRetrabajos(c, config, req, auth));
  command('/api/v1/calidad/retrabajos', {
    name: 'crearRetrabajo', permissions: ['calidad.gestionar', 'calidad.inspeccionar'],
    schema: z.strictObject({unit_id: uuid, expected_revision: revision, nonconformity_id: uuid.optional(), origin: z.enum(['no-conformidad', 'inspeccion', 'solicitud-clinica']),
      reason: shortText(2000), to_node: z.number().int().min(1).max(200), assigned_staff_id: uuid.optional(), forzar_bloqueo: z.string().max(500).optional()}),
    // DEC-4: forzar la entrada a una estación con equipo bloqueado exige produccion.supervisar, también al rehacer desde Calidad.
    authorize: async ({auth, body}) => {
      if (body.forzar_bloqueo !== undefined && !labScope(auth, 'produccion.supervisar')) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    receipt: receiptFrom({operation_id: z.string(), unit_id: z.string(), rework_code: z.string().nullable(), station: z.string(),
      shipments: z.array(z.object({unit: z.string(), shipment: z.string(), package: z.string().nullable()}))}),
    execute: async ({client: c, auth, key, body}) => {
      // AUD-05: el retrabajo regresa la unidad; sus envíos se bloquean antes que la unidad y regresarUnidad rechaza la que está en un
      // bulto sellado o en ruta; de un envío abierto la saca con el motivo del retrabajo (AUD-104). AUD-103 (David, 2026-10-08): rehacer
      // una unidad lista con su no conformidad y su motivo no pide supervisión; sin no conformidad sigue exigiendo produccion.supervisar
      // (AUD-04, regresarUnidad). La no conformidad se valida antes: debe ser de la misma unidad.
      // AUD-114 (David, 2026-10-08): y además abierta (abierta o en revisión: no cerrada) y sin retrabajo, como la pantalla. Reusar
      // una no conformidad cerrada o que ya tiene su retrabajo da 409 con la explicación; la fila se bloquea para que dos retrabajos
      // a la vez no usen la misma. Sin no conformidad (inspección o solicitud clínica) sigue pidiendo supervisar producción.
      const enviosBloqueados = await bloquearEnviosDe(c, config, {unitIds: [body.unit_id]});
      const unit = await unidadParaActualizar(c, config, body.unit_id, body.expected_revision);
      if (body.nonconformity_id) {
        const nc = (await c.query('SELECT code,status FROM nonconformities WHERE laboratory_id=$1 AND id=$2 AND unit_id=$3 FOR UPDATE',
          [config.labId, body.nonconformity_id, unit.id])).rows[0];
        if (!nc) fail(422, 'DATOS_INVALIDOS', 'la no conformidad no corresponde a la unidad');
        if (nc.status === 'cerrada') {
          fail(409, 'NC_CERRADA', `la no conformidad ${nc.code} está cerrada: no ampara un retrabajo nuevo. Reábrela con su motivo o crea el retrabajo sin ella `
            + '(rehacer una unidad lista sin no conformidad exige supervisión de producción)');
        }
        const previo = (await c.query('SELECT code FROM reworks WHERE laboratory_id=$1 AND nonconformity_id=$2 ORDER BY created_at DESC LIMIT 1',
          [config.labId, body.nonconformity_id])).rows[0];
        if (previo) {
          fail(409, 'NC_CON_RETRABAJO', `la no conformidad ${nc.code} ya tiene el retrabajo ${previo.code}: cada no conformidad ampara un solo retrabajo. Registra `
            + 'una no conformidad nueva o crea el retrabajo sin ella (rehacer una unidad lista sin no conformidad exige supervisión de producción)');
        }
      }
      if (body.assigned_staff_id && !(await c.query('SELECT 1 FROM staff_members WHERE laboratory_id=$1 AND id=$2 AND active', [config.labId, body.assigned_staff_id])).rowCount) {
        fail(422, 'DATOS_INVALIDOS', 'personal inexistente o inactivo');
      }
      const r = await regresarUnidad(c, config, {unit, auth, operation: key, toNode: body.to_node, tipo: 'retrabajo', causa: body.reason.slice(0, 500),
        retrabajo: {origin: body.origin, nonconformity_id: body.nonconformity_id ?? null, assigned_staff_id: body.assigned_staff_id ?? null}, enviosBloqueados, forzar: body.forzar_bloqueo});
      await notify(c, config, {kind: 'calidad.retrabajo', severity: 'advertencia', module: 'calidad', title: `Retrabajo ${r.rework.code} · ${unit.code}`,
        body: body.reason.slice(0, 200), entity: 'unidad', entityId: unit.id, audience: 'produccion.leer'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'retrabajo', entityId: r.rework.id, action: 'retrabajo_creado',
        data: {code: r.rework.code, origin: body.origin, nonconformity_id: body.nonconformity_id ?? null, shipments: r.shipments.map(x => x.shipment)}});
      return {status: 201, result: {operation_id: key, unit_id: unit.id, rework_code: r.rework.code, station: r.to.station_code, shipments: r.shipments}};
    },
  });

  command('/api/v1/calidad/retrabajos/:id/estado', {
    name: 'cambiarEstadoRetrabajo', params: idParam, permissions: ['calidad.gestionar', 'produccion.operar'],
    schema: z.strictObject({expected_revision: revision, status: z.enum(['en_proceso', 'completado'])}),
    receipt: receiptFrom({operation_id: z.string(), rework_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      // TRX-09 y TRX-05 (d) (auditoría del 2026-10-06): la UP antes que el retrabajo, como el avance (UP → retrabajos). Sin ese
      // candado, completar el retrabajo y avanzar la misma UP calculaban el mismo seq de su bitácora (23505 → 503) o se
      // interbloqueaban. La UP de un retrabajo no cambia: se lee sin bloqueo para saber cuál bloquear.
      const unidad = (await c.query('SELECT unit_id FROM reworks WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!unidad) fail(404, 'NO_ENCONTRADO');
      await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, unidad.unit_id]);
      const cur = (await c.query('SELECT status,revision::text AS revision,code,unit_id,started_at FROM reworks WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el retrabajo cambió (revisión vigente ${cur.revision})`);
      const allowed = {pendiente: ['en_proceso', 'completado'], en_proceso: ['completado']};
      if (!allowed[cur.status]?.includes(body.status)) fail(409, 'TRANSICION_INVALIDA', `${cur.status} → ${body.status} no permitido`);
      const r = (await c.query(`UPDATE reworks SET status=$3,started_at=coalesce(started_at,clock_timestamp()),
        completed_at=CASE WHEN $3='completado' THEN clock_timestamp() ELSE NULL END,completed_by=CASE WHEN $3='completado' THEN $4::uuid ELSE NULL END,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, params.id, body.status, auth.user_id])).rows[0];
      if (body.status === 'completado') await eventoUnidad(c, config, {id: cur.unit_id}, {type: 'retrabajo_completado', actor: auth.user_id, operation: key, data: {rework_id: params.id, code: cur.code}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'calidad', entity: 'retrabajo', entityId: params.id, action: `retrabajo_${body.status}`, data: {code: cur.code}});
      return {status: 200, result: {operation_id: key, rework_id: params.id, status: body.status, revision: r.revision}};
    },
  });
}

void ApiError;
