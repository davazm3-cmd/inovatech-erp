--130: Clinical declarations/versioned behavior; R71-75/R79/R91. No rules or seed values of the laboratory.
ALTER TABLE public.catalog_item_versions ADD COLUMN removable_clinical_mode text CHECK(removable_clinical_mode IN('parcial','total','sobredentadura'));
ALTER TABLE public.work_lines ADD COLUMN declared_extension text CHECK(declared_extension IN('unilateral','bilateral'));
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
 odontogram_symbol,odontogram_color,allowed_arches,double_arch,coverages,clinical_fields,size_axis,cut_points,separates_extension,clasp_includable,suggested_proof_codes,removable_clinical_mode)
 VALUES(lab,item,next_version,def.display_name,def.unit,def.details_schema_version,def.synthetic,def.enabled,
 def.concept_class,def.search_key,def.charge_unit,def.material_mode,def.restoration_kind,def.business_days,def.implant_data_policy,def.retention,
 def.odontogram_symbol,def.odontogram_color,def.allowed_arches,def.double_arch,def.coverages,def.clinical_fields,def.size_axis,def.cut_points,def.separates_extension,def.clasp_includable,def.suggested_proof_codes,def.removable_clinical_mode);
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
REVOKE ALL ON FUNCTION public.captura_guardar_concepto(uuid,uuid,uuid,uuid,bigint,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_guardar_concepto(uuid,uuid,uuid,uuid,bigint,jsonb) TO innovatech_api;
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
 IF NEW.role='sitio_planeado' AND(s<>'ausente' OR v.category<>'servicios') OR s='ausente' AND NEW.role NOT IN('pontico','diente_repuesto','sitio_planeado') THEN RAISE EXCEPTION 'ESTADO_PAPEL_IMPOSIBLE'; END IF;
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
REVOKE ALL ON FUNCTION public.capture_check_line_tooth() FROM PUBLIC;

CREATE FUNCTION public.capture_check_declared_extension()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.arch IS NULL AND EXISTS(SELECT 1 FROM public.catalog_item_versions v WHERE (v.laboratory_id,v.item_id,v.version)=(NEW.laboratory_id,NEW.catalog_item_id,NEW.catalog_item_version) AND v.removable_clinical_mode IN('total','sobredentadura')) THEN RAISE EXCEPTION 'ARCADA_REQUERIDA';END IF;
 IF NEW.declared_extension IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.catalog_items i WHERE i.laboratory_id=NEW.laboratory_id AND i.id=NEW.catalog_item_id AND i.category='removible') THEN RAISE EXCEPTION 'DECLARACION_NO_APLICA';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_declared_extension()FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_declared_extension_valid AFTER INSERT ON public.work_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_declared_extension();
