// R-220: PostgreSQL length cuenta puntos de código, tras quitar espacios de los extremos.
// No son grafemas, bytes ni unidades UTF-16: un astral cuenta uno y una marca combinante cuenta uno.
export const LONGITUD_PACIENTE=300, LONGITUD_TEXTO_CAPTURA=10000;
export const longitudTexto=value=>typeof value==='string'?[...value.trim()].length:0;
export function mensajeLimiteCaptura(path,value) {
 if(typeof value!=='string') return null;
 if(path?.length===2&&path[0]==='header'&&path[1]==='patient_reference') {
  const actual=longitudTexto(value);
  return actual>LONGITUD_PACIENTE?`El nombre del paciente admite hasta 300 caracteres; lleva ${actual}. Acórtalo para guardar.`:null;
 }
 const actual=longitudTexto(value);
 if(actual<=LONGITUD_TEXTO_CAPTURA) return null;
 if(path?.length===2&&path[0]==='header'&&path[1]==='instructions') return `Las instrucciones admiten hasta 10,000 caracteres; llevan ${actual}. Acórtalas para guardar.`;
 if(path?.length===3&&path[0]==='works'&&Number.isInteger(path[1])) {
  if(path[2]==='instructions') return `Las instrucciones del trabajo ${path[1]+1} admiten hasta 10,000 caracteres; llevan ${actual}.`;
  if(path[2]==='description') return `La descripción del trabajo ${path[1]+1} admite hasta 10,000 caracteres; lleva ${actual}.`;
 }
 return null;
}
export function erroresTextosCaptura({patient,instructions,works}) {
 return [mensajeLimiteCaptura(['header','patient_reference'],patient),mensajeLimiteCaptura(['header','instructions'],instructions),
  ...works.flatMap((w,i)=>[mensajeLimiteCaptura(['works',i,'description'],w.description),mensajeLimiteCaptura(['works',i,'instructions'],w.instructions)])].filter(Boolean);
}

// Textos literales de SPEC §8.3 (R-220) para los campos que comparten texto en varias rutas.
// V-034 · cualquier motivo (500); V-035 · nombre de archivo (200); V-355 · observaciones al devolver (4,000).
export const mensajeMotivoLargo=actual=>`El motivo admite hasta 500 caracteres; lleva ${actual}.`;
export const mensajeNombreArchivoLargo=actual=>`El nombre del archivo admite hasta 200 caracteres; lleva ${actual}. Cámbialo antes de subirlo.`;
export const mensajeObservacionesLargas=actual=>`Las observaciones admiten hasta 4,000 caracteres; llevan ${actual}.`;
