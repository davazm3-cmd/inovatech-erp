import {randomUUID} from 'node:crypto';
import {ZONAS_REPARTO_FABRICA} from '../../../shared/reparto-colores.mjs';

// ESC-C4 (David, 2026-11-19): las zonas de reparto del laboratorio, con su color y sus días (calendario del laboratorio,
// shared/reparto-colores.mjs), en el catálogo técnico «zonas» (attributes: {color, dias}). Son datos que dio el laboratorio,
// no de ejemplo; el laboratorio las edita, agrega o desactiva en Configuración › Zonas de entrega. Se crean solo si el
// catálogo no tiene ninguna, así que una edición o baja del laboratorio nunca se revierte. Las llaman npm run instalar y la
// actualización (migrar) de una instalación existente; la semilla de desarrollo trae sus propias zonas de ensayo. Corre como
// dueño de la base. Devuelve cuántas creó.
export async function crearZonasDeFabrica(c, labId) {
  if ((await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='zonas' LIMIT 1", [labId])).rowCount) return 0;
  for (const [i, z] of ZONAS_REPARTO_FABRICA.entries()) {
    await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal,active,attributes)
      VALUES($1,$2,'zonas',$3,$4,NULL,$5,true,$6)`, [labId, randomUUID(), z.code, z.label, (i + 1) * 10, {color: z.color, dias: z.dias}]);
  }
  return ZONAS_REPARTO_FABRICA.length;
}
