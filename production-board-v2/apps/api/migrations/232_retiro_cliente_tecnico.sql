-- Retiro del cliente técnico (David, 2026-11-27): el técnico por cuenta propia se da de alta como un dentista más; ya no se
-- distingue. Se borra la marca de 224. No toca al personal técnico del laboratorio (order_contexts.kind 'technician').
ALTER TABLE public.customer_profiles DROP COLUMN is_technician;
