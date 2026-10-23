// SPEC R-62 (CA-062; V-357; DEC-CAP-64): búsqueda por nombre y aviso de nombre repetido o parecido en el catálogo.
// «Parecido» = uno contiene al otro, sin acentos ni mayúsculas; sin umbral (decisión de David, 2026-10-21).
import {claveBusquedaConcepto} from './captura-catalogo.mjs';

export const NOMBRE_TIPO_CAPTURA = Object.freeze({fija:'Fija',implante:'Implantes',removible:'Removible',guardas:'Guarda',ortodoncia:'Ortodoncia',servicios:'Servicios'});

const nombreDe = c => c?.display_name ?? c?.definition?.display_name ?? '';
const activoDe = c => (c?.enabled ?? c?.definition?.enabled) !== false;
const tipoDe = c => c?.category ?? c?.definition?.category;

// R-62: conceptos activos de OTROS tipos cuyo nombre contiene lo escrito. Texto literal de la SPEC.
export function conceptosEnOtrosTipos(busqueda, tipoActual, conceptos) {
  const clave = claveBusquedaConcepto(String(busqueda ?? ''));
  if (!clave) return [];
  return (conceptos ?? []).filter(c => tipoDe(c) !== tipoActual && NOMBRE_TIPO_CAPTURA[tipoDe(c)] && activoDe(c)
    && claveBusquedaConcepto(nombreDe(c)).includes(clave))
    .map(c => ({id: c.id, concepto: nombreDe(c), tipo: tipoDe(c), texto: `${nombreDe(c)} está en ${NOMBRE_TIPO_CAPTURA[tipoDe(c)]}`}));
}

// V-357: otros conceptos del mismo tipo con el mismo nombre normalizado (igual) o en que uno contiene al otro (parecido).
export function avisosNombreConcepto(nombre, tipo, conceptos, {excluirId = null} = {}) {
  const clave = claveBusquedaConcepto(String(nombre ?? ''));
  if (!clave) return [];
  const tipoNombre = NOMBRE_TIPO_CAPTURA[tipo];
  const out = [];
  for (const c of conceptos ?? []) {
    if (tipoDe(c) !== tipo || (excluirId && c.id === excluirId)) continue;
    const otra = claveBusquedaConcepto(nombreDe(c));
    if (!otra || (otra !== clave && !otra.includes(clave) && !clave.includes(otra))) continue;
    out.push({id: c.id, concepto: nombreDe(c), tipo, motivo: otra === clave ? 'igual' : 'parecido',
      texto: `Ya hay en ${tipoNombre} un concepto con el mismo nombre o uno parecido: «${nombreDe(c)}». Revise que no sea el mismo; puede guardar.`});
  }
  return out.sort((x, y) => (x.motivo === 'igual' ? 0 : 1) - (y.motivo === 'igual' ? 0 : 1) || x.concepto.localeCompare(y.concepto)).slice(0, 5);
}

export const nombreRepetido = (nombre, tipo, conceptos, excluirId = null) => avisosNombreConcepto(nombre, tipo, conceptos, {excluirId}).filter(a => a.motivo === 'igual');
