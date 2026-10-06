// Contrato de privilegios del runtime para 055_demanda_vigente.sql (transcripción explícita de su GRANT): la vista de la demanda
// que Inventarios aún no procesa es de solo lectura. Las funciones de la demanda vigente se ejecutan como quien las llama.
export const MIGRACION = '055_demanda_vigente.sql';
export const PRIVILEGIOS = {
  table: {inventory_pending_demand: ['SELECT']},
  columns: {},
  guardedBy: {},
};
