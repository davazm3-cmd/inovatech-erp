-- 068 · Avisos por permiso que dejan fuera a dos personas (decisiones de David del 2026-10-07, AUD-48 y AUD-51, sobre el aviso
-- que deja fuera a una persona de la 066, AUD-31):
--  · AUD-51: con «aprobador distinto», el aviso «Solicitud … por aprobar» deja fuera a quien pidió la solicitud y a quien eligió
--    la cotización, que no pueden aprobarla (pueden ser dos personas distintas);
--  · AUD-48: el aviso de cómo se resolvió una solicitud de cancelación de nómina va a la misma audiencia que el de la solicitud
--    (sin quien la pidió) y sin quien la resolvió, que ya lo sabe.
-- Extensión mínima de la 066: una segunda persona fuera (audience_except_user_id_2), con las mismas reglas que la primera (solo en
-- un aviso por permiso) y distinta de ella; va siempre después de la primera. La API la trata igual: esa persona no ve el aviso,
-- no lo cuenta ni lo marca (src/modulos/avisos.js), y notify() las llena en orden (src/comun.js).
-- Privilegios del runtime: ninguno nuevo; la columna queda bajo el SELECT e INSERT de tabla de la 019 sobre notifications. Los
-- avisos son inmutables (019): la columna nueva nace vacía en los existentes y nadie la cambia después.
ALTER TABLE public.notifications ADD COLUMN audience_except_user_id_2 uuid,
 ADD CONSTRAINT notifications_excepcion_2 CHECK(audience_except_user_id_2 IS NULL
  OR (audience_except_user_id IS NOT NULL AND audience_except_user_id_2<>audience_except_user_id)),
 ADD FOREIGN KEY(laboratory_id,audience_except_user_id_2) REFERENCES public.users(laboratory_id,id);
COMMENT ON COLUMN public.notifications.audience_except_user_id_2 IS
 'Segunda persona que no ve un aviso por permiso (068, AUD-48 y AUD-51): solo junto con audience_except_user_id y distinta de ella.';
