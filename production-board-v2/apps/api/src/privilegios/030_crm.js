// Contrato de privilegios del runtime para 030_crm.sql. La migración no concede privilegios nuevos: el módulo Dentistas
// usa los de 002 (lectura y bloqueo de customers/dentists/customer_dentists), 019, 021 (perfiles, contactos, portal,
// notas CRM y EXECUTE de las funciones crm_*), 022 y 024 (lectura).
export const MIGRACION = '030_crm.sql';
export const PRIVILEGIOS = {table: {}, columns: {}};
