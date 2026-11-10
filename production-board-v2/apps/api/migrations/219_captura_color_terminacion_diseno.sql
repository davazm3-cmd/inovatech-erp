-- 219 · Pasos 4, 5 y 6 del trabajo en la captura simplificada (David, 2026-10-30).
--  · Colorímetro: el color del trabajo con las guías de Configuración (capture_color_guides, 144), con la misma forma que
--    details.colors.work ({guide,tone,guide_revision} u {other}); vale para cualquier concepto, no depende de su esquema.
--  · Terminación cervical: un elemento del catálogo técnico nuevo «terminaciones_cervicales», editable en Configuración.
--    Sus valores de fábrica (hombro, chaflán, filo de cuchillo, confirmados por David) los carga `npm run instalar`, no
--    esta migración.
--  · Requiere diseño: sí/no con nota opcional; la nota solo existe si se pidió diseño.
-- Las órdenes anteriores quedan sin estos datos (NULL).
ALTER TABLE public.work_versions
 ADD COLUMN shade jsonb CHECK(shade IS NULL OR jsonb_typeof(shade)='object' AND(
   shade ?& ARRAY['guide','tone'] AND shade - ARRAY['guide','tone','guide_revision']='{}'::jsonb
   OR shade ? 'other' AND shade - 'other'='{}'::jsonb AND length(btrim(shade->>'other')) BETWEEN 1 AND 100)),
 ADD COLUMN cervical_finish_code text CHECK(cervical_finish_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 ADD COLUMN requires_design boolean,
 ADD COLUMN design_note text CHECK(design_note IS NULL OR requires_design AND length(btrim(design_note)) BETWEEN 1 AND 2000);

-- El catálogo nuevo usa el mismo candado, versión y guardado que los demás catálogos técnicos de Captura (165, 210).
CREATE OR REPLACE FUNCTION public.capture_guard_tech_attributes() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE allowed text[];types jsonb;warn jsonb;system text;
BEGIN
 IF NEW.catalog_key<>ALL(ARRAY['elementos_enviados','pruebas','canales_contacto','motivos_repeticion','motivos_cancelacion','motivos_correccion_estado','implante_sistemas','implante_conexiones','guarda_esquemas','guarda_bordes','guarda_ganchos','guarda_niveles','ortodoncia_subgrupos','terminaciones_cervicales'])THEN RETURN NEW;END IF;
 IF current_user='innovatech_api' THEN RAISE EXCEPTION 'NO_AUTORIZADO: use capture_save_tech_catalog';END IF;
 IF TG_OP='UPDATE' AND ROW(NEW.laboratory_id,NEW.id,NEW.catalog_key,NEW.code)IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.catalog_key,OLD.code)THEN RAISE EXCEPTION 'CODIGO_INMUTABLE';END IF;
 allowed:=CASE NEW.catalog_key WHEN 'elementos_enviados' THEN ARRAY['tipos_trabajo','avisar_si_falta_en'] WHEN 'pruebas' THEN ARRAY['tipos_trabajo'] WHEN 'motivos_repeticion' THEN ARRAY['causa'] WHEN 'motivos_cancelacion' THEN ARRAY['exige_orden_relacionada'] WHEN 'implante_conexiones' THEN ARRAY['sistema'] ELSE ARRAY[]::text[] END;
 IF NEW.attributes - allowed<>'{}'::jsonb THEN RAISE EXCEPTION 'ATRIBUTOS_NO_VALIDOS' USING CONSTRAINT='capture_tech_attributes';END IF;
 IF NEW.catalog_key IN('elementos_enviados','pruebas')THEN
  types:=NEW.attributes->'tipos_trabajo';
  IF types IS NULL OR jsonb_typeof(types)<>'array' THEN RAISE EXCEPTION 'TIPOS_TRABAJO_REQUERIDOS' USING CONSTRAINT='capture_tech_attributes';END IF;
  IF jsonb_array_length(types)=0 OR jsonb_array_length(types)>6 OR EXISTS(SELECT 1 FROM jsonb_array_elements(types) t WHERE jsonb_typeof(t)<>'string' OR t#>>'{}'<>ALL(ARRAY['fija','removible','implante','ortodoncia','guardas','servicios']))OR(SELECT count(*) FROM jsonb_array_elements(types))<>(SELECT count(DISTINCT t)FROM jsonb_array_elements(types)t)THEN RAISE EXCEPTION 'TIPOS_TRABAJO_NO_VALIDOS' USING CONSTRAINT='capture_tech_attributes';END IF;
  IF NEW.catalog_key='elementos_enviados' THEN
   warn:=NEW.attributes->'avisar_si_falta_en';
   IF warn IS NULL OR jsonb_typeof(warn)<>'array' THEN RAISE EXCEPTION 'AVISOS_NO_VALIDOS' USING CONSTRAINT='capture_tech_attributes';END IF;
   IF jsonb_array_length(warn)>6 OR EXISTS(SELECT 1 FROM jsonb_array_elements(warn)t WHERE jsonb_typeof(t)<>'string' OR NOT(types @> jsonb_build_array(t)))OR(SELECT count(*)FROM jsonb_array_elements(warn))<>(SELECT count(DISTINCT t)FROM jsonb_array_elements(warn)t)THEN RAISE EXCEPTION 'AVISOS_NO_VALIDOS' USING CONSTRAINT='capture_tech_attributes';END IF;
  END IF;
 ELSIF NEW.catalog_key='motivos_repeticion' THEN
  IF NEW.attributes->>'causa' IS NULL OR NEW.attributes->>'causa' NOT IN('laboratorio','clinica','paciente')THEN RAISE EXCEPTION 'CAUSA_REQUERIDA' USING CONSTRAINT='capture_tech_attributes';END IF;
 ELSIF NEW.catalog_key='motivos_cancelacion' THEN
  IF NEW.attributes->'exige_orden_relacionada' IS NULL OR jsonb_typeof(NEW.attributes->'exige_orden_relacionada')<>'boolean'THEN RAISE EXCEPTION 'RELACION_REQUERIDA' USING CONSTRAINT='capture_tech_attributes';END IF;
 ELSIF NEW.catalog_key='implante_conexiones' THEN
  system:=NEW.attributes->>'sistema';
  IF system IS NULL OR NOT EXISTS(SELECT 1 FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='implante_sistemas' AND code=system AND(active OR TG_OP='UPDATE' AND OLD.attributes->>'sistema'=system))THEN RAISE EXCEPTION 'SISTEMA_NO_VALIDO' USING CONSTRAINT='capture_tech_attributes';END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.capture_snapshot_tech_catalog() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor uuid:=nullif(current_setting('erp.capture_catalog_actor',true),'')::uuid;op uuid:=nullif(current_setting('erp.capture_catalog_operation',true),'')::uuid;cmd text;
BEGIN
 IF NEW.catalog_key<>ALL(ARRAY['elementos_enviados','pruebas','canales_contacto','motivos_repeticion','motivos_cancelacion','motivos_correccion_estado','implante_sistemas','implante_conexiones','guarda_esquemas','guarda_bordes','guarda_ganchos','guarda_niveles','ortodoncia_subgrupos','terminaciones_cervicales'])THEN RETURN NULL;END IF;
 IF actor IS NOT NULL THEN
  SELECT o.command INTO cmd FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=actor AND o.operation_id=op AND o.status IS NULL;
  IF cmd='agregarImplanteCaptura' THEN
   IF TG_OP<>'INSERT' OR NEW.catalog_key<>ALL(ARRAY['implante_sistemas','implante_conexiones']) THEN RAISE EXCEPTION 'NO_AUTORIZADO: el alta en captura solo agrega sistemas y conexiones de implante';END IF;
   PERFORM public.require_command_authority(NEW.laboratory_id,actor,op,'agregarImplanteCaptura','ordenes.crear');
  ELSE PERFORM public.require_command_authority_any(NEW.laboratory_id,actor,op,ARRAY['guardarElementoCatalogo'],'catalogo.gestionar');END IF;
 END IF;
 INSERT INTO public.tech_catalog_versions(laboratory_id,item_id,revision,catalog_key,code,label,description,ordinal,attributes,active,actor_id,operation_id)
 VALUES(NEW.laboratory_id,NEW.id,NEW.revision,NEW.catalog_key,NEW.code,NEW.label,NEW.description,NEW.ordinal,NEW.attributes,NEW.active,actor,op);
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.capture_save_tech_catalog(actor uuid,operation uuid,key text,target uuid,stable_code text,new_label text,new_description text,new_ordinal integer,new_active boolean,new_attributes jsonb,expected bigint)
RETURNS TABLE(item_id uuid,revision bigint,created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();cur public.tech_catalog_items;id uuid;code text;ord integer;oldactor text;oldop text;
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarElementoCatalogo'],'catalogo.gestionar');
 IF key<>ALL(ARRAY['elementos_enviados','pruebas','canales_contacto','motivos_repeticion','motivos_cancelacion','motivos_correccion_estado','implante_sistemas','implante_conexiones','guarda_esquemas','guarda_bordes','guarda_ganchos','guarda_niveles','ortodoncia_subgrupos','terminaciones_cervicales'])THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF target IS NULL THEN
  IF expected IS DISTINCT FROM 0 OR key='pruebas' AND stable_code IS NOT NULL THEN RAISE EXCEPTION 'DATOS_INVALIDOS';END IF;
  id:=gen_random_uuid();code:=CASE WHEN key='pruebas' THEN replace(gen_random_uuid()::text,'-','')ELSE stable_code END;
  IF code IS NULL THEN RAISE EXCEPTION 'CODIGO_REQUERIDO';END IF;
  SELECT coalesce(max(t.ordinal),0)+10 INTO ord FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key=key;
 ELSE
  SELECT * INTO cur FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key=key AND t.id=target FOR UPDATE;
  IF cur.id IS NULL THEN RAISE EXCEPTION 'NO_ENCONTRADO' USING CONSTRAINT='capture_tech_missing';END IF;
  IF expected IS DISTINCT FROM cur.revision THEN RAISE EXCEPTION 'REVISION_CAMBIO' USING CONSTRAINT='capture_tech_revision';END IF;
  IF stable_code IS NOT NULL THEN RAISE EXCEPTION 'CODIGO_INMUTABLE';END IF;
  id:=cur.id;code:=cur.code;ord:=cur.ordinal;
  IF ROW(cur.label,cur.description,cur.ordinal,cur.active,cur.attributes)IS NOT DISTINCT FROM ROW(new_label,new_description,coalesce(new_ordinal,ord),new_active,new_attributes)THEN RETURN QUERY SELECT cur.id,cur.revision,false;RETURN;END IF;
 END IF;
 oldactor:=current_setting('erp.capture_catalog_actor',true);oldop:=current_setting('erp.capture_catalog_operation',true);
 PERFORM set_config('erp.capture_catalog_actor',actor::text,true);PERFORM set_config('erp.capture_catalog_operation',operation::text,true);
 IF target IS NULL THEN INSERT INTO public.tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal,active,attributes)VALUES(lab,id,key,code,new_label,new_description,least(coalesce(new_ordinal,ord),100000),new_active,new_attributes);
 ELSE UPDATE public.tech_catalog_items t SET label=new_label,description=new_description,ordinal=coalesce(new_ordinal,ord),active=new_active,attributes=new_attributes,revision=t.revision+1 WHERE t.laboratory_id=lab AND t.id=target;END IF;
 PERFORM set_config('erp.capture_catalog_actor',coalesce(oldactor,''),true);PERFORM set_config('erp.capture_catalog_operation',coalesce(oldop,''),true);
 RETURN QUERY SELECT id,CASE WHEN target IS NULL THEN 1::bigint ELSE cur.revision+1 END,target IS NULL;
END $$;

-- Esta migración altera tablas fuente de Historial (100) y Unidades (101): se recertifican como en la 186.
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
