-- R-220: las declaraciones exocad y el motivo de configuración cuentan puntos de código
-- tras quitar los espacios de los extremos, igual que el contrato de captura.
ALTER TABLE public.catalog_exocad_versions
  DROP CONSTRAINT catalog_exocad_versions_reason_check,
  ADD CONSTRAINT catalog_exocad_versions_reason_check CHECK (
    char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);

ALTER TABLE public.settings_versions
  DROP CONSTRAINT settings_versions_reason_check,
  ADD CONSTRAINT settings_versions_reason_check CHECK (
    reason IS NULL OR char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
