-- 230 · A1 (auditoría a6d120d): una sola retención manual activa por lote, tipo y almacén.
-- retenerLote ya lo comprueba (RETENCION_EXISTENTE) con la misma llave: lote, tipo y almacén, donde «todos los almacenes»
-- (warehouse_id NULL) cuenta como un valor más (IS NOT DISTINCT FROM). Desde la 230 el comando bloquea el lote antes de
-- comprobarlo y la base lo repite con este índice.
--  · Solo las retenciones manuales (recall_id NULL). La de un recall la crea iniciarRecall sin esa comprobación y hoy puede
--    convivir con una manual del mismo tipo; incluirla cambiaría qué se permite, así que queda fuera del índice.
--  · Si ya hubiera duplicados activos, la migración se detiene con un error claro y no corrige ni borra nada: alguien del
--    laboratorio libera las sobrantes (con su motivo) y se vuelve a correr.
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM (
    SELECT 1 FROM public.inventory_lot_holds WHERE released_at IS NULL AND recall_id IS NULL
    GROUP BY laboratory_id, lot_id, kind, warehouse_id HAVING count(*) > 1) d;
  IF n > 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001',
      MESSAGE = format('230: hay %s combinación(es) de lote, tipo y almacén con más de una retención manual activa', n),
      HINT = 'Libera las retenciones sobrantes desde Inventarios (con su motivo) y vuelve a correr las migraciones; esta migración no corrige datos.';
  END IF;
END $$;
CREATE UNIQUE INDEX inventory_lot_holds_activa_unica ON public.inventory_lot_holds(laboratory_id, lot_id, kind, warehouse_id) NULLS NOT DISTINCT
  WHERE released_at IS NULL AND recall_id IS NULL;
