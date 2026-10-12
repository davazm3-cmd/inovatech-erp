-- Localizadores de contenido privado externo; no altera ni borra los bytea históricos.
CREATE TABLE public.attachment_objects (
 laboratory_id uuid NOT NULL,attachment_id uuid NOT NULL,
 storage_target text NOT NULL CHECK(storage_target ~ '^[a-z][a-z0-9_-]{0,59}$'),
 object_key text NOT NULL CHECK(length(object_key) BETWEEN 1 AND 1024),
 version_id text NOT NULL CHECK(length(version_id) BETWEEN 1 AND 1024 AND version_id<>'null'),
 byte_size bigint NOT NULL CHECK(byte_size BETWEEN 1 AND 62914560),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(left(object_key,37)=laboratory_id::text||'/'),
 PRIMARY KEY(laboratory_id,attachment_id),
 UNIQUE(storage_target,object_key,version_id),
 FOREIGN KEY(laboratory_id,attachment_id) REFERENCES public.attachments(laboratory_id,id)
);
CREATE TRIGGER immutable_attachment_object BEFORE UPDATE OR DELETE ON public.attachment_objects
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
GRANT SELECT,INSERT ON public.attachment_objects TO innovatech_api;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.attachment_objects
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.attachment_objects
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.attachment_objects ENABLE ALWAYS TRIGGER health_record_change;
ALTER TABLE public.attachment_objects ENABLE ALWAYS TRIGGER health_record_truncate;
