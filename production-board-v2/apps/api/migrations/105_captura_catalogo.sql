-- Captura F1, R-59/60/63/75/82/91/125: ampliar el catálogo existente, sin precios ni datos de ejemplo.
-- Los históricos conservan null; solamente las nuevas versiones completas son capturables.
ALTER TABLE public.catalog_item_versions
 ADD concept_class text CHECK(concept_class IN ('principal','material','extra')),
 ADD search_key text,
 ADD charge_unit text CHECK(charge_unit IN ('pieza','unidad_puente','papel_puente','aparato','arcada','protesis','gancho','cantidad','celda','incluido')),
 ADD material_mode text CHECK(material_mode IN ('pide_material','incluye_material','no_aplica')),
 ADD restoration_kind text CHECK(restoration_kind IN ('definitiva','provisional','ambas','no_aplica')),
 ADD business_days integer CHECK(business_days>=0),
 ADD implant_data_policy text CHECK(implant_data_policy IN ('obligatorio','aviso')),
 ADD retention text CHECK(retention IN ('atornillada_directa','sobre_pilar_personalizado','sobre_pilar_prefabricado','cementada')),
 ADD odontogram_symbol text, ADD odontogram_color text CHECK(odontogram_color~'^#[0-9A-Fa-f]{6}$'),
 ADD allowed_arches text[] CHECK(allowed_arches<@ARRAY['superior','inferior']::text[]), ADD double_arch boolean,
 ADD coverages text[] CHECK(coverages<@ARRAY['completa','parcial_anterior','parcial_posterior']::text[]),
 ADD clinical_fields text[] CHECK(clinical_fields<@ARRAY['grosor','esquema_oclusal','borde','ganchos','color','nivel_proteccion','espacio_interoclusal']::text[]),
 ADD size_axis text CHECK(size_axis IN ('piezas','sin_tamano')), ADD cut_points integer[], ADD separates_extension boolean,
 ADD clasp_includable boolean, ADD suggested_proof_codes text[];
CREATE TABLE public.catalog_item_version_roles (
 laboratory_id uuid NOT NULL,item_id uuid NOT NULL,version bigint NOT NULL,
 role text NOT NULL CHECK(role IN ('unidad','pilar_puente','pontico','diente_repuesto','pilar_removible','anclaje_componente','sitio_planeado')),
 admits_normal boolean NOT NULL,admits_ausente boolean NOT NULL,admits_implante boolean NOT NULL,
 PRIMARY KEY(laboratory_id,item_id,version,role),
 FOREIGN KEY(laboratory_id,item_id,version) REFERENCES public.catalog_item_versions(laboratory_id,item_id,version),
 CHECK(admits_normal OR admits_ausente OR admits_implante),
 CHECK(NOT admits_ausente OR role IN ('pontico','diente_repuesto','sitio_planeado')),
 CHECK(role<>'sitio_planeado' OR (admits_ausente AND NOT admits_normal AND NOT admits_implante))
);
CREATE TABLE public.removable_size_cells (
 laboratory_id uuid NOT NULL,item_id uuid NOT NULL,version bigint NOT NULL,
 extension text NOT NULL CHECK(extension IN ('unilateral','bilateral','sin_separar')),
 from_pieces integer NOT NULL CHECK(from_pieces>0),to_pieces integer CHECK(to_pieces>=from_pieces),active boolean NOT NULL,
 charge_unit text CHECK(charge_unit IN ('protesis','pieza')),business_days integer CHECK(business_days>=0),
 included_pieces integer CHECK(included_pieces>=0),all_pieces_included boolean NOT NULL,
 included_clasps integer CHECK(included_clasps>=0),all_clasps_included boolean NOT NULL,price_key text NOT NULL,
 PRIMARY KEY(laboratory_id,item_id,version,extension,from_pieces),UNIQUE(laboratory_id,item_id,version,price_key),
 FOREIGN KEY(laboratory_id,item_id,version) REFERENCES public.catalog_item_versions(laboratory_id,item_id,version),
 CHECK(NOT active OR (charge_unit IS NOT NULL AND business_days IS NOT NULL
   AND (all_pieces_included<>(included_pieces IS NOT NULL)) AND (all_clasps_included<>(included_clasps IS NOT NULL))))
);
CREATE TRIGGER immutable_catalog_item_version BEFORE UPDATE OR DELETE ON public.catalog_item_versions
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_catalog_item_role BEFORE UPDATE OR DELETE ON public.catalog_item_version_roles
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_removable_size_cell BEFORE UPDATE OR DELETE ON public.removable_size_cells
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Seam de F3: hasta disponer de precios versionados por clave no se puede verificar una celda activa.
-- La migración financiera reemplazará esta función por lectura de la lista predeterminada y clave exacta.
CREATE FUNCTION public.captura_precio_celda_verificable(lab uuid,item uuid,price_key text) RETURNS boolean
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$ SELECT false $$;
REVOKE ALL ON FUNCTION public.captura_precio_celda_verificable(uuid,uuid,text) FROM PUBLIC;

CREATE FUNCTION public.guard_captura_precio_incluido() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.catalog_items i JOIN public.catalog_item_versions v
   ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
   WHERE i.laboratory_id=NEW.laboratory_id AND i.id=NEW.catalog_item_id AND v.charge_unit='incluido')
 THEN RAISE EXCEPTION USING MESSAGE='PRECIO_INCLUIDO',CONSTRAINT='PRECIO_INCLUIDO'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_captura_precio_incluido() FROM PUBLIC;
CREATE TRIGGER guard_captura_precio_incluido BEFORE INSERT OR UPDATE OF price ON public.price_list_items
 FOR EACH ROW EXECUTE FUNCTION public.guard_captura_precio_incluido();

CREATE FUNCTION public.captura_guardar_concepto(lab uuid,actor uuid,operation uuid,item uuid,expected bigint,payload jsonb)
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
 odontogram_symbol,odontogram_color,allowed_arches,double_arch,coverages,clinical_fields,size_axis,cut_points,separates_extension,clasp_includable,suggested_proof_codes)
 VALUES(lab,item,next_version,def.display_name,def.unit,def.details_schema_version,def.synthetic,def.enabled,
 def.concept_class,def.search_key,def.charge_unit,def.material_mode,def.restoration_kind,def.business_days,def.implant_data_policy,def.retention,
 def.odontogram_symbol,def.odontogram_color,def.allowed_arches,def.double_arch,def.coverages,def.clinical_fields,def.size_axis,def.cut_points,def.separates_extension,def.clasp_includable,def.suggested_proof_codes);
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
INSERT INTO public.permissions(code) VALUES('catalogo.gestionar');
INSERT INTO public.commands(name) VALUES('guardarConceptoCaptura');
GRANT SELECT ON public.catalog_item_version_roles,public.removable_size_cells TO innovatech_api;
