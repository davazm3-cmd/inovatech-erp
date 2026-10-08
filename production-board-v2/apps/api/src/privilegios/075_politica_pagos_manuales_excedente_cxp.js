// Contrato de privilegios del runtime para 075_politica_pagos_manuales_excedente_cxp.sql (transcripción explícita de sus GRANT y
// de la guarda que limita esa escritura):
//  · AUD-110: el recálculo del excedente de una factura de proveedor escribe solo lo recibido que ampara y el excedente, limitado
//    por guard_supplier_invoice (factura vigente con comparación guardada; lo recibido igual a sus recepciones amparadas; el
//    excedente, el de la 074 con esos datos y nunca mayor que el que tenía).
// El permiso «Política de pagos manuales» (AUD-107) y la regla «lo autoriza otra persona» (guard_supplier_invoice_excess_authorization,
// que ya limitaba el INSERT de la 074) no cambian privilegios del runtime.
export const MIGRACION = '075_politica_pagos_manuales_excedente_cxp.sql';
export const PRIVILEGIOS = {
  columns: {supplier_invoices: {UPDATE: ['received_value', 'excess']}},
  guardedBy: {supplier_invoices: [['guard_supplier_invoice', 'guard_supplier_invoice']]},
};
