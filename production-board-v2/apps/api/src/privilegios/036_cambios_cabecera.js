// Contrato de privilegios del runtime para 036_cambios_cabecera.sql (transcripción de sus GRANT).
export const MIGRACION = '036_cambios_cabecera.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {order_header_changes: SI, order_header_change_works: SI},
};
