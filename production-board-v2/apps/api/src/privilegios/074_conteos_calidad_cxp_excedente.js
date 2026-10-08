// Contrato de privilegios del runtime para 074_conteos_calidad_cxp_excedente.sql (transcripción explícita de sus GRANT y de las
// guardas que limitan esas escrituras):
//  · AUD-10: la reapertura de una no conformidad se escribe en sus columnas, limitada por guard_nonconformity (solo de cerrada a
//    abierta, una reapertura por cambio). El cierre por cancelación usa el UPDATE de columnas de la 023.
//  · AUD-14 (b): la autorización del excedente de una factura de proveedor se registra (sin UPDATE ni DELETE; immutable_record lo
//    repite), limitada por su guarda (factura vigente que excede, autorizada por otra persona).
// El contador de folios de Calidad (AUD-15) lo escriben disparadores SECURITY DEFINER: el runtime no recibe privilegios sobre él.
export const MIGRACION = '074_conteos_calidad_cxp_excedente.sql';
export const PRIVILEGIOS = {
  table: {supplier_invoice_excess_authorizations: ['SELECT', 'INSERT']},
  columns: {nonconformities: {UPDATE: ['reopened_at', 'reopened_by', 'reopen_reason', 'reopen_operation_id']}},
  guardedBy: {
    nonconformities: [['guard_nonconformity', 'guard_nonconformity']],
    supplier_invoice_excess_authorizations: [['guard_supplier_invoice_excess_authorization', 'guard_supplier_invoice_excess_authorization'],
      ['immutable_supplier_invoice_excess_authorization', 'immutable_record']],
  },
};
