-- 216 · Pruebas por material (respuestas del laboratorio del 2026-10-30; David, mismo día).
-- no_proofs: el material no lleva pruebas; la captura no las ofrece y la API las rechaza. Sin marcar y sin pruebas sugeridas,
-- se ofrecen las del tipo, como antes.
-- charged_proof_code: un extra por cantidad que cobra cada prueba de ese código (p. ej. «Prueba de resina»); su precio vive en
-- la lista de precios y se edita en Precios. Ninguno trae valor del laboratorio: las versiones guardadas quedan sin cobro.

ALTER TABLE public.catalog_item_versions
 ADD COLUMN no_proofs boolean NOT NULL DEFAULT false,
 ADD COLUMN charged_proof_code text CHECK (charged_proof_code IS NULL OR length(charged_proof_code) BETWEEN 1 AND 100);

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
 -- Removible acepta implantes solo en conceptos de sobredentadura; el aditamento va como extra por cantidad
 -- (decisión de David, 2026-10-21).
 IF payload->>'category'='removible' AND EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'roles') x WHERE (x->>'admits_implante')::boolean)
   AND def.removable_clinical_mode IS DISTINCT FROM 'sobredentadura'
   AND NOT (def.concept_class='extra' AND def.charge_unit='cantidad')
 THEN RAISE EXCEPTION USING MESSAGE='CONCEPTO_INCOMPLETO: en Removible solo la sobredentadura o el aditamento por cantidad admiten implante',CONSTRAINT='CONCEPTO_INCOMPLETO'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'roles') x WHERE x->>'role'='sitio_planeado') AND payload->>'category'<>'servicios'
 THEN RAISE EXCEPTION USING MESSAGE='DATOS_INVALIDOS: sitio planeado solo Servicios',CONSTRAINT='DATOS_INVALIDOS'; END IF;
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
 odontogram_symbol,odontogram_color,allowed_arches,double_arch,coverages,clinical_fields,size_axis,cut_points,separates_extension,clasp_includable,suggested_proof_codes,removable_clinical_mode,service_group,orthodontic_subgroup_code,no_proofs,charged_proof_code)
 VALUES(lab,item,next_version,def.display_name,def.unit,def.details_schema_version,def.synthetic,def.enabled,
 def.concept_class,def.search_key,def.charge_unit,def.material_mode,def.restoration_kind,def.business_days,def.implant_data_policy,def.retention,
 def.odontogram_symbol,def.odontogram_color,def.allowed_arches,def.double_arch,def.coverages,def.clinical_fields,def.size_axis,def.cut_points,def.separates_extension,def.clasp_includable,def.suggested_proof_codes,def.removable_clinical_mode,def.service_group,def.orthodontic_subgroup_code,coalesce(def.no_proofs,false),def.charged_proof_code);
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
