-- 045 · Diferencias entre lo estimado por la receta y lo consumido (D20, aprobada por David el 2026-10-04 con E1-2, E2-1,
-- E3-2, E4-2 y E5-2; docs/ERP-PENDIENTES.md §11.12 y §11.13). Cada línea de demanda de un trabajo (trabajo, versión y
-- artículo) separa sus cantidades:
--  · estimado: receta × cantidad del trabajo, congelada en su último evento orden_enviada completo (planificar y reservar);
--  · real: lo consumido en la versión vigente del trabajo menos lo inutilizado por retrabajo (lo que se carga a la orden);
--  · aceptado: las diferencias aceptadas en esa versión, que cierran el pendiente de planificación (registrado; nunca cambia);
--  · aceptado vigente: la parte de lo aceptado que el consumo real aún no cubrió;
--  · cobertura duplicada: lo aceptado que un consumo posterior sí usó (la aceptación queda contradicha en esa cantidad);
--  · pendiente y exceso: lo que falta (estimado − real − aceptado) y lo consumido por encima del estimado (real − estimado).
-- La receta no es un mínimo técnico: un requisito técnico solo existe si se registra (calidad.requisitos_tecnicos).
-- Aceptar una diferencia no crea consumo, merma, movimientos ni cargos; no toca la custodia ni lo retenido, y libera solo la
-- reserva que sobra. Tampoco sustituye la aprobación técnica del producto (Calidad).
-- Revisión técnica obligatoria (Calidad o el responsable técnico autorizado, calidad.revisar_diferencias): consumo cero,
-- sustitución, requisito técnico registrado o material que no puede medirse. La revisión confirma la diferencia o no la
-- confirma: «no confirmada» regresa la solicitud a quien la registró, sin mover material (no es una devolución de material).
-- «Consumo pendiente de registrar» es un motivo para no confirmar y nunca cierra la línea.
-- Consumo superior a lo estimado: motivo del catálogo motivos_consumo_adicional (E5-2).

-- 1. Estimado de una línea: el del último evento completo del trabajo (líneas + material_coverage); el material adicional
--    vuelve a reservar parte de esa misma demanda y no la cambia.
CREATE FUNCTION public.inventory_estimated_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce(sum((l->>'quantity')::numeric),0)::numeric(14,4)
 FROM (SELECT d AS dem FROM public.business_events e
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
   WHERE e.laboratory_id=lab AND e.type='orden_enviada' AND d->>'work_id'=work::text AND (e.content->>'origin') IS DISTINCT FROM 'material_adicional'
   ORDER BY e.sequence DESC LIMIT 1) u
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u.dem->'lines')='array' THEN u.dem->'lines' ELSE '[]'::jsonb END
   || CASE WHEN jsonb_typeof(u.dem->'material_coverage')='array' THEN u.dem->'material_coverage' ELSE '[]'::jsonb END) l
 WHERE l->>'sku_id'=sku::text
$$;

-- 2. Diferencias. La cantidad que se cierra nunca excede el pendiente de la línea al solicitarla; salvo una sustitución
--    (parcial o total), una aceptación cierra todo el pendiente. La base fija la versión vigente del trabajo.
CREATE TABLE public.inventory_demand_differences (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 order_id uuid NOT NULL, work_id uuid NOT NULL, work_revision bigint NOT NULL CHECK(work_revision>0),
 sku_id uuid NOT NULL, unit text NOT NULL,
 cause text NOT NULL CHECK(cause IN ('menor_consumo','no_necesario','sustitucion')),
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 estimated numeric(14,4) NOT NULL CHECK(estimated>0),
 consumed numeric(14,4) NOT NULL CHECK(consumed>=0),
 pending_before numeric(14,4) NOT NULL CHECK(pending_before>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 requested_by uuid NOT NULL, request_operation_id uuid NOT NULL, requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 review_reasons text[] NOT NULL DEFAULT '{}' CHECK(review_reasons <@ ARRAY['consumo_cero','sustitucion','requisito_tecnico','no_medible']::text[]),
 requirements jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(requirements)='array'),
 status text NOT NULL CHECK(status IN ('en_revision','aceptada','no_confirmada')),
 reviewed_by uuid, review_operation_id uuid, reviewed_at timestamptz,
 review_result text CHECK(review_result IS NULL OR review_result IN ('confirmada','no_confirmada')),
 review_reason text CHECK(review_reason IS NULL OR review_reason IN ('pendiente_registro','informacion_insuficiente','requisito_no_cumplido','causa_incorrecta','otro')),
 review_note text CHECK(review_note IS NULL OR length(btrim(review_note)) BETWEEN 1 AND 1000),
 requirements_confirmed text[],
 substitute_sku_id uuid, substitute_unit text,
 requirement_note text CHECK(requirement_note IS NULL OR length(btrim(requirement_note)) BETWEEN 1 AND 500),
 previous_difference_id uuid,
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,sku_id,unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,substitute_sku_id,substitute_unit) REFERENCES public.skus(laboratory_id,id,unit),
 FOREIGN KEY(laboratory_id,requested_by,request_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,reviewed_by,review_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,previous_difference_id) REFERENCES public.inventory_demand_differences(laboratory_id,id),
 CONSTRAINT inventory_demand_differences_cantidad CHECK(quantity<=pending_before AND consumed<estimated),
 CONSTRAINT inventory_demand_differences_completa CHECK(cause='sustitucion' OR quantity=pending_before),
 CONSTRAINT inventory_demand_differences_menor CHECK(cause<>'menor_consumo' OR consumed>0),
 CONSTRAINT inventory_demand_differences_no_necesario CHECK(cause<>'no_necesario' OR consumed=0),
 CONSTRAINT inventory_demand_differences_sustituto CHECK((cause='sustitucion')=(substitute_sku_id IS NOT NULL)
   AND (substitute_sku_id IS NULL OR substitute_sku_id<>sku_id) AND (cause='sustitucion' OR requirement_note IS NULL)),
 CONSTRAINT inventory_demand_differences_revision_obligatoria CHECK((consumed>0 OR 'consumo_cero'=ANY(review_reasons))
   AND (cause<>'sustitucion' OR 'sustitucion'=ANY(review_reasons))
   AND ((jsonb_array_length(requirements)>0)=('requisito_tecnico'=ANY(review_reasons)))),
 CONSTRAINT inventory_demand_differences_estado CHECK(
   (status='aceptada' AND cardinality(review_reasons)=0 AND reviewed_by IS NULL AND review_result IS NULL AND review_reason IS NULL)
   OR (status='en_revision' AND cardinality(review_reasons)>0 AND reviewed_by IS NULL AND review_result IS NULL AND review_reason IS NULL)
   OR (status='aceptada' AND cardinality(review_reasons)>0 AND reviewed_by IS NOT NULL AND review_result='confirmada' AND review_reason IS NULL)
   OR (status='no_confirmada' AND cardinality(review_reasons)>0 AND reviewed_by IS NOT NULL AND review_result='no_confirmada' AND review_reason IS NOT NULL)),
 CONSTRAINT inventory_demand_differences_revisor CHECK((reviewed_by IS NULL)=(review_operation_id IS NULL) AND (reviewed_by IS NULL)=(reviewed_at IS NULL)
   AND (reviewed_by IS NULL)=(review_note IS NULL) AND (requirements_confirmed IS NULL OR review_result='confirmada'))
);
CREATE INDEX inventory_demand_differences_line ON public.inventory_demand_differences(laboratory_id,work_id,sku_id,work_revision);
CREATE INDEX inventory_demand_differences_review ON public.inventory_demand_differences(laboratory_id,requested_at) WHERE status='en_revision';

-- Al registrarse: versión vigente del trabajo (no retirado). Después solo cambia una vez, por la revisión técnica de lo que
-- está en revisión, y una confirmación exige que el trabajo siga en esa versión. Nada se borra.
CREATE FUNCTION public.inventory_guard_difference() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 IF TG_OP='INSERT' THEN
  NEW.work_revision := (SELECT w.work_revision FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_id AND w.retired_at IS NULL);
  IF NEW.work_revision IS NULL THEN RAISE EXCEPTION 'a retired work has no demand differences'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status<>'en_revision' OR NEW.status NOT IN ('aceptada','no_confirmada')
   OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.order_id,NEW.work_id,NEW.work_revision,NEW.sku_id,NEW.unit,NEW.cause,NEW.quantity,NEW.estimated,NEW.consumed,
      NEW.pending_before,NEW.reason,NEW.requested_by,NEW.request_operation_id,NEW.requested_at,NEW.review_reasons,NEW.requirements,
      NEW.substitute_sku_id,NEW.substitute_unit,NEW.requirement_note,NEW.previous_difference_id)
    IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.order_id,OLD.work_id,OLD.work_revision,OLD.sku_id,OLD.unit,OLD.cause,OLD.quantity,OLD.estimated,
      OLD.consumed,OLD.pending_before,OLD.reason,OLD.requested_by,OLD.request_operation_id,OLD.requested_at,OLD.review_reasons,OLD.requirements,
      OLD.substitute_sku_id,OLD.substitute_unit,OLD.requirement_note,OLD.previous_difference_id) THEN
  RAISE EXCEPTION 'only the technical review of a difference under review can change it';
 END IF;
 IF NEW.status='aceptada' AND NEW.work_revision IS DISTINCT FROM (SELECT w.work_revision FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.work_id) THEN
  RAISE EXCEPTION 'the work changed version: the difference must be re-evaluated';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_difference() FROM PUBLIC;
CREATE TRIGGER inventory_guard_difference BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_demand_differences
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_difference();

-- 3. Sustitución: el consumo real del material utilizado (artículo sustituto, mismo trabajo y versión) queda ligado a la
--    diferencia. Un consumo justifica una sola sustitución vigente (la que no se confirmó deja de contar).
CREATE TABLE public.inventory_difference_consumptions (
 laboratory_id uuid NOT NULL, difference_id uuid NOT NULL, consumption_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,difference_id,consumption_id),
 FOREIGN KEY(laboratory_id,difference_id) REFERENCES public.inventory_demand_differences(laboratory_id,id),
 FOREIGN KEY(laboratory_id,consumption_id) REFERENCES public.inventory_consumptions(laboratory_id,id)
);
CREATE INDEX inventory_difference_consumptions_consumption ON public.inventory_difference_consumptions(laboratory_id,consumption_id);
CREATE FUNCTION public.inventory_guard_difference_consumption() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d record; co record;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 SELECT * INTO d FROM public.inventory_demand_differences WHERE laboratory_id=NEW.laboratory_id AND id=NEW.difference_id;
 SELECT * INTO co FROM public.inventory_consumptions WHERE laboratory_id=NEW.laboratory_id AND id=NEW.consumption_id;
 IF d.cause<>'sustitucion' OR co.work_id<>d.work_id OR co.sku_id<>d.substitute_sku_id OR co.work_revision<>d.work_revision THEN
  RAISE EXCEPTION 'a substitution links consumptions of the substitute article of the same work and version';
 END IF;
 IF EXISTS(SELECT 1 FROM public.inventory_difference_consumptions x JOIN public.inventory_demand_differences y ON (y.laboratory_id,y.id)=(x.laboratory_id,x.difference_id)
   WHERE x.laboratory_id=NEW.laboratory_id AND x.consumption_id=NEW.consumption_id AND x.difference_id<>NEW.difference_id AND y.status<>'no_confirmada') THEN
  RAISE EXCEPTION 'the consumption already justifies another substitution';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.inventory_guard_difference_consumption() FROM PUBLIC;
CREATE TRIGGER inventory_guard_difference_consumption BEFORE INSERT OR UPDATE OR DELETE ON public.inventory_difference_consumptions
 FOR EACH ROW EXECUTE FUNCTION public.inventory_guard_difference_consumption();
-- Al confirmar la transacción, una sustitución tiene al menos un consumo del material utilizado.
CREATE FUNCTION public.inventory_substitution_consistency() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.cause='sustitucion' AND NOT EXISTS(SELECT 1 FROM public.inventory_difference_consumptions x
   WHERE x.laboratory_id=NEW.laboratory_id AND x.difference_id=NEW.id) THEN
  RAISE EXCEPTION 'a substitution requires the real consumption of the material used';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_substitution_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER inventory_substitution_consistency AFTER INSERT ON public.inventory_demand_differences
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.inventory_substitution_consistency();

-- 4. Aceptado y línea completa. Pendiente = máx(0, estimado − real − aceptado); exceso = máx(0, real − estimado).
--    Aceptado vigente = mín(aceptado, máx(0, estimado − real)); cobertura duplicada = aceptado − aceptado vigente: un consumo
--    registrado después de aceptar cubrió material que la diferencia declaró no consumido. La diferencia no cambia (historia);
--    qué hacer con esa contradicción (ajustar, revocar o revisar la aceptación) es D25, sin decidir. Una línea atendida por
--    una unidad abierta (estimación de rendimiento, D7 sin decidir) queda fuera de D20: se da por cubierta con la regla de la
--    unidad abierta, sin diferencia, exceso ni cobertura.
CREATE FUNCTION public.inventory_accepted_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_demand_differences d
 JOIN public.works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
 WHERE d.laboratory_id=lab AND d.work_id=work AND d.sku_id=sku AND d.status='aceptada' AND d.work_revision=w.work_revision
$$;
CREATE FUNCTION public.inventory_material_line(lab uuid, work uuid, sku uuid)
 RETURNS TABLE(estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric,
  open_unit boolean)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH b AS (SELECT public.inventory_estimated_quantity(lab,work,sku) AS e,coalesce(public.inventory_satisfied_quantity(lab,work,sku),0) AS r,
   public.inventory_accepted_quantity(lab,work,sku) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=lab AND u.work_id=work AND u.sku_id=sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision) AS o)
 SELECT e::numeric(14,4),r::numeric(14,4),a::numeric(14,4),(CASE WHEN o THEN 0 ELSE least(a,greatest(0,e-r)) END)::numeric(14,4),
  (CASE WHEN o THEN 0 ELSE a-least(a,greatest(0,e-r)) END)::numeric(14,4),(CASE WHEN o THEN 0 ELSE greatest(0,e-r-a) END)::numeric(14,4),
  (CASE WHEN o THEN 0 ELSE greatest(0,r-e) END)::numeric(14,4),o FROM b
$$;

-- 5. De cada consumo de la versión vigente se guardan dos partes, sin solaparse:
--    · exceso: lo que lleva el real de la línea por encima del estimado; lleva un motivo del catálogo (E5-2);
--    · cobertura de lo aceptado: lo que cubre material que una diferencia aceptada declaró no consumido. Solo se registra
--      con la constancia explícita de quien consume (regla 8: una aceptación y un consumo nunca quedan en contradicción
--      silenciosa) y deja la línea con cobertura duplicada hasta que D25 defina qué hacer.
--    La atribución de una unidad abierta (estimación) no se compara con el estimado.
ALTER TABLE public.inventory_consumptions
 ADD COLUMN excess_quantity numeric(14,4) NOT NULL DEFAULT 0,
 ADD COLUMN excess_reason_catalog text NOT NULL DEFAULT 'motivos_consumo_adicional' CHECK(excess_reason_catalog='motivos_consumo_adicional'),
 ADD COLUMN excess_reason_code text,
 ADD COLUMN covered_accepted_quantity numeric(14,4) NOT NULL DEFAULT 0,
 ADD CONSTRAINT inventory_consumptions_exceso CHECK(excess_quantity>=0 AND excess_quantity<=quantity AND (excess_quantity>0)=(excess_reason_code IS NOT NULL)
   AND (open_unit_id IS NULL OR excess_quantity=0)),
 ADD CONSTRAINT inventory_consumptions_cobertura_aceptada CHECK(covered_accepted_quantity>=0 AND excess_quantity+covered_accepted_quantity<=quantity
   AND (open_unit_id IS NULL OR covered_accepted_quantity=0)),
 ADD CONSTRAINT inventory_consumptions_motivo_exceso FOREIGN KEY(laboratory_id,excess_reason_catalog,excess_reason_code)
   REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code);

-- 6. Comandos, permisos y privilegios del runtime (src/privilegios/045_diferencias_consumo.js).
INSERT INTO public.commands(name) VALUES ('aceptarDiferencia'),('revisarDiferencia');
INSERT INTO public.permissions(code) VALUES ('produccion.aceptar_diferencias'),('calidad.revisar_diferencias');
GRANT SELECT,INSERT ON public.inventory_demand_differences,public.inventory_difference_consumptions TO innovatech_api;
GRANT UPDATE(status,reviewed_by,review_operation_id,reviewed_at,review_result,review_reason,review_note,requirements_confirmed)
 ON public.inventory_demand_differences TO innovatech_api;
