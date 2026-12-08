-- 259 · Material que falta detiene el trabajo, no la orden (David, 2026-12-07: «Quítalo, el sistema internamente debe validar que
-- exista el material y aun si no hay deja guardar la orden pero la detiene en producción por falta de material»; se liberan
-- solos al llegar el material).
-- Las unidades de producción se retienen y se liberan con la cuenta «Sistema (planificador)»: la espera (194) exige una operación
-- de quien la pone, así que el sistema registra dos comandos propios. La reserva «faltante» vuelve sola a «reservada» con la
-- acción «protegida» que ya existe (026/048): no hace falta otro estado.
INSERT INTO public.commands(name) VALUES ('retenerPorMaterial'),('liberarPorMaterial') ON CONFLICT DO NOTHING;
