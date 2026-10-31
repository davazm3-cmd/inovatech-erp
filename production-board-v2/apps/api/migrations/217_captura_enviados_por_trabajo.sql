-- 217 · Lo que envía la clínica y los archivos, por trabajo (Captura simplificada, David 2026-10-30).
-- Cada objeto sigue siendo un renglón de order_sent_items por cabecera: Logística lo registra y lo regresa una sola vez
-- (HR-1), aunque se haya marcado en varios trabajos. Esta tabla solo dice en qué trabajos se marcó. Las órdenes anteriores
-- no tienen vínculos y siguen valiendo para toda la orden.
CREATE TABLE public.order_sent_item_works(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,header_revision bigint NOT NULL,item_no smallint NOT NULL,work_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,order_id,header_revision,item_no,work_id),
 FOREIGN KEY(laboratory_id,order_id,header_revision,item_no) REFERENCES public.order_sent_items(laboratory_id,order_id,header_revision,item_no),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id)
);
CREATE INDEX order_sent_item_works_work ON public.order_sent_item_works(laboratory_id,order_id,work_id);
CREATE TRIGGER immutable_sent_item_work BEFORE UPDATE OR DELETE ON public.order_sent_item_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Un archivo de la orden puede subirse para un trabajo. Sin renglón, el archivo es de toda la orden (y así quedan los
-- anteriores). La API comprueba que el archivo sea de esa orden; la llave foránea, que el trabajo también lo sea.
CREATE TABLE public.order_attachment_works(
 laboratory_id uuid NOT NULL,attachment_id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,attachment_id),
 FOREIGN KEY(laboratory_id,attachment_id) REFERENCES public.attachments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id)
);
CREATE INDEX order_attachment_works_work ON public.order_attachment_works(laboratory_id,order_id,work_id);
CREATE TRIGGER immutable_attachment_work BEFORE UPDATE OR DELETE ON public.order_attachment_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Salud y las lecturas compartidas exigen el registro de cambios en toda tabla con laboratory_id.
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_sent_item_works
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_sent_item_works ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.order_sent_item_works
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_sent_item_works ENABLE ALWAYS TRIGGER health_record_truncate;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_attachment_works
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_attachment_works ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.order_attachment_works
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_attachment_works ENABLE ALWAYS TRIGGER health_record_truncate;
GRANT SELECT,INSERT ON public.order_sent_item_works,public.order_attachment_works TO innovatech_api;

-- Esta migración altera tablas fuente de Historial (100) y Unidades (101): se recertifican como en la 186.
SELECT public.history_change_rebuild();
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
