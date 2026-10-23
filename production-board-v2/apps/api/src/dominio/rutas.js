// Dominio de rutas de producción (módulo rutas). Reglas puras y consultas reutilizables; los comandos viven en
// modulos/rutas.js. Las reglas de publicación son las DECIDIDAS para el ERP:
//  - toda versión publicada termina en el nodo de Entrega (única estación de Entrega en la versión) y tiene al menos un
//    nodo de Calidad antes; Calidad y Entrega son obligatorios (la UP no sale de Calidad sin inspección aprobada);
//  - todas las estaciones de la versión están activas.
// Advertencias (no bloquean): pasos sin tiempo (Configuración → Tiempos de producción; decisión de David del 2026-10-18:
// la ruta se publica y Riesgo de entrega avisa «estimación incompleta»), ruta inactiva, sin variantes del catálogo
// asignadas, recetas que apuntan a nodos que no existen en la versión, ningún nodo operativo antes de Calidad.
// El tipo de nodo (opcional, condicional, paralelo, decisión) se guarda como referencia: el motor actual
// (dominio/flujo.js) recorre todos los nodos en secuencia.

import {minutosEfectivos} from '../../../../shared/flujo/tiempos.js';
import {leerTiempos, tiempoDeRuta} from './tiempos.js';
import {currentSettings} from '../comun.js';

export const TIPOS_NODO = ['obligatorio', 'opcional', 'condicional', 'paralelo', 'decision'];
export const TIPOS_ESTACION = ['operativa', 'calidad', 'entrega'];
// Transiciones de versión declaradas por el módulo; el disparador guard_route_version (022) las repite.
export const TRANSICIONES_VERSION = {borrador: ['publicada'], publicada: ['archivada'], archivada: []};

export const CODIGO_ESTACION = /^[a-z][a-z0-9_]{1,30}$/;
export const CODIGO_LINEA = /^[a-z][a-z0-9_]{1,30}$/;
export const CODIGO_RUTA = /^[A-Z][A-Z0-9-]{2,39}$/;
export const CODIGO_NODO = /^[a-z0-9][a-z0-9_-]{0,39}$/;

// Texto → código ASCII en minúsculas (sin acentos), con el separador indicado.
export function slug(text, sep = '_', max = 30) {
  const s = String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');
  return s.slice(0, max).replace(new RegExp(`\\${sep}+$`), '');
}

// Primer código libre: base, base_2, base_3… (ajustado al largo máximo).
export function codigoLibre(base, usados, {sep = '_', max = 31} = {}) {
  if (!usados.has(base)) return base;
  for (let i = 2; i < 10000; i++) {
    const suf = `${sep}${i}`;
    const cand = `${base.slice(0, max - suf.length)}${suf}`;
    if (!usados.has(cand)) return cand;
  }
  throw new Error('sin código libre');
}

// Código de estación o línea a partir del nombre: empieza con letra, 2 a 31 caracteres [a-z0-9_].
export function codigoMaestro(label, prefijo) {
  let base = slug(label, '_', 31);
  if (!/^[a-z]/.test(base)) base = `${prefijo}_${base}`.replace(/_+$/, '');
  if (base.length < 2) base = `${prefijo}_${base || 'nuevo'}`;
  return base.slice(0, 31).replace(/_+$/, '');
}

// Código de nodo a partir de la etiqueta.
export function codigoNodo(label) {
  const base = slug(label, '-', 40);
  return CODIGO_NODO.test(base) ? base : 'nodo';
}

export async function nodosVersion(c, config, routeId, version) {
  return (await c.query(`SELECT n.ordinal,n.node_code,n.label,n.node_type,n.estimated_minutes,n.station_id,s.code AS station_code,
    s.label AS station_label,s.kind AS station_kind,s.active AS station_active
    FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
    WHERE n.laboratory_id=$1 AND n.route_id=$2 AND n.version=$3 ORDER BY n.ordinal`, [config.labId, routeId, version])).rows;
}

// Variantes del catálogo que proponen esta ruta y líneas de su receta vigente con nodo de consumo.
export async function catalogoDeRuta(c, config, routeId) {
  const items = (await c.query(`SELECT r.catalog_item_id,cv.display_name,ci.category FROM catalog_item_routing r
    JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(r.laboratory_id,r.catalog_item_id)
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE r.laboratory_id=$1 AND r.route_id=$2 ORDER BY cv.display_name`, [config.labId, routeId])).rows;
  const materials = (await c.query(`SELECT l.route_node AS node_code,s.code AS sku_code,s.display_name AS sku_name,l.quantity::text AS quantity,l.unit,
    cv.display_name AS variant
    FROM catalog_item_routing r
    JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(r.laboratory_id,r.catalog_item_id)
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
    JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(ci.laboratory_id,ci.id,ci.current_version)
    JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)=(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
    JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
    WHERE r.laboratory_id=$1 AND r.route_id=$2 AND l.route_node IS NOT NULL ORDER BY l.route_node,s.code,cv.display_name`, [config.labId, routeId])).rows;
  return {items, materials};
}

const nombre = n => `«${n.label}»`;
const lista = (xs, max = 4) => xs.slice(0, max).join(', ') + (xs.length > max ? ` y ${xs.length - max} más` : '');

// Evaluación pura de las reglas de publicación. `nodes` ordenados por ordinal con station_kind/station_active. `tiempos`:
// juego guardado de la ruta (o null: minutos de los nodos) y jornada en horas, para «día».
export function evaluarReglas({nodes, routeActive = true, catalogItems = [], materials = [], tiempos = {juego: null, jornadaH: null}}) {
  const reglas = [];
  const add = (id, label, severidad, ok, detalle = null) => reglas.push({id, label, severidad, ok, detalle: ok ? null : detalle});
  const last = nodes.at(-1);
  const entregas = nodes.filter(n => n.station_kind === 'entrega');
  const calidadAntes = last ? nodes.filter(n => n.station_kind === 'calidad' && n.ordinal < last.ordinal) : [];

  let detalleEntrega = 'La ruta no tiene nodos: agregue los pasos y cierre con Calidad → Entrega.';
  if (last && last.station_kind !== 'entrega') detalleEntrega = `El último nodo ${nombre(last)} está en ${last.station_label}; la ruta debe terminar en la estación de Entrega.`;
  else if (last && entregas.length > 1) detalleEntrega = `La estación de Entrega solo puede ser el último nodo; también aparece en ${lista(entregas.slice(0, -1).map(nombre))}.`;
  add('cierre_entrega', 'La ruta termina en el nodo de Entrega', 'bloqueante', !!last && last.station_kind === 'entrega' && entregas.length === 1, detalleEntrega);

  add('calidad_antes_de_entrega', 'Hay un nodo de Calidad antes del nodo final de Entrega', 'bloqueante', calidadAntes.length > 0,
    'Agregue un nodo en la estación de Calidad antes de Entrega: la UP no puede salir de Calidad sin inspección aprobada.');

  const cierreOpcional = nodes.filter(n => ['calidad', 'entrega'].includes(n.station_kind) && n.node_type !== 'obligatorio');
  add('cierre_obligatorio', 'Los nodos de Calidad y Entrega son obligatorios', 'bloqueante', cierreOpcional.length === 0,
    `Cambie a «Obligatorio»: ${lista(cierreOpcional.map(nombre))}.`);

  const inactivas = nodes.filter(n => !n.station_active);
  add('estaciones_activas', 'Todos los nodos usan estaciones físicas activas', 'bloqueante', inactivas.length === 0,
    `Estación inactiva en ${lista(inactivas.map(n => `${nombre(n)} (${n.station_label})`))}.`);

  const sinTiempo = nodes.filter(n => minutosEfectivos(tiempoDeRuta(tiempos.juego, n), tiempos.jornadaH) === null);
  add('tiempos_definidos', 'Todos los pasos tienen tiempo en Configuración → Tiempos de producción', 'advertencia', nodes.length > 0 && sinTiempo.length === 0,
    nodes.length ? `Sin tiempo: ${lista(sinTiempo.map(nombre))}. La ruta se publica; Riesgo de entrega marcará sus trabajos con «estimación incompleta».`
      : 'La ruta no tiene nodos.');

  const primeraCalidad = nodes.find(n => n.station_kind === 'calidad');
  const operativos = nodes.filter(n => n.station_kind === 'operativa' && (!primeraCalidad || n.ordinal < primeraCalidad.ordinal));
  add('nodos_operativos', 'Hay al menos un nodo operativo antes de Calidad', 'advertencia', operativos.length > 0,
    'La ruta no tiene pasos de producción antes de la inspección.');

  add('ruta_activa', 'La ruta está activa', 'advertencia', routeActive,
    'La ruta está inactiva: no se incorporarán trabajos con ella hasta activarla.');

  add('variantes_asignadas', 'Hay variantes del catálogo asignadas a la ruta', 'advertencia', catalogItems.length > 0,
    'Ninguna variante del catálogo propone esta ruta; asígnela en «Ruteo del catálogo» después de publicar.');

  const codigos = new Set(nodes.map(n => n.node_code));
  const huerfanos = materials.filter(m => !codigos.has(m.node_code));
  add('materiales_en_nodos', 'Las recetas de las variantes asignadas apuntan a nodos de esta versión', 'advertencia', huerfanos.length === 0,
    `Material sin nodo en esta versión: ${lista(huerfanos.map(m => `${m.sku_code} (${m.variant}) → «${m.node_code}»`))}.`);

  return {reglas, publicable: reglas.every(r => r.severidad !== 'bloqueante' || r.ok)};
}

// Juego de tiempos de la ruta y jornada, para la regla tiempos_definidos.
export async function tiemposDeRuta(c, config, routeId) {
  const {rutas} = await leerTiempos(c, config.labId, {routeId});
  return {juego: rutas[routeId] ?? null, jornadaH: (await currentSettings(c, config, 'produccion.plazos'))?.payload?.jornada_horas ?? null};
}

export async function validarVersion(c, config, route, version) {
  const nodes = await nodosVersion(c, config, route.id, version);
  const {items, materials} = await catalogoDeRuta(c, config, route.id);
  return evaluarReglas({nodes, routeActive: route.active, catalogItems: items, materials, tiempos: await tiemposDeRuta(c, config, route.id)});
}

// Resumen legible de las reglas bloqueantes que fallan (mensaje de 422 al publicar).
export function resumenBloqueos(resultado) {
  return resultado.reglas.filter(r => r.severidad === 'bloqueante' && !r.ok).map(r => `${r.label}: ${r.detalle}`).join(' · ');
}
