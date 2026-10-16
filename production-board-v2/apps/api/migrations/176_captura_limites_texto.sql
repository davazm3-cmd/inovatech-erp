-- S38-T4 · R-220 (CA-220): el motivo de order_reviews (reason_text) solo tenía límite dentro de la forma de compensación;
-- una inserción directa de otro resultado (p. ej. devolución) aceptaba más de 500 puntos de código. Se añade el CHECK general.
-- NOT VALID: no revisa ni modifica filas existentes (la instalación real nace vacía; las de ejemplo se siembran después).
ALTER TABLE public.order_reviews ADD CONSTRAINT capture_review_reason_text_length CHECK (
 reason_text IS NULL OR char_length(btrim(reason_text,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) <= 500) NOT VALID;
