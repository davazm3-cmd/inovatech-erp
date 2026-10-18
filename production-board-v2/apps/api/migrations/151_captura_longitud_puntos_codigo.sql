-- R-220: los textos de la cabecera y del trabajo se miden como length de PostgreSQL
-- después de quitar los espacios de los extremos. La lista coincide con String.trim()
-- de ECMAScript; btrim(text) sin el segundo argumento solo quitaría U+0020.
-- Sustituye los cuatro CHECK de 104 sin modificar una migración ya publicada.
-- El límite anterior en unidades UTF-16 era más estricto, por lo que las filas
-- existentes que lo satisfacen también satisfacen estos límites.
ALTER TABLE public.order_header_versions
 DROP CONSTRAINT capture_patient_reference_length,
 ADD CONSTRAINT capture_patient_reference_length CHECK (
  char_length(btrim(patient_reference,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 300),
 DROP CONSTRAINT capture_header_instructions_length,
 ADD CONSTRAINT capture_header_instructions_length CHECK (
  char_length(btrim(instructions,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))<=10000);

ALTER TABLE public.work_versions
 DROP CONSTRAINT capture_work_instructions_length,
 ADD CONSTRAINT capture_work_instructions_length CHECK (
  char_length(btrim(instructions,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))<=10000),
 DROP CONSTRAINT capture_work_description_length,
 ADD CONSTRAINT capture_work_description_length CHECK (
  char_length(btrim(description,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))<=10000);
