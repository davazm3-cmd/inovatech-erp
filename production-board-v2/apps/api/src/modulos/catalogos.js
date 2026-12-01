import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse} from '../contracts.js';
import {readRoute, labPermissions, labScope} from '../comun.js';

// Lectura de catálogos técnicos activos para selectores (causas, categorías, zonas…). Cualquier usuario interno del
// laboratorio puede leerlos; su administración vive en Configuración.
// LOG-03 (M-2): la lista de usuarios exige un permiso concreto; la cuenta del mensajero (solo logistica.mensajero) no la lee.
// Quien la usa en la web: notas internas de la orden (ordenes.gestionar, produccion.operar, calidad.inspeccionar) y Estrategias de
// Inteligencia (inteligencia.gestionar); ordenes.leer cubre a quien ve la orden.
const LEER_USUARIOS = ['ordenes.leer', 'ordenes.gestionar', 'produccion.operar', 'calidad.inspeccionar', 'inteligencia.gestionar', 'inteligencia.leer'];
const params = z.strictObject({clave: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/)});

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config);
  read('/api/v1/catalogos-tecnicos/:clave', null, async (c, req, auth) => {
    if (!labPermissions(auth).length) throw new ApiError(403, 'NO_AUTORIZADO');
    const {clave} = parse(params, req.params);
    const items = (await c.query(`SELECT code,label,ordinal FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND active
      ORDER BY ordinal NULLS LAST,label`, [config.labId, clave])).rows;
    return {items};
  });

  // Usuarios activos del laboratorio (solo nombre) para elegir responsables y menciones en notas y tareas.
  read('/api/v1/usuarios-activos', null, async (c, req, auth) => {
    if (!LEER_USUARIOS.some(p => labScope(auth, p))) throw new ApiError(403, 'NO_AUTORIZADO');
    const items = (await c.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND active ORDER BY display_name', [config.labId])).rows;
    return {items};
  });
}
