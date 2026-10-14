-- SPEC§5.6/R96/R100/R103: claves de precio, ceros declarados y alcance del segmento.
-- Sin precios, descuentos ni reglas de laboratorio de fábrica.
ALTER TABLE public.price_list_items ADD price_key text NOT NULL DEFAULT 'unico',
 ADD zero_declared boolean NOT NULL DEFAULT false,ADD zero_reason text,
 DROP CONSTRAINT price_list_items_pkey,
 ADD PRIMARY KEY(laboratory_id,price_list_id,catalog_item_id,price_key),
 ADD CONSTRAINT capture_price_key CHECK(price_key~'^[a-z0-9][a-z0-9_.-]{0,79}$'),
 ADD CONSTRAINT capture_zero_reason CHECK((zero_declared AND price=0 AND zero_reason IS NOT NULL
  AND length(btrim(zero_reason)) BETWEEN 1 AND 500) OR(NOT zero_declared AND zero_reason IS NULL));

-- Retiro lógico 037 de los ceros anteriores: operación técnica REAL de esta
-- migración, sin atribuir confirmaciones a una persona ni cambiar el importe.
ALTER TABLE public.users DROP CONSTRAINT users_system_kind_check,
 ADD CONSTRAINT users_system_kind_check CHECK(system_kind IN('planificador','migracion_precios'));
INSERT INTO public.commands(name) VALUES('migrarPreciosCaptura'),('guardarPrecioCaptura'),('retirarPrecioCaptura'),('guardarSegmentoCaptura'),('guardarDescuentoDentistaCaptura');
DO $$
DECLARE row_lab record;actor uuid;operation uuid;affected integer;
BEGIN
 FOR row_lab IN SELECT DISTINCT laboratory_id FROM public.price_list_items WHERE price=0 AND retired_at IS NULL LOOP
  SELECT id INTO actor FROM public.users WHERE laboratory_id=row_lab.laboratory_id AND system_kind='migracion_precios';
  IF actor IS NULL THEN
   actor:=gen_random_uuid();
   INSERT INTO public.users(laboratory_id,id,display_name,active,system_kind)
    VALUES(row_lab.laboratory_id,actor,'Sistema (migración de precios)',false,'migracion_precios');
  END IF;
  operation:=gen_random_uuid();
  INSERT INTO public.operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
   VALUES(row_lab.laboratory_id,actor,operation,'migrarPreciosCaptura','101_captura_precios.sql','confirmed',200,
    jsonb_build_object('code','PRECIOS_CERO_RETIRADOS','migration','101_captura_precios.sql'));
  UPDATE public.price_list_items SET retired_at=clock_timestamp(),retired_by=actor,retire_operation_id=operation,
   retire_reason='Migración R103: cero anterior sin declaración expresa de sin cargo.',revision=revision+1
   WHERE laboratory_id=row_lab.laboratory_id AND price=0 AND retired_at IS NULL;
  GET DIAGNOSTICS affected=ROW_COUNT;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,action,data)
   VALUES(row_lab.laboratory_id,gen_random_uuid(),actor,operation,'configuracion','precio','ceros_anteriores_retirados',
    jsonb_build_object('migration','101_captura_precios.sql','count',affected));
 END LOOP;
END $$;
ALTER TABLE public.price_list_items ADD CONSTRAINT capture_nonzero_or_declared
 CHECK(retired_at IS NOT NULL OR price>0 OR zero_declared);

CREATE OR REPLACE FUNCTION public.guard_price_item() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.price_list_id,NEW.catalog_item_id,NEW.price_key)
  IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.price_list_id,OLD.catalog_item_id,OLD.price_key)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN
  RAISE EXCEPTION 'price item identity is immutable and revision must increase by one';
 END IF;
 IF OLD.retired_at IS NULL AND NEW.retired_at IS NOT NULL AND NEW.price IS DISTINCT FROM OLD.price THEN
  RAISE EXCEPTION 'retiring a price keeps its amount';
 END IF;
 NEW.updated_at:=clock_timestamp();RETURN NEW;
END $$;
CREATE FUNCTION public.capture_check_price_key() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE unit text;
BEGIN
 SELECT v.charge_unit INTO unit FROM public.catalog_items i JOIN public.catalog_item_versions v
  ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=NEW.laboratory_id AND i.id=NEW.catalog_item_id;
 IF NEW.retired_at IS NULL THEN
  IF unit='incluido' THEN RAISE EXCEPTION 'PRECIO_NO_PERMITIDO' USING ERRCODE='23514',CONSTRAINT='PRECIO_NO_PERMITIDO';END IF;
  IF unit='papel_puente' AND NEW.price_key NOT IN('pilar_puente','pontico') THEN
   RAISE EXCEPTION 'CLAVE_PRECIO_INVALIDA' USING ERRCODE='23514',CONSTRAINT='CLAVE_PRECIO_INVALIDA';
  ELSIF unit='celda' AND NOT EXISTS(SELECT 1 FROM public.removable_size_cells cell
   JOIN public.catalog_items item ON(item.laboratory_id,item.id,item.current_version)=(cell.laboratory_id,cell.item_id,cell.version)
   WHERE cell.laboratory_id=NEW.laboratory_id AND cell.item_id=NEW.catalog_item_id AND cell.price_key=NEW.price_key) THEN
   RAISE EXCEPTION 'CLAVE_PRECIO_INVALIDA' USING ERRCODE='23514',CONSTRAINT='CLAVE_PRECIO_INVALIDA';
  ELSIF (unit IS NULL OR unit NOT IN('papel_puente','celda')) AND NEW.price_key<>'unico' THEN
   RAISE EXCEPTION 'CLAVE_PRECIO_INVALIDA' USING ERRCODE='23514',CONSTRAINT='CLAVE_PRECIO_INVALIDA';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_price_key() FROM PUBLIC;
CREATE TRIGGER capture_check_price_key BEFORE INSERT OR UPDATE ON public.price_list_items
 FOR EACH ROW EXECUTE FUNCTION public.capture_check_price_key();

ALTER TABLE public.customer_segments ALTER discount_pct DROP DEFAULT,
 ADD rounding_step text CHECK(rounding_step IN('centavo','peso','decena'));
CREATE TABLE public.customer_segment_scopes(
 laboratory_id uuid NOT NULL,segment_id uuid NOT NULL,
 work_type text NOT NULL CHECK(work_type IN('fija','removible','implante','ortodoncia','guardas','servicios')),
 concept_class text NOT NULL CHECK(concept_class IN('principal','material','extra')),
 PRIMARY KEY(laboratory_id,segment_id,work_type,concept_class),
 FOREIGN KEY(laboratory_id,segment_id) REFERENCES public.customer_segments(laboratory_id,id)
);
ALTER TABLE public.dentist_profiles ADD discount_pct numeric(7,4)
 CHECK(discount_pct IS NULL OR discount_pct>=0 AND discount_pct<=100);
CREATE OR REPLACE FUNCTION public.captura_precio_celda_verificable(lab uuid,item uuid,price_key text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.price_list_items p JOIN public.price_lists l
  ON(l.laboratory_id,l.id)=(p.laboratory_id,p.price_list_id)
  WHERE p.laboratory_id=lab AND p.catalog_item_id=item AND p.price_key=$3
  AND l.active AND l.is_default AND p.retired_at IS NULL AND(p.price>0 OR p.zero_declared))
$$;
REVOKE ALL ON FUNCTION public.captura_precio_celda_verificable(uuid,uuid,text) FROM PUBLIC;

GRANT SELECT,INSERT,DELETE ON public.customer_segment_scopes TO innovatech_api;
GRANT UPDATE(zero_declared,zero_reason) ON public.price_list_items TO innovatech_api;
GRANT UPDATE(rounding_step) ON public.customer_segments TO innovatech_api;
GRANT UPDATE(discount_pct) ON public.dentist_profiles TO innovatech_api;
