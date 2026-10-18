-- Captura F2, SPEC §5.7: estados de boca y líneas clínicas normalizadas/versionadas.
-- Legado conserva dentition NULL y no se reescribe. Las nuevas líneas exigen catálogo098.
ALTER TABLE public.order_header_versions ADD COLUMN dentition text CHECK(dentition IN ('adulta','infantil','mixta'));
CREATE TABLE public.order_tooth_states (
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,tooth smallint NOT NULL,
 state text NOT NULL CHECK(state IN ('ausente','implante')),
 implant_system_catalog text CHECK(implant_system_catalog='implante_sistemas'),implant_system_code text,
 implant_connection_catalog text CHECK(implant_connection_catalog='implante_conexiones'),implant_connection_code text,
 PRIMARY KEY(laboratory_id,order_id,header_revision,tooth),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,implant_system_catalog,implant_system_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,implant_connection_catalog,implant_connection_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 CHECK((implant_system_catalog IS NULL)=(implant_system_code IS NULL)),
 CHECK((implant_connection_catalog IS NULL)=(implant_connection_code IS NULL)),
 CHECK(state='implante' OR (implant_system_code IS NULL AND implant_connection_code IS NULL))
);
CREATE INDEX capture_tooth_system ON public.order_tooth_states(laboratory_id,implant_system_catalog,implant_system_code);
CREATE INDEX capture_tooth_connection ON public.order_tooth_states(laboratory_id,implant_connection_catalog,implant_connection_code);
CREATE TABLE public.work_lines (
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,
 line_no smallint NOT NULL CHECK(line_no>0),line_key uuid NOT NULL,
 catalog_item_id uuid NOT NULL,catalog_item_version bigint NOT NULL,
 material_item_id uuid,material_item_version bigint,
 restoration_kind text CHECK(restoration_kind IN ('definitiva','provisional')),
 arch text CHECK(arch IN ('superior','inferior','ambas')),quantity numeric CHECK(quantity>0 AND quantity=trunc(quantity)),
 coverage text,clinical_data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(clinical_data)='object' AND pg_column_size(clinical_data)<=65536),
 retention text CHECK(retention IN ('atornillada_directa','sobre_pilar_personalizado','sobre_pilar_prefabricado','cementada')),
 cell_extension text,cell_from_pieces integer,deduced_arch text CHECK(deduced_arch IN ('superior','inferior')),
 deduced_extension text CHECK(deduced_extension IN ('unilateral','bilateral')),deduced_pieces integer CHECK(deduced_pieces>=0),
 bilateral_design boolean,target_order_id uuid,target_work_id uuid,
 PRIMARY KEY(laboratory_id,work_id,work_revision,line_no),UNIQUE(laboratory_id,work_id,work_revision,line_key),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version) REFERENCES public.catalog_item_versions(laboratory_id,item_id,version),
 FOREIGN KEY(laboratory_id,material_item_id,material_item_version) REFERENCES public.catalog_item_versions(laboratory_id,item_id,version),
 FOREIGN KEY(laboratory_id,catalog_item_id,catalog_item_version,cell_extension,cell_from_pieces) REFERENCES public.removable_size_cells(laboratory_id,item_id,version,extension,from_pieces),
 FOREIGN KEY(laboratory_id,target_order_id,target_work_id) REFERENCES public.works(laboratory_id,order_id,id),
 CHECK((material_item_id IS NULL)=(material_item_version IS NULL)),CHECK((target_order_id IS NULL)=(target_work_id IS NULL)),
 CHECK((cell_extension IS NULL)=(cell_from_pieces IS NULL))
);
CREATE INDEX capture_lines_order ON public.work_lines(laboratory_id,order_id,header_revision);
CREATE INDEX capture_lines_concept ON public.work_lines(laboratory_id,catalog_item_id,catalog_item_version);
CREATE INDEX capture_lines_material ON public.work_lines(laboratory_id,material_item_id,material_item_version);
CREATE INDEX capture_lines_target ON public.work_lines(laboratory_id,target_order_id,target_work_id);
CREATE TABLE public.work_line_teeth (
 laboratory_id uuid NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,line_no smallint NOT NULL,tooth smallint NOT NULL,
 role text CHECK(role IN ('unidad','pilar_puente','pontico','diente_repuesto','pilar_removible','anclaje_componente','sitio_planeado')),
 mouth_order smallint CHECK(mouth_order>0),pontic_type text CHECK(pontic_type IN ('anatomico','reducido','prensado')),
 abutment_type text CHECK(abutment_type IN ('corona_completa','cofia')),
 shade_catalog text CHECK(shade_catalog='colores'),shade_code text,shade_other text CHECK(length(btrim(shade_other)) BETWEEN 1 AND 100),
 tooth_mark text CHECK(tooth_mark IN ('se_extraera','erupcion_o_brackets','reservorio','otro')),mark_text text CHECK(length(btrim(mark_text)) BETWEEN 1 AND 500),
 PRIMARY KEY(laboratory_id,work_id,work_revision,line_no,tooth),
 UNIQUE(laboratory_id,work_id,work_revision,line_no,mouth_order),
 FOREIGN KEY(laboratory_id,work_id,work_revision,line_no) REFERENCES public.work_lines(laboratory_id,work_id,work_revision,line_no),
 FOREIGN KEY(laboratory_id,shade_catalog,shade_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 CHECK((shade_catalog IS NULL)=(shade_code IS NULL)),CHECK(shade_other IS NULL OR shade_code IS NULL),
 CHECK(tooth_mark IS DISTINCT FROM 'otro' OR mark_text IS NOT NULL),
 CHECK(pontic_type IS NULL OR role='pontico'),CHECK(abutment_type IS NULL OR role='pilar_puente')
);
CREATE INDEX capture_teeth_shade ON public.work_line_teeth(laboratory_id,shade_catalog,shade_code);
CREATE TABLE public.work_line_connectors (
 laboratory_id uuid NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,line_no smallint NOT NULL,tooth_a smallint NOT NULL,tooth_b smallint NOT NULL,
 PRIMARY KEY(laboratory_id,work_id,work_revision,line_no,tooth_a,tooth_b),CHECK(tooth_a<>tooth_b),
 FOREIGN KEY(laboratory_id,work_id,work_revision,line_no,tooth_a) REFERENCES public.work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth),
 FOREIGN KEY(laboratory_id,work_id,work_revision,line_no,tooth_b) REFERENCES public.work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth)
);
CREATE INDEX capture_connectors_b ON public.work_line_connectors(laboratory_id,work_id,work_revision,line_no,tooth_b);
CREATE TRIGGER capture_state_immutable BEFORE UPDATE OR DELETE ON public.order_tooth_states FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER capture_lines_immutable BEFORE UPDATE OR DELETE ON public.work_lines FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER capture_teeth_immutable BEFORE UPDATE OR DELETE ON public.work_line_teeth FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER capture_connectors_immutable BEFORE UPDATE OR DELETE ON public.work_line_connectors FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE FUNCTION public.capture_fdi_valid(t integer,d text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT t/10 BETWEEN 1 AND 8 AND t%10 BETWEEN 1 AND CASE WHEN t/10<5 THEN 8 ELSE 5 END
 AND (d='mixta' OR (d='adulta' AND t<50) OR (d='infantil' AND t>50)) $$;
REVOKE ALL ON FUNCTION public.capture_fdi_valid(integer,text) FROM PUBLIC;
CREATE FUNCTION public.capture_check_tooth_state() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d text;
BEGIN
 SELECT dentition INTO d FROM public.order_header_versions WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.header_revision;
 IF d IS NULL OR NOT public.capture_fdi_valid(NEW.tooth,d) THEN RAISE EXCEPTION 'DIENTE_FUERA_DE_DENTICION'; END IF;
 IF EXISTS(SELECT 1 FROM public.order_tooth_states s WHERE s.laboratory_id=NEW.laboratory_id AND s.order_id=NEW.order_id AND s.header_revision=NEW.header_revision
  AND s.tooth<>NEW.tooth AND ((s.tooth/10-1)%4,s.tooth%10)=((NEW.tooth/10-1)%4,NEW.tooth%10)) THEN RAISE EXCEPTION 'POSICION_DUPLICADA'; END IF;
 IF NEW.implant_connection_code IS NOT NULL AND (NEW.implant_system_code IS NULL OR NOT EXISTS(SELECT 1 FROM public.tech_catalog_items t
  WHERE t.laboratory_id=NEW.laboratory_id AND t.catalog_key='implante_conexiones' AND t.code=NEW.implant_connection_code AND t.attributes->>'sistema'=NEW.implant_system_code)) THEN RAISE EXCEPTION 'IMPLANTE_INVALIDO'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_tooth_state() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_tooth_state_valid AFTER INSERT ON public.order_tooth_states DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_tooth_state();

CREATE FUNCTION public.capture_check_line() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
 ELSIF NEW.material_item_id IS NOT NULL THEN RAISE EXCEPTION 'MATERIAL_NO_PERMITIDO'; END IF;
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
   IF jsonb_typeof(j.value)<>'string' OR length(j.value#>>'{}')+length(regexp_replace(j.value#>>'{}',U&'[^\+010000-\+10FFFF]','','g'))>10000 THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
  ELSIF j.key='grosor' THEN
   IF jsonb_typeof(j.value)<>'string' OR (j.value#>>'{}')!~'^(0|[1-9][0-9]*)(\.[0-9]+)?$' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
  ELSE
   expected_catalog:=CASE j.key WHEN 'esquema_oclusal' THEN 'guarda_esquemas' WHEN 'borde' THEN 'guarda_bordes' WHEN 'ganchos' THEN 'guarda_ganchos' WHEN 'color' THEN 'colores' WHEN 'nivel_proteccion' THEN 'guarda_niveles' END;
   IF jsonb_typeof(j.value)<>'object' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_object_keys(j.value) k WHERE k NOT IN('catalog_key','code','other'))
    OR (j.value->>'catalog_key') IS DISTINCT FROM expected_catalog OR jsonb_typeof(j.value->'code') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   IF j.value->>'code'='otro' THEN
    IF jsonb_typeof(j.value->'other') IS DISTINCT FROM 'string' OR length(btrim(j.value->>'other')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
   ELSIF j.value->'other' IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.tech_catalog_items ct WHERE ct.laboratory_id=NEW.laboratory_id AND ct.catalog_key=expected_catalog AND ct.code=j.value->>'code') THEN RAISE EXCEPTION 'DETALLE_CLINICO_INVALIDO'; END IF;
  END IF;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_line() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_line_valid AFTER INSERT ON public.work_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_line();

CREATE FUNCTION public.capture_check_line_tooth() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
 IF l.arch='superior' AND a NOT IN(1,2,5,6) OR l.arch='inferior' AND a NOT IN(3,4,7,8) THEN RAISE EXCEPTION 'DIENTE_FUERA_DE_ARCADA'; END IF;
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
CREATE CONSTRAINT TRIGGER capture_line_tooth_valid AFTER INSERT ON public.work_line_teeth DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_line_tooth();
CREATE FUNCTION public.capture_check_connector() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a smallint;b smallint;
BEGIN
 SELECT mouth_order INTO a FROM public.work_line_teeth WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND work_revision=NEW.work_revision AND line_no=NEW.line_no AND tooth=NEW.tooth_a;
 SELECT mouth_order INTO b FROM public.work_line_teeth WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND work_revision=NEW.work_revision AND line_no=NEW.line_no AND tooth=NEW.tooth_b;
 IF a IS NULL OR b IS NULL OR b<>a+1 THEN RAISE EXCEPTION 'CONECTOR_INVALIDO'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_connector() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_connector_valid AFTER INSERT ON public.work_line_connectors DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_connector();
GRANT SELECT,INSERT ON public.order_tooth_states,public.work_lines,public.work_line_teeth,public.work_line_connectors TO innovatech_api;

-- También revalidar geometría y cambios de cabecera aunque no se inserte otro diente.
CREATE FUNCTION public.capture_check_geometry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE l record;unit text;nt integer;na integer;teeth integer[];mouth integer[];
BEGIN
 SELECT * INTO l FROM public.work_lines WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.work_id AND work_revision=NEW.work_revision AND line_no=NEW.line_no;
 SELECT charge_unit INTO unit FROM public.catalog_item_versions WHERE laboratory_id=l.laboratory_id AND item_id=l.catalog_item_id AND version=l.catalog_item_version;
 IF unit NOT IN('unidad_puente','papel_puente') THEN RETURN NULL; END IF;
 SELECT count(*)::integer,count(DISTINCT tooth/10 IN(1,2,5,6))::integer,
 array_agg(tooth::integer ORDER BY CASE (tooth/10-1)%4+1 WHEN 1 THEN 8-tooth%10 WHEN 2 THEN 7+tooth%10 WHEN 4 THEN 24-tooth%10 ELSE 23+tooth%10 END),
 array_agg(mouth_order::integer ORDER BY CASE (tooth/10-1)%4+1 WHEN 1 THEN 8-tooth%10 WHEN 2 THEN 7+tooth%10 WHEN 4 THEN 24-tooth%10 ELSE 23+tooth%10 END)
 INTO nt,na,teeth,mouth FROM public.work_line_teeth WHERE laboratory_id=l.laboratory_id AND work_id=l.work_id AND work_revision=l.work_revision AND line_no=l.line_no;
 IF nt<2 OR NOT EXISTS(SELECT 1 FROM public.work_line_teeth WHERE laboratory_id=l.laboratory_id AND work_id=l.work_id AND work_revision=l.work_revision AND line_no=l.line_no AND role='pilar_puente') THEN RAISE EXCEPTION 'PUENTE_SIN_PILAR'; END IF;
 IF na>1 THEN RAISE EXCEPTION 'PUENTE_DOS_ARCADAS'; END IF;
 IF mouth<>(SELECT array_agg(i) FROM generate_series(1,nt) i) OR array_position(mouth,NULL) IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_BOCA_INVALIDO'; END IF;
 IF (SELECT count(*) FROM public.work_line_connectors cx WHERE cx.laboratory_id=l.laboratory_id AND cx.work_id=l.work_id AND cx.work_revision=l.work_revision AND cx.line_no=l.line_no)<>nt-1 OR EXISTS(SELECT 1 FROM public.work_line_teeth t WHERE t.laboratory_id=l.laboratory_id AND t.work_id=l.work_id AND t.work_revision=l.work_revision AND t.line_no=l.line_no
  AND NOT EXISTS(SELECT 1 FROM public.work_line_connectors x WHERE x.laboratory_id=t.laboratory_id AND x.work_id=t.work_id AND x.work_revision=t.work_revision AND x.line_no=t.line_no AND t.tooth IN(x.tooth_a,x.tooth_b))) THEN RAISE EXCEPTION 'ESTRUCTURA_SEPARADA'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_geometry() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_geometry_line AFTER INSERT ON public.work_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_geometry();
CREATE CONSTRAINT TRIGGER capture_geometry_tooth AFTER INSERT ON public.work_line_teeth DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_geometry();
CREATE CONSTRAINT TRIGGER capture_geometry_connector AFTER INSERT ON public.work_line_connectors DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_geometry();
CREATE FUNCTION public.capture_check_mouth_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
  IF t.role='sitio_planeado' AND(s<>'ausente' OR t.category<>'servicios') OR s='ausente' AND t.role NOT IN('pontico','diente_repuesto','sitio_planeado') THEN RAISE EXCEPTION 'ESTADO_PAPEL_IMPOSIBLE'; END IF;
  IF t.role IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.catalog_item_version_roles r WHERE r.laboratory_id=NEW.laboratory_id AND r.item_id=t.catalog_item_id AND r.version=t.catalog_item_version AND r.role=t.role
   AND CASE s WHEN 'normal' THEN r.admits_normal WHEN 'ausente' THEN r.admits_ausente ELSE r.admits_implante END) THEN RAISE EXCEPTION 'ESTADO_NO_ADMITIDO'; END IF;
  IF ((s='normal' AND t.role IN('pontico','diente_repuesto')) OR(s='implante' AND t.role='pontico')) AND t.mark_text IS NULL THEN RAISE EXCEPTION 'AVISO_SIN_MOTIVO'; END IF;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_mouth_revision() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_mouth_header AFTER INSERT ON public.order_header_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_mouth_revision();
CREATE CONSTRAINT TRIGGER capture_mouth_state AFTER INSERT ON public.order_tooth_states DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_mouth_revision();
