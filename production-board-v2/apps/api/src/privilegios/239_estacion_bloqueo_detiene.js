// Contrato de privilegios del runtime para 239_estacion_bloqueo_detiene.sql: la API cambia la elección de la estación (stations.block_stops).
export const MIGRACION = '239_estacion_bloqueo_detiene.sql';
export const PRIVILEGIOS = {
  columns: {
    stations: {UPDATE: ['block_stops']},
  },
};
