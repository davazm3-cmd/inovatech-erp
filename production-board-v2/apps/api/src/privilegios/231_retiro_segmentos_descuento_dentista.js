// Contrato de privilegios del runtime para 231_retiro_segmentos_descuento_dentista.sql: no concede nada; RETIRA lo que 021 y 108
// declaraban sobre objetos que esta migración borra (tablas customer_segments y customer_segment_scopes; columnas
// customer_profiles.segment_id y dentist_profiles.discount_pct). `retira` lo aplica expectedRuntimePrivileges tras las
// concesiones de las migraciones anteriores, para que 021 y 108 sigan transcribiendo lo que concedieron en su momento.
export const MIGRACION = '231_retiro_segmentos_descuento_dentista.sql';
export const PRIVILEGIOS = {
  retira: {
    table: ['customer_segments', 'customer_segment_scopes'],
    columns: {customer_profiles: ['segment_id'], dentist_profiles: ['discount_pct']},
  },
};
