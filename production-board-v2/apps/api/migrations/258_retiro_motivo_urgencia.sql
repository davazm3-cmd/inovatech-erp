-- 258 · Se retira el motivo «Urgencia» de la lista de motivos de la fecha compromiso (David, 2026-12-07: «sí, quita también
-- el motivo urgencia»), después de retirar la urgencia de los trabajos (257). La lista es del sistema e inmutable (118); se
-- apaga su guarda solo para borrar esa fila. Ninguna FK apunta a la tabla: los cambios de compromiso ya guardados conservan
-- su código y su etiqueta copiados (reason_code, reason_label), así que su historia se sigue leyendo igual.
ALTER TABLE public.capture_system_reasons DISABLE TRIGGER immutable_capture_reason;
DELETE FROM public.capture_system_reasons WHERE kind='fecha_compromiso' AND code='urgencia';
ALTER TABLE public.capture_system_reasons ENABLE TRIGGER immutable_capture_reason;
