-- 038: Aviso de saldo vencido evaluado bajo demanda (IMP-06; regla «Saldo vencido», tipo finanzas.vencido). Solo registra el
-- comando: los avisos usan la tabla y los privilegios de 019, y el vencimiento ya está fijado en cada cargo (024). La
-- evaluación automática depende de un planificador que sigue pendiente de decisión (TRV-03).
INSERT INTO public.commands(name) VALUES ('evaluarSaldosVencidos');
