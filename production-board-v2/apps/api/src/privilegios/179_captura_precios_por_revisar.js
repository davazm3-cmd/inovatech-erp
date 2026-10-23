export const MIGRACION='179_captura_precios_por_revisar.sql';
export const PRIVILEGIOS={table:{catalog_price_reviews:['SELECT','INSERT']},
 columns:{catalog_price_reviews:{UPDATE:['resolved_at']}}};
