-- 214 · Archivos de hasta 70 MiB fuera de la base (decisión de David, 2026-10-22). El tope técnico de un archivo sube de
-- 60 MiB (049) a 70 MiB (73400320 bytes) en las cuatro restricciones que lo fijaban: adjuntos (049), localizadores de
-- contenido externo (098) y archivos preparados de la alta directa de Captura, metadatos y contenido (174). Igual que el
-- máximo del esquema de `archivos.politica` y el límite del cuerpo de la subida. No altera datos; sin privilegios nuevos.
ALTER TABLE public.attachments DROP CONSTRAINT attachments_byte_size_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_byte_size_check CHECK (byte_size BETWEEN 1 AND 73400320);
ALTER TABLE public.attachment_objects DROP CONSTRAINT attachment_objects_byte_size_check;
ALTER TABLE public.attachment_objects ADD CONSTRAINT attachment_objects_byte_size_check CHECK (byte_size BETWEEN 1 AND 73400320);
ALTER TABLE public.capture_prepared_files DROP CONSTRAINT capture_prepared_files_byte_size_check;
ALTER TABLE public.capture_prepared_files ADD CONSTRAINT capture_prepared_files_byte_size_check CHECK (byte_size BETWEEN 1 AND 73400320);
ALTER TABLE public.capture_prepared_file_contents DROP CONSTRAINT capture_prepared_file_contents_content_check;
ALTER TABLE public.capture_prepared_file_contents ADD CONSTRAINT capture_prepared_file_contents_content_check CHECK (octet_length(content) BETWEEN 1 AND 73400320);
