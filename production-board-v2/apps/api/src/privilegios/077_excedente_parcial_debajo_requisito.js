// Contrato de privilegios del runtime para 077_excedente_parcial_debajo_requisito.sql (transcripción explícita de su GRANT):
//  · AUD-119: la marca «debajo del requisito técnico» (su motivo) se escribe en su columna al confirmar la revisión técnica,
//    limitada por inventory_guard_difference (045: solo cambia una diferencia en revisión técnica).
// AUD-118 solo cambia una restricción: no concede ni retira privilegios.
export const MIGRACION = '077_excedente_parcial_debajo_requisito.sql';
export const PRIVILEGIOS = {
  columns: {inventory_demand_differences: {UPDATE: ['below_requirement_reason']}},
  guardedBy: {inventory_demand_differences: [['inventory_guard_difference', 'inventory_guard_difference']]},
};
