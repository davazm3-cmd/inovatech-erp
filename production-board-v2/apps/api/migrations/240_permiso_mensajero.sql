-- LOG-03 (David, 2026-11-30 DV-1130-06 y 2026-12-01 P-3): cada mensajero tiene cuenta propia, con un rol «Mensajero» limitado a sus
-- rutas. El permiso `logistica.mensajero` abre solo la ruta propia (la persona de `staff_members` ligada a la cuenta, `user_id`),
-- la confirmación de entrega o devolución con evidencia y el registro del efectivo que cobra. No lee ni opera Logística.
-- Aditiva: solo agrega el código al catálogo; sin datos de ejemplo ni roles (los roles de partida viven en roles-propuestos.js).
INSERT INTO public.permissions(code) VALUES ('logistica.mensajero') ON CONFLICT DO NOTHING;
