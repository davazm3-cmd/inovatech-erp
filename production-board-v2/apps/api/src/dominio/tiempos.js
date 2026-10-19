import {minutosEfectivos} from '../../../../shared/flujo/tiempos.js';

// Tiempos de producción guardados (187; Configuración → Tiempos de producción). Lo leen la pantalla de tiempos, la
// estructura del tablero (el motor) y las reglas de publicación de rutas.
const CAMPOS = 'st.node_code,st.min_value::text AS min_value,st.min_unit,st.max_value::text AS max_value,st.max_unit,st.depends,st.note';

// {rutas: {route_id: {revision, steps}}, productos: {route_id: {catalog_item_id: {revision, steps}}}}; steps por node_code.
export async function leerTiempos(c, lab, {routeId = null} = {}) {
  const sets = (await c.query(`SELECT s.id,s.route_id,s.catalog_item_id,s.revision::text AS revision FROM production_time_sets s
    WHERE s.laboratory_id=$1 AND ($2::uuid IS NULL OR s.route_id=$2)`, [lab, routeId])).rows;
  const steps = (await c.query(`SELECT st.set_id,${CAMPOS} FROM production_step_times st JOIN production_time_sets s ON (s.laboratory_id,s.id)=(st.laboratory_id,st.set_id)
    WHERE st.laboratory_id=$1 AND ($2::uuid IS NULL OR s.route_id=$2)`, [lab, routeId])).rows;
  const porJuego = {};
  for (const {set_id, ...s} of steps) (porJuego[set_id] ??= {})[s.node_code] = s;
  const rutas = {}, productos = {};
  for (const s of sets) {
    const juego = {revision: s.revision, steps: porJuego[s.id] ?? {}};
    if (s.catalog_item_id) (productos[s.route_id] ??= {})[s.catalog_item_id] = juego;
    else rutas[s.route_id] = juego;
  }
  return {rutas, productos};
}

export async function tiemposDePaso(c, lab, setId) {
  return (await c.query(`SELECT ${CAMPOS} FROM production_step_times st WHERE st.laboratory_id=$1 AND st.set_id=$2 ORDER BY st.node_code`, [lab, setId])).rows;
}

// Tiempo de la ruta para un paso: el juego guardado manda; sin juego, los minutos del nodo (rutas anteriores a 187).
export function tiempoDeRuta(juegoRuta, node) {
  if (juegoRuta) return juegoRuta.steps[node.node_code] ?? null;
  return node.estimated_minutes > 0 ? {node_code: node.node_code, min_value: null, min_unit: null, max_value: String(node.estimated_minutes), max_unit: 'min', depends: false, note: null} : null;
}

// Estructura del tablero: cada nodo lleva los minutos que usa el motor (estimated_minutes) y si le falta tiempo
// (time_missing; Riesgo de entrega marca «estimación incompleta»). Con juego guardado manda el juego; sin él, los minutos del
// nodo tal cual (un 0 sigue valiendo 0, como antes de 187). Devuelve los tiempos propios de cada producto por node_code
// (null = sin tiempo en ese paso), para la clave «ruta@versión#producto» del motor.
export function aplicarTiempos(routes, tiempos, jornadaH) {
  for (const r of routes) {
    const juego = tiempos.rutas[r.id];
    for (const n of r.nodes ?? []) {
      if (juego) n.estimated_minutes = minutosEfectivos(juego.steps[n.node_code], jornadaH);
      n.time_missing = !(n.estimated_minutes > 0);
    }
  }
  const productos = [];
  for (const [routeId, porProducto] of Object.entries(tiempos.productos)) {
    for (const [catalogItemId, juego] of Object.entries(porProducto)) {
      const steps = Object.fromEntries(Object.entries(juego.steps).map(([code, t]) => [code, minutosEfectivos(t, jornadaH)]));
      if (Object.keys(steps).length) productos.push({route_id: routeId, catalog_item_id: catalogItemId, steps});
    }
  }
  return productos;
}
