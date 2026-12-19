import {randomUUID} from 'node:crypto';

// PRO-04 (respuesta del laboratorio del 2026-10-31; David, 2026-11-27): Barras es una línea de producción propia. Es un dato que
// dio el laboratorio, no de ejemplo: el laboratorio la renombra o la desactiva en Configuración › Producción. Se crea solo si
// no hay ya una línea con el código «barras», así que una edición o baja del laboratorio nunca se revierte. Sin rutas: las
// rutas de Barras esperan a que el laboratorio diga en qué área va cada paso (SUP-23), y una ruta no se publica con un paso
// sin estación. Las llaman npm run instalar y la actualización (migrar) de una instalación existente; la semilla de
// desarrollo trae su propia línea de ejemplo. Corre como dueño de la base.
export const LINEA_BARRAS_FABRICA = Object.freeze({code: 'barras', label: 'Barras'});
// Modelos (275; David, 2026-12-18): quinto tipo de trabajo con su línea propia, con la misma regla que Barras (se crea una sola
// vez, sin rutas: la ruta de Impresión 3D la arma el laboratorio con sus estaciones).
export const LINEA_MODELOS_FABRICA = Object.freeze({code: 'modelos', label: 'Modelos'});
export const LINEAS_FABRICA = Object.freeze([LINEA_BARRAS_FABRICA, LINEA_MODELOS_FABRICA]);

async function crearLinea(c, labId, linea) {
  if ((await c.query('SELECT 1 FROM production_lines WHERE laboratory_id=$1 AND code=$2', [labId, linea.code])).rowCount) return false;
  await c.query('INSERT INTO production_lines(laboratory_id,id,code,label) VALUES($1,$2,$3,$4)', [labId, randomUUID(), linea.code, linea.label]);
  return true;
}

// Crea las líneas de fábrica que falten y devuelve las que creó.
export async function crearLineasDeFabrica(c, labId) {
  const creadas = [];
  for (const linea of LINEAS_FABRICA) if (await crearLinea(c, labId, linea)) creadas.push(linea);
  return creadas;
}
