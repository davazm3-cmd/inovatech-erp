-- Corrige la 250 (CI completo 47010782792 sobre dev eaff57b): PostgreSQL no expande en línea una función SQL que lleva `SET`, y la 250 se lo puso a
-- tres funciones `LANGUAGE sql` que existen justamente para expandirse en la consulta que las une (H-10, lecturas con historia): `inventory_estimated_quantity`,
-- `inventory_material_line` y `unit_change_relevant`. Aquí vuelven a su definición de la 246 y la 247 (`RESET search_path`, sin tocar su cuerpo).
-- El riesgo de suplantación se cierra sin `SET`: todo objeto de sus cuerpos va calificado con `public.` (tablas, vistas y funciones propias); lo demás
-- son funciones y operadores de `pg_catalog`, que PostgreSQL busca siempre primero. El detector de `tests/rls-security-definer.test.mjs` solo acepta
-- esta excepción para una lista explícita y exige los nombres calificados.
-- Las ocho funciones plpgsql de la 250 (no se expanden en línea) conservan su `SET search_path`.
-- Las huellas de Salud incluyen `pg_get_functiondef`, que cambia otra vez: mismo procedimiento que la 249 y la 250 (se anota qué certificados eran
-- válidos, y tras los ALTER se renuevan solo los que dejaron de serlo; si alguno sigue inválido, aborta). No hay GRANT, REVOKE ni tablas nuevas.

DO $$
BEGIN
 PERFORM set_config('innovatech.m251_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m251_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m251_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m251_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m251_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m251_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

ALTER FUNCTION public.inventory_estimated_quantity(uuid, uuid, uuid) RESET search_path;
ALTER FUNCTION public.inventory_material_line(uuid, uuid, uuid) RESET search_path;
ALTER FUNCTION public.unit_change_relevant(uuid, text, uuid) RESET search_path;

DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m251_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m251_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m251_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m251_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m251_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m251_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m251_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m251_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m251_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m251_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m251_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m251_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 251 quedó inválido tras renovarlo';
 END IF;
END $$;
