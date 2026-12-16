-- 271 · Alcance del personal de la clínica con las mismas reglas que su invitación (173): auditoría interna 2026-12-15.
-- capture_save_staff_scope (104) reemplazaba la lista sin revisarla. Desde ahora rechaza:
--  · dentistas o sucursales elegidos sin «limitado» (la lista se guardaba y no limitaba nada);
--  · listas repetidas o de más de 100;
--  · dentistas o sucursales de otro cliente, o dados de baja.
-- «Limitado» sin elegidos sigue permitido: cierra el acceso (R33, captura-actores.test.js); no lo abre.
-- Misma firma: conserva dueño y permisos. No cambia datos.
CREATE OR REPLACE FUNCTION public.capture_save_staff_scope(actor uuid,operation uuid,target uuid,restrict_dentists boolean,restrict_branches boolean,dentists uuid[],branches uuid[])
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();customer uuid;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'guardarAlcancePersonalCaptura','dentistas.gestionar');
 SELECT customer_id INTO customer FROM public.order_contexts WHERE laboratory_id=lab AND id=target AND kind='clinic_staff' AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_ENCONTRADO'; END IF;
 IF restrict_dentists IS NULL OR restrict_branches IS NULL OR dentists IS NULL OR branches IS NULL
 THEN RAISE EXCEPTION 'ALCANCE_INVALIDO: el alcance está incompleto'; END IF;
 IF (NOT restrict_dentists AND cardinality(dentists)>0) OR (NOT restrict_branches AND cardinality(branches)>0)
 THEN RAISE EXCEPTION 'ALCANCE_INVALIDO: hay dentistas o sucursales elegidos sin limitar el alcance'; END IF;
 IF cardinality(dentists)>100 OR cardinality(branches)>100
  OR (SELECT count(DISTINCT x) FROM unnest(dentists)x)<>cardinality(dentists)
  OR (SELECT count(DISTINCT x) FROM unnest(branches)x)<>cardinality(branches)
 THEN RAISE EXCEPTION 'ALCANCE_INVALIDO: la lista se repite o pasa de 100'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(dentists)x WHERE NOT EXISTS(SELECT 1 FROM public.customer_dentists cd
   WHERE cd.laboratory_id=lab AND cd.customer_id=customer AND cd.dentist_id=x AND cd.active))
  OR EXISTS(SELECT 1 FROM unnest(branches)x WHERE NOT EXISTS(SELECT 1 FROM public.customer_branches b
   WHERE b.laboratory_id=lab AND b.customer_id=customer AND b.id=x AND b.active))
 THEN RAISE EXCEPTION 'ALCANCE_INVALIDO: un dentista o una sucursal no es de esta clínica o está dado de baja'; END IF;
 DELETE FROM public.order_context_dentist_scope WHERE laboratory_id=lab AND context_id=target;
 DELETE FROM public.order_context_branch_scope WHERE laboratory_id=lab AND context_id=target;
 INSERT INTO public.order_context_dentist_scope SELECT lab,target,customer,x FROM unnest(dentists) x;
 INSERT INTO public.order_context_branch_scope SELECT lab,target,customer,x FROM unnest(branches) x;
 UPDATE public.order_contexts SET dentist_scope_restricted=restrict_dentists,branch_scope_restricted=restrict_branches WHERE laboratory_id=lab AND id=target;
END $$;
