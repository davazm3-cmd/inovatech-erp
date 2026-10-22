-- 199 · Origen de la copia explícita (decisión 47 b de David, 2026-10-21; V-224, CA-163). Una orden creada con «Copiar» guarda de
-- cuál se copió; mientras siga en borrador sin publicar, cada guardado vuelve a compararla con las órdenes existentes. Los
-- borradores que no son copia no tienen origen y siguen sin contar como orden existente. Se fija al crear: la API no la actualiza.
ALTER TABLE public.orders ADD COLUMN duplicate_source_id uuid,
 ADD CONSTRAINT orders_duplicate_source_fk FOREIGN KEY(laboratory_id,duplicate_source_id) REFERENCES public.orders(laboratory_id,id);
