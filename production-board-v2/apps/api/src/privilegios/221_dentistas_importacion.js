// Contrato de privilegios del runtime para 221_dentistas_importacion.sql: registra el comando importarDentistas y redefine
// crm_upsert_customer, crm_upsert_dentist y crm_set_dentist_link (CREATE OR REPLACE conserva sus permisos); no concede nada nuevo.
export const MIGRACION='221_dentistas_importacion.sql';
export const PRIVILEGIOS={};
