import {ApiError} from './security.js';

// Almacén predeterminado de reservas y surtido: el que la base marca is_default (uno por laboratorio, siempre activo). La
// instalación lo crea; antes era una constante del código. Con `requerido`, su ausencia es un rechazo visible (409) en vez
// de un evento que el despachador no podría procesar.
export async function almacenPredeterminado(c, config, {requerido = false} = {}) {
 const id = (await c.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND is_default', [config.labId])).rows[0]?.id ?? null;
 if (!id && requerido) throw new ApiError(409, 'ALMACEN_PREDETERMINADO_AUSENTE', 'No hay almacén predeterminado: la instalación lo crea.');
 return id;
}
