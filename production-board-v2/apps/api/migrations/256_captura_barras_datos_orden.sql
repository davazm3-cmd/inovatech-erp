-- 256 · Datos de la orden de una barra (BAR-11, laboratorio 2026-11-27; propuesta aprobada por David el 2026-12-06).
--  · Pilar por implante: toda barra lleva pilar y de cada uno se piden altura y diámetro (mm, mayor que cero, hasta
--    2 decimales, como altura_pilar y diametro_pilar de la 209) y, «de ser posible», su código de referencia (1 a 100
--    caracteres). Son datos de la boca, como el sistema y la conexión: van en order_tooth_states y solo en un implante.
--  · Dudas del dentista: texto libre opcional por trabajo (1 a 500 caracteres); no bloquea enviar ni aceptar.
-- Que sean obligatorios en Barras al enviar, registrar y aceptar lo exige la API (shared/captura-barras.mjs), no la base:
-- el borrador se guarda incompleto. Las órdenes anteriores quedan sin estos datos (NULL).
ALTER TABLE public.order_tooth_states
 ADD COLUMN abutment_height text CHECK(abutment_height ~ '^(?!0+(\.0+)?$)(0|[1-9][0-9]*)(\.[0-9]{1,2})?$'),
 ADD COLUMN abutment_diameter text CHECK(abutment_diameter ~ '^(?!0+(\.0+)?$)(0|[1-9][0-9]*)(\.[0-9]{1,2})?$'),
 ADD COLUMN abutment_reference text CHECK(char_length(btrim(abutment_reference)) BETWEEN 1 AND 100),
 ADD CONSTRAINT order_tooth_states_abutment_only_implant
  CHECK(state='implante' OR (abutment_height IS NULL AND abutment_diameter IS NULL AND abutment_reference IS NULL));

ALTER TABLE public.work_versions
 ADD COLUMN dentist_questions text CHECK(char_length(btrim(dentist_questions)) BETWEEN 1 AND 500);
