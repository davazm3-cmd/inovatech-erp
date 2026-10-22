// Contrato de privilegios del runtime para 196_captura_conectores_mayores.sql: el catálogo de conectores mayores se da de
// alta y solo cambia su nombre y su baja (la arcada y el alta no cambian: lo impide el disparador).
export const MIGRACION = '196_captura_conectores_mayores.sql';
export const PRIVILEGIOS = {
  table: {removable_major_connectors: ['SELECT', 'INSERT']},
  columns: {removable_major_connectors: {UPDATE: ['name', 'active', 'updated_by', 'updated_at']}},
  guardedBy: {removable_major_connectors: [['guard_removable_major_connector', 'guard_removable_major_connector']]},
};
