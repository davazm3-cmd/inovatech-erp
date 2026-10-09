// Contrato de privilegios del runtime para 081_demanda_vigente_por_trabajo.sql (transcripción explícita de su GRANT):
//  · la demanda vigente guardada por trabajo (volumen en CI, §13.17) es de solo lectura para el runtime: la escriben, como dueño,
//    los disparadores de la demanda (inventory_work_demand_sync, SECURITY DEFINER) en la transacción que la cambia;
//  · la guarda guard_inventory_work_demand_current rechaza toda escritura que no venga de inventory_work_demand_refresh, también
//    la del dueño. Se declara aquí para que el verificador compruebe que existe y está habilitada.
export const MIGRACION = '081_demanda_vigente_por_trabajo.sql';
export const PRIVILEGIOS = {
  table: {inventory_work_demand_current: ['SELECT'], inventory_work_demand_current_lines: ['SELECT']},
  guardedBy: {
    inventory_work_demand_current: [['guard_inventory_work_demand_current', 'guard_inventory_work_demand_current']],
    inventory_work_demand_current_lines: [['guard_inventory_work_demand_current_lines', 'guard_inventory_work_demand_current']],
  },
};
