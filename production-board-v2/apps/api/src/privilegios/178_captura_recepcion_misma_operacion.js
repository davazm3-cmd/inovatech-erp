export const MIGRACION='178_captura_recepcion_misma_operacion.sql';
export const PRIVILEGIOS={columns:{order_header_versions:{UPDATE:['received_at']}},
 guardedBy:{order_header_versions:[['immutable_header','guard_header_version_received']]}};
