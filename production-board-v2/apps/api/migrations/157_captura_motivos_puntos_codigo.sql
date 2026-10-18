-- R-220: motivos no comerciales de 500 caracteres, en puntos de codigo.
-- Los CHECK anteriores contaban cada astral dos veces. Los valores existentes
-- ya satisfacen estas restricciones mas amplias.
DO $$
DECLARE target record; old_name text; found_count integer;
BEGIN
 FOR target IN SELECT * FROM (VALUES
  ('public.order_proof_events'::regclass,'regexp_replace(btrim(note'),
  ('public.order_sent_item_corrections'::regclass,'regexp_replace(btrim(note'),
  ('public.order_group_members'::regclass,'regexp_replace(removed_reason'),
  ('public.order_change_requests'::regclass,'regexp_replace(btrim(reason'),
  ('public.order_change_requests'::regclass,'regexp_replace(btrim(decision_reason'),
  ('public.order_clinic_approvals'::regclass,'regexp_replace(btrim(reason'),
  ('public.capture_clinical_reasons'::regclass,'regexp_replace(btrim(reason'),
  ('public.order_reviews'::regclass,'regexp_replace(btrim(update_reason')) AS t(table_name,fragment)
 LOOP
  SELECT count(*),min(c.conname) INTO found_count,old_name FROM pg_catalog.pg_constraint c
   WHERE c.conrelid=target.table_name AND c.contype='c'
    AND position(target.fragment IN pg_catalog.pg_get_constraintdef(c.oid))>0;
  IF found_count<>1 THEN RAISE EXCEPTION 'R220: se esperaba un CHECK previo en %, fragmento %, encontrados %',target.table_name,target.fragment,found_count;END IF;
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',target.table_name,old_name);
 END LOOP;
END $$;

ALTER TABLE public.order_proof_events ADD CONSTRAINT capture_proof_note_length CHECK (
 note IS NULL OR char_length(btrim(note,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
ALTER TABLE public.order_sent_item_corrections ADD CONSTRAINT capture_sent_item_correction_note_length CHECK (
 char_length(btrim(note,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
ALTER TABLE public.order_group_members ADD CONSTRAINT capture_group_removed_reason_length CHECK (
 removed_reason IS NULL OR char_length(btrim(removed_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
ALTER TABLE public.order_change_requests
 ADD CONSTRAINT capture_change_request_reason_length CHECK (
  char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500),
 ADD CONSTRAINT capture_change_decision_reason_length CHECK (
  decision_reason IS NULL OR char_length(btrim(decision_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
ALTER TABLE public.order_reviews ADD CONSTRAINT capture_update_reason_length CHECK (
 updates_review_id IS NULL OR outcome='conforme' AND updates_review_id<>id AND
 char_length(btrim(update_reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
ALTER TABLE public.order_clinic_approvals ADD CONSTRAINT capture_clinic_approval_reason_length CHECK (
 (result='rechazada' AND reason IS NOT NULL AND char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500)
 OR (result='aprobada' AND reason IS NULL));
ALTER TABLE public.capture_clinical_reasons ADD CONSTRAINT capture_clinical_warning_reason_length CHECK (
 char_length(btrim(reason,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) BETWEEN 1 AND 500);
