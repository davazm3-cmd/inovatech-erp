// Contrato de privilegios del runtime para 270_cuarentena_por_lote.sql: la API crea el lote «en revisión» de un lote original
// (stock_lots.review_of_lot_id). La retención y el registro en evaluación los abren disparadores de stock_movements; la evaluación
// apta guarda sus dos movimientos con el INSERT de tabla que ya tiene (041).
export const MIGRACION = '270_cuarentena_por_lote.sql';
export const PRIVILEGIOS = {
  columns: {
    stock_lots: {INSERT: ['review_of_lot_id']},
  },
};
