-- Captura F1 R-34/R-36/R-220: textos sin truncamiento y llave de comparación servidor.
-- UTF8 exigido por normalize; no extensión, padrón de pacientes ni precios/políticas.
-- Zod instalado 4.4.3 usa unidades UTF16: char_length cuenta puntos de código y
-- la expresión suma los astrales para no aceptar en BD lo que rechaza ese contrato.
-- Los CHECK se validan también sobre historia: no se recortan ni reescriben textos.
-- Una historia incompatible detiene la migración para corregirla por su proceso autorizado.
ALTER TABLE public.order_header_versions
 ADD COLUMN patient_comparison_key text GENERATED ALWAYS AS (lower(trim(regexp_replace(regexp_replace(normalize(patient_reference,NFD),U&'[\0300-\036F\1AB0-\1AFF\1DC0-\1DFF\20D0-\20FF\FE20-\FE2F]','','g'),U&'[\0009-\000D\0020\0085\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+',' ','g')))) STORED,
 ADD CONSTRAINT capture_patient_reference_length CHECK (char_length(patient_reference)+char_length(regexp_replace(patient_reference,U&'[^\+010000-\+10FFFF]','','g'))<=300),
 ADD CONSTRAINT capture_header_instructions_length CHECK (char_length(instructions)+char_length(regexp_replace(instructions,U&'[^\+010000-\+10FFFF]','','g'))<=10000);
ALTER TABLE public.work_versions
 ADD CONSTRAINT capture_work_instructions_length CHECK (char_length(instructions)+char_length(regexp_replace(instructions,U&'[^\+010000-\+10FFFF]','','g'))<=10000),
 ADD CONSTRAINT capture_work_description_length CHECK (char_length(description)+char_length(regexp_replace(description,U&'[^\+010000-\+10FFFF]','','g'))<=10000);
-- No GRANT nuevo: tablas existentes, columnas cubiertas por privilegios vigentes.
