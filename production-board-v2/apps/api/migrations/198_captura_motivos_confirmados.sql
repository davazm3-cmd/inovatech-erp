-- 198 · Contenido inicial de las listas de motivos (decisión 48 de David, 2026-10-21; R-127, R-236, CA-236). Son listas del
-- sistema, iguales para todo laboratorio y cerradas en la base: la 118 solo traía «Otro» y «Urgencia» (DEC-CAP-84).
-- Descuento por línea: «Cortesía», «Cliente frecuente» y «Otro». Fecha compromiso: «Urgencia», «Petición de la clínica»,
-- «Llegó el trabajo físico» (DEC-CAP-78), «Falta de material», «Cambio en el trabajo» y «Otro». La tabla no se edita (118).
INSERT INTO public.capture_system_reasons(kind,code,label)VALUES
 ('descuento','cortesia','Cortesía'),
 ('descuento','cliente_frecuente','Cliente frecuente'),
 ('fecha_compromiso','peticion_clinica','Petición de la clínica'),
 ('fecha_compromiso','trabajo_fisico','Llegó el trabajo físico'),
 ('fecha_compromiso','falta_material','Falta de material'),
 ('fecha_compromiso','cambio_trabajo','Cambio en el trabajo');
