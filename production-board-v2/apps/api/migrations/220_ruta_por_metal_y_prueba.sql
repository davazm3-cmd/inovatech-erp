-- 220 · Ruta elegida por el metal y la prueba que indica el dentista (PRO-57: el laboratorio respondió el 2026-10-31 que lo
-- indica el dentista en la orden; David eligió el 2026-11-01 que la ruta se elija sola).
--  · Metal del trabajo: impreso, colado cerámico o colado NPG. Solo lo piden los conceptos que tienen alternas con condición
--    de metal; los dos colados van a la misma ruta y el técnico ve cuál es.
--  · Alterna con condición: una alterna (050) puede llevar el metal (impreso o colado) y si el trabajo lleva o no una prueba
--    del catálogo técnico. Al pasar a producción se usa la alterna que cumple más condiciones; sin ninguna que cumpla, la ruta
--    propuesta del catálogo. Las alternas sin condición siguen siendo solo para el ajuste manual de quien revisa.
-- Ninguna alterna trae condición de fábrica: el laboratorio las declara en Producción › Rutas › Ruteo del catálogo.
ALTER TABLE public.catalog_item_route_alternates
 ADD COLUMN when_metal text CHECK(when_metal IN('impreso','colado')),
 ADD COLUMN when_proof_code text CHECK(when_proof_code IS NULL OR length(btrim(when_proof_code)) BETWEEN 1 AND 100),
 ADD COLUMN when_with_proof boolean,
 ADD CONSTRAINT catalog_item_route_alternates_prueba CHECK((when_proof_code IS NULL)=(when_with_proof IS NULL));
-- Dos alternas vigentes con la misma condición harían ambigua la elección.
CREATE UNIQUE INDEX catalog_item_route_alternates_condicion ON public.catalog_item_route_alternates(laboratory_id,catalog_item_id,
 coalesce(when_metal,''),coalesce(when_proof_code,''),coalesce(when_with_proof,false))
 WHERE retired_at IS NULL AND (when_metal IS NOT NULL OR when_proof_code IS NOT NULL);

-- La condición tampoco cambia: como el resto de la alterna, solo se retira.
CREATE OR REPLACE FUNCTION public.guard_route_alternate() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 IF OLD.retired_at IS NOT NULL OR NEW.retired_at IS NULL
   OR ROW(NEW.laboratory_id,NEW.id,NEW.catalog_item_id,NEW.route_id,NEW.reason,NEW.declared_by,NEW.declare_operation_id,NEW.declared_at,
    NEW.when_metal,NEW.when_proof_code,NEW.when_with_proof)
    IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.catalog_item_id,OLD.route_id,OLD.reason,OLD.declared_by,OLD.declare_operation_id,OLD.declared_at,
    OLD.when_metal,OLD.when_proof_code,OLD.when_with_proof) THEN
  RAISE EXCEPTION 'an alternate route only changes once, when it is retired';
 END IF;
 RETURN NEW;
END $$;

-- Las órdenes anteriores quedan sin metal (NULL).
ALTER TABLE public.work_versions
 ADD COLUMN metal_process text CHECK(metal_process IN('impreso','colado_ceramico','colado_npg'));

-- Esta migración altera una tabla fuente de Historial (100) y Unidades (101): se recertifican como en la 219.
SELECT public.history_change_rebuild();
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
