// Ruta elegida por el metal y la prueba que indica el dentista (220; PRO-57, David 2026-11-01: «Automática»).
// Al pasar a producción, de las alternas vigentes con condición del concepto se usa la que cumple más condiciones (metal
// impreso o colado; si el trabajo lleva o no la prueba indicada). Sin ninguna que cumpla, queda la ruta propuesta.
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {audit} from '../comun.js';
import {eventoOrden} from './ordenes.js';

// La aleación y el tipo los indica el dentista; el proceso se deduce (hoja 3 del laboratorio, David 2026-11-03).
export const METALES_CAPTURA = {impreso: 'Metal cerámico · corona (metal impreso)', colado_ceramico: 'Metal cerámico · incrustación (metal colado)',
  colado_npg: 'NPG · corona o incrustación (metal colado)'};
const familiaMetal = m => m === 'impreso' ? 'impreso' : m ? 'colado' : null;

// ¿El concepto pide el metal en la captura? Sí, si alguna alterna vigente depende del metal.
export async function pideMetalConcepto(c, config, catalogItemId) {
  return (await c.query(`SELECT 1 FROM catalog_item_route_alternates WHERE laboratory_id=$1 AND catalog_item_id=$2 AND retired_at IS NULL
    AND when_metal IS NOT NULL LIMIT 1`, [config.labId, catalogItemId])).rowCount > 0;
}

// Devuelve {alternate_id, route_id, code, reason} o null si queda la ruta propuesta.
export async function rutaAutomaticaTrabajo(c, config, {workId, position, catalogItemId}) {
  const alternas = (await c.query(`SELECT a.id,a.route_id,r.code,a.when_metal,a.when_proof_code,a.when_with_proof
    FROM catalog_item_route_alternates a JOIN production_routes r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.route_id)
    WHERE a.laboratory_id=$1 AND a.catalog_item_id=$2 AND a.retired_at IS NULL AND (a.when_metal IS NOT NULL OR a.when_proof_code IS NOT NULL)
    FOR SHARE OF a`, [config.labId, catalogItemId])).rows;
  if (!alternas.length) return null;
  const metal = (await c.query(`SELECT v.metal_process FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.id=$2`, [config.labId, workId])).rows[0]?.metal_process ?? null;
  if (!metal && alternas.some(a => a.when_metal)) {
    throw new ApiError(409, 'METAL_SIN_INDICAR', `Falta indicar el metal del trabajo ${position} (impreso, colado cerámico o colado NPG) para elegir su ruta.`);
  }
  // Pruebas vigentes del trabajo: la última actualización no la canceló.
  const pruebas = new Set((await c.query(`SELECT p.proof_code FROM order_proofs p LEFT JOIN LATERAL(SELECT kind FROM order_proof_events
    WHERE laboratory_id=p.laboratory_id AND proof_id=p.id ORDER BY seq DESC LIMIT 1)e ON true
    WHERE p.laboratory_id=$1 AND p.work_id=$2 AND p.kind='catalogo' AND coalesce(e.kind,'creada') NOT IN('cancelada','cerrada_por_cancelacion')`,
  [config.labId, workId])).rows.map(r => r.proof_code));
  const cumple = a => (!a.when_metal || a.when_metal === familiaMetal(metal)) && (!a.when_proof_code || pruebas.has(a.when_proof_code) === a.when_with_proof);
  const peso = a => (a.when_metal ? 1 : 0) + (a.when_proof_code ? 1 : 0);
  const candidatas = alternas.filter(cumple).sort((a, b) => peso(b) - peso(a));
  if (!candidatas.length) return null;
  if (candidatas[1] && peso(candidatas[1]) === peso(candidatas[0])) {
    throw new ApiError(409, 'RUTA_AMBIGUA', `El trabajo ${position} cumple las condiciones de dos rutas alternas (${candidatas[0].code} y ${candidatas[1].code}). Ajuste las condiciones en Producción › Rutas › Ruteo del catálogo.`);
  }
  const a = candidatas[0];
  const prueba = a.when_proof_code ? `; ${a.when_with_proof ? 'con' : 'sin'} la prueba indicada` : '';
  return {alternate_id: a.id, route_id: a.route_id, code: a.code, automatica: true, reason: `Ruta automática: ${METALES_CAPTURA[metal] ?? 'metal sin indicar'}${prueba}.`};
}

// Registra cada ajuste de ruta (manual o automático) con la asignación original y la efectiva (050), en la actividad de la
// orden y en la auditoría. `lista` trae {work_id,position,catalog_item_id,default_line,default_route,default_code,route_id,ajuste}.
export async function registrarAjustesRuta(c, config, {orderId, auth, key, lista, created}) {
  for (const w of lista.filter(x => x.ajuste)) {
    const unidad = created.find(u => u.work_id === w.work_id);
    const pu = (await c.query('SELECT line_id,route_version FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, unidad.unit_id])).rows[0];
    await c.query(`INSERT INTO work_route_adjustments(laboratory_id,id,order_id,work_id,unit_id,catalog_item_id,catalog_line_id,catalog_route_id,
      effective_line_id,effective_route_id,effective_route_version,alternate_id,reason,actor_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [config.labId, randomUUID(), orderId, w.work_id, unidad.unit_id, w.catalog_item_id, w.default_line, w.default_route, pu.line_id, w.route_id, pu.route_version,
      w.ajuste.alternate_id, w.ajuste.reason, auth.user_id, key]);
    const automatica = w.ajuste.automatica === true;
    await eventoOrden(c, config, {orderId, actor: auth.user_id, type: 'ruta_ajustada', title: `${automatica ? 'Ruta elegida' : 'Ruta ajustada'} · trabajo ${w.position}`,
      detail: `${w.default_code} → ${w.ajuste.code} (${unidad.code}). ${automatica ? '' : 'Motivo: '}${w.ajuste.reason}`.slice(0, 2000),
      data: {unit: unidad.code, catalog_route: w.default_code, effective_route: w.ajuste.code, ...(automatica ? {automatica: true} : {})}});
    await audit(c, config, {actor: auth.user_id, operation: key, module: 'ordenes', entity: 'orden', entityId: orderId, action: 'ruta_ajustada',
      data: {trabajo: String(w.position), unidad: unidad.code, ruta_catalogo: w.default_code, ruta_efectiva: w.ajuste.code, motivo: w.ajuste.reason,
        ...(automatica ? {automatica: true} : {})}});
  }
}

// Validación compartida (tablero y Captura) de una ruta elegida a mano al pasar a producción (bloque D, opción c; SPEC-02 §9.4;
// decisión de David 2026-11-12, hallazgo 10): una ruta distinta de la propuesta por el catálogo solo se acepta si es una alterna
// vigente de la variante, exige motivo y una estación inicial activa. Devuelve el ajuste a registrar, o null si coincide con la
// propuesta. `w` trae {position,catalog_item_id,default_route}.
export async function ajusteRutaManual(c, config, {w, route, reason}) {
  if (route === w.default_route) return null;
  const alterna = (await c.query(`SELECT a.id,r.code FROM catalog_item_route_alternates a JOIN production_routes r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.route_id)
    WHERE a.laboratory_id=$1 AND a.catalog_item_id=$2 AND a.route_id=$3 AND a.retired_at IS NULL FOR SHARE OF a`, [config.labId, w.catalog_item_id, route])).rows[0];
  if (!alterna) {
    throw new ApiError(422, 'RUTA_NO_COMPATIBLE', `RUTA_NO_COMPATIBLE: la ruta elegida para el trabajo ${w.position} no es la propuesta del catálogo ni una alterna declarada para su variante (Producción › Rutas › Ruteo del catálogo)`);
  }
  if (!reason) throw new ApiError(422, 'MOTIVO_REQUERIDO', `MOTIVO_REQUERIDO: ajustar la ruta del trabajo ${w.position} exige motivo`);
  const inicial = (await c.query(`SELECT s.active FROM route_versions v JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)
    JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE v.laboratory_id=$1 AND v.route_id=$2 AND v.status='publicada'
    ORDER BY n.ordinal LIMIT 1`, [config.labId, route])).rows[0];
  if (inicial && !inicial.active) throw new ApiError(409, 'ESTACION_INICIAL_INACTIVA', `ESTACION_INICIAL_INACTIVA: la ruta ${alterna.code} empieza en una estación inactiva`);
  return {alternate_id: alterna.id, code: alterna.code, reason};
}
