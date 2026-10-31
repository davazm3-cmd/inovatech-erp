-- Captura simplificada E3 (David, 2026-10-30): el laboratorio captura solo Fija, Removible e Implante.
-- Si una base ya tiene conceptos, alcances de segmento o personal con Ortodoncia, Guardas o Servicios, la migración se
-- detiene: esa base se reinstala, no se limpia aquí (decisión de David del 2026-10-30 para Railway).
DO $$
DECLARE conceptos int; alcances int; personal int; sin_uso int;
BEGIN
  SELECT count(*) INTO conceptos FROM catalog_items WHERE category IN ('ortodoncia','guardas','servicios');
  SELECT count(*) INTO alcances FROM customer_segment_scopes WHERE work_type IN ('ortodoncia','guardas','servicios');
  SELECT count(*) INTO personal FROM staff_members WHERE specialties && ARRAY['ortodoncia','guardas','servicios'];
  SELECT (SELECT count(*) FROM catalog_item_version_roles WHERE role='sitio_planeado')
       + (SELECT count(*) FROM work_line_teeth WHERE role='sitio_planeado')
       + (SELECT count(*) FROM catalog_item_versions WHERE cardinality(allowed_arches)>0 OR double_arch IS NOT NULL OR cardinality(coverages)>0)
       + (SELECT count(*) FROM work_lines WHERE coverage IS NOT NULL OR target_order_id IS NOT NULL OR target_work_id IS NOT NULL OR target_description IS NOT NULL)
    INTO sin_uso;
  IF sin_uso>0 THEN
    RAISE EXCEPTION 'La base tiene % filas con el papel «sitio planeado», arcadas permitidas, ambas arcadas, cobertura o trabajo objetivo, que ya no existen; reinstale la base antes de aplicar 218', sin_uso;
  END IF;
  IF conceptos+alcances+personal>0 THEN
    RAISE EXCEPTION 'La base tiene datos de Ortodoncia, Guardas o Servicios (conceptos %, alcances de segmento %, personal %); reinstale la base antes de aplicar 218',
      conceptos, alcances, personal;
  END IF;
END $$;

ALTER TABLE catalog_items DROP CONSTRAINT catalog_items_category_check,
  ADD CONSTRAINT catalog_items_category_check CHECK (category IN ('fija','removible','implante'));
ALTER TABLE staff_members DROP CONSTRAINT staff_members_specialties_check,
  ADD CONSTRAINT staff_members_specialties_check CHECK (specialties <@ ARRAY['fija','removible','implante']::text[]);
ALTER TABLE customer_segment_scopes DROP CONSTRAINT customer_segment_scopes_work_type_check,
  ADD CONSTRAINT customer_segment_scopes_work_type_check CHECK (work_type IN ('fija','removible','implante'));

-- 218b · Se retiran los datos que solo servían a Ortodoncia, Guardas y Servicios (David, 2026-10-30): arcadas permitidas,
-- ambas arcadas y cobertura de las guardas; el trabajo existente al que apuntaba un servicio; y el papel «sitio planeado».
-- Primero se reemplazan las funciones que nombraban esas columnas o ese papel y después se quitan triggers, checks y columnas.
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
 -- Removible acepta implantes solo en conceptos de sobredentadura; el aditamento va como extra por cantidad
 -- (decisión de David, 2026-10-21).
 IF payload->>'category'='removible' AND EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'roles') x WHERE (x->>'admits_implante')::boolean)
   AND def.removable_clinical_mode IS DISTINCT FROM 'sobredentadura'
   AND NOT (def.concept_class='extra' AND def.charge_unit='cantidad')
 THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: en Removible solo la sobredentadura o el aditamento por cantidad admiten implante',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(def.suggested_proof_codes) AS p(code) WHERE NOT EXISTS(
   SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key='pruebas' AND t.code=p.code AND t.active))
 THEN RAISE EXCEPTION USING MESSAGE='PRUEBA_NO_VALIDA',CONSTRAINT='PRUEBA_NO_VALIDA'; END IF;
 -- 216 · «No lleva pruebas» solo en el principal y sin pruebas sugeridas; «Cobra la prueba» solo en un extra por cantidad,
 -- con una prueba activa que el catálogo ofrece para el tipo del concepto.
 IF coalesce(def.no_proofs,false) AND (def.concept_class IS DISTINCT FROM 'principal' OR cardinality(def.suggested_proof_codes)>0)
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: «no lleva pruebas» solo en un principal sin pruebas sugeridas',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 IF def.charged_proof_code IS NOT NULL AND (def.concept_class IS DISTINCT FROM 'extra' OR def.charge_unit IS DISTINCT FROM 'cantidad')
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: el cobro de una prueba va en un extra por cantidad',CONSTRAINT='DATOS_INVALIDOS'; END IF;
 IF def.charged_proof_code IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key='pruebas'
   AND t.code=def.charged_proof_code AND t.active AND t.attributes->'tipos_trabajo' ? (payload->>'category'))
 THEN RAISE EXCEPTION USING MESSAGE='PRUEBA_NO_VALIDA',CONSTRAINT='PRUEBA_NO_VALIDA'; END IF;
 IF def.charge_unit='incluido' AND EXISTS(SELECT 1 FROM public.price_list_items p WHERE p.laboratory_id=lab AND p.catalog_item_id=item AND p.retired_at IS NULL)
 THEN RAISE EXCEPTION USING MESSAGE='PRECIO_INCLUIDO',CONSTRAINT='PRECIO_INCLUIDO'; END IF;
 IF old_version IS NULL THEN INSERT INTO public.catalog_items(laboratory_id,id,category,current_version)
   VALUES(lab,item,payload->>'category',next_version); END IF;
 INSERT INTO public.catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,
 concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,implant_data_policy,retention,
 odontogram_symbol,odontogram_color,clinical_fields,size_axis,cut_points,separates_extension,clasp_includable,suggested_proof_codes,removable_clinical_mode,service_group,orthodontic_subgroup_code,no_proofs,charged_proof_code)
 VALUES(lab,item,next_version,def.display_name,def.unit,def.details_schema_version,def.synthetic,def.enabled,
 def.concept_class,def.search_key,def.charge_unit,def.material_mode,def.restoration_kind,def.business_days,def.implant_data_policy,def.retention,
 def.odontogram_symbol,def.odontogram_color,def.clinical_fields,def.size_axis,def.cut_points,def.separates_extension,def.clasp_includable,def.suggested_proof_codes,def.removable_clinical_mode,def.service_group,def.orthodontic_subgroup_code,coalesce(def.no_proofs,false),def.charged_proof_code);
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

CREATE OR REPLACE FUNCTION public.capture_check_line() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v record;m record;w record;d text;bad boolean;j record;expected_catalog text;
BEGIN
 SELECT cv.*,ci.category INTO v FROM public.catalog_item_versions cv JOIN public.catalog_items ci ON(ci.laboratory_id,ci.id)=(cv.laboratory_id,cv.item_id)
  WHERE cv.laboratory_id=NEW.laboratory_id AND cv.item_id=NEW.catalog_item_id AND cv.version=NEW.catalog_item_version;
 SELECT wv.catalog_item_id,wv.catalog_item_version,ci.category INTO w FROM public.work_versions wv JOIN public.catalog_items ci ON(ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
  WHERE wv.laboratory_id=NEW.laboratory_id AND wv.work_id=NEW.work_id AND wv.work_revision=NEW.work_revision;
 SELECT dentition INTO d FROM public.order_header_versions WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.header_revision;
 IF d IS NULL OR v.concept_class IS NULL OR v.material_mode IS NULL OR v.restoration_kind IS NULL THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE'; END IF;
 IF v.category<>w.category OR v.concept_class<>(CASE WHEN NEW.line_no=1 THEN 'principal' ELSE 'extra' END)
  OR (NEW.line_no=1 AND (NEW.catalog_item_id,NEW.catalog_item_version)<>(w.catalog_item_id,w.catalog_item_version)) THEN RAISE EXCEPTION 'CONCEPTO_INCOMPATIBLE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.work_lines l WHERE l.laboratory_id=NEW.laboratory_id AND l.work_id=NEW.work_id AND l.work_revision=NEW.work_revision AND l.line_no=1) THEN RAISE EXCEPTION 'PRINCIPAL_REQUERIDO'; END IF;
 IF v.material_mode='pide_material' THEN
  SELECT cv.concept_class,ci.category INTO m FROM public.catalog_item_versions cv JOIN public.catalog_items ci ON(ci.laboratory_id,ci.id)=(cv.laboratory_id,cv.item_id)
   WHERE cv.laboratory_id=NEW.laboratory_id AND cv.item_id=NEW.material_item_id AND cv.version=NEW.material_item_version;
  IF m.concept_class IS DISTINCT FROM 'material' OR m.category IS DISTINCT FROM v.category THEN RAISE EXCEPTION 'MATERIAL_REQUERIDO'; END IF;
 ELSIF NEW.material_item_id IS NOT NULL THEN
  IF v.material_mode='incluye_material' THEN RAISE EXCEPTION 'MATERIAL_INCLUIDO'; END IF;
  RAISE EXCEPTION 'MATERIAL_NO_PERMITIDO';
 END IF;
 IF (v.restoration_kind='ambas' AND NEW.restoration_kind IS NULL) OR (NEW.restoration_kind IS NOT NULL AND v.restoration_kind NOT IN ('ambas',NEW.restoration_kind)) THEN RAISE EXCEPTION 'MODALIDAD_INCOMPATIBLE'; END IF;
 IF NEW.arch='ambas' AND (v.category='removible' OR v.charge_unit<>'arcada') THEN RAISE EXCEPTION 'ARCADA_INVALIDA'; END IF;
 IF (v.charge_unit IN ('aparato','cantidad') AND NEW.quantity IS NULL) OR (v.charge_unit NOT IN ('aparato','cantidad') AND NEW.quantity IS NOT NULL) THEN RAISE EXCEPTION 'CANTIDAD_INVALIDA'; END IF;
 IF NEW.retention IS NOT NULL AND v.retention IS NOT NULL AND NEW.retention<>v.retention THEN RAISE EXCEPTION 'RETENCION_INCOMPATIBLE'; END IF;
 FOR j IN SELECT * FROM jsonb_each(NEW.clinical_data) LOOP
  IF NOT j.key=ANY(coalesce(v.clinical_fields,ARRAY[]::text[])) THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
  IF j.key='espacio_interoclusal' THEN
   IF jsonb_typeof(j.value)<>'string' OR char_length(btrim(j.value#>>'{}',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))>10000 THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
  ELSIF j.key IN('guia_color','dimension_cervical','altura_pilar','diametro_pilar','altura_gingival','angulacion_pilar','manchas_blancas','caracterizacion_cervical','envia_fotos','requiere_diseno_digital','diseno_digital_folio','envio_en_ruta') THEN
   -- Formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22): mismas reglas que el contrato zod.
   IF j.key='guia_color' THEN
    IF jsonb_typeof(j.value)<>'string' OR NOT (j.value#>>'{}')=ANY(ARRAY['Chromascop','Vita','Vita 3D']) THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   ELSIF j.key IN('dimension_cervical','diseno_digital_folio') THEN
    IF jsonb_typeof(j.value)<>'string' OR char_length(btrim(j.value#>>'{}',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   ELSIF j.key IN('altura_pilar','diametro_pilar','altura_gingival') THEN
    IF jsonb_typeof(j.value)<>'string' OR (j.value#>>'{}')!~'^(?!0+(\.0+)?$)(0|[1-9][0-9]*)(\.[0-9]{1,2})?$' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   ELSIF j.key='angulacion_pilar' THEN
    IF jsonb_typeof(j.value)<>'number' OR NOT (j.value#>>'{}') IN('0','17','30') THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   ELSE
    IF jsonb_typeof(j.value)<>'boolean' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   END IF;
  ELSIF j.key='grosor' THEN
   IF jsonb_typeof(j.value)<>'string' OR (j.value#>>'{}')!~'^(0|[1-9][0-9]*)(\.[0-9]+)?$' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
  ELSE
   expected_catalog:=CASE j.key WHEN 'esquema_oclusal' THEN 'guarda_esquemas' WHEN 'borde' THEN 'guarda_bordes' WHEN 'ganchos' THEN 'guarda_ganchos' WHEN 'color' THEN 'colores' WHEN 'nivel_proteccion' THEN 'guarda_niveles' END;
   IF jsonb_typeof(j.value)<>'object' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_object_keys(j.value) k WHERE k NOT IN('catalog_key','code','other'))
    OR (j.value->>'catalog_key') IS DISTINCT FROM expected_catalog OR jsonb_typeof(j.value->'code') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   IF j.value->>'code'='otro' THEN
    IF jsonb_typeof(j.value->'other') IS DISTINCT FROM 'string' OR char_length(btrim(j.value->>'other',U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   ELSIF j.value->'other' IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.tech_catalog_items ct WHERE ct.laboratory_id=NEW.laboratory_id AND ct.catalog_key=expected_catalog AND ct.code=j.value->>'code') THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
  END IF;
 END LOOP;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.capture_check_line_tooth() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE l record;v record;s text;d text;mode text;a integer;effective_header bigint;
BEGIN
 SELECT * INTO l FROM public.work_lines WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND work_revision=NEW.work_revision AND line_no=NEW.line_no;
 SELECT cv.*,ci.category INTO v FROM public.catalog_item_versions cv JOIN public.catalog_items ci ON(ci.laboratory_id,ci.id)=(cv.laboratory_id,cv.item_id) WHERE cv.laboratory_id=l.laboratory_id AND cv.item_id=l.catalog_item_id AND cv.version=l.catalog_item_version;
 -- La línea conserva qué cabecera documentó su contenido. Eso no autoriza ignorar
 -- el estado actual de la boca de un trabajo vigente al insertar nuevos dientes.
 effective_header:=l.header_revision;
 IF EXISTS(SELECT 1 FROM public.works WHERE laboratory_id=l.laboratory_id AND id=l.work_id AND work_revision=l.work_revision AND retired_at IS NULL) THEN
  SELECT header_revision INTO effective_header FROM public.orders WHERE laboratory_id=l.laboratory_id AND id=l.order_id;
 END IF;
 SELECT dentition INTO d FROM public.order_header_versions WHERE laboratory_id=l.laboratory_id AND order_id=l.order_id AND header_revision=effective_header;
 IF NOT coalesce(public.capture_fdi_valid(NEW.tooth,d),false) THEN RAISE EXCEPTION 'DIENTE_FUERA_DE_DENTICION'; END IF;
 a:=NEW.tooth/10;
 IF v.category<>'removible' AND ((l.arch='superior' AND a NOT IN(1,2,5,6)) OR (l.arch='inferior' AND a NOT IN(3,4,7,8))) THEN RAISE EXCEPTION 'DIENTE_FUERA_DE_ARCADA'; END IF;
 IF v.category='removible' AND (SELECT count(DISTINCT CASE WHEN t.tooth/10 IN(1,2,5,6) THEN 'superior' ELSE 'inferior' END) FROM public.work_line_teeth t JOIN public.work_lines wl USING(laboratory_id,work_id,work_revision,line_no) JOIN public.catalog_items ci ON(ci.laboratory_id,ci.id)=(wl.laboratory_id,wl.catalog_item_id) WHERE t.laboratory_id=l.laboratory_id AND t.work_id=l.work_id AND t.work_revision=l.work_revision AND ci.category='removible')>1 THEN RAISE EXCEPTION 'DIENTE_DE_OTRA_ARCADA'; END IF;
 SELECT state INTO s FROM public.order_tooth_states WHERE laboratory_id=l.laboratory_id AND order_id=l.order_id AND header_revision=effective_header AND tooth=NEW.tooth;s:=coalesce(s,'normal');
 IF NEW.role IS NULL AND v.category<>'guardas' THEN RAISE EXCEPTION 'PAPEL_NO_ADMITIDO'; END IF;
 IF s='ausente' AND NEW.role NOT IN('pontico','diente_repuesto') THEN RAISE EXCEPTION 'ESTADO_PAPEL_IMPOSIBLE'; END IF;
 IF NEW.role IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.catalog_item_version_roles r WHERE r.laboratory_id=l.laboratory_id AND r.item_id=l.catalog_item_id AND r.version=l.catalog_item_version AND r.role=NEW.role
  AND CASE s WHEN 'normal' THEN r.admits_normal WHEN 'ausente' THEN r.admits_ausente ELSE r.admits_implante END) THEN RAISE EXCEPTION 'ESTADO_NO_ADMITIDO'; END IF;
 IF ((s='normal' AND NEW.role IN('pontico','diente_repuesto')) OR(s='implante' AND NEW.role='pontico')) AND NEW.mark_text IS NULL THEN RAISE EXCEPTION 'AVISO_SIN_MOTIVO'; END IF;
 IF EXISTS(SELECT 1 FROM public.work_line_teeth t JOIN public.work_lines ol USING(laboratory_id,work_id,work_revision,line_no) JOIN public.works ow ON(ow.laboratory_id,ow.id,ow.work_revision)=(ol.laboratory_id,ol.work_id,ol.work_revision)
  WHERE ol.laboratory_id=l.laboratory_id AND ol.order_id=l.order_id AND ow.retired_at IS NULL AND t.tooth<>NEW.tooth AND ((t.tooth/10-1)%4,t.tooth%10)=((NEW.tooth/10-1)%4,NEW.tooth%10))
  OR EXISTS(SELECT 1 FROM public.order_tooth_states ts WHERE ts.laboratory_id=l.laboratory_id AND ts.order_id=l.order_id AND ts.header_revision=effective_header AND ts.tooth<>NEW.tooth AND ((ts.tooth/10-1)%4,ts.tooth%10)=((NEW.tooth/10-1)%4,NEW.tooth%10)) THEN RAISE EXCEPTION 'POSICION_DUPLICADA'; END IF;
 mode:=CASE WHEN v.restoration_kind='ambas' THEN l.restoration_kind ELSE v.restoration_kind END;
 IF EXISTS(SELECT 1 FROM public.work_line_teeth t JOIN public.work_lines ol USING(laboratory_id,work_id,work_revision,line_no) JOIN public.works ow ON(ow.laboratory_id,ow.id,ow.work_revision)=(ol.laboratory_id,ol.work_id,ol.work_revision)
  JOIN public.catalog_item_versions ov ON(ov.laboratory_id,ov.item_id,ov.version)=(ol.laboratory_id,ol.catalog_item_id,ol.catalog_item_version)
  WHERE ol.laboratory_id=l.laboratory_id AND ol.order_id=l.order_id AND ow.retired_at IS NULL AND (ol.work_id<>l.work_id OR ol.work_revision=l.work_revision)
   AND(ol.work_id,ol.work_revision,ol.line_no)<>(l.work_id,l.work_revision,l.line_no) AND t.tooth=NEW.tooth
   AND(ol.catalog_item_id=l.catalog_item_id OR(NEW.role IN('unidad','pilar_puente','pontico','diente_repuesto') AND t.role IN('unidad','pilar_puente','pontico','diente_repuesto') AND mode IN('definitiva','provisional') AND mode=CASE WHEN ov.restoration_kind='ambas' THEN ol.restoration_kind ELSE ov.restoration_kind END))) THEN RAISE EXCEPTION 'PIEZA_DUPLICADA'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.capture_check_mouth_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d text;t record;s text;
BEGIN
 IF NEW.header_revision<(SELECT header_revision FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id) THEN RETURN NULL; END IF;
 SELECT dentition INTO d FROM public.order_header_versions WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.header_revision;
 IF d IS NULL THEN
  IF EXISTS(SELECT 1 FROM public.work_lines ll JOIN public.works ww ON(ww.laboratory_id,ww.id,ww.work_revision)=(ll.laboratory_id,ll.work_id,ll.work_revision) WHERE ll.laboratory_id=NEW.laboratory_id AND ll.order_id=NEW.order_id AND ww.retired_at IS NULL) THEN RAISE EXCEPTION 'DENTICION_REQUERIDA'; END IF;
  RETURN NULL;
 END IF;
 IF EXISTS(SELECT 1 FROM(
  SELECT ts.tooth FROM public.order_tooth_states ts WHERE ts.laboratory_id=NEW.laboratory_id AND ts.order_id=NEW.order_id AND ts.header_revision=NEW.header_revision
  UNION ALL
  SELECT tt.tooth FROM public.work_line_teeth tt JOIN public.work_lines ll USING(laboratory_id,work_id,work_revision,line_no)
   JOIN public.works ww ON(ww.laboratory_id,ww.id,ww.work_revision)=(ll.laboratory_id,ll.work_id,ll.work_revision)
   WHERE ll.laboratory_id=NEW.laboratory_id AND ll.order_id=NEW.order_id AND ww.retired_at IS NULL
 ) q GROUP BY (q.tooth/10-1)%4,q.tooth%10 HAVING count(DISTINCT q.tooth)>1) THEN RAISE EXCEPTION 'POSICION_DUPLICADA'; END IF;
 FOR t IN SELECT tt.*,ll.catalog_item_id,ll.catalog_item_version,ci.category FROM public.work_line_teeth tt JOIN public.work_lines ll USING(laboratory_id,work_id,work_revision,line_no)
 JOIN public.works ww ON(ww.laboratory_id,ww.id,ww.work_revision)=(ll.laboratory_id,ll.work_id,ll.work_revision)
 JOIN public.catalog_items ci ON(ci.laboratory_id,ci.id)=(ll.laboratory_id,ll.catalog_item_id)
 WHERE ll.laboratory_id=NEW.laboratory_id AND ll.order_id=NEW.order_id AND ww.retired_at IS NULL LOOP
  IF NOT public.capture_fdi_valid(t.tooth,d) THEN RAISE EXCEPTION 'DIENTES_FUERA_AL_CAMBIAR_DENTICION'; END IF;
  SELECT state INTO s FROM public.order_tooth_states WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.header_revision AND tooth=t.tooth;s:=coalesce(s,'normal');
  IF s='ausente' AND t.role NOT IN('pontico','diente_repuesto') THEN RAISE EXCEPTION 'ESTADO_PAPEL_IMPOSIBLE'; END IF;
  IF t.role IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.catalog_item_version_roles r WHERE r.laboratory_id=NEW.laboratory_id AND r.item_id=t.catalog_item_id AND r.version=t.catalog_item_version AND r.role=t.role
   AND CASE s WHEN 'normal' THEN r.admits_normal WHEN 'ausente' THEN r.admits_ausente ELSE r.admits_implante END) THEN RAISE EXCEPTION 'ESTADO_NO_ADMITIDO'; END IF;
  IF ((s='normal' AND t.role IN('pontico','diente_repuesto')) OR(s='implante' AND t.role='pontico')) AND t.mark_text IS NULL THEN RAISE EXCEPTION 'AVISO_SIN_MOTIVO'; END IF;
 END LOOP;
 RETURN NULL;
END $$;

DROP TRIGGER capture_service_target_valid ON public.work_lines;
DROP FUNCTION public.capture_check_service_target();

DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT con.conrelid::regclass AS rel,con.conname FROM pg_constraint con
  WHERE con.contype='c' AND con.conrelid IN('public.catalog_item_version_roles'::regclass,'public.work_line_teeth'::regclass)
   AND pg_get_constraintdef(con.oid) LIKE '%sitio_planeado%' LOOP
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',c.rel,c.conname);
 END LOOP;
END $$;
ALTER TABLE public.catalog_item_version_roles
 ADD CONSTRAINT catalog_item_version_roles_role_check CHECK(role IN ('unidad','pilar_puente','pontico','diente_repuesto','pilar_removible','anclaje_componente')),
 ADD CONSTRAINT catalog_item_version_roles_ausente_check CHECK(NOT admits_ausente OR role IN ('pontico','diente_repuesto'));
ALTER TABLE public.work_line_teeth
 ADD CONSTRAINT work_line_teeth_role_check CHECK(role IN ('unidad','pilar_puente','pontico','diente_repuesto','pilar_removible','anclaje_componente'));

ALTER TABLE public.catalog_item_versions DROP COLUMN allowed_arches, DROP COLUMN double_arch, DROP COLUMN coverages;
ALTER TABLE public.work_lines DROP COLUMN coverage, DROP COLUMN target_order_id, DROP COLUMN target_work_id, DROP COLUMN target_description;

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
