import {randomUUID} from 'node:crypto';

// Terminaciones cervicales de fábrica (paso 5 del trabajo en la captura; David, 2026-10-30, 219): hombro, chaflán y filo de
// cuchillo. No es un dato que solo da el laboratorio: David las confirmó como valores de fábrica, y el laboratorio las edita,
// agrega o desactiva en Configuración › Terminaciones cervicales. Se crean solo si el catálogo no tiene ninguna, así que una
// edición o baja del laboratorio nunca se revierte. Las llaman npm run instalar, la actualización (migrar) de una instalación
// existente y la semilla de desarrollo. Corre como dueño de la base. Devuelve cuántas creó.
export const TERMINACIONES_CERVICALES_FABRICA = Object.freeze([['hombro', 'Hombro'], ['chaflan', 'Chaflán'], ['filo_cuchillo', 'Filo de cuchillo']]);

export async function crearTerminacionesDeFabrica(c, labId) {
  if ((await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales' LIMIT 1", [labId])).rowCount) return 0;
  for (const [i, [code, label]] of TERMINACIONES_CERVICALES_FABRICA.entries()) {
    await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal,active,attributes)
      VALUES($1,$2,'terminaciones_cervicales',$3,$4,NULL,$5,true,'{}'::jsonb)`, [labId, randomUUID(), code, label, (i + 1) * 10]);
  }
  return TERMINACIONES_CERVICALES_FABRICA.length;
}
