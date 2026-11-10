// Contrato de privilegios del runtime para 217_captura_enviados_por_trabajo.sql: en qué trabajos se marcó cada objeto enviado
// y para qué trabajo se subió cada archivo de la orden.
export const MIGRACION='217_captura_enviados_por_trabajo.sql';
export const PRIVILEGIOS={table:{order_sent_item_works:['SELECT','INSERT'],order_attachment_works:['SELECT','INSERT']},guardedBy:{order_sent_item_works:[['immutable_sent_item_work','immutable_record']],order_attachment_works:[['immutable_attachment_work','immutable_record']]}};
