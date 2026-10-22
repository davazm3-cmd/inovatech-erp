-- 199 · Origen de la copia explícita (decisión 47 b de David, 2026-10-21; V-224, CA-163). Una orden creada con «Copiar» guarda de
-- cuál se copió; mientras siga en borrador sin publicar, cada guardado vuelve a compararla con las órdenes existentes. Los
-- borradores que no son copia no tienen origen y siguen sin contar como orden existente. Se fija al crear: la API no la actualiza.
ALTER TABLE public.orders ADD COLUMN duplicate_source_id uuid,
 ADD CONSTRAINT orders_duplicate_source_fk FOREIGN KEY(laboratory_id,duplicate_source_id) REFERENCES public.orders(laboratory_id,id);

-- Marcas de lectura: la columna nueva cambia las firmas; se vuelven a certificar como en la 186.
SELECT public.history_change_rebuild();
DO $$ DECLARE signature text; BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
