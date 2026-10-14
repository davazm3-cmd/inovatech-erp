export const MIGRACION='105_captura_cotizaciones.sql';
export const PRIVILEGIOS={table:{order_quotes:['SELECT','INSERT'],order_quote_works:['SELECT','INSERT']},
 columns:{order_admin:{UPDATE:['current_quote_revision','frozen_quote_revision','frozen_at','frozen_by']}}};
