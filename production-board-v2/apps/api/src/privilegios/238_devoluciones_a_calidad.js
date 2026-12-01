// Contrato de privilegios del runtime para 238_devoluciones_a_calidad.sql: el pendiente de revisión se inserta al devolver
// el bulto y Calidad solo lo marca revisado; nunca se borra.
export const MIGRACION = '238_devoluciones_a_calidad.sql';
export const PRIVILEGIOS = {
  table: {logistics_return_reviews: ['SELECT', 'INSERT']},
  columns: {logistics_return_reviews: {UPDATE: ['status', 'outcome', 'resolution', 'reviewed_by', 'reviewed_at', 'release_note', 'released_by', 'released_at', 'revision']}},
};
