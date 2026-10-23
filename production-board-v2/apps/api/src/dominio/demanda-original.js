// Se lee en la misma instantánea RR que D20 y el listado. No se cachea por edad.
export async function demandaOriginalValida(client,laboratoryId){
  const {access}=(await client.query(`SELECT coalesce(
    has_function_privilege(current_user,to_regprocedure('public.inventory_demand_original_valid(uuid)'),'EXECUTE')
    AND has_function_privilege(current_user,to_regprocedure('public.inventory_demand_original_fingerprint()'),'EXECUTE')
    AND has_table_privilege(current_user,to_regclass('public.inventory_demand_original_headers'),'SELECT')
    AND has_table_privilege(current_user,to_regclass('public.inventory_demand_original_pairs'),'SELECT')
    AND has_table_privilege(current_user,to_regclass('public.inventory_demand_original_state'),'SELECT'),false) AS access`)).rows[0];
  return access && (await client.query('SELECT public.inventory_demand_original_valid($1) AS valid',[laboratoryId])).rows[0].valid;
}

// MAX(route_node) se guardó con la misma colación TEXT del SQL anterior. Los
// registros de diferencias de todas las versiones se incorporan aparte, intactos.
export const DEMANDA_ORIGINAL_SQL=`SELECT w.order_id,p.work_id::text AS work_id,p.sku_id::text AS sku_id,p.route_node
  FROM inventory_demand_original_pairs p JOIN works w ON(w.laboratory_id,w.id)=(p.laboratory_id,p.work_id)
  WHERE p.laboratory_id=$1`;
