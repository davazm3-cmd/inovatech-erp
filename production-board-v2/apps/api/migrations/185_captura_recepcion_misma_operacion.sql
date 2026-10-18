-- DEC-CAP-53 (2026-10-16): un pedido solo digital que se crea y se envía en la misma operación guarda la recepción automática
-- en su primera versión de cabecera, sin versión extra. La versión sigue siendo inmutable: solo admite poner received_at
-- (de NULL a un valor) mientras la transacción que la creó sigue abierta, con todas las demás columnas idénticas.
-- patient_comparison_key es columna generada: en un BEFORE aún no está calculada en NEW, por eso no se compara.
-- immutable_record() no cambia: la usan otras tablas. DELETE sigue prohibido.
CREATE OR REPLACE FUNCTION public.guard_header_version_received()RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.received_at IS NULL AND NEW.received_at IS NOT NULL
  AND (to_jsonb(OLD)-'received_at'-'patient_comparison_key')=(to_jsonb(NEW)-'received_at'-'patient_comparison_key')
  AND EXISTS(SELECT 1 FROM public.order_header_versions h WHERE h.laboratory_id=OLD.laboratory_id AND h.order_id=OLD.order_id
   AND h.header_revision=OLD.header_revision AND pg_xact_status(h.xmin::text::xid8)='in progress') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'immutable historical record';
END $$;
DROP TRIGGER immutable_header ON public.order_header_versions;
CREATE TRIGGER immutable_header BEFORE UPDATE OR DELETE ON public.order_header_versions FOR EACH ROW EXECUTE FUNCTION public.guard_header_version_received();
GRANT UPDATE(received_at) ON public.order_header_versions TO innovatech_api;
