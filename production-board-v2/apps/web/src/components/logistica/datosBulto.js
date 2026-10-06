// Contenido y peso de un bulto: las MISMAS reglas de formato que el esquema del servidor para
// POST /api/v1/logistica/bultos/:id/datos (apps/api/src/modulos/logistica/comandos-salida.js):
//   description: texto recortado de 1 a 300 caracteres, o null para borrarlo;
//   weight_kg: texto /^(0|[1-9][0-9]{0,4})(\.[0-9]{1,3})?$/ con algún dígito distinto de cero (> 0), o null.
// La base repite la regla (numeric(8,3) > 0; 1–300 caracteres). La interfaz solo la presenta antes de enviar: el
// servidor vuelve a validar. Sin dependencias del navegador: tests/logistica-cierre-browser.mjs compara estas
// respuestas con las del servidor.
export const CONTENIDO_MAX = 300;
const PESO_KG = /^(0|[1-9][0-9]{0,4})(\.[0-9]{1,3})?$/;

export function errorContenido(texto) {
  return (texto ?? '').trim().length > CONTENIDO_MAX ? `Máximo ${CONTENIDO_MAX} caracteres.` : null;
}

export function errorPeso(texto) {
  const v = (texto ?? '').trim();
  if (!v) return null;
  if (!PESO_KG.test(v)) return 'Kilogramos con punto decimal: hasta 5 enteros y 3 decimales (p. ej. 0.350).';
  if (!/[1-9]/.test(v)) return 'El peso debe ser mayor que cero.';
  return null;
}

// Mismo número con otra escritura (0.35 = 0.350): no cuenta como cambio.
const pesoNormal = (v) => (v == null ? null : v.includes('.') ? v.replace(/\.?0+$/, '') : v);

// Cuerpo del comando con SOLO los campos que cambian; un campo vaciado viaja como null (el servidor lo borra).
// Sin campos = sin cambios (el servidor también lo rechaza).
export function cambiosBulto(bulto, form) {
  const contenido = (form?.contenido ?? '').trim() || null;
  const peso = (form?.peso ?? '').trim() || null;
  return {
    ...(contenido !== (bulto?.description ?? null) ? { description: contenido } : {}),
    ...(pesoNormal(peso) !== pesoNormal(bulto?.weight_kg ?? null) ? { weight_kg: peso } : {}),
  };
}
