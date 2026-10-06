import {currentSettings} from '../comun.js';

// D18 (David, 2026-10-04): «no caduca» explícito por categoría configurada (ámbito inventario.caducidad,
// categorias_sin_caducidad). Un lote de esas categorías puede recibirse sin fecha y queda con expires_at='infinity': «no
// caduca», distinto de NULL («sin dato», que nunca es elegible). Con 'infinity' las comparaciones (vigente, por caducar,
// caducado) y el orden FEFO funcionan sin cambios: el lote queda después de cualquier fecha. Solo la resta de fechas falla
// («cannot subtract infinite dates»); por eso los días a caducidad se calculan con diasACaducidad().
export const NO_CADUCA = 'infinity';
export const diasACaducidad = (col, fecha) => `CASE WHEN isfinite(${col}) THEN (${col}-${fecha}) END`;

export async function categoriasSinCaducidad(c, config) {
  return (await currentSettings(c, config, 'inventario.caducidad'))?.payload?.categorias_sin_caducidad ?? [];
}

// Artículos (de la lista) cuya categoría no caduca. Sin configuración, ninguno: toda recepción exige fecha, como antes.
export async function skusSinCaducidad(c, config, skuIds) {
  const cats = await categoriasSinCaducidad(c, config);
  if (!cats.length || !skuIds.length) return new Set();
  return new Set((await c.query(`SELECT sku_id FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=ANY($2::uuid[])
    AND category_code=ANY($3::text[])`, [config.labId, skuIds, cats])).rows.map(r => r.sku_id));
}

// Caducidad con la que nace un lote: la fecha capturada o, sin fecha, «no caduca» si la categoría lo permite (si no, null:
// quien llama rechaza la captura).
export const caducidadNueva = (fecha, sinCaducidad) => fecha ?? (sinCaducidad ? NO_CADUCA : null);
// Vencido a la fecha del laboratorio (texto ISO de PostgreSQL). «no caduca» nunca vence; sin dato no es «vencido».
export const vencidoEn = (caducidad, fecha) => !!caducidad && caducidad !== NO_CADUCA && caducidad < fecha;
