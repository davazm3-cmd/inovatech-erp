-- R-220: los comandos operativos antiguos también respetan los límites de
-- Captura. Estos CHECK se añaden sin reescribir las migraciones publicadas.
-- btrim usa la misma lista de espacios extremos que String.trim() de ECMAScript.
ALTER TABLE public.order_admin ADD CONSTRAINT capture_order_cancel_reason_500 CHECK (
 cancel_reason IS NULL OR char_length(btrim(cancel_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

ALTER TABLE public.production_units ADD CONSTRAINT capture_unit_cancel_reason_500 CHECK (
 cancel_reason IS NULL OR char_length(btrim(cancel_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

ALTER TABLE public.reworks ADD CONSTRAINT capture_rework_cancel_reason_500 CHECK (
 cancel_reason IS NULL OR char_length(btrim(cancel_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

ALTER TABLE public.attachments
 ADD CONSTRAINT capture_file_name_200 CHECK (
  char_length(btrim(file_name,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 200),
 ADD CONSTRAINT capture_file_withdraw_reason_500 CHECK (
  withdraw_reason IS NULL OR char_length(btrim(withdraw_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

ALTER TABLE public.work_route_adjustments ADD CONSTRAINT capture_route_adjustment_reason_500 CHECK (
 char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
