export const MIGRACION='100_historial_marcas_fuente.sql';
export const PRIVILEGIOS={
  table:{history_changes:['SELECT'],history_change_state:['SELECT']},
  guardedBy:{history_changes:[['history_changes_immutable','history_changes_immutable']]},
};
