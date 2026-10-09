// Contrato de privilegios del runtime para 079_factura_pagada_sobre_autorizado.sql (transcripción explícita de sus GRANT y de las
// guardas que limitan esa escritura):
//  · AUD-127: la marca «pagada por encima de lo autorizado» de una factura de proveedor se registra (sin UPDATE ni DELETE;
//    immutable_record lo repite), limitada por su guarda (factura vigente cuyo aplicado pasa de lo que se paga sin autorización;
//    el excedente, lo cubierto, lo aplicado y la regla los fija la base).
export const MIGRACION = '079_factura_pagada_sobre_autorizado.sql';
export const PRIVILEGIOS = {
  table: {supplier_invoice_overpayment_marks: ['SELECT', 'INSERT']},
  guardedBy: {
    supplier_invoice_overpayment_marks: [['guard_supplier_invoice_overpayment_mark', 'guard_supplier_invoice_overpayment_mark'],
      ['immutable_supplier_invoice_overpayment_mark', 'immutable_record']],
  },
};
