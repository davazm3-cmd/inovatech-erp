// Contrato de privilegios del runtime para 031_configuracion.sql (transcripción explícita de sus GRANT).
// La migración solo reemplaza el cuerpo de require_command_authority (corrección de un defecto de 020) y no concede ni
// retira privilegios de tablas o columnas al runtime: el contrato queda vacío a propósito.
export const MIGRACION = '031_configuracion.sql';
export const PRIVILEGIOS = {table: {}, columns: {}};
