-- 202 · Material que deja el dentista: Logística registra qué pasa con cada pieza (hoja de ruta, HR-1). Decisión de David del
-- 2026-10-22: «Recepción debe dar clic en check: "lo que deja" y Logística debe habilitar que se regresa; si no, no lo deja
-- capturar su envío». Recepción ya registra en el alta lo que deja la clínica (order_sent_items, migración 115, por revisión
-- de cabecera). Esta migración agrega la otra mitad: por cada pieza de la revisión vigente de la orden, Logística deja
-- constancia de uno de dos resultados, «regresa» (se devuelve a la clínica) o «va_en_trabajo» (viaja dentro del trabajo).
-- Es solo constancia: no hay inventario, custodia, valor ni consumo (el laboratorio no custodia material de clientes,
-- decisión del 2026-10-04). Cada pieza se registra UNA vez por orden, aunque la orden salga en varios envíos; el envío en que
-- se registró queda como referencia. El registro es inmutable: corregirlo queda como decisión pendiente. El candado que
-- impide cargar o entregar un envío con piezas sin registrar vive en la API (cargarEnvio y entregarEnvio).
-- No toca order_sent_items ni sus tablas vecinas, ni las listas de origen de las marcas de unidades (101) ni de Historial (100).

CREATE TABLE public.logistics_sent_item_outcomes (
 laboratory_id uuid NOT NULL, order_id uuid NOT NULL, header_revision bigint NOT NULL, item_no smallint NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('regresa','va_en_trabajo')),
 shipment_id uuid NOT NULL, recorded_by uuid NOT NULL, operation_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,order_id,header_revision,item_no),
 FOREIGN KEY(laboratory_id,order_id,header_revision,item_no) REFERENCES public.order_sent_items(laboratory_id,order_id,header_revision,item_no),
 FOREIGN KEY(laboratory_id,shipment_id) REFERENCES public.logistics_shipments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_logistics_sent_item_outcome BEFORE UPDATE OR DELETE ON public.logistics_sent_item_outcomes
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE INDEX logistics_sent_item_outcomes_shipment ON public.logistics_sent_item_outcomes(laboratory_id,shipment_id);
GRANT SELECT,INSERT ON public.logistics_sent_item_outcomes TO innovatech_api;

-- Salud (086/150): toda tabla del laboratorio registra sus cambios; sin estos disparadores se desactiva la reutilización
-- de cachés de lectura (salud-cache.js).
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.logistics_sent_item_outcomes
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.logistics_sent_item_outcomes ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.logistics_sent_item_outcomes
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.logistics_sent_item_outcomes ENABLE ALWAYS TRIGGER health_record_truncate;

INSERT INTO public.commands(name) VALUES ('registrarMaterialRegreso') ON CONFLICT DO NOTHING;
