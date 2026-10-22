-- 210 · Marca y conexión de implante como «lista que crece» (respuesta 9 del cuestionario, David 2026-10-22).
-- Quien captura (permiso ordenes.crear) da de alta en el momento un sistema o una conexión de implante que no está en la
-- lista. Solo alta: no edita, no desactiva y no toca ningún otro catálogo; la edición sigue siendo de catalogo.gestionar.
-- Reutiliza el mismo candado de atributos (capture_guard_tech_attributes) y deja la versión 1 con actor y operación.
-- No crea valores de fábrica: la lista sigue naciendo vacía.
INSERT INTO public.commands(name) VALUES ('agregarImplanteCaptura') ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.capture_snapshot_tech_catalog() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor uuid:=nullif(current_setting('erp.capture_catalog_actor',true),'')::uuid;op uuid:=nullif(current_setting('erp.capture_catalog_operation',true),'')::uuid;cmd text;
BEGIN
 IF NEW.catalog_key<>ALL(ARRAY['elementos_enviados','pruebas','canales_contacto','motivos_repeticion','motivos_cancelacion','motivos_correccion_estado','implante_sistemas','implante_conexiones','guarda_esquemas','guarda_bordes','guarda_ganchos','guarda_niveles','ortodoncia_subgrupos'])THEN RETURN NULL;END IF;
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

CREATE FUNCTION public.capture_add_implant_item(actor uuid,operation uuid,key text,stable_code text,new_label text,new_attributes jsonb)
RETURNS TABLE(item_id uuid,revision bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();id uuid:=gen_random_uuid();ord integer;oldactor text;oldop text;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'agregarImplanteCaptura','ordenes.crear');
 IF key IS NULL OR key<>ALL(ARRAY['implante_sistemas','implante_conexiones']) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF stable_code IS NULL OR stable_code !~ '^[a-z0-9][a-z0-9_.-]{0,39}$' OR new_label IS NULL OR length(btrim(new_label)) NOT BETWEEN 1 AND 160 OR new_attributes IS NULL
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS';END IF;
 -- Candado de concurrencia: dos altas simultáneas del mismo catálogo se atienden una tras otra.
 PERFORM pg_advisory_xact_lock(hashtextextended('capture_add_implant_item:'||lab::text||':'||key,0));
 IF EXISTS(SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key=key AND(t.code=stable_code OR lower(btrim(t.label))=lower(btrim(new_label))
   AND(key='implante_sistemas' OR t.attributes->>'sistema'=new_attributes->>'sistema')))
 THEN RAISE EXCEPTION 'DUPLICADO' USING CONSTRAINT='capture_tech_duplicate';END IF;
 SELECT coalesce(max(t.ordinal),0)+10 INTO ord FROM public.tech_catalog_items t WHERE t.laboratory_id=lab AND t.catalog_key=key;
 oldactor:=current_setting('erp.capture_catalog_actor',true);oldop:=current_setting('erp.capture_catalog_operation',true);
 PERFORM set_config('erp.capture_catalog_actor',actor::text,true);PERFORM set_config('erp.capture_catalog_operation',operation::text,true);
 INSERT INTO public.tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal,active,attributes)VALUES(lab,id,key,stable_code,btrim(new_label),NULL,least(ord,100000),true,new_attributes);
 PERFORM set_config('erp.capture_catalog_actor',coalesce(oldactor,''),true);PERFORM set_config('erp.capture_catalog_operation',coalesce(oldop,''),true);
 RETURN QUERY SELECT id,1::bigint;
END $$;
REVOKE ALL ON FUNCTION public.capture_add_implant_item(uuid,uuid,text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_add_implant_item(uuid,uuid,text,text,text,jsonb) TO innovatech_api;
