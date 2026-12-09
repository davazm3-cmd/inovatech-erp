-- La 261 redefinió `health_record_change` (un comando más en la lista de lecturas sin marca), que entra en la huella de la proyección
-- de demanda original (`inventory_demand_original_fingerprint`), y no renovó el certificado como la 253. Con la huella vieja la
-- proyección queda inválida y Diferencias toma el camino lento (LIS-30, INFORME-RAILWAY-20261208-CONSUMO: su consulta pasó de 2,6 a
-- 4,1 s por producción). La 261 ya está en dev y no se edita.
-- Se renueva solo si lo único que falla es la huella: el certificado existe para el laboratorio y sus encabezados y punteros
-- cuadran (el resto de inventory_demand_original_valid). Así no se certifica una proyección que estuviera mal por otra causa; esa
-- se queda inválida, como antes; tampoco se renueva si la huella actual es nula (productores incompletos). Las comprobaciones son
-- copia de inventory_demand_original_valid (246) sin la huella: sirven solo para esta migración de un solo uso. Después de
-- renovar, el certificado tiene que quedar válido. Una base nueva (sin laboratorio) no hace nada. La reconstrucción bloquea en
-- modo SHARE works, business_events y la demanda vigente mientras dura (segundos con 26 000 órdenes).
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.laboratory_context l
   JOIN public.inventory_demand_original_state s ON s.laboratory_id=l.id AND s.id='original'
   WHERE s.fingerprint IS DISTINCT FROM public.inventory_demand_original_fingerprint())
  AND public.inventory_demand_original_fingerprint() IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.laboratory_context l WHERE
   NOT EXISTS(SELECT 1 FROM public.inventory_demand_original_state s WHERE s.laboratory_id=l.id AND s.id='original')
   OR EXISTS(SELECT 1 FROM public.inventory_demand_original_headers h WHERE h.laboratory_id=l.id AND NOT h.valid)
   OR EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.inventory_work_demand_current c
    ON(c.laboratory_id,c.work_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=l.id AND c.work_id IS NULL)
   OR EXISTS(SELECT 1 FROM public.inventory_work_demand_current c LEFT JOIN public.inventory_demand_original_headers h
    ON(h.laboratory_id,h.work_id)=(c.laboratory_id,c.work_id) WHERE c.laboratory_id=l.id AND(h.work_id IS NULL OR h.event_id IS DISTINCT FROM c.event_id))
   OR EXISTS(SELECT 1 FROM public.inventory_demand_original_headers h LEFT JOIN public.inventory_work_demand_current c
    ON(c.laboratory_id,c.work_id)=(h.laboratory_id,h.work_id) WHERE h.laboratory_id=l.id AND c.work_id IS NULL)) THEN
  PERFORM public.inventory_demand_original_rebuild();
  IF NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
   RAISE EXCEPTION 'el certificado de Demanda original sigue inválido tras renovarlo';
  END IF;
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
END $$;
