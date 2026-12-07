-- 254 · Terminación cervical «Otra» (David, 2026-12-06): al elegir «Otra» en el paso 5 del trabajo, la captura pide
-- «Describe la terminación» (obligatorio, hasta 100 caracteres). Se guarda en la versión del trabajo y excluye al código
-- del catálogo. Las órdenes anteriores quedan sin texto (NULL).
ALTER TABLE public.work_versions
 ADD COLUMN cervical_finish_other text CHECK(cervical_finish_other IS NULL OR cervical_finish_code IS NULL AND length(btrim(cervical_finish_other)) BETWEEN 1 AND 100);

-- Esta migración altera una tabla fuente de Historial (100) y Unidades (101): se recertifican como en la 219 y la 220.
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
