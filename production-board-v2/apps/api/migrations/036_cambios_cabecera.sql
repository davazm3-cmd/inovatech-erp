-- 036: Cambio controlado de fechas de la orden (SPEC-02 v0.6 y §9.5.2 «Fechas e instrucciones comprendidas», «Registro mínimo
-- del cambio» y «Actualización administrativa sin efecto de fabricación»; SPEC-03 `registrarCambioCabecera`). Reglas:
--  · Campos: fecha de recepción declarada (received_at) y fecha solicitada (requested_due_date), también su retirada a
--    nulo. Antes o después de incorporar. No cambian created_at, submitted_at, autorías ni la fecha compromiso: esta
--    tiene su propio cambio con motivo.
--  · Solo cambios ADMINISTRATIVOS: cada trabajo vigente queda cubierto como «no afectado», con su justificación. Un
--    cambio que afecta la fabricación no se registra por esta vía: su evaluación y aplicación dependen de decisiones
--    pendientes (P7 y DEC-2).
--  · Se aplica en una transacción: versión nueva de cabecera (header_revision + 1), registro del cambio con valores
--    anteriores y nuevos exactos, motivo, actor, revisión esperada, versión base y cobertura por trabajo (con la
--    revisión del trabajo examinada). Nada se edita ni se borra.
--  · Las conformidades previas se conservan porque queda registrado que el cambio no afecta lo revisado.
CREATE TABLE public.order_header_changes (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
 base_header_revision bigint NOT NULL, header_revision bigint NOT NULL CHECK(header_revision=base_header_revision+1),
 classification text NOT NULL CHECK(classification='administrativa'),
 changes jsonb NOT NULL CHECK(jsonb_typeof(changes)='object' AND changes<>'{}'::jsonb
  AND (changes - 'received_at' - 'requested_due_date')='{}'::jsonb),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
 expected_revision bigint NOT NULL,
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id,base_header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX order_header_changes_order ON public.order_header_changes(laboratory_id,order_id,at);
CREATE TRIGGER immutable_order_header_change BEFORE UPDATE OR DELETE ON public.order_header_changes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE TABLE public.order_header_change_works (
 laboratory_id uuid NOT NULL, change_id uuid NOT NULL, work_id uuid NOT NULL, work_revision bigint NOT NULL,
 affected boolean NOT NULL CHECK(NOT affected),
 justification text NOT NULL CHECK(length(btrim(justification)) BETWEEN 1 AND 1000),
 PRIMARY KEY(laboratory_id,change_id,work_id),
 FOREIGN KEY(laboratory_id,change_id) REFERENCES public.order_header_changes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision)
);
CREATE TRIGGER immutable_order_header_change_work BEFORE UPDATE OR DELETE ON public.order_header_change_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Cobertura completa al confirmar: cada trabajo vigente de la orden, en su revisión vigente, y ningún trabajo ajeno.
CREATE FUNCTION public.check_header_change_coverage() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE faltan bigint; sobran bigint;
BEGIN
 SELECT count(*) INTO faltan FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=NEW.order_id
  AND NOT EXISTS(SELECT 1 FROM public.order_header_change_works x WHERE x.laboratory_id=w.laboratory_id AND x.change_id=NEW.id
   AND x.work_id=w.id AND x.work_revision=w.work_revision);
 SELECT count(*) INTO sobran FROM public.order_header_change_works x WHERE x.laboratory_id=NEW.laboratory_id AND x.change_id=NEW.id
  AND NOT EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=x.laboratory_id AND w.id=x.work_id AND w.order_id=NEW.order_id);
 IF faltan>0 OR sobran>0 THEN RAISE EXCEPTION 'header change coverage incomplete'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_header_change_coverage() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_header_change_coverage AFTER INSERT ON public.order_header_changes DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_header_change_coverage();

INSERT INTO public.commands(name) VALUES ('registrarCambioCabecera');

-- Privilegios del runtime (src/privilegios/036_cambios_cabecera.js).
GRANT SELECT,INSERT ON public.order_header_changes,public.order_header_change_works TO innovatech_api;
