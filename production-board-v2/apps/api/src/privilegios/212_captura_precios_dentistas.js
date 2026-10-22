// Contrato de privilegios del runtime para 212_captura_precios_dentistas.sql: la historia de la casilla «Mis dentistas ven los
// precios» (respuesta 27c) se lee con SELECT y solo se escribe por capture_set_dentists_see_prices (SECURITY DEFINER).
export const MIGRACION='212_captura_precios_dentistas.sql';
export const PRIVILEGIOS={
 table:{customer_price_visibility_versions:['SELECT']},
 guardedBy:{customer_price_visibility_versions:[['immutable_customer_price_visibility','immutable_record']]},
};
