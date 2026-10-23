-- Evitar invalidaciones por recibos de cortes de lectura; mantener los cambios de negocio.
CREATE OR REPLACE FUNCTION public.health_record_change() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 -- Estos comandos solo guardan cortes temporales de lectura. Sus tablas
 -- read_queries/items ya estaban excluidas. Los comandos desconocidos,
 -- cambios de comando y TRUNCATE conservan el seguimiento.
 IF TG_TABLE_NAME='operations' AND TG_OP<>'TRUNCATE' THEN
   IF TG_OP IN ('INSERT','UPDATE') AND NEW.command NOT IN ('consultarOrdenes','consultarProduccion','consultarTrazabilidad','consultarNoConformidades','consultarRetrabajos','consultarConsumoUP') THEN
     NULL;
   ELSIF TG_OP IN ('DELETE','UPDATE') AND OLD.command NOT IN ('consultarOrdenes','consultarProduccion','consultarTrazabilidad','consultarNoConformidades','consultarRetrabajos','consultarConsumoUP') THEN
     NULL;
   ELSE
     RETURN NULL;
   END IF;
 END IF;
 IF TG_OP='TRUNCATE' THEN
   INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
     SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
     FROM public.laboratory_context ON CONFLICT DO NOTHING;
 ELSE
   IF TG_OP IN ('UPDATE','DELETE') THEN
     INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
       SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
       FROM public.laboratory_context WHERE id=OLD.laboratory_id ON CONFLICT DO NOTHING;
   END IF;
   IF TG_OP IN ('INSERT','UPDATE') THEN
     INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
       SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
       FROM public.laboratory_context WHERE id=NEW.laboratory_id ON CONFLICT DO NOTHING;
   END IF;
 END IF;
 RETURN NULL;
END $$;
