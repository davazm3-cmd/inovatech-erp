// Contrato de privilegios del runtime para 029_finanzas.sql (transcripción de sus GRANT).
export const MIGRACION = '029_finanzas.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {collection_cases: SI, collection_activities: SI},
  columns: {
    collection_cases: {UPDATE: ['priority', 'responsible_id', 'revision']},
  },
};
