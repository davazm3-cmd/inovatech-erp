// Contrato de privilegios del runtime para 213_clientes_importacion.sql: registra el comando importarClientes y redefine
// crm_upsert_customer (CREATE OR REPLACE conserva sus permisos); no concede nada nuevo.
export const MIGRACION='213_clientes_importacion.sql';
export const PRIVILEGIOS={};
