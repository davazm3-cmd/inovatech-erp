-- R-220: corregirOrden comparte el motivo con el cambio administrativo de cabecera
-- y el retiro de trabajos. PostgreSQL char_length cuenta puntos de código.
-- El segundo argumento de btrim replica los espacios de String.trim() del contrato.
ALTER TABLE public.order_header_changes
 DROP CONSTRAINT order_header_changes_reason_check,
 ADD CONSTRAINT capture_header_change_reason_length CHECK (
  char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

ALTER TABLE public.works
 DROP CONSTRAINT works_retiro_motivo,
 ADD CONSTRAINT works_retiro_motivo CHECK (
  retire_reason IS NULL OR char_length(btrim(retire_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

ALTER TABLE public.order_notes
 DROP CONSTRAINT order_notes_body_check,
 ADD CONSTRAINT capture_order_note_body_length CHECK (
  char_length(btrim(body,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 4000);
