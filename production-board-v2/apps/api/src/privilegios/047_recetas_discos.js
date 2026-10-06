// Contrato de privilegios del runtime para 047_recetas_discos.sql. Las recetas se publican con publish_recipe_version
// (SECURITY DEFINER, EXECUTE concedido aparte): el runtime no recibe INSERT ni UPDATE nuevos sobre las tablas de recetas.
export const MIGRACION = '047_recetas_discos.sql';
export const PRIVILEGIOS = {
  table: {},
  columns: {
    inventory_open_units: {UPDATE: ['reusable_pieces', 'reusable_basis', 'reusable_note', 'reusable_by', 'reusable_at', 'reusable_operation_id']},
  },
  guardedBy: {
    inventory_open_units: [['inventory_guard_open_unit', 'inventory_guard_open_unit']],
  },
};
