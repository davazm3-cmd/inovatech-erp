-- 037: Retirar un precio de una lista (IMP-04). Retiro lógico, nunca borrado (política del repositorio). Reglas:
--  · El precio retirado conserva su fila e importe y registra quién lo retiró, cuándo, por qué y con qué operación.
--  · La cotización lo trata como faltante: se aprueba con el importe manual y motivo que ya existen.
--  · Capturar de nuevo un precio para esa variante y lista lo reactiva, como en el prototipo, donde se eliminaba y se
--    volvía a agregar. La historia queda en la auditoría.
--  · Retirar no cambia el importe; cada cambio sube 1 la revisión (disparador de 021, ampliado aquí).
ALTER TABLE public.price_list_items ADD COLUMN retired_at timestamptz, ADD COLUMN retired_by uuid, ADD COLUMN retire_reason text,
 ADD COLUMN retire_operation_id uuid,
 ADD CONSTRAINT price_list_items_retiro CHECK((retired_at IS NULL)=(retired_by IS NULL) AND (retired_at IS NULL)=(retire_reason IS NULL)
  AND (retired_at IS NULL)=(retire_operation_id IS NULL)),
 ADD CONSTRAINT price_list_items_retiro_motivo CHECK(retire_reason IS NULL OR length(btrim(retire_reason)) BETWEEN 1 AND 500),
 ADD CONSTRAINT price_list_items_retiro_operacion FOREIGN KEY(laboratory_id,retired_by,retire_operation_id)
  REFERENCES public.operations(laboratory_id,actor_id,operation_id);

CREATE OR REPLACE FUNCTION public.guard_price_item() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.price_list_id,NEW.catalog_item_id) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.price_list_id,OLD.catalog_item_id)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'price item identity is immutable and revision must increase by one'; END IF;
 -- Retirar no cambia el importe.
 IF OLD.retired_at IS NULL AND NEW.retired_at IS NOT NULL AND NEW.price IS DISTINCT FROM OLD.price THEN
  RAISE EXCEPTION 'retiring a price keeps its amount'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;

INSERT INTO public.commands(name) VALUES ('retirarPrecio');

-- Privilegios del runtime (src/privilegios/037_retiro_precios.js).
GRANT UPDATE(retired_at,retired_by,retire_reason,retire_operation_id) ON public.price_list_items TO innovatech_api;
