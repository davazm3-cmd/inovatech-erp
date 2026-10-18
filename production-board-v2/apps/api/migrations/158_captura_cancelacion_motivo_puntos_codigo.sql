-- R-220: el motivo de la cancelación nativa y de sus cambios de estado admite
-- 1 a 500 puntos de código Unicode después de String.trim() (ECMAScript).
-- PostgreSQL char_length mide caracteres Unicode; btrim con esta lista reproduce
-- los espacios que quita String.trim() en el borde. Sustituye restricciones
-- publicadas sin modificar las migraciones anteriores.
ALTER TABLE public.order_state_changes
 DROP CONSTRAINT order_state_changes_reason_text_check,
 ADD CONSTRAINT order_state_changes_reason_text_check CHECK (
  reason_text IS NULL OR char_length(btrim(reason_text,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))<=500);

ALTER TABLE public.order_reviews
 DROP CONSTRAINT order_review_compensation_shape,
 ADD CONSTRAINT order_review_compensation_shape CHECK (
  outcome NOT IN ('aceptacion_anulada','devolucion_anulada') OR
  (compensates_review_id IS NOT NULL AND reason_catalog='motivos_correccion_estado'
   AND reason_code IS NOT NULL AND reason_label IS NOT NULL AND reason_text IS NOT NULL
   AND char_length(btrim(reason_text,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500
   AND admin_revision IS NOT NULL));
