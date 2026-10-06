// Consulta compartida de SKU activos del laboratorio: búsqueda por código o nombre y continuación por
// código (único por laboratorio). La usan GET /inventario/recepcion/catalogo (sin cambios de
// contrato) y la búsqueda mínima de SKU de cuarentena. Devuelve hasta limit+1 filas: la fila extra
// solo indica que existe una página siguiente.
export async function searchActiveSkus(c,config,{q,limit,afterCode}) {
 return (await c.query(`SELECT id AS sku_id,code,display_name AS name,unit FROM skus WHERE laboratory_id=$1 AND active
  AND (code ILIKE $2 OR display_name ILIKE $2) AND ($3::text IS NULL OR code>$3) ORDER BY code LIMIT $4`,[config.labId,`%${q}%`,afterCode??null,limit+1])).rows;
}
