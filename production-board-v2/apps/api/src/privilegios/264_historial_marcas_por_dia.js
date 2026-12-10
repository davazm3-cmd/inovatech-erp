// Contrato de privilegios del runtime para 264_historial_marcas_por_dia.sql: el detalle por día de las marcas de Historial
// solo se lee; lo escribe history_record_change (SECURITY DEFINER) y solo admite altas.
export const MIGRACION='264_historial_marcas_por_dia.sql';
export const PRIVILEGIOS={
  table:{history_change_days:['SELECT']},
  guardedBy:{history_change_days:[['history_change_days_immutable','history_changes_immutable']]},
};
