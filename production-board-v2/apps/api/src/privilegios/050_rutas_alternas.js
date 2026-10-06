// Contrato de privilegios del runtime para 050_rutas_alternas.sql (transcripción explícita de sus GRANT y de las guardas que
// limitan esas escrituras): las alternas solo se retiran y los ajustes de ruta son inmutables.
export const MIGRACION = '050_rutas_alternas.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    catalog_item_route_alternates: SI, work_route_adjustments: SI,
  },
  columns: {
    catalog_item_route_alternates: {UPDATE: ['retired_at', 'retired_by', 'retire_reason', 'retire_operation_id']},
  },
  guardedBy: {
    catalog_item_route_alternates: [['guard_route_alternate', 'guard_route_alternate']],
    work_route_adjustments: [['guard_work_route_adjustment', 'guard_work_route_adjustment']],
  },
};
