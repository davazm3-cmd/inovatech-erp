// Contrato de privilegios del runtime para 225_anticipo_orden.sql: el anticipo ligado a la orden se registra y Caja lo revisa
// una sola vez; guard_order_prepayment impide borrar o cambiar algo más que esa revisión.
export const MIGRACION='225_anticipo_orden.sql';
export const PRIVILEGIOS={
 table:{order_prepayments:['SELECT','INSERT','UPDATE']},
 guardedBy:{order_prepayments:[['guard_order_prepayment','guard_order_prepayment']]},
};
