// Contrato de privilegios del runtime para 278_merma_repartida.sql (D13): al cerrar una unidad abierta, la API registra la parte de
// su merma que le toca a cada trabajo que la usó, y la lee. Inmutable; la base exige que sea de la merma de su unidad y que la
// suma no pase de la merma.
export const MIGRACION = '278_merma_repartida.sql';
export const PRIVILEGIOS = {
  table: {inventory_loss_allocations: ['SELECT', 'INSERT']},
  guardedBy: {
    inventory_loss_allocations: [['immutable_inventory_loss_allocation', 'immutable_record'],
      ['check_inventory_loss_allocation', 'check_inventory_loss_allocation']],
  },
};
