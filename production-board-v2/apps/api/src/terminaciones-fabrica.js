import {randomUUID} from 'node:crypto';

// Terminaciones cervicales de fábrica (paso 5 del trabajo en la captura). 219 (David, 2026-10-30): hombro, chaflán y filo de
// cuchillo. 254 (David, 2026-12-06): la lista y su orden en el menú pasan a chaflán, chaflán profundo, hombro, hombro
// redondeado, filo de cuchillo y preparación vertical (BOPT); «Sin especificar» y «Otra» las pone la captura, no el catálogo.
// No es un dato que solo da el laboratorio: David las fijó como valores de fábrica, y el laboratorio las edita, agrega o
// desactiva en Configuración › Terminaciones cervicales. Las llaman npm run instalar, la actualización (migrar) de una
// instalación existente y la semilla de desarrollo. Corre como dueño de la base.
export const TERMINACIONES_CERVICALES_FABRICA = Object.freeze([
  ['chaflan', 'Chaflán'], ['chaflan_profundo', 'Chaflán profundo'], ['hombro', 'Hombro'], ['hombro_redondeado', 'Hombro redondeado'],
  ['filo_cuchillo', 'Filo de cuchillo'], ['bopt', 'Preparación vertical (BOPT)'],
]);
const ordinalFabrica = i => (i + 1) * 10;
// Orden con que la 219 las dejó: solo una terminación que sigue con ese orden y esa etiqueta se mueve al orden nuevo.
const ORDEN_219 = Object.freeze([['hombro', 'Hombro', 10], ['chaflan', 'Chaflán', 20], ['filo_cuchillo', 'Filo de cuchillo', 30]]);

async function alta(c, labId, i) {
  const [code, label] = TERMINACIONES_CERVICALES_FABRICA[i];
  await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal,active,attributes)
    VALUES($1,$2,'terminaciones_cervicales',$3,$4,NULL,$5,true,'{}'::jsonb)`, [labId, randomUUID(), code, label, ordinalFabrica(i)]);
}

// Catálogo vacío (instalación nueva o anterior a la 219): crea todas. Devuelve cuántas creó.
export async function crearTerminacionesDeFabrica(c, labId) {
  if ((await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales' LIMIT 1", [labId])).rowCount) return 0;
  for (const i of TERMINACIONES_CERVICALES_FABRICA.keys()) await alta(c, labId, i);
  return TERMINACIONES_CERVICALES_FABRICA.length;
}

// 254, instalación que ya tenía las de la 219: agrega las de fábrica cuyo código no existe (una desactivada por el laboratorio
// sigue existiendo y no se repone) y pasa al orden nuevo solo las que conservan el orden y la etiqueta de la 219, así que
// una edición del laboratorio nunca se revierte. Repetirla no cambia nada. Devuelve {altas, reordenadas}.
export async function completarTerminacionesDeFabrica254(c, labId) {
  const actuales = new Map((await c.query("SELECT code,label,ordinal FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales'", [labId])).rows.map(r => [r.code, r]));
  if (!actuales.size) return {altas: 0, reordenadas: 0};
  let altas = 0, reordenadas = 0;
  for (const [i, [code]] of TERMINACIONES_CERVICALES_FABRICA.entries()) if (!actuales.has(code)) {await alta(c, labId, i); altas++;}
  for (const [code, label, ordinal] of ORDEN_219) {
    const r = actuales.get(code), nuevo = ordinalFabrica(TERMINACIONES_CERVICALES_FABRICA.findIndex(([x]) => x === code));
    if (r && r.label === label && r.ordinal === ordinal && nuevo !== ordinal) {
      await c.query("UPDATE tech_catalog_items SET ordinal=$3,revision=revision+1 WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales' AND code=$2", [labId, code, nuevo]);
      reordenadas++;
    }
  }
  return {altas, reordenadas};
}
