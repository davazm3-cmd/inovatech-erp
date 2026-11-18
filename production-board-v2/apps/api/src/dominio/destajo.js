import {randomUUID} from 'node:crypto';
import {fail, guarded, isoText} from '../comun.js';
import {CUATRO_OJOS, PROTEGIDAS_AL_APAGAR, AMBITOS as AMBITOS_AJUSTES} from '../ajustes/destajo.js';

// Destajo y nómina productiva: motor de cálculo y ciclo del periodo. Lo usan el módulo HTTP (modulos/destajo.js) y la
// semilla sintética (semillas/050_destajo.js), así la historia sembrada sigue exactamente las reglas de los comandos.
//  - Las cifras (tarifas, multiplicadores, porcentajes, redondeo) salen de la configuración versionada vigente a la
//    FECHA DEL TRABAJO de cada participación; nunca de constantes del código.
//  - La aritmética del dinero se hace en numeric de PostgreSQL; en JavaScript solo se suman porcentajes como enteros
//    escalados (exactos) para repartir la estación entre responsable y colaboradores.
//  - Sin configuración vigente o sin tarifa, la participación es una INCIDENCIA: no se calcula con cero.
//  - Auditoría técnica del 2026-10-06 (etapa 3 C; migración 062): un parcial se paga solo por unidades declaradas (H-08); las
//    visitas que nacen de un adelanto o de una corrección de ubicación no generan destajo, una participación se liquida una sola
//    vez (payroll_settlements), un periodo abierto se cancela y un pago se reversa (AUD-08); cuatro ojos en ajustes, aprobación,
//    pago y reverso (AUD-09); el importe a pagar va en centavos (AUD-16).
//  - AUD-23 (David, 2026-10-06; migración 065): cancelar un periodo abierto con ajustes de otra persona, o en la ficha de quien
//    cancela, lo pide una persona y lo autoriza otra; mientras la solicitud está pendiente el periodo queda en pausa.
//  - AUD-29 y AUD-30 (David, 2026-10-07; migración 066): otra persona con permiso de aprobar nómina rechaza la solicitud con motivo
//    (el periodo sale de la pausa), y no la autoriza quien tiene ajustes en su propia ficha en ese periodo.
//  - AUD-46 (David, 2026-10-07): con «Quien calcula no aprueba» apagada, aprobar lo que uno mismo calculó deja la excepción en la
//    auditoría, y la regla se lista entre las de cuatro ojos apagadas.

export const AMBITOS_CALCULO = ['destajo.tarifas', 'destajo.reglas_especialidad', 'destajo.ajustes', 'destajo.reglas_estacion'];
const CLAVE_AMBITO = {'destajo.tarifas': 'tarifas', 'destajo.reglas_especialidad': 'reglas_especialidad', 'destajo.ajustes': 'ajustes', 'destajo.reglas_estacion': 'reglas_estacion'};
const DECIMALES = {centavo: 2, entero: 0, decena: -1};
// AUD-16 (David, 2026-10-06): el importe a pagar va siempre en centavos y «Sin redondeo» (exacto) ya no se ofrece. Una versión
// de configuración anterior que lo traiga se paga al centavo.
const redondeoDePago = r => (r === 'exacto' ? 'centavo' : r);
export const MOTIVOS = {
  ANULADA: 'Participación anulada',
  VISITA_SIN_DESTAJO: 'La visita nace de un adelanto o de una corrección de ubicación: no genera destajo',
  SIN_EVIDENCIA: 'Sin la evidencia que exige la regla vigente',
  PARCIAL_NO_PAGABLE: 'Trabajo parcial: la regla vigente no lo paga',
  PARCIAL_SIN_UNIDADES: 'Trabajo parcial sin unidades registradas: se paga cuando se registren las unidades hechas',
  CONFIGURACION_PENDIENTE: 'Sin configuración de destajo vigente a la fecha del trabajo',
  SIN_TARIFA: 'Sin tarifa vigente para la estación y la línea',
  SIN_MULTIPLICADOR: 'Sin multiplicador para la complejidad',
};
const CONDICIONES = {
  // Solo para versiones de configuración e instantáneas anteriores a la 227: ya no se ofrece ni se produce.
  prioridad_urgente: h => h.priority === 'urgente',
  prioridad_alta: h => h.priority === 'alta',
  marca_bono_calidad: h => h.marks.includes('bono_calidad'),
  marca_penalizacion_retrabajo: h => h.marks.includes('penalizacion_retrabajo'),
  marca_penalizacion_nc: h => h.marks.includes('penalizacion_nc'),
  repeticion: h => h.visit_number > 1,
};

// ── Decimales exactos (porcentajes con hasta 4 decimales) ─────────────────────────────────────────────────────────
const E4 = 10000n;
export function aEscala(texto) {
  const s = String(texto), neg = s.startsWith('-'), [ent, dec = ''] = s.replace(/^-/, '').split('.');
  const v = BigInt(ent || '0') * E4 + BigInt((dec + '0000').slice(0, 4));
  return neg ? -v : v;
}
export function deEscala(v) {
  const neg = v < 0n, a = neg ? -v : v;
  return `${neg ? '-' : ''}${a / E4}.${(a % E4).toString().padStart(4, '0')}`;
}

// ── Configuración ─────────────────────────────────────────────────────────────────────────────────────────────
export async function configuracionCalculo(c, config) {
  const rows = (await c.query(`SELECT scope,revision::int AS revision,payload FROM settings_versions
    WHERE laboratory_id=$1 AND scope=ANY($2::text[]) ORDER BY scope,revision`, [config.labId, AMBITOS_CALCULO])).rows;
  const porAmbito = Object.fromEntries(AMBITOS_CALCULO.map(s => [s, rows.filter(r => r.scope === s)]));
  const maximas = Object.fromEntries(AMBITOS_CALCULO.map(s => [s, String(porAmbito[s].at(-1)?.revision ?? 0)]));
  return {porAmbito, maximas};
}
// Versión vigente a una fecha: la mayor `vigente_desde` que no la supere; con empate, la revisión más reciente.
export function vigenteA(versiones, fecha) {
  let mejor = null;
  for (const v of versiones ?? []) {
    const desde = v.payload?.vigente_desde;
    if (!desde || desde > fecha) continue;
    if (!mejor || desde > mejor.payload.vigente_desde || (desde === mejor.payload.vigente_desde && v.revision > mejor.revision)) mejor = v;
  }
  return mejor;
}
// Porcentaje de colaborador que se propone cuando no se captura (configuración vigente a la fecha del trabajo).
export function porcentajeColaboradorDefault(cfg, linea, fecha) {
  const v = vigenteA(cfg.porAmbito['destajo.reglas_especialidad'], fecha);
  if (!v) return null;
  return v.payload.por_linea?.[linea]?.porcentaje_colaborador_default ?? v.payload.porcentaje_colaborador_default ?? null;
}

// ── Hechos: participación con su versión vigente y su contexto ──────────────────────────────────────────────────
// $1 laboratorio, $2 zona horaria del laboratorio; el filtro usa $3 en adelante.
// Liquidada = aprobada como pagable en un periodo (payroll_settlements, 062: la llave es la participación, así que la base
// impide liquidarla dos veces aunque el código fallara).
const LIQUIDADA = `(SELECT json_build_object('period_id',per.id,'code',per.code,'label',per.label,'status',per.status) FROM payroll_settlements st
    JOIN payroll_periods per ON (per.laboratory_id,per.id)=(st.laboratory_id,st.period_id)
    WHERE st.laboratory_id=p.laboratory_id AND st.participation_id=p.id)`;
export const NO_LIQUIDADA = `NOT EXISTS(SELECT 1 FROM payroll_settlements st WHERE st.laboratory_id=p.laboratory_id AND st.participation_id=p.id)`;
// Origen de una visita que no genera destajo (AUD-08): adelanto | correccion_ubicacion | null, desde su evento `salida`.
export const ORIGEN_VISITA = alias => `public.origen_sin_destajo(${alias}.data)`;
// work_quantity: cantidad VIGENTE del trabajo, la que paga una participación «completa» sin unidades declaradas (R20).
const HECHOS_SQL = `SELECT p.id,p.code,p.unit_id,pu.code AS unit_code,p.order_id,oa.folio,p.source_event_id,p.station_id,s.code AS station_code,s.label AS station_label,
  p.node_ordinal,n.node_code,n.label AS node_label,pl.code AS line_code,pl.label AS line_label,p.priority,p.visit_number,p.origin,
  ${isoText('p.work_at')} AS work_at,(p.work_at AT TIME ZONE $2)::date::text AS work_date,p.revision,
  v.responsible_staff_id,v.collaborators,v.complexity,v.evidence_declared,v.completeness,v.units::text AS units,v.units_declared,v.work_minutes,v.marks,v.voided,
  v.source AS version_source,v.reason AS version_reason,${isoText('v.created_at')} AS version_at,${ORIGEN_VISITA('ev')} AS visit_origin,
  (SELECT count(*) FROM attachments a WHERE a.laboratory_id=p.laboratory_id AND a.entity='participacion_destajo' AND a.entity_id=p.id AND a.withdrawn_at IS NULL)::int AS files,
  ${LIQUIDADA} AS liquidada,wv.quantity::text AS work_quantity
 FROM piecework_participations p
 JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
 JOIN production_unit_events ev ON (ev.laboratory_id,ev.id)=(p.laboratory_id,p.source_event_id)
 JOIN production_units pu ON (pu.laboratory_id,pu.id)=(p.laboratory_id,p.unit_id)
 JOIN works w ON (w.laboratory_id,w.id)=(p.laboratory_id,p.work_id)
 JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
 JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(p.laboratory_id,p.order_id)
 JOIN stations s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.station_id)
 JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(p.laboratory_id,p.route_id,p.route_version,p.node_ordinal)
 JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(p.laboratory_id,p.line_id)`;
export async function hechos(c, config, where, params = []) {
  return (await c.query(`${HECHOS_SQL} WHERE p.laboratory_id=$1 AND ${where} ORDER BY p.work_at,p.participation_number`,
    [config.labId, config.laboratoryTimezone, ...params])).rows;
}
// Participaciones que entran a un periodo: trabajo hasta su fecha final y aún no liquidadas en otro periodo aprobado.
export async function elegibles(c, config, hasta) {
  return hechos(c, config, `p.work_at<((($3::date+1)::timestamp) AT TIME ZONE $2) AND ${NO_LIQUIDADA}`, [hasta]);
}

// ── Evaluación (sin aritmética de dinero) ───────────────────────────────────────────────────────────────────────
// Resultado: pagable con sus líneas por persona, excluida por la regla de pago, o incidencia (falta configuración).
export function evaluar(h, cfg) {
  const base = {participation_id: h.id, revision: h.revision, work_date: h.work_date, settings: {}, rate: null, multiplier: null, complexity: null,
    rounding: null, lines: []};
  const salida = (outcome, reason, detail = MOTIVOS[reason]) => ({...base, outcome, reason, detail});
  if (h.voided) return salida('excluida', 'ANULADA');
  // AUD-08: una visita que nace de un adelanto o de una corrección de ubicación no genera destajo (062 ya no admite su
  // participación; esto cubre las registradas antes).
  if (h.visit_origin) return salida('excluida', 'VISITA_SIN_DESTAJO', h.visit_origin === 'adelanto'
    ? 'La visita nace de un adelanto: no genera destajo' : 'La visita nace de una corrección de ubicación: no genera destajo');
  const v = {};
  for (const scope of AMBITOS_CALCULO) {
    v[scope] = vigenteA(cfg.porAmbito[scope], h.work_date);
    if (!v[scope]) return salida('incidencia', 'CONFIGURACION_PENDIENTE', `Sin ${scope} vigente al ${h.work_date}`);
    base.settings[CLAVE_AMBITO[scope]] = String(v[scope].revision);
  }
  const est = v['destajo.reglas_estacion'].payload;
  base.rounding = redondeoDePago(est.redondeo);
  const evidencia = est.evidencia === 'ninguna' || (est.evidencia === 'archivo' ? h.files > 0 : (h.evidence_declared || h.files > 0));
  if (!evidencia) return salida('excluida', 'SIN_EVIDENCIA', est.evidencia === 'archivo' ? 'La regla vigente exige al menos un archivo de evidencia' : MOTIVOS.SIN_EVIDENCIA);
  if (h.completeness === 'parcial' && !est.pagar_parcial) return salida('excluida', 'PARCIAL_NO_PAGABLE');
  // H-08 (REQ-03): el parcial se paga por las unidades registradas; sin unidades declaradas no se paga (nunca al 100 %).
  if (h.completeness === 'parcial' && !h.units_declared) return salida('excluida', 'PARCIAL_SIN_UNIDADES');
  const tarifas = v['destajo.tarifas'].payload.tarifas ?? [];
  const fila = tarifas.find(t => t.estacion === h.station_code && t.linea === h.line_code && t.nodo === h.node_code)
    ?? tarifas.find(t => t.estacion === h.station_code && t.linea === h.line_code && (t.nodo ?? null) === null);
  if (!fila) return salida('incidencia', 'SIN_TARIFA', `Sin tarifa vigente al ${h.work_date} para ${h.station_label} · ${h.line_label} (nodo ${h.node_code})`);
  const reglas = v['destajo.reglas_especialidad'].payload;
  const complexity = h.complexity ?? reglas.complejidad_por_defecto;
  const multiplier = reglas.por_linea?.[h.line_code]?.multiplicadores?.[complexity] ?? reglas.multiplicadores?.[complexity];
  if (multiplier === undefined || multiplier === null) return salida('incidencia', 'SIN_MULTIPLICADOR', `Sin multiplicador para complejidad ${complexity}`);
  const reglasAjuste = (v['destajo.ajustes'].payload.reglas ?? []).filter(r => r.activo && CONDICIONES[r.condicion]?.(h));
  const colabs = (h.collaborators ?? []).map(x => ({staff_id: x.staff_id, pct: aEscala(x.percent)}));
  const respPct = 100n * E4 - colabs.reduce((a, x) => a + x.pct, 0n);
  const personas = [{staff_id: h.responsible_staff_id, role: 'responsable', pct: respPct}, ...colabs.map(x => ({...x, role: 'colaborador'}))];
  const lines = personas.filter(x => x.pct > 0n).map(x => {
    const aplicables = reglasAjuste.filter(r => r.aplica_a === 'todos' || (r.aplica_a === 'responsable') === (x.role === 'responsable'));
    const neto = aplicables.reduce((a, r) => a + (r.tipo === 'bono' ? 1n : -1n) * aEscala(r.porcentaje), 0n);
    return {staff_id: x.staff_id, role: x.role, share_pct: deEscala(x.pct), adjustment_pct: deEscala(neto),
      adjustments: aplicables.map(r => ({codigo: r.codigo, etiqueta: r.etiqueta, tipo: r.tipo, porcentaje: r.porcentaje}))};
  });
  return {...base, outcome: 'pagable', reason: null, detail: null, rate: fila.responsable, multiplier, complexity, units: h.units, lines};
}

// Montos en numeric: estación = tarifa × unidades × multiplicador; línea = estación × % ÷ 100 × (1 + ajuste ÷ 100),
// redondeada según la regla vigente. Puede ser negativa si las penalizaciones superan el 100 %: no se recorta a cero.
export async function conMontos(c, evaluaciones) {
  const specs = [];
  for (const [i, e] of evaluaciones.entries()) {
    if (e.outcome !== 'pagable') continue;
    specs.push({ref: [i, -1], rate: e.rate, units: e.units, mult: e.multiplier, share: '100', adj: '0', dec: 4});
    for (const [j, l] of e.lines.entries()) specs.push({ref: [i, j], rate: e.rate, units: e.units, mult: e.multiplier, share: l.share_pct, adj: l.adjustment_pct, dec: DECIMALES[e.rounding]});
  }
  if (!specs.length) return evaluaciones;
  const rows = await guarded({22003: [422, 'MONTO_FUERA_DE_RANGO', 'el cálculo excede el rango permitido']}, async () => (await c.query(`SELECT t.k,
      round(t.rate*t.units*t.mult*t.share/100,4)::numeric(14,4)::text AS gross,
      round(t.rate*t.units*t.mult*t.share/100*(1+t.adj/100),t.dec)::numeric(14,4)::text AS amount
    FROM unnest($1::int[],$2::numeric[],$3::numeric[],$4::numeric[],$5::numeric[],$6::numeric[],$7::int[]) AS t(k,rate,units,mult,share,adj,dec) ORDER BY t.k`,
  [specs.map((_, k) => k), specs.map(s => s.rate), specs.map(s => s.units), specs.map(s => s.mult), specs.map(s => s.share), specs.map(s => s.adj), specs.map(s => s.dec)])).rows);
  const out = evaluaciones.map(e => ({...e, lines: e.lines.map(l => ({...l}))}));
  for (const r of rows) {
    const [i, j] = specs[r.k].ref;
    if (j === -1) out[i].station_amount = r.gross;
    else Object.assign(out[i].lines[j], {gross: r.gross, amount: r.amount, rounding: out[i].rounding});
  }
  return out;
}
export async function estimar(c, config, lista, cfg = null) {
  const conf = cfg ?? await configuracionCalculo(c, config);
  return conMontos(c, lista.map(h => evaluar(h, conf)));
}
export const sumaTexto = valores => deEscala(valores.reduce((a, v) => a + aEscala(v ?? '0'), 0n));

// ── Periodos ───────────────────────────────────────────────────────────────────────────────────────────────────
const PERIODO_SQL = `SELECT p.id,p.code,p.label,p.starts_on::text AS starts_on,p.ends_on::text AS ends_on,p.status,p.current_run,p.revision::text AS revision,
  p.opened_by,p.review_by,p.approved_by,${isoText('p.opened_at')} AS opened_at,${isoText('p.review_at')} AS review_at,${isoText('p.approved_at')} AS approved_at,
  ${isoText('p.paid_at')} AS paid_at,${isoText('p.cancelled_at')} AS cancelled_at,p.cancel_reason FROM payroll_periods p`;
export async function periodo(c, config, id, {bloquear = false, esperada} = {}) {
  const p = (await c.query(`${PERIODO_SQL} WHERE p.laboratory_id=$1 AND p.id=$2 ${bloquear ? 'FOR UPDATE' : ''}`, [config.labId, id])).rows[0];
  if (!p) fail(404, 'NO_ENCONTRADO');
  if (esperada !== undefined && p.revision !== esperada) fail(409, 'REVISION_CAMBIO', `el periodo cambió (revisión vigente ${p.revision})`);
  return p;
}
async function avanzarRevision(c, config, id, sets = '', params = []) {
  await c.query(`UPDATE payroll_periods SET ${sets ? `${sets},` : ''}revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, id, ...params]);
}

// ── Política de la nómina: cuatro ojos (AUD-09, David 2026-10-06) ─────────────────────────────────────────────────
// Las reglas vienen encendidas: una clave ausente (política anterior a 062 o ámbito sin configurar) cuenta como encendida.
// Si el laboratorio no tiene dos personas, apagarlas es un cambio de nomina.politica con motivo (queda en la bitácora de
// Configuración) y cada operación que se apoya en una regla apagada lo deja escrito en su propia entrada de auditoría. Las
// reglas y su texto están en src/ajustes/destajo.js; apagarlas exige además «Política de nómina» (AUD-23).
// AUD-46 (David, 2026-10-07): «Quien calcula no aprueba» (AUD-32: PROTEGIDAS_AL_APAGAR) también: con la regla apagada, aprobar lo
// que uno mismo calculó deja la excepción en la auditoría y Nómina productiva la muestra entre las reglas de cuatro ojos apagadas
// (quién, cuándo, por qué y en qué versión). No tiene valor de fábrica (`sinValorDeFabrica`): solo cuenta como encendida si la
// versión la trae en true; las de cuatro ojos, salvo que la traigan en false.
export {CUATRO_OJOS};
const REGLAS = PROTEGIDAS_AL_APAGAR;
const SIN_VALOR_DE_FABRICA = AMBITOS_AJUSTES['nomina.politica'].apagarExige.sinValorDeFabrica;
export const reglaActiva = (politica, clave) => (SIN_VALOR_DE_FABRICA.includes(clave) ? politica?.[clave] === true : politica?.[clave] !== false);
// R21/R28 (revisión de la etapa 3): para cada regla apagada en la última de `versiones` (en orden de revisión, la última es la
// vigente), la versión en la que pasó a false: el inicio del tramo en que sigue apagada, con su revisión, fecha, autor y motivo.
// Una edición posterior de otro campo (p. ej., los métodos de pago) no cambia a quién ni a qué motivo se atribuye el apagado.
// AUD-46: también «Quien calcula no aprueba»; sin valor de fábrica, una versión que no la trae en true la tiene apagada.
export function apagadasDesde(versiones) {
  const desde = {};
  for (const v of versiones) {
    for (const k of Object.keys(REGLAS)) {
      if (reglaActiva(v.payload, k)) delete desde[k];
      else desde[k] ??= {revision: v.revision, en: v.en, actor: v.actor, reason: v.reason};
    }
  }
  return desde;
}
// Versión vigente de nomina.politica con su motivo y autor (null si no está configurada) y, en `apagadas_desde`, la versión que
// apagó cada regla que hoy está apagada (apagadasDesde, sobre su historial hasta la vigente).
export async function politicaNomina(c, config, {requerida = false} = {}) {
  const versiones = (await c.query(`SELECT v.revision::text AS revision,v.payload,v.reason,${isoText('v.created_at')} AS en,u.display_name AS actor
    FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope)=(s.laboratory_id,s.scope) AND v.revision<=s.revision
    JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id) WHERE s.laboratory_id=$1 AND s.scope='nomina.politica' ORDER BY v.revision`, [config.labId])).rows;
  const pol = versiones.at(-1) ?? null;
  if (!pol && requerida) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado nomina.politica');
  return pol && {...pol, apagadas_desde: apagadasDesde(versiones)};
}
// Estado de las reglas para mostrarlo: cuáles están apagadas y, de cada una, la versión que la apagó (revisión, fecha, autor y
// motivo). Los campos de primer nivel (motivo, revision, desde, por) son los de la última versión que apagó una de ellas, para el
// aviso de una sola línea; sin reglas apagadas, revision es la vigente. AUD-46: con «Quien calcula no aprueba». Sin política
// guardada no hay versión a quién atribuirla (y aprobar exige la política): no se lista ninguna.
export function estadoCuatroOjos(pol) {
  const apagadas = !pol ? [] : Object.keys(REGLAS).filter(k => !reglaActiva(pol.payload, k)).map(k => {
    const o = pol.apagadas_desde[k];
    return {regla: k, etiqueta: REGLAS[k], revision: o.revision, desde: o.en, por: o.actor, motivo: o.reason};
  });
  const ultima = apagadas.reduce((a, x) => (!a || Number(x.revision) > Number(a.revision) ? x : a), null);
  return {configurada: !!pol, apagadas, motivo: ultima?.motivo ?? null, revision: ultima?.revision ?? pol?.revision ?? null, desde: ultima?.desde ?? null,
    por: ultima?.por ?? null};
}
// La operación la hace la misma persona porque la regla está apagada: se audita con la versión que apagó esa regla (R21/R28).
const excepcion = (pol, regla) => {
  const o = pol?.apagadas_desde?.[regla];
  return {regla, politica_revision: o?.revision ?? null, apagada_por: o?.actor ?? null, apagada_en: o?.en ?? null, motivo: o?.reason ?? null};
};

export async function abrirPeriodo(c, config, {actor, operation, desde, hasta, etiqueta}) {
  if (hasta < desde) fail(422, 'DATOS_INVALIDOS', 'la fecha final es anterior a la inicial');
  const largo = (await c.query('SELECT ($2::date-$1::date) AS d', [desde, hasta])).rows[0].d;
  if (largo > 62) fail(422, 'DATOS_INVALIDOS', 'un periodo dura como máximo 63 días');
  const enCurso = (await c.query("SELECT code FROM payroll_periods WHERE laboratory_id=$1 AND status IN ('abierto','en_revision')", [config.labId])).rows[0];
  if (enCurso) fail(409, 'PERIODO_EN_CURSO', `termine el periodo ${enCurso.code} antes de abrir otro`);
  const ultimo = await ultimoHasta(c, config);
  if (ultimo && desde <= ultimo) fail(409, 'PERIODO_TRASLAPADO', `el periodo debe empezar después del ${ultimo}`);
  const id = randomUUID();
  const row = await guarded({payroll_periods_en_curso: [409, 'PERIODO_EN_CURSO', 'ya hay un periodo en curso']}, async () => (await c.query(
    `INSERT INTO payroll_periods(laboratory_id,id,label,starts_on,ends_on,opened_by,opened_operation) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING code`,
    [config.labId, id, etiqueta, desde, hasta, actor, operation])).rows[0]);
  return {id, code: row.code};
}
// Fin del último periodo que cuenta para el traslape: los cancelados no cuentan (AUD-08, 062).
export async function ultimoHasta(c, config) {
  return (await c.query("SELECT max(ends_on)::text AS hasta FROM payroll_periods WHERE laboratory_id=$1 AND status<>'cancelado'", [config.labId])).rows[0].hasta;
}

// ── Cancelación con cuatro ojos (AUD-23, David 2026-10-06; migración 065) ────────────────────────────────────────────────
// Ajustes del periodo vistos por quien cancela: los que registró otra persona y los que están en su propia ficha (personal
// vinculado a su cuenta) hacen que la cancelación la autorice otra persona.
export async function ajustesDeCancelacion(c, config, periodoId, actor) {
  return (await c.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE a.created_by<>$3)::int AS de_otros,
      count(*) FILTER (WHERE sm.user_id=$3)::int AS en_ficha_propia,count(*) FILTER (WHERE a.created_by<>$3 OR sm.user_id=$3)::int AS exigen
    FROM payroll_adjustments a JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(a.laboratory_id,a.staff_id)
    WHERE a.laboratory_id=$1 AND a.period_id=$2`, [config.labId, periodoId, actor])).rows[0];
}
// Solicitud pendiente del periodo (a lo más una, 065) con el nombre de quien la pidió; `bloquear` solo dentro de un comando.
export async function solicitudPendiente(c, config, periodoId, {bloquear = false} = {}) {
  return (await c.query(`SELECT r.id,r.reason AS motivo,r.requested_by,u.display_name AS solicitada_por,${isoText('r.requested_at')} AS solicitada_en
    FROM payroll_cancellation_requests r JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.requested_by)
    WHERE r.laboratory_id=$1 AND r.period_id=$2 AND r.status='pendiente'${bloquear ? ' FOR UPDATE OF r' : ''}`, [config.labId, periodoId])).rows[0] ?? null;
}
// AUD-29: la última solicitud del periodo si quedó rechazada (quién la pidió y por qué; quién la rechazó, cuándo y por qué); null
// si no hay solicitudes o la última no es una rechazada (pendiente, autorizada o retirada).
export async function ultimaRechazada(c, config, periodoId) {
  const r = (await c.query(`SELECT r.id,r.status,r.reason AS motivo_solicitud,us.display_name AS solicitada_por,${isoText('r.requested_at')} AS solicitada_en,
      ur.display_name AS rechazada_por,${isoText('r.resolved_at')} AS rechazada_en,r.resolution_reason AS motivo
    FROM payroll_cancellation_requests r JOIN users us ON (us.laboratory_id,us.id)=(r.laboratory_id,r.requested_by)
    LEFT JOIN users ur ON (ur.laboratory_id,ur.id)=(r.laboratory_id,r.resolved_by)
    WHERE r.laboratory_id=$1 AND r.period_id=$2 ORDER BY r.requested_at DESC,r.id DESC LIMIT 1`, [config.labId, periodoId])).rows[0];
  return r?.status === 'rechazada' ? r : null;
}
// Periodo en pausa: con una solicitud de cancelación pendiente no se calcula, no se ajusta ni se envía a revisión (065 lo repite).
async function exigirSinSolicitud(c, config, p) {
  const s = await solicitudPendiente(c, config, p.id);
  if (s) {
    fail(409, 'CANCELACION_PENDIENTE', `${s.solicitada_por} pidió cancelar ${p.code}: el periodo queda en pausa hasta que otra persona autorice o rechace la cancelación, o quien la pidió la retire`);
  }
}
// Cancela el periodo abierto: sus ajustes no se pagan. Devuelve cuántos se descartan y quién los registró (para avisarle).
async function efectuarCancelacion(c, config, {periodo: p, actor, operation, motivo}) {
  const registraron = (await c.query(`SELECT created_by AS user_id,count(*)::int AS n FROM payroll_adjustments WHERE laboratory_id=$1 AND period_id=$2
    GROUP BY created_by ORDER BY created_by`, [config.labId, p.id])).rows;
  await avanzarRevision(c, config, p.id, "status='cancelado',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,cancel_operation_id=$5",
    [actor, motivo, operation]);
  return {ajustes_descartados: registraron.reduce((a, r) => a + r.n, 0), registraron};
}

// AUD-08: un periodo abierto (nunca tiene pagos) se cancela con motivo, p. ej., si se abrió con fechas equivocadas. Sus
// corridas quedan como historia; sus participaciones vuelven a estar libres y sus ajustes no se pagan (se registran de nuevo en
// el periodo correcto). Uno en revisión se reabre primero; uno aprobado no se edita: se corrige con un ajuste en el siguiente.
// AUD-23: si tiene ajustes que registró otra persona, o ajustes en la ficha de quien cancela, la cancelación la autoriza otra
// persona (regla separar_cancelacion_con_ajustes): aquí queda solo la solicitud y el periodo en pausa (sin cálculo, ajustes ni envío
// a revisión) hasta que otra persona la autorice o la rechace (AUD-29), o quien la pidió la retire. Sin esos ajustes la cancelación
// es directa, como antes; con la regla apagada también, y la auditoría deja la excepción.
export async function cancelarPeriodo(c, config, {periodo: p, actor, operation, motivo}) {
  if (p.status === 'en_revision') fail(409, 'TRANSICION_INVALIDA', 'un periodo en revisión se reabre antes de cancelarlo');
  if (p.status !== 'abierto') fail(409, 'TRANSICION_INVALIDA', `un periodo ${p.status} no se cancela: se corrige con un ajuste en el periodo siguiente`);
  await exigirSinSolicitud(c, config, p);
  const ajustes = await ajustesDeCancelacion(c, config, p.id, actor);
  const excepciones = [];
  if (ajustes.exigen) {
    const pol = await politicaNomina(c, config);
    if (reglaActiva(pol?.payload, 'separar_cancelacion_con_ajustes')) {
      const id = randomUUID();
      await c.query('INSERT INTO payroll_cancellation_requests(laboratory_id,id,period_id,reason,requested_by,operation_id) VALUES($1,$2,$3,$4,$5,$6)',
        [config.labId, id, p.id, motivo, actor, operation]);
      await avanzarRevision(c, config, p.id);
      return {solicitud: id, ajustes, excepciones, ajustes_descartados: 0, registraron: []};
    }
    excepciones.push(excepcion(pol, 'separar_cancelacion_con_ajustes'));
  }
  return {...await efectuarCancelacion(c, config, {periodo: p, actor, operation, motivo}), solicitud: null, ajustes, excepciones};
}

// AUD-23: la autoriza una persona distinta de quien la pidió (con la regla apagada, también la misma, y la auditoría deja la
// excepción). Resuelve la solicitud y cancela el periodo con su motivo en la misma operación (065 lo comprueba al confirmar).
// AUD-30 (David, 2026-10-07): tampoco la autoriza quien tiene ajustes en su propia ficha en el periodo (descartarlos lo
// beneficiaría), con el mismo vínculo entre personal y cuenta que prohibir_autoajuste; quien solo registró ajustes de otras
// personas sí la autoriza. Con la regla apagada la autoriza igual y la auditoría deja la excepción (una sola, aunque concurran
// las dos causas).
export async function autorizarCancelacion(c, config, {periodo: p, actor, operation}) {
  const s = await solicitudPendiente(c, config, p.id, {bloquear: true});
  if (!s) fail(409, 'SIN_SOLICITUD', `no hay una solicitud pendiente para cancelar ${p.code}`);
  const excepciones = [];
  const propia = s.requested_by === actor;
  const enFicha = (await ajustesDeCancelacion(c, config, p.id, actor)).en_ficha_propia;
  if (propia || enFicha) {
    const pol = await politicaNomina(c, config);
    if (reglaActiva(pol?.payload, 'separar_cancelacion_con_ajustes')) {
      if (propia) fail(409, 'SEGREGACION_FUNCIONES', `usted pidió cancelar ${p.code}: la cancelación la autoriza otra persona`);
      fail(409, 'SEGREGACION_FUNCIONES', `usted tiene ${enFicha} ajuste(s) en su propia ficha en ${p.code} y la cancelación los descartaría: la autoriza otra `
        + 'persona que pueda aprobar la nómina (usted sí puede rechazarla)');
    }
    excepciones.push(excepcion(pol, 'separar_cancelacion_con_ajustes'));
  }
  await c.query(`UPDATE payroll_cancellation_requests SET status='autorizada',resolved_by=$3,resolved_at=clock_timestamp(),resolved_operation_id=$4
    WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id, actor, operation]);
  return {...await efectuarCancelacion(c, config, {periodo: p, actor, operation, motivo: s.motivo}), solicitud: s, excepciones};
}

// AUD-29 (David, 2026-10-07): otra persona con permiso de aprobar nómina rechaza la solicitud con motivo; el periodo sale de la
// pausa y sigue abierto. Quien la pidió no la rechaza: la retira (066 lo repite en la base). Rechazar no descarta nada, así que
// tener ajustes en la ficha propia (AUD-30) no lo impide.
export async function rechazarCancelacion(c, config, {periodo: p, actor, operation, motivo}) {
  const s = await solicitudPendiente(c, config, p.id, {bloquear: true});
  if (!s) fail(409, 'SIN_SOLICITUD', `no hay una solicitud pendiente para cancelar ${p.code}`);
  if (s.requested_by === actor) fail(409, 'RECHAZO_NO_PERMITIDO', `usted pidió cancelar ${p.code}: no la rechaza, la retira`);
  await c.query(`UPDATE payroll_cancellation_requests SET status='rechazada',resolved_by=$3,resolved_at=clock_timestamp(),resolved_operation_id=$4,
    resolution_reason=$5 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id, actor, operation, motivo]);
  await avanzarRevision(c, config, p.id);
  return {solicitud: s};
}

// AUD-23: quien pidió la cancelación la retira y el periodo sale de la pausa. Otra persona no la retira: la autoriza, la rechaza
// (AUD-29) o la deja.
export async function retirarCancelacion(c, config, {periodo: p, actor, operation}) {
  const s = await solicitudPendiente(c, config, p.id, {bloquear: true});
  if (!s) fail(409, 'SIN_SOLICITUD', `no hay una solicitud pendiente para cancelar ${p.code}`);
  if (s.requested_by !== actor) fail(409, 'RETIRO_NO_PERMITIDO', `solo quien pidió cancelar ${p.code} (${s.solicitada_por}) retira la solicitud`);
  await c.query(`UPDATE payroll_cancellation_requests SET status='retirada',resolved_by=$3,resolved_at=clock_timestamp(),resolved_operation_id=$4
    WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id, actor, operation]);
  await avanzarRevision(c, config, p.id);
  return {solicitud: s};
}

// Calcula (o recalcula) el periodo abierto: nueva corrida inmutable con todas las participaciones elegibles.
export async function calcularPeriodo(c, config, {periodo: p, actor, operation}) {
  if (p.status !== 'abierto') fail(409, 'PERIODO_NO_ABIERTO', 'solo se calcula un periodo abierto');
  await exigirSinSolicitud(c, config, p);
  const cfg = await configuracionCalculo(c, config);
  // Un ámbito nunca configurado bloquea el cálculo; si existe pero no está vigente a la fecha de un trabajo, esa
  // participación queda como incidencia (configuración por fecha de vigencia).
  const faltante = AMBITOS_CALCULO.find(s => !cfg.porAmbito[s].length);
  if (faltante) fail(409, 'CONFIGURACION_PENDIENTE', `el laboratorio no ha configurado ${faltante}`);
  const lista = await elegibles(c, config, p.ends_on);
  const evaluaciones = await conMontos(c, lista.map(h => evaluar(h, cfg)));
  const run = (await c.query('SELECT coalesce(max(run),0)+1 AS r FROM payroll_runs WHERE laboratory_id=$1 AND period_id=$2', [config.labId, p.id])).rows[0].r;
  const pagables = evaluaciones.filter(e => e.outcome === 'pagable');
  const lineas = pagables.flatMap(e => e.lines.map(l => ({...l, participation_id: e.participation_id})));
  const cuenta = o => evaluaciones.filter(e => e.outcome === o).length;
  const total = sumaTexto(lineas.map(l => l.amount));
  const settings = Object.fromEntries(AMBITOS_CALCULO.map(s => [s, cfg.maximas[s]]));
  await c.query(`INSERT INTO payroll_runs(laboratory_id,period_id,run,settings,participations,payable,excluded,incidents,lines,total,calculated_by,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [config.labId, p.id, run, settings, evaluaciones.length, pagables.length, cuenta('excluida'), cuenta('incidencia'),
    lineas.length, total, actor, operation]);
  if (evaluaciones.length) {
    await c.query(`INSERT INTO payroll_run_items(laboratory_id,period_id,run,participation_id,participation_revision,work_date,outcome,reason,detail,settings,rate,multiplier,complexity,station_amount)
      SELECT $1,$2,$3,t.pid,t.rev,t.wd,t.outcome,t.reason,t.detail,t.settings::jsonb,t.rate,t.mult,t.cx,t.sa
      FROM unnest($4::uuid[],$5::int[],$6::date[],$7::text[],$8::text[],$9::text[],$10::text[],$11::numeric[],$12::numeric[],$13::text[],$14::numeric[])
        AS t(pid,rev,wd,outcome,reason,detail,settings,rate,mult,cx,sa)`,
    [config.labId, p.id, run, evaluaciones.map(e => e.participation_id), evaluaciones.map(e => e.revision), evaluaciones.map(e => e.work_date),
      evaluaciones.map(e => e.outcome), evaluaciones.map(e => e.reason), evaluaciones.map(e => e.detail), evaluaciones.map(e => JSON.stringify(e.settings)),
      evaluaciones.map(e => e.rate), evaluaciones.map(e => e.multiplier), evaluaciones.map(e => e.complexity), evaluaciones.map(e => e.station_amount ?? null)]);
  }
  if (lineas.length) {
    await c.query(`INSERT INTO payroll_lines(laboratory_id,period_id,run,participation_id,staff_id,role,share_pct,gross,adjustments,adjustment_pct,amount,rounding)
      SELECT $1,$2,$3,t.pid,t.sid,t.role,t.share,t.gross,t.adj::jsonb,t.adjpct,t.amount,t.rounding
      FROM unnest($4::uuid[],$5::uuid[],$6::text[],$7::numeric[],$8::numeric[],$9::text[],$10::numeric[],$11::numeric[],$12::text[])
        AS t(pid,sid,role,share,gross,adj,adjpct,amount,rounding)`,
    [config.labId, p.id, run, lineas.map(l => l.participation_id), lineas.map(l => l.staff_id), lineas.map(l => l.role), lineas.map(l => l.share_pct),
      lineas.map(l => l.gross), lineas.map(l => JSON.stringify(l.adjustments)), lineas.map(l => l.adjustment_pct), lineas.map(l => l.amount), lineas.map(l => l.rounding)]);
  }
  await avanzarRevision(c, config, p.id, 'current_run=$3', [run]);
  return {run: String(run), participations: evaluaciones.length, payable: pagables.length, excluded: cuenta('excluida'), incidents: cuenta('incidencia'), lines: lineas.length, total};
}

// ¿La corrida vigente sigue representando la realidad? Compara las participaciones elegibles (y su versión) y las
// revisiones de configuración con las que guardó la corrida. Si no, aprobar exige reabrir y recalcular.
export async function frescura(c, config, p) {
  if (!p.current_run) return {vigente: false, sin_calculo: true, nuevas: 0, cambiadas: 0, salientes: 0, configuracion: false};
  const run = (await c.query('SELECT settings FROM payroll_runs WHERE laboratory_id=$1 AND period_id=$2 AND run=$3', [config.labId, p.id, p.current_run])).rows[0];
  const items = (await c.query('SELECT participation_id,participation_revision FROM payroll_run_items WHERE laboratory_id=$1 AND period_id=$2 AND run=$3',
    [config.labId, p.id, p.current_run])).rows;
  const ahora = (await c.query(`SELECT p.id,p.revision FROM piecework_participations p WHERE p.laboratory_id=$1
    AND p.work_at<((($3::date+1)::timestamp) AT TIME ZONE $2) AND ${NO_LIQUIDADA}`, [config.labId, config.laboratoryTimezone, p.ends_on])).rows;
  const antes = new Map(items.map(i => [i.participation_id, i.participation_revision]));
  let nuevas = 0, cambiadas = 0, comunes = 0;
  for (const e of ahora) {
    if (!antes.has(e.id)) nuevas += 1;
    else {comunes += 1; if (antes.get(e.id) !== e.revision) cambiadas += 1;}
  }
  const salientes = items.length - comunes;
  const {maximas} = await configuracionCalculo(c, config);
  const configuracion = AMBITOS_CALCULO.some(s => String(run.settings?.[s] ?? '0') !== maximas[s]);
  return {vigente: !nuevas && !cambiadas && !salientes && !configuracion, sin_calculo: false, nuevas, cambiadas, salientes, configuracion};
}

// Totales por empleado de la corrida vigente + ajustes manuales + pago VIGENTE registrado (un pago reversado ya no cuenta).
// Importes como texto (4 decimales de formato; los importes a pagar tienen como máximo 2, AUD-16).
export async function totalesPeriodo(c, config, p) {
  return (await c.query(`WITH l AS (SELECT staff_id,sum(amount) AS lineas,count(DISTINCT participation_id)::int AS trabajos FROM payroll_lines
      WHERE laboratory_id=$1 AND period_id=$2 AND run=$3 GROUP BY staff_id),
    a AS (SELECT staff_id,sum(amount) AS ajustes,count(*)::int AS n FROM payroll_adjustments WHERE laboratory_id=$1 AND period_id=$2 GROUP BY staff_id),
    s AS (SELECT staff_id FROM l UNION SELECT staff_id FROM a)
    SELECT s.staff_id,sm.employee_code,sm.display_name,sm.position,sm.active,coalesce(l.trabajos,0) AS trabajos,coalesce(a.n,0) AS ajustes_registrados,
      coalesce(l.lineas,0)::numeric(14,4)::text AS lineas,coalesce(a.ajustes,0)::numeric(14,4)::text AS ajustes,
      (coalesce(l.lineas,0)+coalesce(a.ajustes,0))::numeric(14,4)::text AS total,
      pp.id AS payment_id,pp.folio AS payment_folio,pp.amount::text AS payment_amount,pp.paid_on::text AS paid_on,pp.method AS payment_method,
      pp.recorded_by AS payment_recorded_by,
      (SELECT count(*)::int FROM payroll_payments r WHERE r.laboratory_id=$1 AND r.period_id=$2 AND r.staff_id=s.staff_id AND r.reversed_at IS NOT NULL) AS pagos_reversados
    FROM s JOIN staff_members sm ON (sm.laboratory_id,sm.id)=($1,s.staff_id)
    LEFT JOIN l ON l.staff_id=s.staff_id LEFT JOIN a ON a.staff_id=s.staff_id
    LEFT JOIN payroll_payments pp ON (pp.laboratory_id,pp.period_id,pp.staff_id)=($1,$2,s.staff_id) AND pp.reversed_at IS NULL
    ORDER BY sm.display_name,sm.employee_code`, [config.labId, p.id, p.current_run ?? 0])).rows;
}

export async function enviarRevision(c, config, {periodo: p, actor}) {
  if (p.status !== 'abierto') fail(409, 'TRANSICION_INVALIDA', `${p.status} → en_revision no permitido`);
  await exigirSinSolicitud(c, config, p);
  if (!p.current_run) fail(409, 'SIN_CALCULO', 'calcule el periodo antes de enviarlo a revisión');
  await avanzarRevision(c, config, p.id, "status='en_revision',review_by=$3,review_at=clock_timestamp()", [actor]);
}

export async function reabrirPeriodo(c, config, {periodo: p}) {
  if (p.status !== 'en_revision') fail(409, 'TRANSICION_INVALIDA', `${p.status} → abierto no permitido`);
  await avanzarRevision(c, config, p.id, "status='abierto',review_by=NULL,review_at=NULL");
}

// Ajuste manual con signo y motivo. AUD-08: un periodo aprobado no se edita; su corrección es un ajuste en el periodo en curso
// que puede señalar el periodo que corrige (`corrigePeriodoId`). AUD-09: nadie registra un ajuste a su propia ficha.
export async function registrarAjuste(c, config, {periodo: p, actor, operation, staffId, monto, motivo, corrigePeriodoId = null}) {
  if (!['abierto', 'en_revision'].includes(p.status)) fail(409, 'PERIODO_CERRADO', 'los ajustes solo se registran antes de aprobar el periodo');
  await exigirSinSolicitud(c, config, p);
  const ficha = (await c.query('SELECT user_id FROM staff_members WHERE laboratory_id=$1 AND id=$2', [config.labId, staffId])).rows[0];
  if (!ficha) fail(422, 'DATOS_INVALIDOS', 'personal inexistente');
  const excepciones = [];
  if (ficha.user_id && ficha.user_id === actor) {
    const pol = await politicaNomina(c, config);
    if (reglaActiva(pol?.payload, 'prohibir_autoajuste')) fail(409, 'AUTOAJUSTE_NO_PERMITIDO', 'nadie registra un ajuste a su propia ficha: lo registra otra persona');
    excepciones.push(excepcion(pol, 'prohibir_autoajuste'));
  }
  let corrige = null;
  if (corrigePeriodoId) {
    corrige = (await c.query('SELECT id,code,status,ends_on::text AS ends_on FROM payroll_periods WHERE laboratory_id=$1 AND id=$2', [config.labId, corrigePeriodoId])).rows[0];
    if (!corrige) fail(422, 'DATOS_INVALIDOS', 'el periodo que se corrige no existe');
    if (!['aprobado', 'pagado'].includes(corrige.status) || corrige.ends_on >= p.starts_on) {
      fail(422, 'CORRECCION_INVALIDA', 'un ajuste corrige un periodo aprobado o pagado anterior a este');
    }
  }
  const id = randomUUID();
  await c.query('INSERT INTO payroll_adjustments(laboratory_id,id,period_id,staff_id,amount,reason,created_by,operation_id,corrects_period_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [config.labId, id, p.id, staffId, monto, motivo, actor, operation, corrige?.id ?? null]);
  await avanzarRevision(c, config, p.id);
  return {id, corrige: corrige ? corrige.code : null, excepciones};
}

export async function aprobarPeriodo(c, config, {periodo: p, actor}) {
  if (p.status !== 'en_revision') fail(409, 'TRANSICION_INVALIDA', `${p.status} → aprobado no permitido (envíe primero a revisión)`);
  const pol = await politicaNomina(c, config, {requerida: true});
  const politica = pol.payload;
  const run = (await c.query('SELECT incidents,calculated_by FROM payroll_runs WHERE laboratory_id=$1 AND period_id=$2 AND run=$3', [config.labId, p.id, p.current_run])).rows[0];
  const excepciones = [];
  // AUD-46: con «Quien calcula no aprueba» apagada, aprobar lo que uno mismo calculó (o envió a revisión, que la regla encendida
  // también impide) deja la excepción en la auditoría, con la versión de la política que la apagó.
  if (run.calculated_by === actor || p.review_by === actor) {
    if (reglaActiva(politica, 'separar_calculo_y_aprobacion')) {
      fail(409, 'SEGREGACION_FUNCIONES', 'la política exige que apruebe una persona distinta de quien calculó y envió a revisión');
    }
    excepciones.push(excepcion(pol, 'separar_calculo_y_aprobacion'));
  }
  const propios = (await c.query('SELECT count(*)::int AS n FROM payroll_adjustments WHERE laboratory_id=$1 AND period_id=$2 AND created_by=$3',
    [config.labId, p.id, actor])).rows[0].n;
  if (propios) {
    if (reglaActiva(politica, 'separar_ajuste_y_aprobacion')) {
      fail(409, 'SEGREGACION_FUNCIONES', `usted registró ${propios} ajuste(s) de este periodo: lo aprueba otra persona`);
    }
    excepciones.push(excepcion(pol, 'separar_ajuste_y_aprobacion'));
  }
  if (run.incidents > 0) fail(409, 'PERIODO_CON_INCIDENCIAS', `${run.incidents} participación(es) sin tarifa o sin configuración vigente`);
  // Bloquea las participaciones del cálculo: una corrección concurrente espera y, al aprobar, queda rechazada.
  await c.query(`SELECT p.id FROM piecework_participations p JOIN payroll_run_items i ON (i.laboratory_id,i.participation_id)=(p.laboratory_id,p.id)
    WHERE i.laboratory_id=$1 AND i.period_id=$2 AND i.run=$3 ORDER BY p.id FOR UPDATE OF p`, [config.labId, p.id, p.current_run]);
  const f = await frescura(c, config, p);
  if (!f.vigente) fail(409, 'CALCULO_DESACTUALIZADO', `reabra y recalcule: ${f.nuevas} nueva(s), ${f.cambiadas} corregida(s)${f.configuracion ? ', configuración modificada' : ''}`);
  // Al aprobar, el disparador de 062 liquida cada participación pagable (payroll_settlements): una ya liquidada lo impide.
  await avanzarRevision(c, config, p.id, "status='aprobado',approved_by=$3,approved_at=clock_timestamp()", [actor]);
  return {excepciones};
}

// Pago manual (sin banco): el importe es el total aprobado que calcula el servidor, en centavos (AUD-16; con datos anteriores a
// 062 se redondea al centavo y la base no admite otra cosa). `staffIds` null = todos los pendientes. El periodo queda pagado
// cuando ya no hay empleados con total positivo sin pago vigente. AUD-09: quien paga no es quien aprobó.
export async function registrarPagos(c, config, {periodo: p, actor, operation, staffIds, pagadoEl, metodo, referencia}) {
  if (p.status === 'pagado') fail(409, 'PERIODO_PAGADO', 'el periodo ya está pagado');
  if (p.status !== 'aprobado') fail(409, 'PERIODO_NO_APROBADO', 'solo se paga un periodo aprobado');
  const pol = await politicaNomina(c, config, {requerida: true});
  const politica = pol.payload;
  if (!politica.metodos_pago.includes(metodo)) fail(422, 'METODO_NO_PERMITIDO', `método no permitido por la política: ${metodo}`);
  const excepciones = [];
  if (p.approved_by === actor) {
    if (reglaActiva(politica, 'separar_aprobacion_y_pago')) fail(409, 'SEGREGACION_FUNCIONES', 'quien aprobó el periodo no registra sus pagos: los registra otra persona');
    excepciones.push(excepcion(pol, 'separar_aprobacion_y_pago'));
  }
  const hoy = (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
  const fecha = pagadoEl ?? hoy;
  if (fecha > hoy) fail(422, 'DATOS_INVALIDOS', 'la fecha de pago no puede ser futura');
  const totales = await totalesPeriodo(c, config, p);
  const positivo = t => aEscala(t.total) > 0n;
  const pendientes = totales.filter(t => positivo(t) && !t.payment_id);
  let elegidos = pendientes;
  if (staffIds) {
    elegidos = [];
    for (const sid of staffIds) {
      const t = totales.find(x => x.staff_id === sid);
      if (!t) fail(422, 'DATOS_INVALIDOS', 'el empleado no tiene líneas ni ajustes en el periodo');
      if (t.payment_id) fail(409, 'PAGO_REGISTRADO', `${t.display_name} ya tiene el pago ${t.payment_folio}`);
      if (!positivo(t)) fail(409, 'SIN_SALDO_A_PAGAR', `${t.display_name} no tiene total positivo (${t.total})`);
      elegidos.push(t);
    }
  }
  const pagos = [];
  for (const t of elegidos) {
    const row = await guarded({payroll_payments_vigente: [409, 'PAGO_REGISTRADO', 'el empleado ya tiene un pago vigente en este periodo']}, async () => (await c.query(
      `INSERT INTO payroll_payments(laboratory_id,id,period_id,staff_id,amount,paid_on,method,reference,recorded_by,operation_id)
       VALUES($1,$2,$3,$4,round($5::numeric,2),$6,$7,$8,$9,$10) RETURNING folio,amount::text AS amount`,
      [config.labId, randomUUID(), p.id, t.staff_id, t.total, fecha, metodo, referencia ?? null, actor, operation])).rows[0]);
    pagos.push({staff_id: t.staff_id, folio: row.folio, amount: row.amount});
  }
  const restantes = pendientes.filter(t => !elegidos.some(x => x.staff_id === t.staff_id)).length;
  await avanzarRevision(c, config, p.id, restantes === 0 ? "status='pagado',paid_at=clock_timestamp()" : '');
  return {pagos, pagado: restantes === 0, pendientes: restantes, excepciones};
}

// AUD-08: un pago equivocado se reversa con motivo, una sola vez y sin borrarlo; lo autoriza una persona distinta de quien lo
// registró (AUD-09, regla separar_pago_y_reverso). El empleado vuelve a tener su pago pendiente (se registra el correcto) y un
// periodo pagado vuelve a aprobado. Sus líneas y ajustes no cambian: el periodo aprobado sigue inmutable.
export async function reversarPago(c, config, {periodo: p, actor, operation, pagoId, motivo}) {
  if (!['aprobado', 'pagado'].includes(p.status)) fail(409, 'TRANSICION_INVALIDA', 'solo se reversa el pago de un periodo aprobado o pagado');
  const pol = await politicaNomina(c, config, {requerida: true});
  const pago = (await c.query(`SELECT pp.id,pp.folio,pp.staff_id,pp.amount::text AS amount,pp.recorded_by,pp.reversed_at,sm.display_name
    FROM payroll_payments pp JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(pp.laboratory_id,pp.staff_id)
    WHERE pp.laboratory_id=$1 AND pp.period_id=$2 AND pp.id=$3 FOR UPDATE OF pp`, [config.labId, p.id, pagoId])).rows[0];
  if (!pago) fail(404, 'NO_ENCONTRADO', 'el pago no existe en este periodo');
  if (pago.reversed_at) fail(409, 'PAGO_REVERSADO', `el pago ${pago.folio} ya está reversado`);
  const excepciones = [];
  if (pago.recorded_by === actor) {
    if (reglaActiva(pol.payload, 'separar_pago_y_reverso')) {
      fail(409, 'SEGREGACION_FUNCIONES', `el reverso del pago ${pago.folio} lo autoriza una persona distinta de quien lo registró`);
    }
    excepciones.push(excepcion(pol, 'separar_pago_y_reverso'));
  }
  await c.query(`UPDATE payroll_payments SET reversed_at=clock_timestamp(),reversed_by=$4,reversal_reason=$5,reversal_operation_id=$6
    WHERE laboratory_id=$1 AND period_id=$2 AND id=$3`, [config.labId, p.id, pago.id, actor, motivo, operation]);
  await avanzarRevision(c, config, p.id, p.status === 'pagado' ? "status='aprobado',paid_at=NULL" : '');
  return {pago: {id: pago.id, folio: pago.folio, staff_id: pago.staff_id, amount: pago.amount, nombre: pago.display_name}, excepciones};
}
