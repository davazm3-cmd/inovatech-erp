export const MIGRACION='101_captura_precios.sql';
export const PRIVILEGIOS={
 table:{customer_segment_scopes:['SELECT','INSERT','DELETE']},
 columns:{price_list_items:{UPDATE:['zero_declared','zero_reason']},
  customer_segments:{UPDATE:['rounding_step']},dentist_profiles:{UPDATE:['discount_pct']}}
};
