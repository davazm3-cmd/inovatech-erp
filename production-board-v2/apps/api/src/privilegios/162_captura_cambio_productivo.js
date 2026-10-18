export const MIGRACION='162_captura_cambio_productivo.sql';
export const PRIVILEGIOS={
  table:{
    production_work_changes:['SELECT','INSERT'],
    production_header_changes:['SELECT','INSERT'],
    production_header_change_units:['SELECT','INSERT'],
  },
  guardedBy:{
    production_work_changes:[['capture_guard_production_work_change','capture_guard_production_work_change']],
    production_header_changes:[['capture_guard_production_header_change','capture_guard_production_header_change']],
    production_header_change_units:[['capture_guard_production_header_change_unit','capture_guard_production_header_change_unit']],
  },
};
