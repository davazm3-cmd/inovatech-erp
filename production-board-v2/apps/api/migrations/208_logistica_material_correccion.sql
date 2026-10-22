-- 208 · Corregir el resultado del material que deja el dentista (hoja de ruta, HR-1b). Decisión de David del 2026-10-22: la
-- corrige cualquiera con logistica.operar (el mismo permiso que registra), solo mientras el envío en que se registró la pieza
-- siga abierto (cargado en la ruta, queda fijo); el motivo es obligatorio (1 a 500 caracteres con btrim, la misma regla de
-- longitud que las notas de Captura, migración 115) y queda guardado quién, cuándo, el valor anterior y el nuevo. Nada se
-- borra ni se sobrescribe: el registro original (202) sigue inmutable y cada corrección es una fila nueva append-only. El
-- resultado vigente de una pieza es el nuevo valor de su corrección de mayor correction_no, o el original si no tiene ninguna.
-- Solo constancia: sin inventario, custodia ni valor. No toca order_sent_items ni las listas de origen de las marcas de
-- unidades (101) ni de Historial (100). Las reglas de estado (envío abierto, pieza de este envío) viven en la API.

CREATE TABLE public.logistics_sent_item_outcome_corrections (
 laboratory_id uuid NOT NULL, order_id uuid NOT NULL, header_revision bigint NOT NULL, item_no smallint NOT NULL,
 correction_no smallint NOT NULL CHECK(correction_no>0),
 previous_outcome text NOT NULL CHECK(previous_outcome IN ('regresa','va_en_trabajo')),
 new_outcome text NOT NULL CHECK(new_outcome IN ('regresa','va_en_trabajo')),
 reason text NOT NULL CHECK((char_length(btrim(reason))+char_length(regexp_replace(btrim(reason),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 500),
 shipment_id uuid NOT NULL, corrected_by uuid NOT NULL, operation_id uuid NOT NULL,
 corrected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(previous_outcome<>new_outcome),
 PRIMARY KEY(laboratory_id,order_id,header_revision,item_no,correction_no),
 FOREIGN KEY(laboratory_id,order_id,header_revision,item_no) REFERENCES public.logistics_sent_item_outcomes(laboratory_id,order_id,header_revision,item_no),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,corrected_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,corrected_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_logistics_sent_item_outcome_correction BEFORE UPDATE OR DELETE ON public.logistics_sent_item_outcome_corrections
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE INDEX logistics_sent_item_outcome_corrections_shipment ON public.logistics_sent_item_outcome_corrections(laboratory_id,shipment_id);
GRANT SELECT,INSERT ON public.logistics_sent_item_outcome_corrections TO innovatech_api;

-- Salud (086/150): toda tabla del laboratorio registra sus cambios; sin estos disparadores se desactiva la reutilización
-- de cachés de lectura (salud-cache.js).
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.logistics_sent_item_outcome_corrections
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.logistics_sent_item_outcome_corrections ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.logistics_sent_item_outcome_corrections
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.logistics_sent_item_outcome_corrections ENABLE ALWAYS TRIGGER health_record_truncate;

INSERT INTO public.commands(name) VALUES ('corregirMaterialRegreso') ON CONFLICT DO NOTHING;
