-- 203 · Formato de prótesis sobre implante (respuesta 4 del cuestionario de Captura, David 2026-10-22).
-- Retención «cemento_atornillada» y los campos clínicos del formato del laboratorio que un concepto puede pedir. Ningún concepto
-- los pide de fábrica: el laboratorio los elige en Configuración. Las pruebas, el pilar personalizado y el material siguen
-- siendo conceptos y catálogos existentes; aquí solo se amplía el esquema cerrado de la línea.
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT con.conrelid::regclass AS rel,con.conname FROM pg_constraint con JOIN pg_attribute a ON a.attrelid=con.conrelid AND a.attnum=ANY(con.conkey)
  WHERE con.contype='c' AND con.conrelid IN('public.catalog_item_versions'::regclass,'public.work_lines'::regclass) AND a.attname='retention' LOOP
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',c.rel,c.conname);
 END LOOP;
 FOR c IN SELECT con.conrelid::regclass AS rel,con.conname FROM pg_constraint con JOIN pg_attribute a ON a.attrelid=con.conrelid AND a.attnum=ANY(con.conkey)
  WHERE con.contype='c' AND con.conrelid='public.catalog_item_versions'::regclass AND a.attname='clinical_fields' LOOP
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',c.rel,c.conname);
 END LOOP;
END $$;
ALTER TABLE public.catalog_item_versions
 ADD CONSTRAINT catalog_item_versions_retention_check CHECK(retention IN ('atornillada_directa','sobre_pilar_personalizado','sobre_pilar_prefabricado','cementada','cemento_atornillada')),
 ADD CONSTRAINT catalog_item_versions_clinical_fields_check CHECK(clinical_fields<@ARRAY['grosor','esquema_oclusal','borde','ganchos','color','nivel_proteccion','espacio_interoclusal','guia_color','dimension_cervical','altura_pilar','diametro_pilar','altura_gingival','angulacion_pilar','manchas_blancas','caracterizacion_cervical','envia_fotos','requiere_diseno_digital','diseno_digital_folio','envio_en_ruta']::text[]);
ALTER TABLE public.work_lines
 ADD CONSTRAINT work_lines_retention_check CHECK(retention IN ('atornillada_directa','sobre_pilar_personalizado','sobre_pilar_prefabricado','cementada','cemento_atornillada'));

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
 IF NEW.arch='ambas' AND (v.category='removible' OR (NOT coalesce(v.double_arch,false) AND v.charge_unit<>'arcada')) THEN RAISE EXCEPTION 'ARCADA_INVALIDA'; END IF;
 IF v.category='guardas' AND (NEW.arch IS NULL OR (NEW.arch<>'ambas' AND NOT NEW.arch=ANY(v.allowed_arches))) THEN RAISE EXCEPTION 'ARCADA_INVALIDA'; END IF;
 IF NEW.coverage IS NOT NULL AND NOT NEW.coverage=ANY(v.coverages) THEN RAISE EXCEPTION 'COBERTURA_INVALIDA'; END IF;
 IF (v.charge_unit IN ('aparato','cantidad') AND NEW.quantity IS NULL) OR (v.charge_unit NOT IN ('aparato','cantidad') AND NEW.quantity IS NOT NULL) THEN RAISE EXCEPTION 'CANTIDAD_INVALIDA'; END IF;
 IF NEW.target_work_id IS NOT NULL AND v.category<>'servicios' THEN RAISE EXCEPTION 'TRABAJO_OBJETIVO_INVALIDO'; END IF;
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
