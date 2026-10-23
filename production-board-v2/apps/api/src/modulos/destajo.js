import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, optionalText, fail, audit, notify, marcarLeidoParaTodos, currentSettings, isoText,
  atText, isoDate, percent, cursorParam, limitParam, cursorFor, AT, ID} from '../comun.js';
import {registrarEntidadArchivo} from '../dominio/archivos.js';
import {ambito} from '../ajustes/index.js';
import {configuracionCalculo, porcentajeColaboradorDefault, hechos, estimar, aEscala, sumaTexto, periodo, frescura, totalesPeriodo,
  abrirPeriodo, calcularPeriodo, enviarRevision, reabrirPeriodo, registrarAjuste, aprobarPeriodo, registrarPagos, cancelarPeriodo, reversarPago,
  autorizarCancelacion, rechazarCancelacion, retirarCancelacion, solicitudPendiente, ultimaRechazada, ajustesDeCancelacion, reglaActiva,
  politicaNomina, estadoCuatroOjos, ultimoHasta, MOTIVOS, NO_LIQUIDADA, ORIGEN_VISITA} from '../dominio/destajo.js';

// Producción → Destajo (evidencia de participación por visita de la UP a una estación) y Finanzas → Nómina productiva
// (periodos, cálculo, revisión, aprobación y pago manual). Reglas de negocio y cifras: configuración versionada
// (src/ajustes/destajo.js). Montos: texto decimal calculado en numeric de PostgreSQL.
// DEC-5 (David, 2026-10-05): ver pagos es «Pagos y costos» (destajo.leer); quien solo registra el destajo (Coordinación) ve
// unidades, visitas y participaciones con su resultado, sin montos ni tarifas.
const VER_REGISTRO = ['destajo.leer', 'destajo.registrar'];
const verMontos = auth => labScope(auth, 'destajo.leer');
const sinMontosCalculo = k => k && {...k, tarifa: null, multiplicador: null, monto_estacion: null, configuracion: null,
  lineas: k.lineas.map(l => ({...l, ajustes: null, ajuste_pct: null, bruto: null, monto: null}))};
const sinMontosParticipacion = p => p && {...p, calculo: sinMontosCalculo(p.calculo)};
const sinMontosResumen = r => ({...r, estimado: null, por_persona: r.por_persona.map(x => ({...x, monto: null}))});
const REGISTRAR = ['destajo.registrar'];
const LEER_NOMINA = ['nomina.leer'];
const PREPARAR_NOMINA = ['nomina.aprobar'];
const PAGAR_NOMINA = ['nomina.pagar'];
const LEER_CATALOGOS = ['destajo.leer', 'destajo.configurar', 'nomina.leer', 'configuracion.leer'];
const AMBITOS = ['destajo.tarifas', 'destajo.reglas_especialidad', 'destajo.reglas_empleado', 'destajo.ajustes', 'destajo.reglas_estacion', 'nomina.politica'];
const idParam = z.strictObject({id: uuid});
const unidades = z.string().max(14).regex(/^(0|[1-9][0-9]{0,7})(\.[0-9]{1,4})?$/).refine(v => /[1-9]/.test(v), 'unidades no positivas');
const montoConSigno = z.string().max(14).regex(/^-?(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/).refine(v => /[1-9]/.test(v), 'el ajuste no puede ser cero');
const marcasUnicas = v => new Set(v.marcas).size === v.marcas.length;
const CONTENIDO = {
  responsable_staff_id: uuid,
  colaboradores: z.array(z.strictObject({staff_id: uuid, porcentaje: percent.optional()})).max(10).optional().default([]),
  complejidad: z.enum(['simple', 'media', 'alta']).nullable().optional().default(null),
  evidencia: z.boolean(),
  completitud: z.enum(['completa', 'parcial']),
  unidades: unidades.optional(),
  tiempo_min: z.number().int().min(0).max(10000).nullable().optional().default(null),
  marcas: z.array(z.enum(['bono_calidad', 'penalizacion_retrabajo', 'penalizacion_nc'])).max(3).optional().default([]),
  motivo: shortText(500),
};
// Errores de los disparadores de la base (respaldo de las validaciones del módulo) → rechazo de negocio. Los de la solicitud de
// cancelación y la pausa del periodo son de la 065 (AUD-23); el del rechazo, de la 066 (AUD-29).
const ERRORES_BASE = {COLABORADOR_INVALIDO: 422, PARTICIPACION_LIQUIDADA: 409, PERIODO_NO_ABIERTO: 409, PERIODO_CERRADO: 409, PERIODO_NO_APROBADO: 409, PERIODO_TRASLAPADO: 409,
  UNIDADES_REQUERIDAS: 422, VISITA_SIN_DESTAJO: 422, PARTICIPACION_YA_LIQUIDADA: 409, CORRECCION_INVALIDA: 422, PERIODO_CON_PAGOS: 409, PAGO_INMUTABLE: 409,
  CANCELACION_PENDIENTE: 409, SOLICITUD_NACE_PENDIENTE: 409, SOLICITUD_RESUELTA: 409, RETIRO_NO_PERMITIDO: 409, RECHAZO_NO_PERMITIDO: 409, TRANSICION_INVALIDA: 409};
async function conGuardas(fn) {
  try {return await fn();} catch (e) {
    const m = e?.code === 'P0001' && /^([A-Z_]+): ?(.*)$/.exec(e.message ?? '');
    if (m && ERRORES_BASE[m[1]]) throw new ApiError(ERRORES_BASE[m[1]], m[1], `${m[1]}: ${m[2]}`);
    if (e?.code === '23505' && e?.constraint === 'piecework_participations_laboratory_id_source_event_id_key') {
      throw new ApiError(409, 'PARTICIPACION_EXISTENTE', 'PARTICIPACION_EXISTENTE: la visita ya tiene participación');
    }
    // 062: la llave de las liquidaciones impide liquidar dos veces la misma participación (aprobación concurrente).
    if (e?.code === '23505' && e?.constraint === 'payroll_settlements_pkey') {
      throw new ApiError(409, 'PARTICIPACION_YA_LIQUIDADA', 'PARTICIPACION_YA_LIQUIDADA: una participación del cálculo ya está liquidada en otro periodo');
    }
    throw e;
  }
}
// Texto visible del origen de una visita sin destajo (AUD-08).
const SIN_DESTAJO = {adelanto: 'Nace de un adelanto: no genera destajo', correccion_ubicacion: 'Nace de una corrección de ubicación: no genera destajo'};
// Datos de una excepción de cuatro ojos para la auditoría de la operación: la regla apagada y la versión de nomina.politica que
// la apagó, con su autor, su fecha y su motivo (R21/R28: no la versión vigente).
const auditoriaExcepciones = excepciones => (excepciones?.length
  ? {excepciones_cuatro_ojos: excepciones.map(x => `${x.regla} (política rev. ${x.politica_revision ?? '—'}, apagada por ${x.apagada_por ?? '—'} el ${x.apagada_en ?? '—'}: ${
    x.motivo ?? 'sin motivo'})`).join('; ')} : {});

// ── Utilidades de presentación ───────────────────────────────────────────────────────────────────────────────────
async function personal(c, config, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = (await c.query('SELECT id,employee_code,display_name,position,active FROM staff_members WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',
    [config.labId, unique])).rows;
  return new Map(rows.map(r => [r.id, r]));
}
const persona = (mapa, id) => {
  const s = mapa.get(id);
  return {staff_id: id, nombre: s?.display_name ?? 'Personal desconocido', codigo: s?.employee_code ?? null, activo: s?.active ?? false};
};
function advertencias(h, reglasEmp, mapa) {
  if (!reglasEmp?.reglas?.length) return [];
  const out = [];
  const regla = id => reglasEmp.reglas.find(r => r.staff_id === id);
  const r = regla(h.responsible_staff_id);
  if (r && (r.rol !== 'responsable' || !r.estaciones.includes(h.station_code))) {
    out.push({staff_id: h.responsible_staff_id, tipo: 'responsable_fuera_de_regla',
      mensaje: `${persona(mapa, h.responsible_staff_id).nombre} no figura como responsable de ${h.station_label ?? h.station_code} en sus reglas`});
  }
  for (const x of h.collaborators ?? []) {
    const rc = regla(x.staff_id);
    if (rc && !rc.estaciones.includes(h.station_code)) {
      out.push({staff_id: x.staff_id, tipo: 'colaborador_fuera_de_regla', mensaje: `${persona(mapa, x.staff_id).nombre} no tiene ${h.station_label ?? h.station_code} entre sus estaciones`});
    }
  }
  return out;
}
function vistaParticipacion(h, e, mapa, reglasEmp) {
  return {
    id: h.id, participation_code: h.code, unit_id: h.unit_id, unit_code: h.unit_code, order_id: h.order_id, folio: h.folio, visita_id: h.source_event_id,
    estacion: {code: h.station_code, label: h.station_label}, nodo: {ordinal: h.node_ordinal, code: h.node_code, label: h.node_label},
    linea: {code: h.line_code, label: h.line_label}, visita_numero: h.visit_number, /* decisión de David, 2026-10-21: «Reproceso» (R-131 reserva «repetición» para la orden de repetición) */ reproceso: h.visit_number > 1, origen: h.origin,
    trabajado_en: h.work_at, fecha_trabajo: h.work_date, prioridad: h.priority, revision: String(h.revision),
    responsable: persona(mapa, h.responsible_staff_id),
    colaboradores: (h.collaborators ?? []).map(x => ({...persona(mapa, x.staff_id), porcentaje: x.percent})),
    complejidad: h.complexity, evidencia: h.evidence_declared, archivos: h.files, completitud: h.completeness, unidades: h.units,
    unidades_declaradas: !!h.units_declared, cantidad_trabajo: h.work_quantity, sin_destajo: h.visit_origin ?? null,
    tiempo_min: h.work_minutes, marcas: h.marks, anulada: h.voided,
    ultima_version: {origen: h.version_source, motivo: h.version_reason, en: h.version_at},
    liquidada: h.liquidada ?? null,
    calculo: e ? {resultado: e.outcome, motivo: e.reason, detalle: e.detail, tarifa: e.rate, multiplicador: e.multiplier, complejidad_aplicada: e.complexity,
      unidades: e.outcome === 'pagable' ? e.units : null, monto_estacion: e.station_amount ?? null, configuracion: e.settings,
      lineas: e.lines.map(l => ({...persona(mapa, l.staff_id), rol: l.role, porcentaje: l.share_pct, ajustes: l.adjustments, ajuste_pct: l.adjustment_pct,
        bruto: l.gross ?? null, monto: l.amount ?? null}))} : null,
    advertencias: advertencias(h, reglasEmp, mapa),
  };
}
const idsDe = lista => lista.flatMap(h => [h.responsible_staff_id, ...(h.collaborators ?? []).map(x => x.staff_id)]);

const UNIDAD_SQL = `SELECT pu.id,pu.code,pu.unit_number::text AS unit_number,pu.order_id,oa.folio,CASE WHEN o.capture_schema='captura-v1' THEN CASE WHEN wv.urgent IS TRUE THEN 'urgente' ELSE 'normal' END ELSE oa.priority END AS priority,pu.status,pu.quality_status,
  s.code AS station_code,s.label AS station_label,n.label AS node_label,pl.code AS line_code,pl.label AS line_label,cv.display_name AS work_name,
  wv.quantity::text AS quantity,h.patient_reference,d.display_name AS dentist_name,${isoText('pu.delivered_at')} AS delivered_at,
  (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type='salida')::int AS visitas,
  (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type='salida' AND ${ORIGEN_VISITA('e')} IS NULL
    AND NOT EXISTS(SELECT 1 FROM piecework_participations x WHERE x.laboratory_id=e.laboratory_id AND x.source_event_id=e.id))::int AS sin_registro,
  (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type='salida' AND ${ORIGEN_VISITA('e')} IS NOT NULL)::int AS sin_destajo,
  (SELECT count(*) FROM piecework_quarantine q WHERE q.laboratory_id=pu.laboratory_id AND q.unit_id=pu.id
    AND NOT EXISTS(SELECT 1 FROM piecework_participations x WHERE x.laboratory_id=q.laboratory_id AND x.source_event_id=q.event_id))::int AS en_cuarentena
 FROM production_units pu
 JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
 JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
 JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
 JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
 JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
 JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
 JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
 JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
 JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal)`;
// Datos del paciente y del dentista solo para quien lee órdenes o producción (ninguno es detalle clínico).
const verContextoOrden = auth => labScope(auth, 'ordenes.leer') || labScope(auth, 'produccion.leer');
function vistaUnidad(u, auth) {
  const contexto = verContextoOrden(auth);
  return {unit_id: u.id, unit_code: u.code, order_id: u.order_id, folio: u.folio, prioridad: u.priority, estado: u.status, calidad: u.quality_status,
    estacion_actual: {code: u.station_code, label: u.station_label, nodo: u.node_label}, linea: {code: u.line_code, label: u.line_label},
    trabajo: u.work_name, cantidad: u.quantity, paciente: contexto ? u.patient_reference : null, dentista: contexto ? u.dentist_name : null,
    entregada_en: u.delivered_at, visitas: u.visitas, visitas_sin_registro: u.sin_registro, visitas_sin_destajo: u.sin_destajo, en_cuarentena: u.en_cuarentena};
}
function resumenUnidad(evals, mapa) {
  const vigentes = evals.filter(x => !x.h.voided);
  const pagables = vigentes.filter(x => x.e.outcome === 'pagable');
  const porPersona = new Map();
  for (const x of pagables) for (const l of x.e.lines) {
    const cur = porPersona.get(l.staff_id) ?? {...persona(mapa, l.staff_id), monto: [], trabajos: 0};
    cur.monto.push(l.amount); cur.trabajos += 1; porPersona.set(l.staff_id, cur);
  }
  return {
    registros: vigentes.length, anuladas: evals.length - vigentes.length, pagables: pagables.length,
    no_pagables: vigentes.filter(x => x.e.outcome === 'excluida').length, incidencias: vigentes.filter(x => x.e.outcome === 'incidencia').length,
    estimado: sumaTexto(pagables.flatMap(x => x.e.lines.map(l => l.amount))),
    responsables: [...new Set(vigentes.map(x => persona(mapa, x.h.responsible_staff_id).nombre))],
    por_persona: [...porPersona.values()].map(p => ({...p, monto: sumaTexto(p.monto)})).sort((a, b) => a.nombre.localeCompare(b.nombre)),
  };
}

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  // Evidencia de la participación (archivos). Subir o retirar evidencia es un hecho versionado de la participación;
  // una participación liquidada ya no cambia su evidencia.
  registrarEntidadArchivo('participacion_destajo', {modulo: 'destajo', leer: ['destajo.leer', 'nomina.leer', 'destajo.registrar'], subir: REGISTRAR, retirar: REGISTRAR,
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM piecework_participations WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1,
    alCambiar: async (c, cfg, {entityId, actor, accion, fileName}) => {
      const p = (await c.query('SELECT revision FROM piecework_participations WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [cfg.labId, entityId])).rows[0];
      const liquidada = (await c.query(`SELECT 1 FROM piecework_participations p WHERE p.laboratory_id=$1 AND p.id=$2 AND NOT ${NO_LIQUIDADA}`, [cfg.labId, entityId])).rowCount;
      if (liquidada) fail(409, 'PARTICIPACION_LIQUIDADA', 'la participación ya forma parte de un periodo aprobado; su evidencia no cambia');
      const next = p.revision + 1;
      await conGuardas(() => c.query(`INSERT INTO piecework_participation_versions(laboratory_id,participation_id,revision,responsible_staff_id,collaborators,complexity,
        evidence_declared,completeness,units,units_declared,work_minutes,marks,voided,source,reason,actor_id)
        SELECT laboratory_id,participation_id,$3,responsible_staff_id,collaborators,complexity,evidence_declared,completeness,units,units_declared,work_minutes,marks,voided,'evidencia',$4,$5
        FROM piecework_participation_versions WHERE laboratory_id=$1 AND participation_id=$2 AND revision=$6`,
      [cfg.labId, entityId, next, `Evidencia ${{subido: 'adjuntada', retirado: 'retirada'}[accion] ?? accion}: ${fileName}`.slice(0, 500), actor, p.revision]));
      await c.query('UPDATE piecework_participations SET revision=$3 WHERE laboratory_id=$1 AND id=$2', [cfg.labId, entityId, next]);
    },
  });

  // ── Lecturas de Producción → Destajo ─────────────────────────────────────────────────────────────────────────
  read('/api/v1/destajo/unidades', VER_REGISTRO, async (c, req, auth) => {
    const q = parse(z.strictObject({filtro: z.enum(['todas', 'pagables', 'no_pagables', 'sin_registro', 'incidencias']).optional().default('todas'),
      dias_entregadas: z.coerce.number().int().min(0).max(365).optional().default(30), cursor: cursorParam, limit: limitParam(200, 100)}), req.query ?? {});
    const codec = cursorFor({ruta: 'destajo.unidades', filtro: q.filtro, dias: q.dias_entregadas});
    const desde = codec.decode(q.cursor, [/^[0-9]{1,19}$/]);
    const units = (await c.query(`${UNIDAD_SQL} WHERE pu.laboratory_id=$1
      AND EXISTS(SELECT 1 FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type='salida')
      AND (pu.status IN ('en_flujo','lista') OR coalesce(pu.delivered_at,pu.cancelled_at)>clock_timestamp()-make_interval(days=>$2)) ORDER BY pu.unit_number DESC`, [config.labId, q.dias_entregadas])).rows;
    const lista = units.length ? await hechos(c, config, 'p.unit_id=ANY($3::uuid[])', [units.map(u => u.id)]) : [];
    const evals = await estimar(c, config, lista);
    const mapa = await personal(c, config, idsDe(lista));
    const porUnidad = new Map(units.map(u => [u.id, []]));
    lista.forEach((h, i) => porUnidad.get(h.unit_id).push({h, e: evals[i]}));
    const montos = verMontos(auth);
    const filas = units.map(u => {
      const r = resumenUnidad(porUnidad.get(u.id), mapa);
      return {...vistaUnidad(u, auth), unit_number: u.unit_number, destajo: montos ? r : sinMontosResumen(r)};
    });
    const total = {
      unidades: filas.length, estimado_total: montos ? sumaTexto(filas.map(f => f.destajo.estimado)) : null,
      registros: filas.reduce((a, f) => a + f.destajo.registros, 0), pagables: filas.reduce((a, f) => a + f.destajo.pagables, 0),
      no_pagables: filas.reduce((a, f) => a + f.destajo.no_pagables, 0), incidencias: filas.reduce((a, f) => a + f.destajo.incidencias, 0),
      visitas_sin_registro: filas.reduce((a, f) => a + f.visitas_sin_registro, 0),
      unidades_sin_registro: filas.filter(f => f.visitas - f.visitas_sin_destajo > 0 && f.destajo.registros === 0 && f.destajo.anuladas === 0).length,
      visitas_sin_destajo: filas.reduce((a, f) => a + f.visitas_sin_destajo, 0),
    };
    const filtro = {todas: () => true, pagables: f => f.destajo.pagables > 0, no_pagables: f => f.destajo.no_pagables > 0,
      sin_registro: f => f.visitas_sin_registro > 0, incidencias: f => f.destajo.incidencias > 0}[q.filtro];
    const visibles = filas.filter(filtro).filter(f => !desde || BigInt(f.unit_number) < BigInt(desde[0]));
    const items = visibles.slice(0, q.limit);
    return {items: items.map(({unit_number, ...f}) => f), next_cursor: visibles.length > q.limit ? codec.encode([items.at(-1).unit_number]) : null, resumen: total,
      filtrados: filas.filter(filtro).length, montos_visibles: montos};
  });

  read('/api/v1/destajo/unidades/:id', VER_REGISTRO, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const u = (await c.query(`${UNIDAD_SQL} WHERE pu.laboratory_id=$1 AND pu.id=$2`, [config.labId, id])).rows[0];
    if (!u) throw new ApiError(404, 'NO_ENCONTRADO');
    const visitas = (await c.query(`SELECT e.id AS visita_id,e.seq,${isoText('e.at')} AS at,(e.at AT TIME ZONE $3)::date::text AS fecha,e.from_node AS node_ordinal,
      n.node_code,n.label AS node_label,s.code AS station_code,s.label AS station_label,
      row_number() OVER (PARTITION BY e.from_node ORDER BY e.seq)::int AS visita_numero,
      tech.display_name AS tecnico,u.display_name AS registrado_por,p.id AS participation_id,q.error AS cuarentena,${ORIGEN_VISITA('e')} AS sin_destajo
      FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
      LEFT JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,e.from_node)
      LEFT JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
      LEFT JOIN staff_members tech ON (tech.laboratory_id,tech.id)=(e.laboratory_id,e.technician_staff_id)
      JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
      LEFT JOIN piecework_participations p ON (p.laboratory_id,p.source_event_id)=(e.laboratory_id,e.id)
      LEFT JOIN piecework_quarantine q ON (q.laboratory_id,q.event_id)=(e.laboratory_id,e.id)
      WHERE e.laboratory_id=$1 AND e.unit_id=$2 AND e.type='salida' ORDER BY e.seq`, [config.labId, id, config.laboratoryTimezone])).rows;
    const lista = await hechos(c, config, 'p.unit_id=$3', [id]);
    const evals = await estimar(c, config, lista);
    const mapa = await personal(c, config, idsDe(lista));
    const reglasEmp = (await currentSettings(c, config, 'destajo.reglas_empleado'))?.payload ?? null;
    const montos = verMontos(auth);
    const porId = new Map(lista.map((h, i) => {
      const p = vistaParticipacion(h, evals[i], mapa, reglasEmp);
      return [h.id, montos ? p : sinMontosParticipacion(p)];
    }));
    const resumen = resumenUnidad(lista.map((h, i) => ({h, e: evals[i]})), mapa);
    return {
      unidad: vistaUnidad(u, auth),
      visitas: visitas.map(v => ({visita_id: v.visita_id, seq: v.seq, salida_en: v.at, fecha: v.fecha, nodo: {ordinal: v.node_ordinal, code: v.node_code, label: v.node_label},
        cantidad_trabajo: u.quantity,
        estacion: {code: v.station_code, label: v.station_label}, visita_numero: v.visita_numero, reproceso: v.visita_numero > 1, tecnico: v.tecnico,
        registrado_por: v.registrado_por, cuarentena: v.participation_id ? null : v.cuarentena,
        sin_destajo: v.sin_destajo ? {origen: v.sin_destajo, texto: SIN_DESTAJO[v.sin_destajo]} : null,
        participacion: v.participation_id ? porId.get(v.participation_id) : null})),
      destajo: montos ? resumen : sinMontosResumen(resumen),
      puede_registrar: labScope(auth, 'destajo.registrar'),
      montos_visibles: montos,
    };
  });

  read('/api/v1/destajo/participaciones/:id', VER_REGISTRO, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const lista = await hechos(c, config, 'p.id=$3', [id]);
    if (!lista.length) throw new ApiError(404, 'NO_ENCONTRADO');
    const versiones = (await c.query(`SELECT v.revision,v.responsible_staff_id,v.collaborators,v.complexity,v.evidence_declared,v.completeness,v.units::text AS units,
      v.work_minutes,v.marks,v.voided,v.source,v.reason,${isoText('v.created_at')} AS created_at,u.display_name AS actor
      FROM piecework_participation_versions v JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id)
      WHERE v.laboratory_id=$1 AND v.participation_id=$2 ORDER BY v.revision DESC`, [config.labId, id])).rows;
    const mapa = await personal(c, config, [...idsDe(lista), ...versiones.flatMap(v => [v.responsible_staff_id, ...v.collaborators.map(x => x.staff_id)])]);
    const [e] = await estimar(c, config, lista);
    const reglasEmp = (await currentSettings(c, config, 'destajo.reglas_empleado'))?.payload ?? null;
    const periodos = (await c.query(`SELECT per.code,per.label,per.status,i.run,i.outcome,i.reason,i.participation_revision,(per.current_run=i.run) AS vigente
      FROM payroll_run_items i JOIN payroll_periods per ON (per.laboratory_id,per.id)=(i.laboratory_id,i.period_id)
      WHERE i.laboratory_id=$1 AND i.participation_id=$2 ORDER BY per.starts_on DESC,i.run DESC`, [config.labId, id])).rows;
    const vista = vistaParticipacion(lista[0], e, mapa, reglasEmp);
    return {participacion: verMontos(auth) ? vista : sinMontosParticipacion(vista), montos_visibles: verMontos(auth),
      versiones: versiones.map(v => ({revision: String(v.revision), origen: v.source, motivo: v.reason, en: v.created_at, actor: v.actor,
        responsable: persona(mapa, v.responsible_staff_id), colaboradores: v.collaborators.map(x => ({...persona(mapa, x.staff_id), porcentaje: x.percent})),
        complejidad: v.complexity, evidencia: v.evidence_declared, completitud: v.completeness, unidades: v.units, tiempo_min: v.work_minutes,
        marcas: v.marks, anulada: v.voided})),
      calculos: periodos.map(r => ({periodo: r.code, etiqueta: r.label, estado: r.status, corrida: r.run, vigente: r.vigente, resultado: r.outcome, motivo: r.reason,
        version: String(r.participation_revision)}))};
  });

  read('/api/v1/destajo/personal', [...LEER_CATALOGOS, 'destajo.registrar'], async (c) => {
    const reglas = (await currentSettings(c, config, 'destajo.reglas_empleado'))?.payload ?? null;
    const items = (await c.query(`SELECT id,employee_code,display_name,position,operational_roles,specialties,active FROM staff_members
      WHERE laboratory_id=$1 ORDER BY active DESC,display_name`, [config.labId])).rows;
    return {aplicacion_reglas: reglas?.aplicacion ?? null,
      items: items.map(s => ({...s, regla: reglas?.reglas?.find(r => r.staff_id === s.id) ?? null}))};
  });

  // Configuración enriquecida para las vistas de Configuración → Nómina por destajo (la escritura es el comando genérico
  // POST /api/v1/configuracion/ajustes/:scope con el esquema de src/ajustes/destajo.js).
  read('/api/v1/destajo/configuracion', LEER_CATALOGOS, async (c, req, auth) => {
    const puede = permisos => permisos.some(p => labScope(auth, p));
    const ambitos = {};
    for (const scope of AMBITOS) {
      const def = ambito(scope);
      if (!puede(def.leer)) continue;
      const versiones = (await c.query(`SELECT v.revision::text AS revision,v.payload,v.reason,${isoText('v.created_at')} AS created_at,u.display_name AS actor
        FROM settings_versions v JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id) WHERE v.laboratory_id=$1 AND v.scope=$2 ORDER BY v.revision DESC LIMIT 50`,
      [config.labId, scope])).rows;
      const vigente = await currentSettings(c, config, scope);
      ambitos[scope] = {titulo: def.titulo, configurado: !!vigente, revision: vigente?.revision ?? '0', payload: vigente?.payload ?? null,
        puede_editar: puede(def.escribir),
        versiones: versiones.map(v => ({revision: v.revision, vigente_desde: v.payload?.vigente_desde ?? null, motivo: v.reason, en: v.created_at, actor: v.actor}))};
    }
    const estaciones = (await c.query('SELECT code,label,kind,ordinal,active FROM stations WHERE laboratory_id=$1 ORDER BY ordinal,code', [config.labId])).rows;
    const lineas = (await c.query('SELECT code,label,active FROM production_lines WHERE laboratory_id=$1 ORDER BY code', [config.labId])).rows;
    const nodos = (await c.query(`SELECT DISTINCT n.node_code,n.label,s.code AS station_code,pl.code AS line_code FROM route_nodes n
      JOIN route_versions v ON (v.laboratory_id,v.route_id,v.version)=(n.laboratory_id,n.route_id,n.version)
      JOIN production_routes r ON (r.laboratory_id,r.id)=(n.laboratory_id,n.route_id) JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE n.laboratory_id=$1 AND v.status='publicada'
      ORDER BY pl.code,s.code,n.node_code`, [config.labId])).rows;
    const staff = (await c.query('SELECT id,employee_code,display_name,position,specialties,active FROM staff_members WHERE laboratory_id=$1 ORDER BY display_name', [config.labId])).rows;
    return {ambitos, catalogos: {estaciones, lineas, nodos, personal: staff}};
  });

  // ── Comandos de Producción → Destajo ─────────────────────────────────────────────────────────────────────────
  async function validarContenido(c, {body, fecha, linea, estacion, anterior}) {
    const ids = [body.responsable_staff_id, ...body.colaboradores.map(x => x.staff_id)];
    if (new Set(ids).size !== ids.length) fail(422, 'COLABORADOR_INVALIDO', 'una persona aparece dos veces o el responsable también es colaborador');
    const mapa = await personal(c, config, ids);
    for (const sid of ids) {
      const s = mapa.get(sid);
      if (!s) fail(422, 'PERSONAL_INVALIDO', 'personal inexistente');
      const yaEstaba = anterior && (anterior.responsible_staff_id === sid || anterior.collaborators.some(x => x.staff_id === sid));
      if (!s.active && !yaEstaba) fail(422, 'PERSONAL_INVALIDO', `${s.display_name} está inactivo`);
    }
    const cfg = await configuracionCalculo(c, config);
    let defecto;
    const colaboradores = body.colaboradores.map(x => {
      if (x.porcentaje === undefined) {
        defecto ??= porcentajeColaboradorDefault(cfg, linea, fecha);
        if (defecto === null) fail(409, 'CONFIGURACION_PENDIENTE', 'sin porcentaje de colaborador por defecto vigente: indique el porcentaje');
      }
      return {staff_id: x.staff_id, percent: x.porcentaje ?? defecto};
    });
    if (colaboradores.reduce((a, x) => a + aEscala(x.percent), 0n) > aEscala('100')) fail(422, 'COLABORADOR_INVALIDO', 'la suma de porcentajes de colaboradores excede 100');
    const reglasEmp = (await currentSettings(c, config, 'destajo.reglas_empleado'))?.payload ?? null;
    if (reglasEmp?.aplicacion === 'bloquear') {
      const adv = advertencias({responsible_staff_id: body.responsable_staff_id, collaborators: colaboradores, station_code: estacion.code, station_label: estacion.label}, reglasEmp, mapa);
      if (adv.length) fail(422, 'REGLA_EMPLEADO', adv[0].mensaje);
    }
    return colaboradores;
  }
  const participacionReceipt = receiptFrom({operation_id: z.string(), participation_id: z.string(), participation_code: z.string(), revision: z.string(), anulada: z.boolean()});

  command('/api/v1/destajo/participaciones', {
    name: 'registrarParticipacion', permissions: REGISTRAR,
    schema: z.strictObject({visita_id: uuid, ...CONTENIDO}).refine(marcasUnicas, 'marca repetida'),
    receipt: participacionReceipt,
    execute: async ({client: c, auth, key, body}) => {
      const ev = (await c.query(`SELECT e.id,e.unit_id,e.type,e.from_node,e.from_station_id,e.seq,e.at,(e.at AT TIME ZONE $3)::date::text AS fecha,
        ${ORIGEN_VISITA('e')} AS sin_destajo,pu.order_id,pu.work_id,pu.line_id,pu.route_id,pu.route_version,pl.code AS line_code,s.code AS station_code,s.label AS station_label,CASE WHEN o.capture_schema='captura-v1' THEN CASE WHEN wv.urgent IS TRUE THEN 'urgente' ELSE 'normal' END ELSE oa.priority END AS priority,
        wv.quantity::text AS quantity,pu.code AS unit_code
        FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
        JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
        LEFT JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
        JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
        JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        WHERE e.laboratory_id=$1 AND e.id=$2`, [config.labId, body.visita_id, config.laboratoryTimezone])).rows[0];
      if (!ev) fail(404, 'NO_ENCONTRADO', 'visita inexistente');
      if (ev.type !== 'salida' || ev.from_node === null || !ev.from_station_id) fail(422, 'VISITA_INVALIDA', 'solo se registra el trabajo de una estación ya completada');
      // AUD-08: la visita que nace de un adelanto o de una corrección de ubicación no genera destajo (062 lo repite en la base).
      if (ev.sin_destajo) fail(422, 'VISITA_SIN_DESTAJO', SIN_DESTAJO[ev.sin_destajo]);
      if ((await c.query('SELECT 1 FROM piecework_participations WHERE laboratory_id=$1 AND source_event_id=$2', [config.labId, ev.id])).rowCount) {
        fail(409, 'PARTICIPACION_EXISTENTE', 'la visita ya tiene participación: corríjala');
      }
      // H-08 (REQ-03): un trabajo parcial se paga por las unidades hechas; sin ellas se pagaría completo.
      if (body.completitud === 'parcial' && body.unidades === undefined) fail(422, 'UNIDADES_REQUERIDAS', 'un trabajo parcial exige las unidades hechas');
      const colaboradores = await validarContenido(c, {body, fecha: ev.fecha, linea: ev.line_code, estacion: {code: ev.station_code, label: ev.station_label}});
      const visita = (await c.query(`SELECT count(*)::int+1 AS n FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='salida' AND from_node=$3 AND seq<$4`,
        [config.labId, ev.unit_id, ev.from_node, ev.seq])).rows[0].n;
      const id = randomUUID();
      const row = await conGuardas(async () => {
        const r = (await c.query(`INSERT INTO piecework_participations(laboratory_id,id,unit_id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,
          source_event_id,visit_number,work_at,priority,origin) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'registro') RETURNING code`,
        [config.labId, id, ev.unit_id, ev.order_id, ev.work_id, ev.line_id, ev.route_id, ev.route_version, ev.from_node, ev.from_station_id, ev.id, visita, ev.at, ev.priority])).rows[0];
        await c.query(`INSERT INTO piecework_participation_versions(laboratory_id,participation_id,revision,responsible_staff_id,collaborators,complexity,evidence_declared,
          completeness,units,units_declared,work_minutes,marks,voided,source,reason,actor_id,operation_id) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,false,'registro',$12,$13,$14)`,
        [config.labId, id, body.responsable_staff_id, JSON.stringify(colaboradores), body.complejidad, body.evidencia, body.completitud, body.unidades ?? ev.quantity,
          body.unidades !== undefined, body.tiempo_min, body.marcas, body.motivo, auth.user_id, key]);
        return r;
      });
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'destajo', entity: 'participacion', entityId: id, action: 'participacion_registrada',
        data: {code: row.code, unit: ev.unit_code, station: ev.station_code, visita_id: ev.id, motivo: body.motivo}});
      return {status: 201, result: {operation_id: key, participation_id: id, participation_code: row.code, revision: '1', anulada: false}};
    },
  });

  command('/api/v1/destajo/participaciones/:id/correccion', {
    name: 'corregirParticipacion', params: idParam, permissions: REGISTRAR,
    schema: z.strictObject({expected_revision: revision, anulada: z.boolean().optional().default(false), ...CONTENIDO}).refine(marcasUnicas, 'marca repetida'),
    receipt: participacionReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = (await c.query(`SELECT p.id,p.code,p.revision,p.line_id,pl.code AS line_code,s.code AS station_code,s.label AS station_label,(p.work_at AT TIME ZONE $3)::date::text AS fecha,
        wv.quantity::text AS quantity
        FROM piecework_participations p JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(p.laboratory_id,p.line_id)
        JOIN stations s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.station_id)
        JOIN works w ON (w.laboratory_id,w.id)=(p.laboratory_id,p.work_id)
        JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        WHERE p.laboratory_id=$1 AND p.id=$2 FOR UPDATE OF p`,
      [config.labId, params.id, config.laboratoryTimezone])).rows[0];
      if (!p) fail(404, 'NO_ENCONTRADO');
      if (String(p.revision) !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la participación cambió (revisión vigente ${p.revision})`);
      if ((await c.query(`SELECT 1 FROM piecework_participations p WHERE p.laboratory_id=$1 AND p.id=$2 AND NOT ${NO_LIQUIDADA}`, [config.labId, p.id])).rowCount) {
        fail(409, 'PARTICIPACION_LIQUIDADA', 'ya forma parte de un periodo aprobado: registre la diferencia como ajuste del periodo abierto');
      }
      const anterior = (await c.query(`SELECT responsible_staff_id,collaborators,completeness,units::text AS units,units_declared,voided FROM piecework_participation_versions
        WHERE laboratory_id=$1 AND participation_id=$2 AND revision=$3`, [config.labId, p.id, p.revision])).rows[0];
      // H-08: pasar a parcial exige las unidades hechas; un parcial que ya las tenía declaradas las conserva si no llegan.
      if (!body.anulada && body.completitud === 'parcial' && body.unidades === undefined && (anterior.completeness !== 'parcial' || !anterior.units_declared)) {
        fail(422, 'UNIDADES_REQUERIDAS', 'un trabajo parcial exige las unidades hechas');
      }
      const colaboradores = await validarContenido(c, {body, fecha: p.fecha, linea: p.line_code, estacion: {code: p.station_code, label: p.station_label}, anterior});
      // Unidades de la versión nueva: las que lleguen, declaradas. Sin ellas, un parcial conserva las que ya tenía declaradas
      // (pasar a parcial sin unidades se rechazó arriba) y una «completa» se paga por la cantidad VIGENTE del trabajo, sin
      // declarar, como en el registro: nunca hereda las unidades de un parcial anterior (R20).
      const [unidadesNuevas, declaradas] = body.unidades !== undefined ? [body.unidades, true]
        : body.completitud === 'completa' ? [p.quantity, false] : [anterior.units, anterior.units_declared];
      const next = p.revision + 1;
      await conGuardas(() => c.query(`INSERT INTO piecework_participation_versions(laboratory_id,participation_id,revision,responsible_staff_id,collaborators,complexity,
        evidence_declared,completeness,units,units_declared,work_minutes,marks,voided,source,reason,actor_id,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'correccion',$14,$15,$16)`,
      [config.labId, p.id, next, body.responsable_staff_id, JSON.stringify(colaboradores), body.complejidad, body.evidencia, body.completitud,
        unidadesNuevas, declaradas, body.tiempo_min, body.marcas, body.anulada, body.motivo, auth.user_id, key]));
      await c.query('UPDATE piecework_participations SET revision=$3 WHERE laboratory_id=$1 AND id=$2', [config.labId, p.id, next]);
      const accion = body.anulada && !anterior.voided ? 'participacion_anulada' : !body.anulada && anterior.voided ? 'participacion_restaurada' : 'participacion_corregida';
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'destajo', entity: 'participacion', entityId: p.id, action: accion,
        data: {code: p.code, revision: String(next), motivo: body.motivo}});
      return {status: 200, result: {operation_id: key, participation_id: p.id, participation_code: p.code, revision: String(next), anulada: body.anulada}};
    },
  });

  // ── Finanzas → Nómina productiva: lecturas ──────────────────────────────────────────────────────────────────
  const PERIODOS_SQL = `SELECT p.id,p.code,p.label,p.starts_on::text AS desde,p.ends_on::text AS hasta,p.status,p.current_run,p.revision::text AS revision,
    ${isoText('p.opened_at')} AS abierto_en,${isoText('p.review_at')} AS revision_en,${isoText('p.approved_at')} AS aprobado_en,${isoText('p.paid_at')} AS pagado_en,
    uo.display_name AS abierto_por,ur.display_name AS revision_por,ua.display_name AS aprobado_por,
    ${isoText('p.cancelled_at')} AS cancelado_en,uk.display_name AS cancelado_por,p.cancel_reason AS motivo_cancelacion,
    r.participations,r.payable,r.excluded,r.incidents,r.lines,${isoText('r.calculated_at')} AS calculado_en,uc.display_name AS calculado_por,
    coalesce(r.total,0)::numeric(14,4)::text AS estimado,
    (SELECT coalesce(sum(a.amount),0) FROM payroll_adjustments a WHERE a.laboratory_id=p.laboratory_id AND a.period_id=p.id)::numeric(14,4)::text AS ajustes,
    (coalesce(r.total,0)+(SELECT coalesce(sum(a.amount),0) FROM payroll_adjustments a WHERE a.laboratory_id=p.laboratory_id AND a.period_id=p.id))::numeric(14,4)::text AS total,
    (SELECT count(*) FROM payroll_payments pp WHERE pp.laboratory_id=p.laboratory_id AND pp.period_id=p.id AND pp.reversed_at IS NULL)::int AS pagos,
    (SELECT count(*) FROM payroll_payments pp WHERE pp.laboratory_id=p.laboratory_id AND pp.period_id=p.id AND pp.reversed_at IS NOT NULL)::int AS pagos_reversados,
    (SELECT count(*) FROM (SELECT l.staff_id FROM payroll_lines l WHERE l.laboratory_id=p.laboratory_id AND l.period_id=p.id AND l.run=p.current_run
      UNION SELECT a.staff_id FROM payroll_adjustments a WHERE a.laboratory_id=p.laboratory_id AND a.period_id=p.id) x)::int AS empleados,
    us.display_name AS solicitud_por,${isoText('cs.requested_at')} AS solicitud_en,cs.reason AS solicitud_motivo,
    (SELECT u.display_name FROM payroll_cancellation_requests ca JOIN users u ON (u.laboratory_id,u.id)=(ca.laboratory_id,ca.requested_by)
      WHERE ca.laboratory_id=p.laboratory_id AND ca.period_id=p.id AND ca.status='autorizada' LIMIT 1) AS cancelacion_solicitada_por
    FROM payroll_periods p LEFT JOIN payroll_runs r ON (r.laboratory_id,r.period_id,r.run)=(p.laboratory_id,p.id,p.current_run)
    JOIN users uo ON (uo.laboratory_id,uo.id)=(p.laboratory_id,p.opened_by) LEFT JOIN users ur ON (ur.laboratory_id,ur.id)=(p.laboratory_id,p.review_by)
    LEFT JOIN users ua ON (ua.laboratory_id,ua.id)=(p.laboratory_id,p.approved_by) LEFT JOIN users uc ON (uc.laboratory_id,uc.id)=(r.laboratory_id,r.calculated_by)
    LEFT JOIN users uk ON (uk.laboratory_id,uk.id)=(p.laboratory_id,p.cancelled_by)
    LEFT JOIN payroll_cancellation_requests cs ON (cs.laboratory_id,cs.period_id)=(p.laboratory_id,p.id) AND cs.status='pendiente'
    LEFT JOIN users us ON (us.laboratory_id,us.id)=(cs.laboratory_id,cs.requested_by)`;
  // AUD-23: una solicitud de cancelación pendiente (el periodo queda en pausa) y, en un periodo cancelado por autorización, quién la pidió.
  const vistaPeriodo = p => ({id: p.id, period_code: p.code, etiqueta: p.label, desde: p.desde, hasta: p.hasta, estado: p.status, revision: p.revision,
    corrida: p.current_run === null ? null : String(p.current_run), abierto_en: p.abierto_en, abierto_por: p.abierto_por, revision_en: p.revision_en,
    revision_por: p.revision_por, aprobado_en: p.aprobado_en, aprobado_por: p.aprobado_por, pagado_en: p.pagado_en,
    cancelado_en: p.cancelado_en, cancelado_por: p.cancelado_por, motivo_cancelacion: p.motivo_cancelacion,
    cancelacion_solicitada: p.solicitud_por ? {por: p.solicitud_por, en: p.solicitud_en, motivo: p.solicitud_motivo} : null,
    cancelado_a_solicitud_de: p.cancelacion_solicitada_por,
    calculo: p.current_run === null ? null : {calculado_en: p.calculado_en, calculado_por: p.calculado_por, participaciones: p.participations, pagables: p.payable,
      excluidas: p.excluded, incidencias: p.incidents, lineas: p.lines},
    estimado: p.estimado, ajustes: p.ajustes, total: p.total, empleados: p.empleados, pagos: p.pagos, pagos_reversados: p.pagos_reversados});
  // Estado del corte (empleado × periodo): el del periodo, salvo el pago registrado; con total ≤ 0 en un periodo aprobado
  // no hay pago (saldo negativo explícito; su arrastre es decisión pendiente).
  // Un periodo cancelado (AUD-08) no se paga: sus cortes quedan «cancelado».
  const estadoCorte = (periodoEstado, t) => (t.payment_id ? 'pagado' : periodoEstado === 'cancelado' ? 'cancelado' : periodoEstado === 'abierto' ? 'pendiente'
    : periodoEstado === 'en_revision' ? 'en-revision'
    : aEscala(t.total) <= 0n ? 'sin-pago' : periodoEstado === 'aprobado' ? 'aprobado' : 'pagado');
  // AUD-23: con una solicitud de cancelación pendiente el periodo queda en pausa (sin cálculo, ajustes ni envío a revisión); la
  // autoriza otra persona (también quien la pidió si la regla está apagada) y la retira quien la pidió.
  // AUD-30: con la regla encendida tampoco la autoriza quien tiene ajustes en su propia ficha (`fichaPropia`, cuántos). AUD-29: la
  // rechaza con motivo otra persona que prepara la nómina (con ajustes en su ficha o sin ellos); quien la pidió, no: la retira.
  const acciones = (auth, p, totales = [], {solicitud = null, reglaCancelacion = true, fichaPropia = 0} = {}) => {
    const preparar = labScope(auth, 'nomina.aprobar'), pagar = labScope(auth, 'nomina.pagar');
    const pausa = !!solicitud, propia = solicitud?.requested_by === auth.user_id;
    return {calcular: preparar && p.status === 'abierto' && !pausa, enviar_revision: preparar && p.status === 'abierto' && p.current_run !== null && !pausa,
      reabrir: preparar && p.status === 'en_revision', aprobar: preparar && p.status === 'en_revision',
      ajustar: preparar && ['abierto', 'en_revision'].includes(p.status) && !pausa,
      // AUD-08: un periodo abierto (sin pagos) se cancela con motivo.
      cancelar: preparar && p.status === 'abierto' && !pausa,
      autorizar_cancelacion: preparar && pausa && (!reglaCancelacion || (!propia && !fichaPropia)),
      rechazar_cancelacion: preparar && pausa && !propia,
      retirar_cancelacion: preparar && pausa && propia,
      pagar: pagar && p.status === 'aprobado' && totales.some(t => aEscala(t.total) > 0n && !t.payment_id),
      cerrar_pagado: pagar && p.status === 'aprobado'};
  };

  read('/api/v1/nomina/periodos', LEER_NOMINA, async (c, req, auth) => {
    const rows = (await c.query(`${PERIODOS_SQL} WHERE p.laboratory_id=$1 ORDER BY p.starts_on DESC`, [config.labId])).rows;
    const ultimo = await ultimoHasta(c, config);
    const hoy = (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
    return {items: rows.map(vistaPeriodo), hoy, ultimo_hasta: ultimo,
      puede_abrir: labScope(auth, 'nomina.aprobar') && !rows.some(r => ['abierto', 'en_revision'].includes(r.status))};
  });

  read('/api/v1/nomina/resumen', LEER_NOMINA, async (c) => {
    const curso = (await c.query(`${PERIODOS_SQL} WHERE p.laboratory_id=$1 AND p.status IN ('abierto','en_revision')`, [config.labId])).rows[0] ?? null;
    const pendientes = (await c.query(`WITH t AS (SELECT p.id,l.staff_id,sum(l.amount) AS lineas FROM payroll_periods p
        JOIN payroll_lines l ON (l.laboratory_id,l.period_id,l.run)=(p.laboratory_id,p.id,p.current_run) WHERE p.laboratory_id=$1 AND p.status='aprobado' GROUP BY p.id,l.staff_id
      UNION ALL SELECT p.id,a.staff_id,sum(a.amount) FROM payroll_periods p JOIN payroll_adjustments a ON (a.laboratory_id,a.period_id)=(p.laboratory_id,p.id)
        WHERE p.laboratory_id=$1 AND p.status='aprobado' GROUP BY p.id,a.staff_id),
      e AS (SELECT id,staff_id,sum(lineas) AS total FROM t GROUP BY id,staff_id)
      SELECT count(*)::int AS n,coalesce(sum(e.total),0)::numeric(14,4)::text AS monto FROM e
      WHERE e.total>0 AND NOT EXISTS(SELECT 1 FROM payroll_payments pp WHERE pp.laboratory_id=$1 AND pp.period_id=e.id AND pp.staff_id=e.staff_id AND pp.reversed_at IS NULL)`,
    [config.labId])).rows[0];
    return {periodo_en_curso: curso ? vistaPeriodo(curso) : null, pagos_pendientes: pendientes.n, monto_pendiente: pendientes.monto};
  });

  read('/api/v1/nomina/periodos/:id', LEER_NOMINA, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const row = (await c.query(`${PERIODOS_SQL} WHERE p.laboratory_id=$1 AND p.id=$2`, [config.labId, id])).rows[0];
    if (!row) throw new ApiError(404, 'NO_ENCONTRADO');
    const p = await periodo(c, config, id);
    const totales = await totalesPeriodo(c, config, p);
    const incidencias = p.current_run === null ? [] : (await c.query(`SELECT i.participation_id,x.code AS participation_code,pu.code AS unit_code,oa.folio,s.label AS estacion,
      n.label AS nodo,pl.label AS linea,i.work_date::text AS fecha_trabajo,i.reason AS motivo,i.detail AS detalle
      FROM payroll_run_items i JOIN piecework_participations x ON (x.laboratory_id,x.id)=(i.laboratory_id,i.participation_id)
      JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(x.laboratory_id,x.order_id)
      JOIN stations s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.station_id) JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(x.laboratory_id,x.line_id)
      JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(x.laboratory_id,x.route_id,x.route_version,x.node_ordinal)
      WHERE i.laboratory_id=$1 AND i.period_id=$2 AND i.run=$3 AND i.outcome='incidencia' ORDER BY i.work_date,x.participation_number LIMIT 500`,
    [config.labId, id, p.current_run])).rows;
    const excluidas = p.current_run === null ? [] : (await c.query(`SELECT reason AS motivo,count(*)::int AS n FROM payroll_run_items
      WHERE laboratory_id=$1 AND period_id=$2 AND run=$3 AND outcome='excluida' GROUP BY reason ORDER BY reason`, [config.labId, id, p.current_run])).rows
      .map(r => ({...r, detalle: MOTIVOS[r.motivo] ?? r.motivo}));
    const f = ['abierto', 'en_revision'].includes(p.status) ? await frescura(c, config, p) : null;
    const pol = await politicaNomina(c, config);
    const reglaCancelacion = reglaActiva(pol?.payload, 'separar_cancelacion_con_ajustes');
    const abierto = p.status === 'abierto';
    const solicitud = abierto ? await solicitudPendiente(c, config, p.id) : null;
    const aj = abierto ? await ajustesDeCancelacion(c, config, p.id, auth.user_id) : null;
    // AUD-29: sin solicitud pendiente, la última si quedó rechazada (con quién y por qué), en cualquier estado del periodo.
    const rechazada = solicitud ? null : await ultimaRechazada(c, config, p.id);
    const fichaPropia = aj?.en_ficha_propia ?? 0;
    const acc = acciones(auth, p, totales, {solicitud, reglaCancelacion, fichaPropia});
    return {periodo: vistaPeriodo(row), frescura: f, incidencias, excluidas,
      // AUD-09: estado de las reglas de cuatro ojos (cuáles están apagadas, desde qué versión de la política y con qué motivo).
      cuatro_ojos: estadoCuatroOjos(pol),
      // AUD-23: si cancelarlo ahora lo autorizaría otra persona (visto por quien consulta: ajustes de otra persona o en su ficha) y
      // la solicitud pendiente, si la hay (mientras tanto el periodo está en pausa).
      // AUD-30: si quien consulta la rechazaría pero no la autoriza por tener ajustes en su propia ficha (cuántos), para explicarlo;
      // AUD-29: la última solicitud rechazada, con su motivo.
      cancelacion: {requiere_autorizacion: !solicitud && !!aj?.exigen && reglaCancelacion,
        ajustes: aj && {total: aj.total, de_otros: aj.de_otros, en_ficha_propia: aj.en_ficha_propia},
        solicitud: solicitud && {id: solicitud.id, por: solicitud.solicitada_por, en: solicitud.solicitada_en, motivo: solicitud.motivo,
          propia: solicitud.requested_by === auth.user_id},
        autorizacion_bloqueada: acc.rechazar_cancelacion && !acc.autorizar_cancelacion ? {ajustes_en_ficha_propia: fichaPropia} : null,
        rechazada: rechazada && {id: rechazada.id, por: rechazada.rechazada_por, en: rechazada.rechazada_en, motivo: rechazada.motivo,
          solicitada_por: rechazada.solicitada_por, solicitada_en: rechazada.solicitada_en, motivo_solicitud: rechazada.motivo_solicitud}},
      empleados: totales.map(t => ({staff_id: t.staff_id, codigo: t.employee_code, nombre: t.display_name, puesto: t.position, activo: t.active,
        trabajos: t.trabajos, ajustes_registrados: t.ajustes_registrados, estimado: t.lineas, ajustes: t.ajustes, total: t.total,
        estado: estadoCorte(p.status, t), pagos_reversados: t.pagos_reversados,
        pago: t.payment_id ? {id: t.payment_id, folio: t.payment_folio, monto: t.payment_amount, fecha: t.paid_on, metodo: t.payment_method} : null})),
      acciones: acc};
  });

  read('/api/v1/nomina/periodos/:id/empleados/:staffId', LEER_NOMINA, async (c, req, auth) => {
    const {id, staffId} = parse(z.strictObject({id: uuid, staffId: uuid}), req.params);
    const p = await periodo(c, config, id);
    const staff = (await c.query('SELECT id,employee_code,display_name,position,active FROM staff_members WHERE laboratory_id=$1 AND id=$2', [config.labId, staffId])).rows[0];
    if (!staff) throw new ApiError(404, 'NO_ENCONTRADO');
    const totales = await totalesPeriodo(c, config, p);
    const t = totales.find(x => x.staff_id === staffId) ?? {lineas: '0.0000', ajustes: '0.0000', total: '0.0000', trabajos: 0, payment_id: null};
    const lineas = p.current_run === null ? [] : (await c.query(`SELECT l.participation_id,x.code AS participation_code,pu.code AS unit_code,oa.folio,s.label AS estacion,
      n.label AS nodo,pl.label AS linea,i.work_date::text AS fecha_trabajo,v.units::text AS unidades,v.work_minutes AS tiempo_min,v.completeness AS completitud,
      x.visit_number AS visita_numero,l.role AS rol,l.share_pct::text AS porcentaje,i.rate::text AS tarifa,i.multiplier::text AS multiplicador,i.complexity AS complejidad,
      i.station_amount::text AS monto_estacion,l.gross::text AS bruto,l.adjustments AS ajustes,l.adjustment_pct::text AS ajuste_pct,l.amount::text AS monto,
      l.rounding AS redondeo,i.participation_revision::text AS version,i.settings AS configuracion
      FROM payroll_lines l JOIN payroll_run_items i ON (i.laboratory_id,i.period_id,i.run,i.participation_id)=(l.laboratory_id,l.period_id,l.run,l.participation_id)
      JOIN piecework_participations x ON (x.laboratory_id,x.id)=(l.laboratory_id,l.participation_id)
      JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(i.laboratory_id,i.participation_id,i.participation_revision)
      JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(x.laboratory_id,x.order_id)
      JOIN stations s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.station_id) JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(x.laboratory_id,x.line_id)
      JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(x.laboratory_id,x.route_id,x.route_version,x.node_ordinal)
      WHERE l.laboratory_id=$1 AND l.period_id=$2 AND l.run=$3 AND l.staff_id=$4 ORDER BY i.work_date,x.participation_number`,
    [config.labId, id, p.current_run, staffId])).rows;
    const ajustes = (await c.query(`SELECT a.id,a.amount::text AS monto,a.reason AS motivo,${isoText('a.created_at')} AS en,u.display_name AS registrado_por,
      cp.code AS corrige_codigo,cp.label AS corrige_etiqueta
      FROM payroll_adjustments a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.created_by)
      LEFT JOIN payroll_periods cp ON (cp.laboratory_id,cp.id)=(a.laboratory_id,a.corrects_period_id)
      WHERE a.laboratory_id=$1 AND a.period_id=$2 AND a.staff_id=$3 ORDER BY a.created_at`, [config.labId, id, staffId])).rows;
    // AUD-08: los pagos reversados se conservan (sin borrarse) con quién, cuándo y por qué.
    const reversados = (await c.query(`SELECT pp.id,pp.folio,pp.amount::text AS monto,pp.paid_on::text AS fecha,pp.method AS metodo,ur.display_name AS registrado_por,
      ${isoText('pp.reversed_at')} AS reversado_en,uv.display_name AS reversado_por,pp.reversal_reason AS motivo
      FROM payroll_payments pp JOIN users ur ON (ur.laboratory_id,ur.id)=(pp.laboratory_id,pp.recorded_by) JOIN users uv ON (uv.laboratory_id,uv.id)=(pp.laboratory_id,pp.reversed_by)
      WHERE pp.laboratory_id=$1 AND pp.period_id=$2 AND pp.staff_id=$3 AND pp.reversed_at IS NOT NULL ORDER BY pp.reversed_at`, [config.labId, id, staffId])).rows;
    const registradoPor = t.payment_id ? (await c.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [config.labId, t.payment_recorded_by])).rows[0]?.display_name ?? null : null;
    // AUD-23: con una solicitud de cancelación pendiente el periodo está en pausa (no se ajusta). Quien la pidió (y, AUD-30, quien
    // tiene ajustes en su propia ficha) solo la autoriza con la regla apagada, como en la lectura del periodo.
    const solicitud = p.status === 'abierto' ? await solicitudPendiente(c, config, p.id) : null;
    const reglaCancelacion = !solicitud || reglaActiva((await politicaNomina(c, config))?.payload, 'separar_cancelacion_con_ajustes');
    const fichaPropia = solicitud ? (await ajustesDeCancelacion(c, config, p.id, auth.user_id)).en_ficha_propia : 0;
    return {periodo: {id: p.id, period_code: p.code, etiqueta: p.label, estado: p.status, revision: p.revision, desde: p.starts_on, hasta: p.ends_on,
      cancelacion_pendiente: !!solicitud},
      empleado: {staff_id: staff.id, codigo: staff.employee_code, nombre: staff.display_name, puesto: staff.position, activo: staff.active},
      estado: estadoCorte(p.status, t), estimado: t.lineas, ajustes_total: t.ajustes, total: t.total, trabajos: t.trabajos,
      pago: t.payment_id ? {id: t.payment_id, folio: t.payment_folio, monto: t.payment_amount, fecha: t.paid_on, metodo: t.payment_method, registrado_por: registradoPor} : null,
      pagos_reversados: reversados,
      lineas, ajustes: ajustes.map(({corrige_codigo, corrige_etiqueta, ...a}) => ({...a, corrige: corrige_codigo ? {period_code: corrige_codigo, etiqueta: corrige_etiqueta} : null})),
      acciones: {...acciones(auth, p, totales, {solicitud, reglaCancelacion, fichaPropia}), pagar: labScope(auth, 'nomina.pagar') && p.status === 'aprobado' && !t.payment_id && aEscala(t.total) > 0n,
        reversar: labScope(auth, 'nomina.pagar') && ['aprobado', 'pagado'].includes(p.status) && !!t.payment_id}};
  });

  read('/api/v1/nomina/pagos', LEER_NOMINA, async (c, req) => {
    const q = parse(z.strictObject({periodo: uuid.optional(), cursor: cursorParam, limit: limitParam(100, 50)}), req.query ?? {});
    const codec = cursorFor({ruta: 'nomina.pagos', periodo: q.periodo});
    const after = codec.decode(q.cursor, [AT, ID]);
    const rows = (await c.query(`SELECT pp.id,pp.folio,pp.amount::text AS monto,pp.paid_on::text AS fecha,pp.method AS metodo,pp.reference AS referencia,
      ${isoText('pp.created_at')} AS registrado_en,${atText('pp.created_at')} AS cursor_at,sm.id AS staff_id,sm.display_name AS empleado,sm.employee_code AS codigo,
      per.id AS period_id,per.code AS period_code,per.label AS periodo,ua.display_name AS aprobado_por,ur.display_name AS registrado_por,
      ${isoText('pp.reversed_at')} AS reversado_en,uv.display_name AS reversado_por,pp.reversal_reason AS motivo_reverso
      FROM payroll_payments pp JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(pp.laboratory_id,pp.staff_id)
      JOIN payroll_periods per ON (per.laboratory_id,per.id)=(pp.laboratory_id,pp.period_id)
      LEFT JOIN users ua ON (ua.laboratory_id,ua.id)=(per.laboratory_id,per.approved_by) JOIN users ur ON (ur.laboratory_id,ur.id)=(pp.laboratory_id,pp.recorded_by)
      LEFT JOIN users uv ON (uv.laboratory_id,uv.id)=(pp.laboratory_id,pp.reversed_by)
      WHERE pp.laboratory_id=$1 AND ($2::uuid IS NULL OR pp.period_id=$2)
        AND ($3::timestamptz IS NULL OR (pp.created_at,pp.id)<($3::timestamptz,$4::uuid))
      ORDER BY pp.created_at DESC,pp.id DESC LIMIT $5`, [config.labId, q.periodo ?? null, after?.[0] ?? null, after?.[1] ?? null, q.limit + 1])).rows;
    const items = rows.slice(0, q.limit);
    return {items: items.map(({cursor_at, reversado_en, reversado_por, motivo_reverso, ...r}) => ({...r,
      reversado: reversado_en ? {en: reversado_en, por: reversado_por, motivo: motivo_reverso} : null})),
    next_cursor: rows.length > q.limit ? codec.encode([items.at(-1).cursor_at, items.at(-1).id]) : null};
  });

  // ── Nómina productiva: comandos ─────────────────────────────────────────────────────────────────────────────
  const periodoReceipt = receiptFrom({operation_id: z.string(), period_id: z.string(), period_code: z.string(), status: z.string(), revision: z.string()});
  const estadoActual = async (c, id) => (await c.query('SELECT code,status,revision::text AS revision FROM payroll_periods WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];

  command('/api/v1/nomina/periodos', {
    name: 'abrirPeriodoNomina', permissions: PREPARAR_NOMINA,
    schema: z.strictObject({desde: isoDate, hasta: isoDate, etiqueta: shortText(80)}),
    receipt: periodoReceipt,
    execute: async ({client: c, auth, key, body}) => {
      const r = await conGuardas(() => abrirPeriodo(c, config, {actor: auth.user_id, operation: key, desde: body.desde, hasta: body.hasta, etiqueta: body.etiqueta}));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: r.id, action: 'periodo_abierto',
        data: {code: r.code, desde: body.desde, hasta: body.hasta}});
      return {status: 201, result: {operation_id: key, period_id: r.id, period_code: r.code, status: 'abierto', revision: '1'}};
    },
  });

  command('/api/v1/nomina/periodos/:id/calculo', {
    name: 'calcularPeriodoNomina', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), period_id: z.string(), run: z.string(), participations: z.number(), payable: z.number(), excluded: z.number(),
      incidents: z.number(), lines: z.number(), total: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => calcularPeriodo(c, config, {periodo: p, actor: auth.user_id, operation: key}));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'periodo_calculado',
        data: {code: p.code, run: r.run, participations: String(r.participations), incidents: String(r.incidents), total: r.total}});
      return {status: 200, result: {operation_id: key, period_id: p.id, ...r, revision: (await estadoActual(c, p.id)).revision}};
    },
  });

  command('/api/v1/nomina/periodos/:id/revision', {
    name: 'enviarPeriodoRevision', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision}),
    receipt: periodoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      await enviarRevision(c, config, {periodo: p, actor: auth.user_id});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'periodo_en_revision', data: {code: p.code}});
      await notify(c, config, {kind: 'nomina.revision', module: 'nomina', title: `Nómina ${p.code} lista para revisión`, body: p.label, entity: 'periodo_nomina',
        entityId: p.id, audience: 'nomina.aprobar'});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, period_code: p.code, status: s.status, revision: s.revision}};
    },
  });

  command('/api/v1/nomina/periodos/:id/reapertura', {
    name: 'reabrirPeriodoNomina', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: periodoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      await reabrirPeriodo(c, config, {periodo: p});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'periodo_reabierto',
        data: {code: p.code, motivo: body.motivo}});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, period_code: p.code, status: s.status, revision: s.revision}};
    },
  });

  command('/api/v1/nomina/periodos/:id/ajustes', {
    name: 'registrarAjusteNomina', params: idParam, permissions: PREPARAR_NOMINA,
    // AUD-08: la corrección de un periodo aprobado es un ajuste en el periodo en curso que puede señalar el periodo que corrige.
    schema: z.strictObject({expected_revision: revision, staff_id: uuid, monto: montoConSigno, motivo: shortText(500), corrige_periodo_id: uuid.nullable().optional()}),
    receipt: receiptFrom({operation_id: z.string(), period_id: z.string(), adjustment_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const adj = await conGuardas(() => registrarAjuste(c, config, {periodo: p, actor: auth.user_id, operation: key, staffId: body.staff_id, monto: body.monto, motivo: body.motivo,
        corrigePeriodoId: body.corrige_periodo_id ?? null}));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'ajuste_registrado',
        data: {code: p.code, staff_id: body.staff_id, monto: body.monto, motivo: body.motivo, ...(adj.corrige ? {corrige: adj.corrige} : {}), ...auditoriaExcepciones(adj.excepciones)}});
      return {status: 201, result: {operation_id: key, period_id: p.id, adjustment_id: adj.id, revision: (await estadoActual(c, p.id)).revision}};
    },
  });

  command('/api/v1/nomina/periodos/:id/aprobacion', {
    name: 'aprobarPeriodoNomina', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision}),
    receipt: periodoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => aprobarPeriodo(c, config, {periodo: p, actor: auth.user_id}));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'periodo_aprobado',
        data: {code: p.code, ...auditoriaExcepciones(r.excepciones)}});
      await notify(c, config, {kind: 'nomina.aprobado', module: 'nomina', title: `Nómina ${p.code} aprobada`, body: `${p.label}: lista para registrar pagos`,
        entity: 'periodo_nomina', entityId: p.id, audience: 'nomina.pagar'});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, period_code: p.code, status: s.status, revision: s.revision}};
    },
  });

  command('/api/v1/nomina/periodos/:id/pagos', {
    name: 'registrarPagoNomina', params: idParam, permissions: PAGAR_NOMINA,
    schema: z.strictObject({expected_revision: revision, staff_ids: z.array(uuid).min(1).max(200).optional(), pagado_el: isoDate.optional(),
      metodo: z.enum(['transferencia', 'efectivo']), referencia: optionalText(120)})
      .refine(v => !v.staff_ids || new Set(v.staff_ids).size === v.staff_ids.length, 'empleado repetido'),
    receipt: receiptFrom({operation_id: z.string(), period_id: z.string(), status: z.string(), revision: z.string(), pendientes: z.number(),
      pagos: z.array(z.object({staff_id: z.string(), folio: z.string(), amount: z.string()}))}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => registrarPagos(c, config, {periodo: p, actor: auth.user_id, operation: key, staffIds: body.staff_ids ?? null,
        pagadoEl: body.pagado_el ?? null, metodo: body.metodo, referencia: body.referencia}));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'pagos_registrados',
        data: {code: p.code, pagos: r.pagos.map(x => x.folio).join(',') || 'ninguno', metodo: body.metodo, pagado: r.pagado, ...auditoriaExcepciones(r.excepciones)}});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, status: s.status, revision: s.revision, pendientes: r.pendientes, pagos: r.pagos}};
    },
  });

  // AUD-23: al surtir efecto una cancelación, aviso dirigido a cada persona que registró ajustes descartados (menos a quien cancela)
  // con el código del periodo y cuántos ajustes suyos se descartaron, sin montos. Devuelve a cuántas personas se avisó.
  async function avisarDescartados(c, p, registraron, quienCancela) {
    let avisados = 0;
    for (const x of registraron.filter(r => r.user_id !== quienCancela)) {
      const id = await notify(c, config, {kind: 'nomina.ajustes_descartados', severity: 'advertencia', module: 'nomina', title: `Nómina ${p.code} cancelada`,
        body: x.n === 1 ? `Se descartó 1 ajuste que registraste en ${p.code}. Si sigue vigente, regístralo en el periodo correcto.`
          : `Se descartaron ${x.n} ajustes que registraste en ${p.code}. Si siguen vigentes, regístralos en el periodo correcto.`,
        entity: 'periodo_nomina', entityId: p.id, audienceUserId: x.user_id});
      if (id) avisados += 1;
    }
    return avisados;
  }

  // AUD-48 (David, 2026-10-07): al autorizar, rechazar o retirar la solicitud de cancelación, su aviso «… solicitada» (AUD-31) queda
  // como leído para todos sus destinatarios (también el de una solicitud anterior del mismo periodo, que ya se resolvió) y sale otro a
  // la misma audiencia (de fábrica, aprobar nómina, sin quien la pidió, como el de la solicitud) y sin quien la resolvió, que ya lo
  // sabe: «La cancelación de NOM-… se autorizó / se rechazó / se retiró». Sin montos ni motivos (están en la franja del periodo y en
  // la bitácora). Su tipo tiene su regla en Configuración › Avisos (avisos-catalogo.js). Devuelve el id del aviso o null.
  async function avisarResolucion(c, p, solicitud, estado, auth) {
    await marcarLeidoParaTodos(c, config, {kind: 'nomina.cancelacion_solicitada', entity: 'periodo_nomina', entityId: p.id});
    const {verbo, cuerpo} = {
      autorizada: {verbo: 'se autorizó', cuerpo: `${auth.display_name} autorizó la cancelación de ${p.label} (${p.code}) que pidió ${solicitud.solicitada_por}: el periodo quedó cancelado.`},
      rechazada: {verbo: 'se rechazó', cuerpo: `${auth.display_name} rechazó la solicitud de ${solicitud.solicitada_por} para cancelar ${p.label} (${p.code}): el periodo sigue abierto.`},
      retirada: {verbo: 'se retiró', cuerpo: `${solicitud.solicitada_por} retiró su solicitud de cancelar ${p.label} (${p.code}): el periodo sigue abierto.`},
    }[estado];
    return notify(c, config, {kind: 'nomina.cancelacion_resuelta', module: 'nomina', title: `La cancelación de ${p.code} ${verbo}`, body: cuerpo,
      entity: 'periodo_nomina', entityId: p.id, audience: 'nomina.aprobar', exceptUserIds: [solicitud.requested_by, auth.user_id]});
  }

  // AUD-08: cancelar un periodo abierto (sin pagos), con motivo. Sus participaciones quedan libres para el periodo correcto.
  // AUD-23: con ajustes de otra persona (o en la ficha de quien cancela) solo queda la solicitud, que autoriza otra persona, y el
  // periodo en pausa; sin ellos (o con la regla apagada, que la auditoría deja escrita) la cancelación es directa.
  // AUD-31 (David, 2026-10-07): al quedar la solicitud, aviso en el panel a quienes pueden autorizarla (aprobar nómina; la regla
  // del aviso se configura en Configuración › Avisos), menos a quien la pidió. Sin montos ni el motivo (texto libre).
  command('/api/v1/nomina/periodos/:id/cancelacion', {
    name: 'cancelarPeriodoNomina', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), period_id: z.string(), period_code: z.string(), status: z.string(), revision: z.string(), cancelacion: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => cancelarPeriodo(c, config, {periodo: p, actor: auth.user_id, operation: key, motivo: body.motivo}));
      if (r.solicitud) {
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'cancelacion_solicitada',
          data: {code: p.code, motivo: body.motivo, solicitud: r.solicitud, ajustes: String(r.ajustes.total), ajustes_de_otros: String(r.ajustes.de_otros),
            ajustes_en_ficha_propia: String(r.ajustes.en_ficha_propia)}});
        await notify(c, config, {kind: 'nomina.cancelacion_solicitada', severity: 'advertencia', module: 'nomina', title: `Cancelación de la nómina ${p.code} solicitada`,
          body: `${auth.display_name} pidió cancelar ${p.label} (${p.code}). El periodo queda en pausa hasta que otra persona con permiso de aprobar la nómina `
            + 'autorice o rechace la solicitud, o quien la pidió la retire.',
          entity: 'periodo_nomina', entityId: p.id, audience: 'nomina.aprobar', exceptUserId: auth.user_id});
      } else {
        const avisados = await avisarDescartados(c, p, r.registraron, auth.user_id);
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'periodo_cancelado',
          data: {code: p.code, desde: p.starts_on, hasta: p.ends_on, motivo: body.motivo, ajustes_descartados: String(r.ajustes_descartados),
            ...(avisados ? {avisados: String(avisados)} : {}), ...auditoriaExcepciones(r.excepciones)}});
      }
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, period_code: p.code, status: s.status, revision: s.revision,
        cancelacion: r.solicitud ? 'solicitada' : 'efectuada'}};
    },
  });

  // AUD-23: autorizar la cancelación que pidió otra persona (la misma, solo con la regla apagada, y la auditoría deja la excepción).
  // El periodo queda cancelado con el motivo de la solicitud y se avisa a quien registró los ajustes descartados. AUD-30: con la
  // regla encendida tampoco la autoriza quien tiene ajustes en su propia ficha en el periodo (dominio/destajo.js). AUD-48: el aviso
  // de la solicitud queda leído y se avisa que se autorizó.
  command('/api/v1/nomina/periodos/:id/cancelacion/autorizacion', {
    name: 'autorizarCancelacionNomina', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision}),
    receipt: periodoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => autorizarCancelacion(c, config, {periodo: p, actor: auth.user_id, operation: key}));
      await avisarResolucion(c, p, r.solicitud, 'autorizada', auth);
      const avisados = await avisarDescartados(c, p, r.registraron, auth.user_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'periodo_cancelado',
        data: {code: p.code, desde: p.starts_on, hasta: p.ends_on, motivo: r.solicitud.motivo, ajustes_descartados: String(r.ajustes_descartados),
          solicitud: r.solicitud.id, solicitada_por: r.solicitud.solicitada_por, ...(avisados ? {avisados: String(avisados)} : {}), ...auditoriaExcepciones(r.excepciones)}});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, period_code: p.code, status: s.status, revision: s.revision}};
    },
  });

  // AUD-29 (David, 2026-10-07): otra persona que prepara la nómina (nomina.aprobar) rechaza la solicitud con motivo: el periodo sale
  // de la pausa y sigue abierto, y se avisa a quien la pidió (aviso dirigido, sin montos ni el motivo, que está en la franja del
  // periodo y en la bitácora). Quien la pidió no la rechaza: la retira. AUD-48: el aviso de la solicitud queda leído y se avisa a la
  // misma audiencia que se rechazó.
  command('/api/v1/nomina/periodos/:id/cancelacion/rechazo', {
    name: 'rechazarCancelacionNomina', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: periodoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => rechazarCancelacion(c, config, {periodo: p, actor: auth.user_id, operation: key, motivo: body.motivo}));
      await avisarResolucion(c, p, r.solicitud, 'rechazada', auth);
      const avisado = await notify(c, config, {kind: 'nomina.cancelacion_rechazada', module: 'nomina', title: `Cancelación de la nómina ${p.code} rechazada`,
        body: `${auth.display_name} rechazó tu solicitud de cancelar ${p.code}: el periodo sigue abierto. El motivo está en Finanzas › Nómina productiva.`,
        entity: 'periodo_nomina', entityId: p.id, audienceUserId: r.solicitud.requested_by});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'cancelacion_rechazada',
        data: {code: p.code, solicitud: r.solicitud.id, motivo: body.motivo, motivo_solicitud: r.solicitud.motivo, solicitada_por: r.solicitud.solicitada_por,
          ...(avisado ? {avisados: '1'} : {})}});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, period_code: p.code, status: s.status, revision: s.revision}};
    },
  });

  // AUD-23: quien pidió la cancelación la retira; el periodo sale de la pausa. AUD-48: el aviso de la solicitud queda leído y se avisa
  // a la misma audiencia que se retiró.
  command('/api/v1/nomina/periodos/:id/cancelacion/retiro', {
    name: 'retirarCancelacionNomina', params: idParam, permissions: PREPARAR_NOMINA,
    schema: z.strictObject({expected_revision: revision}),
    receipt: periodoReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => retirarCancelacion(c, config, {periodo: p, actor: auth.user_id, operation: key}));
      await avisarResolucion(c, p, r.solicitud, 'retirada', auth);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'cancelacion_retirada',
        data: {code: p.code, solicitud: r.solicitud.id, motivo: r.solicitud.motivo}});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, period_code: p.code, status: s.status, revision: s.revision}};
    },
  });

  // AUD-08: reversar un pago equivocado, con motivo; lo autoriza una persona distinta de quien lo registró (AUD-09).
  command('/api/v1/nomina/periodos/:id/pagos/:pagoId/reverso', {
    name: 'reversarPagoNomina', params: z.strictObject({id: uuid, pagoId: uuid}), permissions: PAGAR_NOMINA,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), period_id: z.string(), payment_id: z.string(), folio: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await periodo(c, config, params.id, {bloquear: true, esperada: body.expected_revision});
      const r = await conGuardas(() => reversarPago(c, config, {periodo: p, actor: auth.user_id, operation: key, pagoId: params.pagoId, motivo: body.motivo}));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'nomina', entity: 'periodo_nomina', entityId: p.id, action: 'pago_reversado',
        data: {code: p.code, folio: r.pago.folio, staff_id: r.pago.staff_id, monto: r.pago.amount, motivo: body.motivo, ...auditoriaExcepciones(r.excepciones)}});
      await notify(c, config, {kind: 'nomina.reverso', module: 'nomina', title: `Pago ${r.pago.folio} reversado`,
        body: `${r.pago.nombre} · ${p.label}: registre el pago correcto`, entity: 'periodo_nomina', entityId: p.id, audience: 'nomina.pagar'});
      const s = await estadoActual(c, p.id);
      return {status: 200, result: {operation_id: key, period_id: p.id, payment_id: r.pago.id, folio: r.pago.folio, status: s.status, revision: s.revision}};
    },
  });

}
