-- 049 · Escaneos de hasta 60 MB (decisión de David del 2026-10-05). El tope técnico del contenido de un archivo adjunto sube
-- de 30 MiB (019) a 60 MiB (62914560 bytes), igual que el máximo del esquema de `archivos.politica` (src/ajustes/base.js) y
-- el límite del cuerpo de la subida (src/modulos/archivos.js). El límite de cada tipo lo sigue fijando el laboratorio en
-- Configuración. Cómo se mide y a qué archivos aplica sigue en DEC-CAP-61 (SPEC de captura). Sin privilegios del runtime.
ALTER TABLE public.attachments DROP CONSTRAINT attachments_byte_size_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_byte_size_check CHECK (byte_size BETWEEN 1 AND 62914560);
