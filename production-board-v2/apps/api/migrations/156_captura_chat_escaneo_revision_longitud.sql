-- R-220: igualar los limites de Captura a puntos de codigo tras String.trim().
-- Los CHECK previos contaban los caracteres astrales dos veces; estos limites
-- son mas amplios, asi que las filas existentes siguen siendo validas.
DO $$
DECLARE target record; old_name text; found_count integer;
BEGIN
 FOR target IN SELECT * FROM (VALUES
  ('public.order_messages'::regclass,'char_length(body)'),
  ('public.order_scan_links'::regclass,'char_length(url)'),
  ('public.order_reviews'::regclass,'length(btrim(observations')) AS t(table_name,fragment)
 LOOP
  SELECT count(*),min(c.conname) INTO found_count,old_name FROM pg_catalog.pg_constraint c
   WHERE c.conrelid=target.table_name AND c.contype='c'
    AND position(target.fragment IN pg_catalog.pg_get_constraintdef(c.oid))>0;
  IF found_count<>1 THEN RAISE EXCEPTION 'R220: se esperaba un CHECK previo en %, encontrados %',target.table_name,found_count;END IF;
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',target.table_name,old_name);
  old_name:=NULL;
 END LOOP;
END $$;

ALTER TABLE public.order_messages ADD CONSTRAINT capture_message_body_length CHECK (
 char_length(btrim(body,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 2000);
ALTER TABLE public.order_scan_links ADD CONSTRAINT capture_scan_url_length CHECK (char_length(url) BETWEEN 1 AND 2048);
ALTER TABLE public.order_reviews ADD CONSTRAINT capture_review_observations_length CHECK (
 observations IS NULL OR char_length(btrim(observations,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 4000);
