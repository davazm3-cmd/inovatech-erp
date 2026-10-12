export const MIGRACION='099_demanda_original_diferencias.sql';
export const PRIVILEGIOS={
  table:{inventory_demand_original_headers:['SELECT'],inventory_demand_original_pairs:['SELECT'],inventory_demand_original_state:['SELECT']},
  guardedBy:{
    inventory_demand_original_headers:[['inventory_demand_original_guard','inventory_demand_original_guard']],
    inventory_demand_original_pairs:[['inventory_demand_original_guard','inventory_demand_original_guard']],
    inventory_demand_original_state:[['inventory_demand_original_guard','inventory_demand_original_guard']],
  },
};
