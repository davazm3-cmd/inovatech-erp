// Contrato de privilegios del runtime para 266_inventario_pieza_entera.sql: la API cambia la marca «pieza entera» del perfil (D5).
export const MIGRACION = '266_inventario_pieza_entera.sql';
export const PRIVILEGIOS = {
  columns: {
    inventory_sku_profiles: {UPDATE: ['whole_units']},
  },
};
