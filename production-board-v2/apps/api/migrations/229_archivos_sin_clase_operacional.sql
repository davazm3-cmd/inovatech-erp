-- 229 · La clase de archivo «operacional» desaparece (David, 2026-11-19: «no le veo NINGUNA funcionalidad»).
-- Venía de 019, antes del portal del dentista. Desde 113 se comportaba igual que «interna»: la ve el laboratorio
-- (quien lee la entidad) y nunca sale al portal. Por eso se fusiona en «interna» sin cambiar quién ve qué.
--  · attachments (inmutable salvo el retiro): 'operacional' pasa a 'interna' y el CHECK admite solo
--    ('comercial','interna','compartida'). guard_attachment protege las escrituras de la API; esta normalización de un
--    valor retirado no es una edición del archivo, así que se apaga solo durante el UPDATE.
--  · attachment_visibility_changes (solo agregar, immutable_record) conserva 'operacional' en previous_visibility de su
--    histórico y su CHECK no se toca, como en 227: la historia registrada no se reescribe.
-- Sin datos de ejemplo: el UPDATE solo normaliza lo que ya exista.
ALTER TABLE public.attachments DISABLE TRIGGER guard_attachment;
UPDATE public.attachments SET visibility='interna' WHERE visibility='operacional';
ALTER TABLE public.attachments ENABLE TRIGGER guard_attachment;
ALTER TABLE public.attachments DROP CONSTRAINT attachments_visibility_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_visibility_check CHECK(visibility IN('comercial','interna','compartida'));
