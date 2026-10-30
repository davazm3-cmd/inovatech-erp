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
GRANT SELECT,INSERT ON public.order_sent_item_works,public.order_attachment_works TO innovatech_api;
