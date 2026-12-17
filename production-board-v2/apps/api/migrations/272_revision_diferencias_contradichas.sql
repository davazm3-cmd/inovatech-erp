-- 272 · D25: revisión obligatoria de una diferencia aceptada que un consumo posterior contradice (decisión de David del
-- 2026-10-30, opción B; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md §3; ERP-INVENTARIOS-DECISIONES-ABIERTAS.md D25).
--  · Quien tiene produccion.aceptar_diferencias ratifica o revoca, con motivo, la diferencia aceptada de una línea con cobertura
--    duplicada. Cada revisión es un registro nuevo e inmutable ligado a la diferencia: la diferencia no se edita ni se borra, y
--    una contradicción posterior abre otra revisión (la ratificación guarda la cobertura duplicada que vio).
--  · Revocar: la diferencia deja de contar como aceptado en la línea (inventory_material_line y _lines). Si el real queda por
--    debajo del estimado, el pendiente se reabre y la API lo reserva por la vía normal. Una diferencia se revoca una sola vez.
--  · Ratificar: la parte vigente sigue rigiendo la planificación, como hasta hoy.
--  · Material (Salud): la tabla nueva entra a sus productores y a su huella.

-- 0. Certificados de Salud: se anota cuáles eran válidos antes de alterar tablas vigiladas (patrón de la 264 y la 265).
DO $$
BEGIN
 PERFORM set_config('innovatech.m272_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m272_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m272_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m272_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m272_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m272_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;


-- 1. Revisiones ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public.inventory_difference_reviews (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, difference_id uuid NOT NULL, work_id uuid NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('ratificada','revocada')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 duplicated numeric(14,4) NOT NULL CHECK(duplicated>0),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,difference_id) REFERENCES public.inventory_demand_differences(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.inventory_difference_reviews IS
 'Revisión de una diferencia aceptada contradicha por un consumo posterior (D25, 272): ratificada o revocada, con motivo. Inmutable.';
CREATE UNIQUE INDEX inventory_difference_reviews_revocada ON public.inventory_difference_reviews(laboratory_id,difference_id) WHERE outcome='revocada';
CREATE INDEX inventory_difference_reviews_diferencia ON public.inventory_difference_reviews(laboratory_id,difference_id,created_at);
CREATE INDEX inventory_difference_reviews_trabajo ON public.inventory_difference_reviews(laboratory_id,work_id);
CREATE TRIGGER immutable_inventory_difference_review BEFORE UPDATE OR DELETE ON public.inventory_difference_reviews
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- La revisión es de una diferencia aceptada y su trabajo es el de la diferencia. La API exige además la versión vigente y la
-- cobertura duplicada; aquí, lo que no puede depender de ella.
CREATE FUNCTION public.check_inventory_difference_review() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d record;
BEGIN
 SELECT work_id,status INTO d FROM public.inventory_demand_differences WHERE laboratory_id=NEW.laboratory_id AND id=NEW.difference_id;
 IF d.work_id IS DISTINCT FROM NEW.work_id THEN RAISE EXCEPTION 'la revisión debe llevar el trabajo de su diferencia' USING ERRCODE='23514'; END IF;
 IF d.status<>'aceptada' THEN RAISE EXCEPTION 'solo se revisa una diferencia aceptada' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_inventory_difference_review BEFORE INSERT ON public.inventory_difference_reviews
 FOR EACH ROW EXECUTE FUNCTION public.check_inventory_difference_review();

-- 1b. Comando nuevo (operations.command referencia commands, como la 268).
INSERT INTO public.commands(name) VALUES ('revisarCoberturaDiferencia');

-- 2. Laboratorio, Salud de registros y acceso del runtime (como la 268).
ALTER TABLE public.inventory_difference_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_laboratorio ON public.inventory_difference_reviews AS PERMISSIVE FOR ALL TO innovatech_api
 USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion());
GRANT SELECT,INSERT ON public.inventory_difference_reviews TO innovatech_api;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_difference_reviews
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_difference_reviews ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.inventory_difference_reviews
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.inventory_difference_reviews ENABLE ALWAYS TRIGGER health_record_truncate;

-- 3. Productores de Material: una revisión cambia la línea de su trabajo (health_material_changed usa work_id).
CREATE TRIGGER health_material_changed AFTER INSERT OR UPDATE OR DELETE ON public.inventory_difference_reviews
 FOR EACH ROW EXECUTE FUNCTION public.health_material_changed();
ALTER TABLE public.inventory_difference_reviews ENABLE ALWAYS TRIGGER health_material_changed;
CREATE TRIGGER health_material_truncated AFTER TRUNCATE ON public.inventory_difference_reviews
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_material_changed();
ALTER TABLE public.inventory_difference_reviews ENABLE ALWAYS TRIGGER health_material_truncated;

-- 4. Línea de material: lo aceptado excluye las diferencias revocadas. Cuerpos de la 246 con ese filtro; inventory_material_line
-- sigue sin SET (en línea, 251) e inventory_material_lines conserva su search_path (250).
CREATE OR REPLACE FUNCTION public.inventory_material_line(lab uuid, work uuid, sku uuid)
 RETURNS TABLE(estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric, open_unit boolean)
 LANGUAGE sql STABLE AS $$
 SELECT b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o
 FROM (SELECT
   public.laboratorio_exigido(lab,'public.works'::regclass) AS g,
   (SELECT coalesce(sum(l.quantity),0)::numeric(14,4) FROM public.inventory_work_demand_current_lines l
     WHERE l.laboratory_id=lab AND l.work_id=work AND l.sku_id=sku) AS e,
   coalesce((SELECT coalesce((SELECT sum(co.quantity) FROM public.inventory_consumptions_net co WHERE co.laboratory_id=lab AND co.work_id=work
       AND co.sku_id=sku AND co.work_revision=w.work_revision),0)
     -coalesce((SELECT sum(i.quantity) FROM public.inventory_consumption_inutilizations i WHERE i.laboratory_id=lab AND i.work_id=work AND i.sku_id=sku
       AND i.work_revision=w.work_revision),0)
    FROM public.works w WHERE w.laboratory_id=lab AND w.id=work),0) AS r,
   (SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_demand_differences d
    JOIN public.works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
    WHERE d.laboratory_id=lab AND d.work_id=work AND d.sku_id=sku AND d.status='aceptada' AND d.work_revision=w.work_revision
      AND NOT EXISTS(SELECT 1 FROM public.inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id
        AND v.outcome='revocada')) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions_net u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=lab AND u.work_id=work AND u.sku_id=sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision AND u.quantity>0) AS o
   OFFSET 0) b WHERE b.g
$$;

CREATE OR REPLACE FUNCTION public.inventory_material_lines(lab uuid, work_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(work_id uuid, sku_id uuid, estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric, open_unit boolean)
 LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_column
BEGIN
 PERFORM public.laboratorio_exigido(lab,'public.works'::regclass);
 RETURN QUERY
 WITH w AS MATERIALIZED (SELECT id,work_revision FROM public.works WHERE laboratory_id=lab AND (work_ids IS NULL OR id=ANY(work_ids))),
 b AS (SELECT k.work_id,k.sku_id,coalesce(sum(k.e),0)::numeric(14,4) AS e,
   coalesce(sum(k.r),0) AS r,coalesce(sum(k.a),0)::numeric(14,4) AS a,bool_or(k.o) AS o
 FROM (
   SELECT l.work_id,l.sku_id,l.quantity AS e,NULL::numeric AS r,NULL::numeric AS a,false AS o
     FROM public.inventory_work_demand_current_lines l JOIN w ON w.id=l.work_id WHERE l.laboratory_id=lab AND l.sku_id IS NOT NULL
   UNION ALL SELECT n.work_id,n.sku_id,NULL,n.quantity,NULL,n.open_unit_id IS NOT NULL AND n.quantity>0
     FROM public.inventory_consumptions_net_bulk(lab) n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision
   UNION ALL SELECT n.work_id,n.sku_id,NULL,-n.quantity,NULL,false
     FROM public.inventory_consumption_inutilizations n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,n.quantity,false
     FROM public.inventory_demand_differences n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab AND n.status='aceptada'
       AND NOT EXISTS(SELECT 1 FROM public.inventory_difference_reviews v WHERE v.laboratory_id=n.laboratory_id AND v.difference_id=n.id AND v.outcome='revocada')
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.stock_reservations n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.inventory_demand_differences n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.inventory_consumptions n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
 ) k GROUP BY k.work_id,k.sku_id)
 SELECT b.work_id,b.sku_id,b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o FROM b;
END $$;

-- 5. Huella de Material (cuerpo de la 243) con la tabla nueva y sus dos disparadores; la reconstrucción la bloquea también.
CREATE OR REPLACE FUNCTION public.health_material_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c WHERE c.oid IN
   ('public.inventory_work_demand_current_lines'::regclass,'public.inventory_consumptions'::regclass,'public.inventory_consumption_inutilizations'::regclass,
    'public.inventory_demand_differences'::regclass,'public.inventory_capture_corrections'::regclass,'public.stock_reservations'::regclass,'public.works'::regclass,
    'public.health_material_facts'::regclass,'public.health_material_keys'::regclass,'public.health_material_state'::regclass,
    'public.inventory_difference_reviews'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid,g.tgname FROM pg_trigger g WHERE g.tgname IN ('health_material_changed','health_material_truncated','health_material_demand_insert','health_material_demand_delete','health_material_demand_update')
   AND g.tgrelid IN ('public.inventory_work_demand_current_lines'::regclass,'public.inventory_consumptions'::regclass,'public.inventory_consumption_inutilizations'::regclass,
    'public.inventory_demand_differences'::regclass,'public.inventory_capture_corrections'::regclass,'public.stock_reservations'::regclass,'public.works'::regclass,
    'public.inventory_difference_reviews'::regclass)),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_material_canonical(uuid,uuid[])'::regprocedure,'public.health_material_refresh(uuid,uuid)'::regprocedure,
    'public.health_material_changed()'::regprocedure,'public.health_material_demand_changed()'::regprocedure,'public.inventory_material_lines(uuid,uuid[])'::regprocedure,'public.inventory_consumptions_net_bulk(uuid)'::regprocedure,
    'public.health_material_work_canonical(uuid,uuid)'::regprocedure,'public.inventory_material_line(uuid,uuid,uuid)'::regprocedure,'public.inventory_estimated_quantity(uuid,uuid,uuid)'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=11 AND bool_and(relkind='r') FROM t)
   AND (SELECT count(*)=18 AND bool_and(tgenabled='A' AND tgfoid=CASE WHEN tgname IN ('health_material_demand_insert','health_material_demand_delete','health_material_demand_update')
     THEN 'public.health_material_demand_changed()'::regprocedure ELSE 'public.health_material_changed()'::regprocedure END) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||pg_get_viewdef('public.inventory_consumptions_net'::regclass,true)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t))) END
$$;
CREATE OR REPLACE FUNCTION public.health_material_rebuild() RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.works,public.stock_reservations,public.inventory_consumptions,public.inventory_capture_corrections,
   public.inventory_consumption_inutilizations,public.inventory_demand_differences,public.inventory_work_demand_current_lines,
   public.inventory_difference_reviews IN SHARE MODE;
 signature:=public.health_material_fingerprint();IF signature IS NULL THEN RAISE EXCEPTION 'Productores D20 incompletos';END IF;
 DELETE FROM public.health_material_facts;
 INSERT INTO public.health_material_keys SELECT laboratory_id,id FROM public.works ON CONFLICT DO NOTHING;
 INSERT INTO public.health_material_facts SELECT l.id,c.* FROM public.laboratory_context l CROSS JOIN LATERAL public.health_material_canonical(l.id,NULL) c;
 INSERT INTO public.health_material_state(laboratory_id,id,fingerprint) SELECT id,'d20',signature FROM public.laboratory_context
 ON CONFLICT(laboratory_id,id) DO UPDATE SET fingerprint=excluded.fingerprint;
END $$;
REVOKE ALL ON FUNCTION public.health_material_rebuild() FROM PUBLIC;

-- 6. Esta migración redefine las funciones firmadas de Material y su huella: solo se renuevan los certificados que eran válidos
-- antes (sección 0), y ninguno válido puede quedar inválido.
DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m272_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m272_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m272_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m272_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m272_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m272_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m272_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m272_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m272_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m272_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m272_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m272_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 272 quedó inválido tras renovarlo';
 END IF;
END $$;

