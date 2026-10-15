// SPEC R-62 (CA-062; V-357; DEC-CAP-64): búsqueda por nombre y aviso de nombre repetido o parecido en el catálogo.
// Sin valores de fábrica: el umbral de «parecido» lo configura el laboratorio (ámbito `catalogo.nombres_parecidos`).
import {claveBusquedaConcepto} from './captura-catalogo.mjs';

export const NOMBRE_TIPO_CAPTURA = Object.freeze({fija:'Fija',implante:'Implantes',removible:'Removible',guardas:'Guarda',ortodoncia:'Ortodoncia',servicios:'Servicios'});

const nombreDe = c => c?.display_name ?? c?.definition?.display_name ?? '';
const activoDe = c => (c?.enabled ?? c?.definition?.enabled) !== false;
const tipoDe = c => c?.category ?? c?.definition?.category;

// Distancia de edición (Levenshtein) entre dos claves ya normalizadas.
export function distanciaEdicion(a, b) {
  if (a === b) return 0;
  let prev = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// R-62: conceptos activos de OTROS tipos cuyo nombre contiene lo escrito. Texto literal de la SPEC.
export function conceptosEnOtrosTipos(busqueda, tipoActual, conceptos) {
  const clave = claveBusquedaConcepto(String(busqueda ?? ''));
  if (!clave) return [];
  return (conceptos ?? []).filter(c => tipoDe(c) !== tipoActual && NOMBRE_TIPO_CAPTURA[tipoDe(c)] && activoDe(c)
    && claveBusquedaConcepto(nombreDe(c)).includes(clave))
    .map(c => ({id: c.id, concepto: nombreDe(c), tipo: tipoDe(c), texto: `${nombreDe(c)} está en ${NOMBRE_TIPO_CAPTURA[tipoDe(c)]}`}));
}

// V-357: otros conceptos del mismo tipo con el mismo nombre normalizado (igual) o, si hay umbral, parecido
// (0 < distancia <= umbral). umbral null o no entero >= 1: solo avisa del nombre igual.
export function avisosNombreConcepto(nombre, tipo, conceptos, {umbral = null, excluirId = null} = {}) {
  const clave = claveBusquedaConcepto(String(nombre ?? ''));
  if (!clave) return [];
  const usar = Number.isInteger(umbral) && umbral > 0 ? umbral : 0;
  const tipoNombre = NOMBRE_TIPO_CAPTURA[tipo];
  const out = [];
  for (const c of conceptos ?? []) {
    if (tipoDe(c) !== tipo || (excluirId && c.id === excluirId)) continue;
    const d = distanciaEdicion(clave, claveBusquedaConcepto(nombreDe(c)));
    if (d > usar) continue;
    out.push({id: c.id, concepto: nombreDe(c), tipo, motivo: d === 0 ? 'igual' : 'parecido', distancia: d,
      texto: `Ya hay en ${tipoNombre} un concepto con el mismo nombre o uno parecido: «${nombreDe(c)}». Revise que no sea el mismo; puede guardar.`});
  }
  return out.sort((x, y) => x.distancia - y.distancia || x.concepto.localeCompare(y.concepto)).slice(0, 5);
}

export const nombreRepetido = (nombre, tipo, conceptos, excluirId = null) => avisosNombreConcepto(nombre, tipo, conceptos, {umbral: null, excluirId});
