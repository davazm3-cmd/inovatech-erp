// Contrato de privilegios del runtime para 274_captura_entrada_orden.sql: al enviar o registrar, la API graba la entrada
// propuesta (analógica o digital) en la cabecera vigente si nadie la eligió. El candado de la cabecera
// (guard_header_version_received) solo admite llenar una entrada vacía de la versión vigente.
export const MIGRACION='274_captura_entrada_orden.sql';
export const PRIVILEGIOS={columns:{order_header_versions:{UPDATE:['entry_mode']}},
 guardedBy:{order_header_versions:[['immutable_header','guard_header_version_received']]}};
