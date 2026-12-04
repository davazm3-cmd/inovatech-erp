-- Rendimiento del RLS (LIS-30, investigación 2026-12-04, lecturas-30s/INFORME-EXPLAIN-RLS-20261204.md y railway-20261204-explain/):
-- la política `laboratory_id = public.laboratorio_sesion()` se une al filtro `laboratory_id = $1` y el planificador la deja como filtro de
-- una sola vez (`laboratorio_sesion() = $1`). Del lado interno de un Nested Loop ese filtro se evalúa por cada fila externa (132 000 y
-- 176 000 veces en inventory_demand_original_valid y en la lista de diferencias), y la expresión regular de la 242 es lo más caro.
-- Este cuerpo exige lo mismo que esa expresión regular sin usarla: 36 caracteres, guiones en las posiciones 9, 14, 19 y 24 y un UUID
-- válido; las 32 posiciones restantes solo pueden ser hexadecimales, en mayúsculas o minúsculas. Sigue fallando cerrado igual que la 242:
-- sin variable, vacía o con cualquier otro texto (llaves, sin guiones, espacios) devuelve NULL, nunca error ni otro UUID
-- (contrato de apps/api/test-aislado/rls-etapa3.test.js). En la copia de 26k: demand_valid 731 → 586 ms; demanda base 2 445 → 2 193 ms.
-- Mismo nombre, firma, OID y privilegios (CREATE OR REPLACE): el árbol de las 297 políticas no cambia y salud-cache lo sigue reconociendo.
-- Sin SET search_path para que se expanda en línea (EN_LINEA de tests/rls-security-definer.test.mjs); todo va calificado con pg_catalog.
-- Se anota qué certificados de Salud eran válidos y, si alguno dejara de serlo, se renueva como en la 251 (en la copia ninguno cambió).

DO $$
BEGIN
 PERFORM set_config('innovatech.m253_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m253_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m253_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m253_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m253_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m253_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

CREATE OR REPLACE FUNCTION public.laboratorio_sesion() RETURNS uuid
 LANGUAGE sql STABLE PARALLEL SAFE AS $$
 SELECT CASE WHEN pg_catalog.length(pg_catalog.current_setting('innovatech.laboratory_id',true))=36
  AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),9,1)='-' AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),14,1)='-'
  AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),19,1)='-' AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),24,1)='-'
  AND pg_catalog.pg_input_is_valid(pg_catalog.current_setting('innovatech.laboratory_id',true),'pg_catalog.uuid')
 THEN pg_catalog.current_setting('innovatech.laboratory_id',true)::uuid END
$$;

DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m253_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m253_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m253_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m253_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m253_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m253_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m253_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m253_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m253_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m253_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m253_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m253_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 253 quedó inválido tras renovarlo';
 END IF;
END $$;
