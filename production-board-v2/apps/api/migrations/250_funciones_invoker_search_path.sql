-- Seguridad (revisor-seguridad, PR #290 de dev a main; David, 2026-12-02): las funciones SECURITY INVOKER que las migraciones 246 y 247
-- redefinieron no fijaban `search_path`. Con el de la sesión, un esquema o una tabla temporal con el mismo nombre podría tapar a una tabla
-- o función de `public`. Se fija el mismo valor que ya llevan `laboratorio_exigido` y `inventory_demand_original_valid`
-- (`pg_catalog, public, pg_temp`). Las migraciones 246 y 247 ya están en dev y main y no se editan: esta las corrige con ALTER FUNCTION.
-- No cambia el cuerpo, los permisos ni el resultado de ninguna función. No hay GRANT, REVOKE ni tablas nuevas.
-- Las huellas de Salud (Producción, Custodia, Material, Demanda original, Historial y Unidades) incluyen `pg_get_functiondef` de estas
-- funciones, que ahora trae el `SET search_path`: se anota qué certificados eran válidos, y tras los ALTER se renuevan, con la
-- reconstrucción de su propietario (mismos pasos que la 249), solo los que eran válidos y dejaron de serlo. Si alguno sigue inválido, aborta.

DO $$
BEGIN
 PERFORM set_config('innovatech.m250_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m250_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m250_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m250_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m250_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m250_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

ALTER FUNCTION public.inventory_consumptions_net_bulk(uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.inventory_estimated_quantity(uuid, uuid, uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.inventory_material_line(uuid, uuid, uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.inventory_material_lines(uuid, uuid[]) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.health_material_canonical(uuid, uuid[]) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.health_material_work_canonical(uuid, uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.health_custody_delivery_canonical(uuid, uuid[]) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.health_custody_delivery_ledger(uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.health_custody_consumption_ledger(uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.health_production_canonical(uuid, uuid[]) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.unit_change_relevant(uuid, text, uuid) SET search_path = pg_catalog, public, pg_temp;

DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m250_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m250_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m250_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m250_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m250_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m250_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m250_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m250_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m250_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m250_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m250_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m250_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 250 quedó inválido tras renovarlo';
 END IF;
END $$;
