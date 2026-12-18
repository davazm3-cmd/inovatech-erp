-- 274 · Entrada de la orden: analógica o digital (PRO-19 c, laboratorio 2026-12-17: «la orden deberá decir si es analógico
-- el proceso o es digital a través de STL»; David, 2026-12-18: campo obligatorio y prellenado). Con impresión o modelos
-- físicos la orden es analógica; con archivo STL o escaneo es digital (PRO-19 b: digital salta Escaneo y Dados).
-- El valor vive en la versión de la cabecera. Una versión nueva que no lo diga (recepción, elementos enviados, ajustes,
-- cambios en producción) conserva el de la versión anterior: así ninguna ruta que copia la cabecera lo pierde.
ALTER TABLE public.order_header_versions ADD entry_mode text,
 ADD CONSTRAINT order_header_versions_entrada_valida CHECK(entry_mode IS NULL OR entry_mode IN ('analogica','digital'));

CREATE OR REPLACE FUNCTION public.capture_header_keep_entry_mode() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 SELECT h.entry_mode INTO NEW.entry_mode FROM public.order_header_versions h
  WHERE h.laboratory_id=NEW.laboratory_id AND h.order_id=NEW.order_id AND h.header_revision<NEW.header_revision
  ORDER BY h.header_revision DESC LIMIT 1;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_header_keep_entry_mode() FROM PUBLIC,innovatech_api;
CREATE TRIGGER order_header_versions_keep_entry_mode BEFORE INSERT ON public.order_header_versions
 FOR EACH ROW WHEN (NEW.entry_mode IS NULL) EXECUTE FUNCTION public.capture_header_keep_entry_mode();

-- Al enviar o registrar, la entrada propuesta se graba en la cabecera vigente si nadie la eligió (David, 2026-12-18:
-- obligatoria). La cabecera es inmutable (185): además de sellar la recepción en la misma operación, solo se admite llenar
-- una entrada vacía de la versión vigente, sin tocar nada más. Una entrada ya puesta nunca cambia por esta vía.
CREATE OR REPLACE FUNCTION public.guard_header_version_received()RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.received_at IS NULL AND NEW.received_at IS NOT NULL
  AND (to_jsonb(OLD)-'received_at'-'patient_comparison_key')=(to_jsonb(NEW)-'received_at'-'patient_comparison_key')
  AND EXISTS(SELECT 1 FROM public.order_header_versions h WHERE h.laboratory_id=OLD.laboratory_id AND h.order_id=OLD.order_id
   AND h.header_revision=OLD.header_revision AND pg_xact_status(h.xmin::text::xid8)='in progress') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.entry_mode IS NULL AND NEW.entry_mode IN('analogica','digital')
  AND (to_jsonb(OLD)-'entry_mode'-'patient_comparison_key')=(to_jsonb(NEW)-'entry_mode'-'patient_comparison_key')
  AND EXISTS(SELECT 1 FROM public.orders o WHERE o.laboratory_id=OLD.laboratory_id AND o.id=OLD.order_id AND o.header_revision=OLD.header_revision) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'immutable historical record';
END $$;
GRANT UPDATE(entry_mode) ON public.order_header_versions TO innovatech_api;

-- Esta migración toca una tabla fuente de Unidades (101) después de firmado su certificado: se recertifica como en la 191;
-- si un productor quedó incompleto, se detiene.
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
