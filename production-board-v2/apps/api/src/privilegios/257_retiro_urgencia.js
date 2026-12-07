// Contrato de privilegios del runtime para 257_retiro_urgencia.sql: no concede nada; RETIRA lo que 118 y 190 declaraban
// sobre las tablas que esta migración borra (capture_urgency_changes y customer_urgency_versions), como en la 231.
export const MIGRACION = '257_retiro_urgencia.sql';
export const PRIVILEGIOS = {
  retira: {table: ['capture_urgency_changes', 'customer_urgency_versions']},
};
