-- 077 · Diferencias por excedente sin consumo: devolución parcial y confirmación debajo del requisito técnico (decisiones de
-- David del 2026-10-08, AUD-118 y AUD-119, sobre AUD-109 y la 074).
--  · AUD-118: la devolución por excedente sin consumo registrado de un material con requisito técnico o no medible que devuelve
--    menos de lo pendiente registra la diferencia «no fue necesario» por lo devuelto, ligada a la devolución, y va a revisión
--    técnica (D20). Hasta hoy la 074 solo ligaba a una devolución una diferencia aceptada sin revisión, así que no se registraba
--    nada. La restricción inventory_demand_differences_excedente admite ahora también la diferencia ligada en revisión técnica
--    (y su resultado: confirmada o no confirmada), siempre sin consumo, con «consumo cero» y el requisito técnico o el material no
--    medible entre sus razones. La guarda de la 074 (misma devolución, mismo trabajo y artículo, nunca más de lo devuelto) y el
--    índice único por devolución no cambian. Lo que sigue pendiente de la línea queda como hoy (se cierra por D20).
--  · AUD-119: Calidad confirma la diferencia aunque el consumo quede debajo de un requisito técnico «mínimo», con motivo
--    obligatorio; el motivo es la marca «debajo del requisito técnico» de la diferencia (below_requirement_reason, nulo sin la
--    marca). Solo la lleva una diferencia confirmada por la revisión: la escribe revisarDiferencia, y la guarda de la 045
--    (inventory_guard_difference) solo deja cambiar una diferencia en su revisión técnica.
-- Privilegios del runtime (src/privilegios/077_excedente_parcial_debajo_requisito.js): UPDATE de la columna nueva, limitado por
-- inventory_guard_difference. El INSERT de tabla de la 045 ya la cubre (y el CHECK impide darla al registrar).
ALTER TABLE public.inventory_demand_differences
 DROP CONSTRAINT inventory_demand_differences_excedente,
 ADD CONSTRAINT inventory_demand_differences_excedente CHECK(return_entry_id IS NULL OR (cause='no_necesario' AND previous_difference_id IS NULL AND (
   (status='aceptada' AND cardinality(review_reasons)=0)
   OR (consumed=0 AND 'consumo_cero'=ANY(review_reasons) AND ('requisito_tecnico'=ANY(review_reasons) OR 'no_medible'=ANY(review_reasons)))))),
 ADD COLUMN below_requirement_reason text,
 ADD CONSTRAINT inventory_demand_differences_debajo_requisito CHECK(below_requirement_reason IS NULL
   OR (length(btrim(below_requirement_reason)) BETWEEN 1 AND 1000 AND review_result='confirmada' AND cause<>'sustitucion'
     AND jsonb_array_length(requirements)>0));
COMMENT ON COLUMN public.inventory_demand_differences.below_requirement_reason IS
 'Marca «debajo del requisito técnico» (077, AUD-119): motivo con que Calidad confirmó la diferencia aunque el consumo quedó debajo de un requisito técnico mínimo. Nulo: sin la marca.';

GRANT UPDATE(below_requirement_reason) ON public.inventory_demand_differences TO innovatech_api;
