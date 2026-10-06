-- 047 · Recetas, discos y remanente (decisiones de David del 2026-10-04; docs/ERP-PENDIENTES.md §11.16):
--  · D9 · Recetas editables y versionadas a cargo de Producción (permiso produccion.recetas); Almacén las consulta. Cada orden
--    conserva la receta con la que se envió: la demanda se congela en orden_enviada (src/inventory.js). Cada versión declara su
--    origen: 'sintetica' (ejemplo de desarrollo), 'referencia' (referencia investigada, por confirmar con el laboratorio) o
--    'laboratorio' (capturada por Producción). El runtime no escribe las tablas de recetas: publica una versión completa con
--    publish_recipe_version (SECURITY DEFINER), que valida la versión esperada y avanza el puntero.
--  · D7 · Una línea puede declarar su rendimiento: piezas por unidad de existencia (p. ej., coronas por disco). Entonces la
--    cantidad por pieza es 1 ÷ rendimiento (4 decimales) y la demanda del trabajo, cantidad del trabajo ÷ rendimiento. El
--    rendimiento lo da el laboratorio; el sistema no lo supone.
--  · D8 · La unidad abierta registra un remanente reutilizable estimado: piezas posibles, base (estimación o medición) y nota.
--    No es existencia genérica: sigue siendo la unidad abierta y puede seguir atribuyéndose; al cerrarla, solo lo no usado
--    pasa a merma (regla de 026).

-- 1. D9 · Origen de cada versión de receta --------------------------------------------------------------------------------
ALTER TABLE public.recipe_versions
 ADD COLUMN source text NOT NULL CHECK(source IN ('sintetica','referencia','laboratorio')),
 ADD COLUMN created_by uuid, ADD COLUMN operation_id uuid,
 ADD COLUMN notes text CHECK(notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 2000),
 ADD CONSTRAINT recipe_versions_origen CHECK((source='sintetica')=synthetic AND (created_by IS NULL)=(operation_id IS NULL)
  AND (source<>'laboratorio' OR created_by IS NOT NULL)),
 ADD CONSTRAINT recipe_versions_operacion FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id);

-- 2. D7 · Rendimiento por línea ---------------------------------------------------------------------------------------------
ALTER TABLE public.recipe_lines
 ADD COLUMN yield_pieces numeric(14,4) CHECK(yield_pieces IS NULL OR yield_pieces>0),
 ADD COLUMN note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 500),
 ADD CONSTRAINT recipe_lines_rendimiento CHECK(yield_pieces IS NULL OR quantity=round(1/yield_pieces,4));

-- Publica una versión completa (cabecera y líneas) y la deja vigente. La versión esperada evita pisar una publicación
-- simultánea; la autoridad (produccion.recetas) la verifica el comando antes de llamar. El comando de Producción publica con
-- origen 'laboratorio'; la carga de referencias investigadas (semillas/referencias, como dueño) usa 'referencia'.
CREATE FUNCTION public.publish_recipe_version(lab uuid, item uuid, item_version bigint, expected bigint, actor uuid, operation uuid,
  motivo text, notas text, lineas jsonb, origen text DEFAULT 'laboratorio') RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actual bigint; nueva bigint; l record; n integer:=0;
BEGIN
 IF origen IS NULL OR origen NOT IN ('laboratorio','referencia','sintetica') THEN RAISE EXCEPTION 'RECETA_INVALIDA: origen desconocido'; END IF;
 -- El runtime de la API solo publica recetas del laboratorio; los demás orígenes son cargas del dueño de la base.
 IF origen<>'laboratorio' AND session_user='innovatech_api' THEN RAISE EXCEPTION 'RECETA_INVALIDA: el runtime solo publica recetas del laboratorio'; END IF;
 -- Desde el runtime, la autoridad se comprueba aquí también: actor activo con produccion.recetas y operación reservada.
 IF session_user='innovatech_api' THEN PERFORM public.require_command_authority(lab,actor,operation,'publicarReceta','produccion.recetas'); END IF;
 PERFORM 1 FROM public.catalog_item_versions v WHERE (v.laboratory_id,v.item_id,v.version)=(lab,item,item_version) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'RECETA_INVALIDA: la variante no existe'; END IF;
 SELECT r.current_recipe_version INTO actual FROM public.recipes r WHERE (r.laboratory_id,r.catalog_item_id,r.catalog_item_version)=(lab,item,item_version) FOR UPDATE;
 IF coalesce(actual,0)<>expected THEN RAISE EXCEPTION 'RECETA_CAMBIO: la receta vigente es la versión %',coalesce(actual,0); END IF;
 SELECT coalesce(max(v.recipe_version),0)+1 INTO nueva FROM public.recipe_versions v
  WHERE (v.laboratory_id,v.catalog_item_id,v.catalog_item_version)=(lab,item,item_version);
 INSERT INTO public.recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source,created_by,operation_id,notes)
 VALUES(lab,item,item_version,nueva,motivo,origen='sintetica',origen,actor,operation,notas);
 FOR l IN SELECT * FROM jsonb_to_recordset(lineas) AS x(sku_id uuid,quantity numeric,yield_pieces numeric,route_node text,note text) LOOP
  n:=n+1;
  INSERT INTO public.recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit,route_node,yield_pieces,note)
  SELECT lab,item,item_version,nueva,n,s.id,CASE WHEN l.yield_pieces IS NULL THEN l.quantity ELSE round(1/l.yield_pieces,4) END,s.unit,l.route_node,l.yield_pieces,l.note
  FROM public.skus s WHERE (s.laboratory_id,s.id)=(lab,l.sku_id) AND s.active;
  IF NOT FOUND THEN RAISE EXCEPTION 'RECETA_INVALIDA: el artículo % no existe o está inactivo',l.sku_id; END IF;
 END LOOP;
 IF actual IS NULL THEN
  INSERT INTO public.recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES(lab,item,item_version,nueva);
 ELSE
  UPDATE public.recipes SET current_recipe_version=nueva WHERE (laboratory_id,catalog_item_id,catalog_item_version)=(lab,item,item_version);
 END IF;
 RETURN nueva;
END $$;
REVOKE ALL ON FUNCTION public.publish_recipe_version(uuid,uuid,bigint,bigint,uuid,uuid,text,text,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.publish_recipe_version(uuid,uuid,bigint,bigint,uuid,uuid,text,text,jsonb,text) TO innovatech_api;

-- 3. D8 · Remanente reutilizable de la unidad abierta ---------------------------------------------------------------------
ALTER TABLE public.inventory_open_units
 ADD COLUMN reusable_pieces numeric(14,4) CHECK(reusable_pieces IS NULL OR reusable_pieces>=0),
 ADD COLUMN reusable_basis text CHECK(reusable_basis IS NULL OR reusable_basis IN ('estimacion','medicion')),
 ADD COLUMN reusable_note text CHECK(reusable_note IS NULL OR length(btrim(reusable_note)) BETWEEN 1 AND 500),
 ADD COLUMN reusable_by uuid, ADD COLUMN reusable_at timestamptz, ADD COLUMN reusable_operation_id uuid,
 ADD CONSTRAINT inventory_open_units_remanente CHECK((reusable_pieces IS NULL)=(reusable_basis IS NULL)
  AND (reusable_pieces IS NULL)=(reusable_at IS NULL) AND (reusable_pieces IS NULL)=(reusable_by IS NULL)
  AND (reusable_pieces IS NULL)=(reusable_operation_id IS NULL)),
 ADD CONSTRAINT inventory_open_units_remanente_operacion FOREIGN KEY(laboratory_id,reusable_by,reusable_operation_id)
  REFERENCES public.operations(laboratory_id,actor_id,operation_id);

-- Igual que 026, más D8: estando abierta, solo puede cambiar el remanente reutilizable estimado (con su revisión). Al cerrar,
-- el remanente registrado se conserva como historia.
CREATE OR REPLACE FUNCTION public.inventory_guard_open_unit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status='cerrada'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.sku_id,NEW.lot_id,NEW.unit,NEW.warehouse_id,NEW.transfer_id,NEW.capacity,NEW.yield_label,NEW.machine,NEW.note,NEW.opened_by,NEW.operation_id,NEW.opened_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.sku_id,OLD.lot_id,OLD.unit,OLD.warehouse_id,OLD.transfer_id,OLD.capacity,OLD.yield_label,OLD.machine,OLD.note,OLD.opened_by,OLD.operation_id,OLD.opened_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'open unit transition not allowed'; END IF;
 IF NEW.status='cerrada' THEN
  IF ROW(NEW.reusable_pieces,NEW.reusable_basis,NEW.reusable_note,NEW.reusable_by,NEW.reusable_at,NEW.reusable_operation_id)
   IS DISTINCT FROM ROW(OLD.reusable_pieces,OLD.reusable_basis,OLD.reusable_note,OLD.reusable_by,OLD.reusable_at,OLD.reusable_operation_id)
  THEN RAISE EXCEPTION 'open unit transition not allowed'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status<>'abierta' OR NEW.reusable_pieces IS NULL
  OR ROW(NEW.closed_by,NEW.closed_at,NEW.close_operation_id,NEW.close_note) IS DISTINCT FROM ROW(OLD.closed_by,OLD.closed_at,OLD.close_operation_id,OLD.close_note)
 THEN RAISE EXCEPTION 'open unit transition not allowed'; END IF;
 RETURN NEW;
END $$;

-- 4. Permisos, comandos y privilegios del runtime ---------------------------------------------------------------------------
INSERT INTO public.permissions(code) VALUES ('produccion.recetas');
INSERT INTO public.commands(name) VALUES ('publicarReceta'),('registrarRemanente');
GRANT UPDATE(reusable_pieces,reusable_basis,reusable_note,reusable_by,reusable_at,reusable_operation_id) ON public.inventory_open_units TO innovatech_api;
