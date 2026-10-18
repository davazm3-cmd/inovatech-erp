-- CA-087: subgrupos ortodónticos configurados por el laboratorio, sin taxonomía de fábrica.
ALTER TABLE public.catalog_item_versions
 ADD COLUMN orthodontic_subgroup_code text,
 ADD COLUMN orthodontic_subgroup_catalog text GENERATED ALWAYS AS
   (CASE WHEN orthodontic_subgroup_code IS NULL THEN NULL ELSE 'ortodoncia_subgrupos' END) STORED,
 ADD CONSTRAINT capture_orthodontic_subgroup_code CHECK
   (orthodontic_subgroup_code IS NULL OR orthodontic_subgroup_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 ADD CONSTRAINT capture_orthodontic_subgroup_fk FOREIGN KEY
   (laboratory_id,orthodontic_subgroup_catalog,orthodontic_subgroup_code)
   REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code);
CREATE INDEX capture_orthodontic_subgroup_lookup
 ON public.catalog_item_versions(laboratory_id,orthodontic_subgroup_code)
 WHERE orthodontic_subgroup_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.capture_guard_tech_attributes() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE allowed text[];types jsonb;warn jsonb;system text;
BEGIN
 IF NEW.catalog_key<>ALL(ARRAY['elementos_enviados','pruebas','canales_contacto','motivos_repeticion','motivos_cancelacion','motivos_correccion_estado','implante_sistemas','implante_conexiones','guarda_esquemas','guarda_bordes','guarda_ganchos','guarda_niveles','ortodoncia_subgrupos'])THEN RETURN NEW;END IF;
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
DECLARE actor uuid:=nullif(current_setting('erp.capture_catalog_actor',true),'')::uuid;op uuid:=nullif(current_setting('erp.capture_catalog_operation',true),'')::uuid;
BEGIN
 IF NEW.catalog_key<>ALL(ARRAY['elementos_enviados','pruebas','canales_contacto','motivos_repeticion','motivos_cancelacion','motivos_correccion_estado','implante_sistemas','implante_conexiones','guarda_esquemas','guarda_bordes','guarda_ganchos','guarda_niveles','ortodoncia_subgrupos'])THEN RETURN NULL;END IF;
 IF actor IS NOT NULL THEN PERFORM public.require_command_authority_any(NEW.laboratory_id,actor,op,ARRAY['guardarElementoCatalogo'],'catalogo.gestionar');END IF;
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
 IF key<>ALL(ARRAY['elementos_enviados','pruebas','canales_contacto','motivos_repeticion','motivos_cancelacion','motivos_correccion_estado','implante_sistemas','implante_conexiones','guarda_esquemas','guarda_bordes','guarda_ganchos','guarda_niveles','ortodoncia_subgrupos'])THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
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

CREATE OR REPLACE FUNCTION public.captura_guardar_concepto(lab uuid,actor uuid,operation uuid,item uuid,expected bigint,payload jsonb)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE old_version bigint; next_version bigint; def public.catalog_item_versions; r jsonb; s jsonb; ranges integer[]; ext text; start_at integer; end_at integer;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'guardarConceptoCaptura','catalogo.gestionar');
 SELECT current_version INTO old_version FROM public.catalog_items WHERE laboratory_id=lab AND id=item FOR UPDATE;
 IF (old_version IS NULL AND expected IS NOT NULL) OR (old_version IS NOT NULL AND expected IS DISTINCT FROM old_version)
 THEN RAISE EXCEPTION USING MESSAGE='REVISION_CAMBIO',CONSTRAINT='REVISION_CAMBIO'; END IF;
 IF old_version IS NOT NULL AND (SELECT category FROM public.catalog_items WHERE laboratory_id=lab AND id=item)<>payload->>'category'
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: el tipo no cambia',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 next_version:=coalesce(old_version,0)+1;
 def:=jsonb_populate_record(NULL::public.catalog_item_versions,payload);
 IF def.enabled AND def.concept_class='principal' AND payload->>'category' IN('removible','implante') AND def.size_axis='sin_tamano' AND def.removable_clinical_mode IS NULL THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: seleccione comportamiento clínico sin tamaño',CONSTRAINT='CONCEPTO_INCOMPLETO';END IF;
 IF def.removable_clinical_mode IS NOT NULL AND (def.concept_class IS DISTINCT FROM 'principal'
   OR payload->>'category' NOT IN('removible','implante')
   OR (payload->>'category'='implante' AND def.removable_clinical_mode<>'sobredentadura')
   OR (def.removable_clinical_mode='parcial' AND (def.size_axis IS DISTINCT FROM 'piezas' OR def.charge_unit IS DISTINCT FROM 'celda'))
   OR (def.removable_clinical_mode IN('total','sobredentadura') AND (def.size_axis IS DISTINCT FROM 'sin_tamano' OR def.charge_unit IS DISTINCT FROM 'arcada')))
 THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: comportamiento clínico y unidad incoherentes',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF def.enabled AND payload->>'category'='servicios' AND def.concept_class IN('principal','extra') AND def.service_group IS NULL THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: clasifique el servicio',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF def.service_group IS NOT NULL AND (payload->>'category'<>'servicios' OR def.concept_class NOT IN('principal','extra')) THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: grupo de servicio no aplica',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 IF def.orthodontic_subgroup_code IS NOT NULL AND payload->>'category'<>'ortodoncia'
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: subgrupo solo para ortodoncia',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 IF def.enabled AND payload->>'category'='ortodoncia' AND def.concept_class IN('principal','extra') AND def.orthodontic_subgroup_code IS NULL
 THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: seleccione subgrupo de ortodoncia',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF def.orthodontic_subgroup_code IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key='ortodoncia_subgrupos'
   AND t.code=def.orthodontic_subgroup_code AND t.active)
 THEN RAISE EXCEPTION USING MESSAGE='SUBGRUPO_NO_VALIDO',CONSTRAINT='SUBGRUPO_NO_VALIDO'; END IF;
 IF def.display_name IS NULL OR length(btrim(def.display_name)) NOT BETWEEN 1 AND 200 OR def.unit IS NULL
   OR def.details_schema_version IS NULL OR def.synthetic IS NULL OR def.enabled IS NULL OR def.search_key IS NULL
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 IF def.enabled AND (def.concept_class IS NULL OR def.charge_unit IS NULL OR def.material_mode IS NULL OR def.restoration_kind IS NULL
   OR (def.charge_unit<>'celda' AND def.business_days IS NULL)
   OR (payload->>'category'='guardas' AND (cardinality(def.allowed_arches) IS NULL OR cardinality(def.allowed_arches)=0 OR def.double_arch IS NULL))
   OR (def.charge_unit='gancho' AND def.clasp_includable IS NULL))
 THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF def.charge_unit='celda' AND (payload->>'category'<>'removible' OR def.size_axis IS DISTINCT FROM 'piezas'
   OR def.business_days IS NOT NULL OR def.separates_extension IS NULL OR def.cut_points IS NULL)
 THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF def.cut_points IS NOT NULL AND EXISTS(SELECT 1 FROM unnest(def.cut_points) WITH ORDINALITY AS p(n,ord)
   WHERE n<=0 OR (ord>1 AND n<=def.cut_points[ord::int-1]))
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: cortes crecientes',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'roles') x WHERE (x->>'admits_implante')::boolean)
   <> (def.implant_data_policy IS NOT NULL)
 THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: política de implante',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'roles') x WHERE x->>'role'='sitio_planeado') AND payload->>'category'<>'servicios'
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: sitio planeado solo Servicios',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(def.suggested_proof_codes) AS p(code) WHERE NOT EXISTS(
   SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key='pruebas' AND t.code=p.code AND t.active))
 THEN RAISE EXCEPTION USING MESSAGE='PRUEBA_NO_VALIDA',CONSTRAINT='PRUEBA_NO_VALIDA'; END IF;
 IF def.charge_unit='incluido' AND EXISTS(SELECT 1 FROM public.price_list_items p WHERE p.laboratory_id=lab AND p.catalog_item_id=item AND p.retired_at IS NULL)
 THEN RAISE EXCEPTION USING MESSAGE='PRECIO_INCLUIDO',CONSTRAINT='PRECIO_INCLUIDO'; END IF;
 IF old_version IS NULL THEN INSERT INTO public.catalog_items(laboratory_id,id,category,current_version)
   VALUES(lab,item,payload->>'category',next_version); END IF;
 INSERT INTO public.catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,
 concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,implant_data_policy,retention,
 odontogram_symbol,odontogram_color,allowed_arches,double_arch,coverages,clinical_fields,size_axis,cut_points,separates_extension,clasp_includable,suggested_proof_codes,removable_clinical_mode,service_group,orthodontic_subgroup_code)
 VALUES(lab,item,next_version,def.display_name,def.unit,def.details_schema_version,def.synthetic,def.enabled,
 def.concept_class,def.search_key,def.charge_unit,def.material_mode,def.restoration_kind,def.business_days,def.implant_data_policy,def.retention,
 def.odontogram_symbol,def.odontogram_color,def.allowed_arches,def.double_arch,def.coverages,def.clinical_fields,def.size_axis,def.cut_points,def.separates_extension,def.clasp_includable,def.suggested_proof_codes,def.removable_clinical_mode,def.service_group,def.orthodontic_subgroup_code);
 FOR r IN SELECT * FROM jsonb_array_elements(payload->'roles') LOOP
  INSERT INTO public.catalog_item_version_roles VALUES(lab,item,next_version,r->>'role',
    (r->>'admits_normal')::boolean,(r->>'admits_ausente')::boolean,(r->>'admits_implante')::boolean);
 END LOOP;
 FOR s IN SELECT * FROM jsonb_array_elements(payload->'cells') LOOP
  IF def.charge_unit IS DISTINCT FROM 'celda' OR (s->>'extension'='sin_separar') IS DISTINCT FROM (NOT def.separates_extension)
  THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: celda fuera de variante',CONSTRAINT='DATOS_INVALIDOS'; END IF;
  IF (s->>'active')::boolean AND NOT public.captura_precio_celda_verificable(lab,item,s->>'price_key')
  THEN RAISE EXCEPTION USING MESSAGE='PRECIO_CELDA_PENDIENTE',CONSTRAINT='PRECIO_CELDA_PENDIENTE'; END IF;
  IF NOT EXISTS(SELECT 1 FROM generate_subscripts(ARRAY[0]||def.cut_points,1) n
    WHERE (s->>'from_pieces')::int=(ARRAY[0]||def.cut_points)[n]+1
      AND (s->>'to_pieces')::int IS NOT DISTINCT FROM def.cut_points[n])
  THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: rango no declarado',CONSTRAINT='DATOS_INVALIDOS'; END IF;
  INSERT INTO public.removable_size_cells VALUES(lab,item,next_version,s->>'extension',(s->>'from_pieces')::int,(s->>'to_pieces')::int,
   (s->>'active')::boolean,s->>'charge_unit',(s->>'business_days')::int,(s->>'included_pieces')::int,(s->>'all_pieces_included')::boolean,
   (s->>'included_clasps')::int,(s->>'all_clasps_included')::boolean,s->>'price_key');
 END LOOP;
 IF def.charge_unit='celda' THEN
  ranges:=ARRAY[0]||def.cut_points;
  FOREACH ext IN ARRAY CASE WHEN def.separates_extension THEN ARRAY['unilateral','bilateral'] ELSE ARRAY['sin_separar'] END LOOP
   FOR start_at,end_at IN SELECT ranges[n]+1,def.cut_points[n] FROM generate_subscripts(ranges,1) n LOOP
    IF NOT EXISTS(SELECT 1 FROM public.removable_size_cells c WHERE c.laboratory_id=lab AND c.item_id=item AND c.version=next_version
      AND c.extension=ext AND c.from_pieces=start_at AND c.to_pieces IS NOT DISTINCT FROM end_at)
    THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: todas las celdas de extensión y rango',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
   END LOOP;
  END LOOP;
 END IF;
 UPDATE public.catalog_items SET current_version=next_version WHERE laboratory_id=lab AND id=item;
 RETURN next_version;
END $$;
