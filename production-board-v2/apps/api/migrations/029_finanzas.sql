-- 029: Finanzas (fase 1). Reutiliza el núcleo de cuentas por cobrar de 024 (cargos, notas de crédito, notas de cargo,
-- pagos y aplicaciones con signo) y añade la COBRANZA: un caso por cliente responsable (prioridad y responsable,
-- revisión optimista) y sus gestiones append-only (tipo del catálogo técnico `tipos_gestion_cobranza`, resultado,
-- compromiso de pago y próxima acción). Reglas:
--  · El saldo, el vencimiento y el estado de cobro NUNCA se almacenan en la cobranza: se derivan de los cargos y pagos
--    a la fecha del laboratorio. «Pagado» no es un resultado que se capture: resulta de saldo cero.
--  · «Incobrable» es solo una marca de gestión: no castiga saldos ni tiene efecto contable o fiscal (pendiente de
--    política del negocio).
--  · Registrar una gestión no envía nada (correo, WhatsApp, llamadas): este entorno no tiene servicios externos.
--  · Sin reglas fiscales (CFDI, timbrado, RFC, IVA): las notas de 024 son documentos internos (AGENTS.md:15).

-- 1. Caso de cobranza: uno por cliente (el cliente es el deudor; el paciente nunca lo es, ACC-01).
CREATE TABLE public.collection_cases (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 case_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 customer_id uuid NOT NULL,
 priority text NOT NULL CHECK(priority IN ('alta','media','baja')),
 responsible_id uuid NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_by uuid NOT NULL, operation_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio), UNIQUE(laboratory_id,customer_id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,responsible_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE FUNCTION public.collection_case_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='COB-'||lpad(NEW.case_number::text,greatest(5,length(NEW.case_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.collection_case_folio() FROM PUBLIC;
CREATE TRIGGER collection_case_folio BEFORE INSERT ON public.collection_cases FOR EACH ROW EXECUTE FUNCTION public.collection_case_folio();
-- Identidad inmutable; solo cambian prioridad y responsable, con revisión exactamente +1 (la gestión también la avanza).
CREATE FUNCTION public.guard_collection_case() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.case_number,NEW.folio,NEW.customer_id,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.case_number,OLD.folio,OLD.customer_id,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'collection case identity is immutable and revision must increase by one'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_collection_case() FROM PUBLIC;
CREATE TRIGGER guard_collection_case BEFORE UPDATE OR DELETE ON public.collection_cases FOR EACH ROW EXECUTE FUNCTION public.guard_collection_case();

-- 2. Gestión de cobranza (solo alta). El tipo es un código del catálogo técnico `tipos_gestion_cobranza` (FK
--    compuesta: el código existe en el laboratorio; si después se desactiva, la gestión histórica no cambia).
CREATE TABLE public.collection_activities (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, case_id uuid NOT NULL,
 kind_catalog text NOT NULL DEFAULT 'tipos_gestion_cobranza' CHECK(kind_catalog='tipos_gestion_cobranza'),
 kind text NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('pendiente','promesa','incobrable')),
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 1 AND 2000),
 contact_on date NOT NULL,
 promise_date date, promise_amount numeric(14,2) CHECK(promise_amount IS NULL OR promise_amount>0),
 next_action text CHECK(next_action IS NULL OR length(btrim(next_action)) BETWEEN 1 AND 300),
 next_action_date date,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 -- El compromiso de pago existe solo con resultado «promesa» y siempre con fecha e importe.
 CHECK((outcome='promesa')=(promise_date IS NOT NULL)), CHECK((promise_date IS NULL)=(promise_amount IS NULL)),
 CHECK((next_action IS NULL)=(next_action_date IS NULL)),
 CHECK(promise_date IS NULL OR promise_date>=contact_on), CHECK(next_action_date IS NULL OR next_action_date>=contact_on),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,case_id) REFERENCES public.collection_cases(laboratory_id,id),
 FOREIGN KEY(laboratory_id,kind_catalog,kind) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX collection_activities_case ON public.collection_activities(laboratory_id,case_id,created_at DESC);
CREATE TRIGGER immutable_collection_activity BEFORE UPDATE OR DELETE ON public.collection_activities FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 3. Índice de apoyo para el saldo por cargo (024 no indexó las notas de crédito por cargo).
CREATE INDEX charge_credits_charge ON public.charge_credits(laboratory_id,charge_id);

-- 4. Comandos de la base (operations.command tiene FK a commands). Los de pagos y notas ya los declaró 024.
INSERT INTO public.commands(name) VALUES ('guardarCasoCobranza'),('registrarGestionCobranza');

-- 5. Privilegios del runtime (src/privilegios/029_finanzas.js).
GRANT SELECT,INSERT ON public.collection_cases,public.collection_activities TO innovatech_api;
GRANT UPDATE(priority,responsible_id,revision) ON public.collection_cases TO innovatech_api;
