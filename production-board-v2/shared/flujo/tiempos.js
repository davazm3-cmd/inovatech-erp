// Tiempos de producción por paso (Configuración → Tiempos de producción; decisión de David del 2026-10-18).
// Un tiempo es {min_value, min_unit, max_value, max_unit, depends, note}; las unidades son 'min', 'h' y 'dia'.
// El cálculo usa el máximo del rango (o el mínimo si solo hay mínimo) y «día» vale una jornada (produccion.plazos
// jornada_horas). Sin número, o en días sin jornada configurada, el paso no tiene minutos: null (no se supone nada).
export const UNIDADES_TIEMPO = ['min', 'h', 'dia'];

export function minutosDe(valor, unidad, jornadaH) {
  if (valor === null || valor === undefined || valor === '') return null;
  const v = Number(valor);
  if (!(v > 0)) return null;
  if (unidad === 'min') return v;
  if (unidad === 'h') return v * 60;
  if (unidad === 'dia') return jornadaH > 0 ? v * jornadaH * 60 : null;
  return null;
}

export function minutosEfectivos(tiempo, jornadaH) {
  if (!tiempo) return null;
  const m = tiempo.max_value != null ? minutosDe(tiempo.max_value, tiempo.max_unit, jornadaH) : minutosDe(tiempo.min_value, tiempo.min_unit, jornadaH);
  return m === null ? null : Math.round(m);
}

// Texto corto para pantallas: «10–15 min», «1 h a 1 día», «depende», «sin dato».
const NOMBRE = {min: 'min', h: 'h', dia: 'día'};
const plural = (v, u) => (u === 'dia' && Number(v) !== 1 ? 'días' : NOMBRE[u]);
const num = v => String(Number(v));
export function textoTiempo(tiempo) {
  if (!tiempo || (tiempo.min_value == null && tiempo.max_value == null)) return tiempo?.depends ? 'depende' : 'sin dato';
  const {min_value: a, min_unit: ua, max_value: b, max_unit: ub} = tiempo;
  let t;
  if (a == null) t = `${num(b)} ${plural(b, ub)}`;
  else if (b == null) t = `desde ${num(a)} ${plural(a, ua)}`;
  else if (Number(a) === Number(b) && ua === ub) t = `${num(b)} ${plural(b, ub)}`;
  else if (ua === ub) t = `${num(a)}–${num(b)} ${plural(b, ub)}`;
  else t = `${num(a)} ${plural(a, ua)} a ${num(b)} ${plural(b, ub)}`;
  return tiempo.depends ? `${t}, depende` : t;
}

// Tiempos por nodo de una ruta: el del producto si lo tiene en ese paso; si no, el de la ruta.
export function tiempoDelPaso(nodeCode, tiemposRuta = {}, tiemposProducto = null) {
  return tiemposProducto?.[nodeCode] ?? tiemposRuta?.[nodeCode] ?? null;
}
