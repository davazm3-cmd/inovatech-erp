// Contrato de privilegios del runtime para 078_usuario_sistema_tareas_excedente_cxp.sql (transcripción explícita de sus GRANT y
// de la guarda que limita esa escritura):
//  · AUD-117: el recálculo del excedente de una factura de proveedor escribe además lo facturado antes de ella (facturas vigentes
//    de su OC registradas antes), limitado por guard_supplier_invoice, que ya limitaba lo recibido y el excedente (075).
// La cuenta del sistema (AUD-121: users.system_kind y sus guardas) y los interruptores de las tareas (AUD-122) quedan bajo las
// concesiones de tabla que ya tenía el runtime (001 y 076): no cambian sus privilegios.
export const MIGRACION = '078_usuario_sistema_tareas_excedente_cxp.sql';
export const PRIVILEGIOS = {
  columns: {supplier_invoices: {UPDATE: ['invoiced_before']}},
  guardedBy: {supplier_invoices: [['guard_supplier_invoice', 'guard_supplier_invoice']]},
};
