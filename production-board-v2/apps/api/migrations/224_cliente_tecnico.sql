-- Cliente técnico (David, 2026-11-10: «El cliente técnico, es un tecnico por cuenta propia que tienen su propio laboratorio pero
-- que busca a Inovvatech para determinados trabajos que él no hace. Se debe crear este perfil de cliente y que también sea sujeto
-- al 10% de descuento en pago por anticipado»). Es una cuenta propia como la del doctor independiente (kind
-- 'independent_dentist', su ficha de doctor lleva el mismo nombre): portal, accesos y captura no cambian. Esta marca solo dice
-- que el titular es técnico y no dentista. No es el técnico interno del laboratorio (order_contexts.kind 'technician').
ALTER TABLE public.customer_profiles ADD COLUMN is_technician boolean NOT NULL DEFAULT false;
