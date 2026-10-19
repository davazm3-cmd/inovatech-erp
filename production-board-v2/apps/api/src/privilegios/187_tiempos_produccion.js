// Contrato de privilegios del runtime para 187_tiempos_produccion.sql: el juego de tiempos solo cambia su revisión y
// quién lo guardó; los tiempos de paso se reemplazan completos (borrar e insertar), como los nodos de un borrador.
export const MIGRACION = '187_tiempos_produccion.sql';
export const PRIVILEGIOS = {
  table: {
    production_time_sets: ['SELECT', 'INSERT'], production_step_times: ['SELECT', 'INSERT', 'DELETE'],
  },
  columns: {
    production_time_sets: {UPDATE: ['revision', 'updated_by', 'operation_id', 'updated_at']},
  },
};
