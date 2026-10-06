// Contrato de privilegios del runtime para 032_rutas.sql (transcripción de sus GRANT).
export const MIGRACION = '032_rutas.sql';
export const PRIVILEGIOS = {
  columns: {
    stations: {UPDATE: ['description']},
  },
};
