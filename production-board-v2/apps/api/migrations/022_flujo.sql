-- 022: flujo productivo y administración de la orden (Órdenes, Producción → Tablero de Flujo, Rutas, Detalle).
-- Decisiones confirmadas (SPEC-02 §9.1 v0.5/v0.6): revisión antes de producción; incorporación «Orden completa» por
-- defecto (incorporation_config, 001); líneas Fija, Removible e Implanto; el catálogo propone línea y ruta, ajustables
-- por persona autorizada; cada trabajo es un conjunto que avanza unido → UNA unidad de producción (UP) por trabajo.
-- Estado de la orden DERIVADO de revisión, incorporación, ejecución y entrega; «terminada»/«entregada» exigen registros.
-- Tiempos de espera, capacidad y riesgo salen de los eventos de la UP; los estándares son configuración versionada.

-- 1. Estaciones físicas del flujo. A lo sumo una de calidad y una de entrega activas (compuertas del servidor).
CREATE TABLE public.stations (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[a-z][a-z0-9_]{1,30}$'),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80),
 kind text NOT NULL DEFAULT 'operativa' CHECK(kind IN ('operativa','calidad','entrega')),
 ordinal integer NOT NULL CHECK(ordinal BETWEEN 0 AND 1000),
 on_board boolean NOT NULL DEFAULT true,
 responsible_user_id uuid, site_id uuid, active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,responsible_user_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id)
);
CREATE UNIQUE INDEX stations_one_quality ON public.stations(laboratory_id) WHERE kind='calidad' AND active;
CREATE UNIQUE INDEX stations_one_delivery ON public.stations(laboratory_id) WHERE kind='entrega' AND active;
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.stations FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 2. Líneas de producción y rutas versionadas. Una versión publicada es inmutable; editar = nuevo borrador.
CREATE TABLE public.production_lines (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[a-z][a-z0-9_]{1,30}$'),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80), active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.production_lines FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

CREATE TABLE public.production_routes (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Z][A-Z0-9-]{2,39}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
 line_id uuid NOT NULL, variant text CHECK(variant IS NULL OR length(variant)<=160),
 active boolean NOT NULL DEFAULT true, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,line_id) REFERENCES public.production_lines(laboratory_id,id)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.production_routes FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

CREATE TABLE public.route_versions (
 laboratory_id uuid NOT NULL, route_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 status text NOT NULL DEFAULT 'borrador' CHECK(status IN ('borrador','publicada','archivada')),
 notes text CHECK(notes IS NULL OR length(notes)<=2000),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 published_by uuid, published_at timestamptz, archived_at timestamptz,
 CHECK((status='borrador')=(published_at IS NULL)), CHECK((published_at IS NULL)=(published_by IS NULL)),
 CHECK((status='archivada')=(archived_at IS NOT NULL)),
 PRIMARY KEY(laboratory_id,route_id,version),
 FOREIGN KEY(laboratory_id,route_id) REFERENCES public.production_routes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,published_by) REFERENCES public.users(laboratory_id,id)
);
CREATE UNIQUE INDEX route_versions_one_published ON public.route_versions(laboratory_id,route_id) WHERE status='publicada';
CREATE FUNCTION public.guard_route_version() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.status<>'borrador' THEN RAISE EXCEPTION 'only drafts can be discarded'; END IF;
  RETURN OLD;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.route_id,NEW.version,NEW.created_by,NEW.created_at) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.route_id,OLD.version,OLD.created_by,OLD.created_at)
  OR NOT ((OLD.status='borrador' AND NEW.status IN ('borrador','publicada')) OR (OLD.status='publicada' AND NEW.status='archivada') OR (OLD.status=NEW.status AND OLD.status<>'archivada' AND ROW(NEW.published_at,NEW.archived_at) IS NOT DISTINCT FROM ROW(OLD.published_at,OLD.archived_at)))
  OR (OLD.status<>'borrador' AND NEW.notes IS DISTINCT FROM OLD.notes)
 THEN RAISE EXCEPTION 'route version transition not allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_route_version() FROM PUBLIC;
CREATE TRIGGER guard_route_version BEFORE UPDATE OR DELETE ON public.route_versions FOR EACH ROW EXECUTE FUNCTION public.guard_route_version();

CREATE TABLE public.route_nodes (
 laboratory_id uuid NOT NULL, route_id uuid NOT NULL, version integer NOT NULL, ordinal integer NOT NULL CHECK(ordinal BETWEEN 1 AND 200),
 node_code text NOT NULL CHECK(node_code ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 120),
 station_id uuid NOT NULL,
 node_type text NOT NULL DEFAULT 'obligatorio' CHECK(node_type IN ('obligatorio','opcional','condicional','paralelo','decision')),
 estimated_minutes integer CHECK(estimated_minutes IS NULL OR estimated_minutes BETWEEN 0 AND 100000),
 PRIMARY KEY(laboratory_id,route_id,version,ordinal), UNIQUE(laboratory_id,route_id,version,node_code),
 FOREIGN KEY(laboratory_id,route_id,version) REFERENCES public.route_versions(laboratory_id,route_id,version),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id)
);
-- Los nodos solo cambian mientras su versión es borrador.
CREATE FUNCTION public.guard_route_node() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE st text; r record;
BEGIN
 r:=CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
 SELECT v.status INTO st FROM public.route_versions v WHERE v.laboratory_id=r.laboratory_id AND v.route_id=r.route_id AND v.version=r.version;
 IF st IS DISTINCT FROM 'borrador' THEN RAISE EXCEPTION 'route nodes are immutable once the version leaves draft'; END IF;
 IF TG_OP='UPDATE' AND ROW(NEW.laboratory_id,NEW.route_id,NEW.version) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.route_id,OLD.version) THEN RAISE EXCEPTION 'node version is immutable'; END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.guard_route_node() FROM PUBLIC;
CREATE TRIGGER guard_route_node BEFORE INSERT OR UPDATE OR DELETE ON public.route_nodes FOR EACH ROW EXECUTE FUNCTION public.guard_route_node();

-- Propuesta de línea y ruta por variante de catálogo (ajustable por persona autorizada al incorporar).
CREATE TABLE public.catalog_item_routing (
 laboratory_id uuid NOT NULL, catalog_item_id uuid NOT NULL, line_id uuid NOT NULL, route_id uuid NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,catalog_item_id),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES public.catalog_items(laboratory_id,id),
 FOREIGN KEY(laboratory_id,line_id) REFERENCES public.production_lines(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id) REFERENCES public.production_routes(laboratory_id,id)
);
CREATE FUNCTION public.guard_routing() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN IF NEW.catalog_item_id IS DISTINCT FROM OLD.catalog_item_id OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'routing key immutable; revision +1'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_routing() FROM PUBLIC;
CREATE TRIGGER guard_routing BEFORE UPDATE ON public.catalog_item_routing FOR EACH ROW EXECUTE FUNCTION public.guard_routing();

-- 3. Administración de la orden (1:1 con orders). Folio visible separado de la identidad, con prefijo de la
--    configuración `ordenes.folio` (sin configuración: solo el número). Prioridad y fecha compromiso las fija la
--    revisión; el importe se congela al aprobar (decisión del usuario 2026-10-02).
CREATE TABLE public.order_admin (
 laboratory_id uuid NOT NULL, order_id uuid NOT NULL,
 folio_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal','alta','urgente')),
 site_id uuid, committed_due_date date,
 review_status text NOT NULL DEFAULT 'en_revision' CHECK(review_status IN ('en_revision','requiere_correccion','revisada_conforme')),
 incorporation_status text NOT NULL DEFAULT 'pendiente' CHECK(incorporation_status IN ('pendiente','parcial','incorporada')),
 amount numeric(14,2) CHECK(amount IS NULL OR amount>=0), amount_source text CHECK(amount_source IS NULL OR amount_source IN ('lista','manual')),
 price_list_id uuid, discount_pct numeric(7,4) CHECK(discount_pct IS NULL OR (discount_pct>=0 AND discount_pct<=100)),
 approved_at timestamptz, approved_by uuid, delivered_at timestamptz,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((review_status='revisada_conforme')=(approved_at IS NOT NULL)), CHECK((approved_at IS NULL)=(approved_by IS NULL)),
 CHECK(incorporation_status='pendiente' OR review_status='revisada_conforme'),
 CHECK((amount IS NULL)=(amount_source IS NULL)),
 PRIMARY KEY(laboratory_id,order_id), UNIQUE(laboratory_id,folio), UNIQUE(laboratory_id,folio_number),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id),
 FOREIGN KEY(laboratory_id,price_list_id) REFERENCES public.price_lists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,approved_by) REFERENCES public.users(laboratory_id,id)
);
CREATE FUNCTION public.order_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cfg jsonb; prefix text:=''; width integer:=4;
BEGIN
 SELECT v.payload INTO cfg FROM public.settings_current s JOIN public.settings_versions v
  ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
  WHERE s.laboratory_id=NEW.laboratory_id AND s.scope='ordenes.folio';
 IF cfg IS NOT NULL THEN
  prefix:=coalesce(cfg->>'prefijo','');
  IF prefix !~ '^[A-Za-z0-9-]{0,10}$' THEN prefix:=''; END IF;
  width:=least(greatest(coalesce((cfg->>'relleno')::integer,4),1),10);
 END IF;
 NEW.folio:=prefix||lpad(NEW.folio_number::text,greatest(width,length(NEW.folio_number::text)),'0');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.order_folio() FROM PUBLIC;
CREATE TRIGGER order_folio BEFORE INSERT ON public.order_admin FOR EACH ROW EXECUTE FUNCTION public.order_folio();
CREATE FUNCTION public.guard_order_admin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.order_id,NEW.folio_number,NEW.folio) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.order_id,OLD.folio_number,OLD.folio)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  -- El importe congelado y la aprobación no cambian una vez fijados.
  OR (OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at,NEW.approved_by,NEW.amount,NEW.amount_source,NEW.price_list_id,NEW.discount_pct)
      IS DISTINCT FROM ROW(OLD.approved_at,OLD.approved_by,OLD.amount,OLD.amount_source,OLD.price_list_id,OLD.discount_pct))
  OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
  OR (OLD.review_status='revisada_conforme' AND NEW.review_status<>'revisada_conforme')
 THEN RAISE EXCEPTION 'order administration transition not allowed'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_admin() FROM PUBLIC;
CREATE TRIGGER guard_order_admin BEFORE UPDATE ON public.order_admin FOR EACH ROW EXECUTE FUNCTION public.guard_order_admin();

-- Toda orden nueva (cualquier contrato) obtiene su fila administrativa y la primera entrada de bitácora.
CREATE TABLE public.order_events (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
 at timestamptz NOT NULL DEFAULT clock_timestamp(), actor_id uuid,
 kind text NOT NULL DEFAULT 'ocurrido' CHECK(kind IN ('ocurrido','recibido')),
 type text NOT NULL CHECK(type ~ '^[a-z][a-z0-9_]{1,40}$'),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200), detail text CHECK(detail IS NULL OR length(detail)<=2000),
 station_id uuid, unit_id uuid,
 data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object' AND pg_column_size(data)<=8192),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id)
);
CREATE INDEX order_events_order ON public.order_events(laboratory_id,order_id,at,id);
CREATE INDEX order_events_recent ON public.order_events(laboratory_id,at DESC,id DESC);
CREATE TRIGGER immutable_order_event BEFORE UPDATE OR DELETE ON public.order_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE FUNCTION public.order_admin_on_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.order_admin(laboratory_id,order_id) VALUES(NEW.laboratory_id,NEW.id);
 INSERT INTO public.order_events(laboratory_id,id,order_id,at,actor_id,kind,type,title,data)
 VALUES(NEW.laboratory_id,gen_random_uuid(),NEW.id,NEW.submitted_at,NEW.submitted_by,'recibido','orden_enviada','Orden recibida para revisión',
  jsonb_build_object('contract_version',NEW.contract_version::text));
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.order_admin_on_insert() FROM PUBLIC;
-- Órdenes existentes: folio por orden de envío, bitácora inicial.
INSERT INTO public.order_admin(laboratory_id,order_id) SELECT o.laboratory_id,o.id FROM public.orders o ORDER BY o.submitted_at,o.id;
INSERT INTO public.order_events(laboratory_id,id,order_id,at,actor_id,kind,type,title,data)
SELECT o.laboratory_id,gen_random_uuid(),o.id,o.submitted_at,o.submitted_by,'recibido','orden_enviada','Orden recibida para revisión',jsonb_build_object('contract_version',o.contract_version::text) FROM public.orders o;
CREATE TRIGGER order_admin_on_insert AFTER INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.order_admin_on_insert();

-- 4. Revisiones (append-only) y desglose de precio congelado al aprobar.
CREATE TABLE public.order_reviews (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('conforme','requiere_correccion')),
 observations text CHECK(observations IS NULL OR length(btrim(observations)) BETWEEN 1 AND 4000),
 priority text CHECK(priority IS NULL OR priority IN ('normal','alta','urgente')), committed_due_date date,
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(outcome='conforme' OR observations IS NOT NULL),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX order_reviews_order ON public.order_reviews(laboratory_id,order_id,at);
CREATE TRIGGER immutable_order_review BEFORE UPDATE OR DELETE ON public.order_reviews FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE TABLE public.order_price_lines (
 laboratory_id uuid NOT NULL, order_id uuid NOT NULL, work_id uuid NOT NULL,
 catalog_item_id uuid NOT NULL, quantity numeric NOT NULL CHECK(quantity>0),
 unit_price numeric(14,2) CHECK(unit_price IS NULL OR unit_price>=0),
 line_amount numeric(14,2) CHECK(line_amount IS NULL OR line_amount>=0),
 PRIMARY KEY(laboratory_id,order_id,work_id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES public.catalog_items(laboratory_id,id)
);
CREATE TRIGGER immutable_order_price_line BEFORE UPDATE OR DELETE ON public.order_price_lines FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 5. Unidades de producción: una por trabajo incorporado. Posición actual (nodo/estación) y estado de calidad;
--    el historial completo está en production_unit_events (append-only). Concurrencia optimista con revision.
CREATE TABLE public.production_units (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 unit_number bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL,
 order_id uuid NOT NULL, work_id uuid NOT NULL,
 line_id uuid NOT NULL, route_id uuid NOT NULL, route_version integer NOT NULL,
 node_ordinal integer NOT NULL CHECK(node_ordinal>0), station_id uuid NOT NULL,
 entered_at timestamptz NOT NULL, started_at timestamptz,
 status text NOT NULL DEFAULT 'en_flujo' CHECK(status IN ('en_flujo','lista','entregada')),
 quality_status text NOT NULL DEFAULT 'pendiente' CHECK(quality_status IN ('pendiente','aprobada','rechazada')),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), delivered_at timestamptz,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK((status='entregada')=(delivered_at IS NOT NULL)), CHECK(status<>'lista' OR quality_status='aprobada'),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,work_id), UNIQUE(laboratory_id,unit_number), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,line_id) REFERENCES public.production_lines(laboratory_id,id),
 FOREIGN KEY(laboratory_id,route_id,route_version) REFERENCES public.route_versions(laboratory_id,route_id,version),
 FOREIGN KEY(laboratory_id,route_id,route_version,node_ordinal) REFERENCES public.route_nodes(laboratory_id,route_id,version,ordinal),
 FOREIGN KEY(laboratory_id,station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX production_units_order ON public.production_units(laboratory_id,order_id);
CREATE INDEX production_units_station ON public.production_units(laboratory_id,station_id) WHERE status<>'entregada';
CREATE FUNCTION public.unit_code() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.code:='UP-'||NEW.unit_number::text; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.unit_code() FROM PUBLIC;
CREATE TRIGGER unit_code BEFORE INSERT ON public.production_units FOR EACH ROW EXECUTE FUNCTION public.unit_code();
CREATE FUNCTION public.guard_production_unit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.unit_number,NEW.code,NEW.order_id,NEW.work_id,NEW.line_id,NEW.route_id,NEW.route_version,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.unit_number,OLD.code,OLD.order_id,OLD.work_id,OLD.line_id,OLD.route_id,OLD.route_version,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='entregada'
 THEN RAISE EXCEPTION 'production unit identity is immutable; delivered units are closed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_production_unit() FROM PUBLIC;
CREATE TRIGGER guard_production_unit BEFORE UPDATE ON public.production_units FOR EACH ROW EXECUTE FUNCTION public.guard_production_unit();

CREATE TABLE public.production_unit_events (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, seq integer NOT NULL CHECK(seq>0),
 type text NOT NULL CHECK(type IN ('creada','entrada','inicio','salida','regreso','calidad_aprobada','calidad_rechazada',
  'retrabajo_iniciado','retrabajo_completado','lista','entregada','excepcion')),
 from_node integer, to_node integer, from_station_id uuid, to_station_id uuid,
 return_type text CHECK(return_type IS NULL OR return_type IN ('retorno-operativo','retrabajo','correccion-ubicacion','movimiento-excepcional')),
 cause text CHECK(cause IS NULL OR length(btrim(cause)) BETWEEN 1 AND 500), note text CHECK(note IS NULL OR length(note)<=2000),
 technician_staff_id uuid, actor_id uuid NOT NULL, operation_id uuid, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(data)='object' AND pg_column_size(data)<=8192),
 CHECK((type='regreso')=(return_type IS NOT NULL)), CHECK(type<>'regreso' OR cause IS NOT NULL),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,unit_id,seq),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id),
 FOREIGN KEY(laboratory_id,from_station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,to_station_id) REFERENCES public.stations(laboratory_id,id),
 FOREIGN KEY(laboratory_id,technician_staff_id) REFERENCES public.staff_members(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX production_unit_events_recent ON public.production_unit_events(laboratory_id,at,type);
CREATE TRIGGER immutable_unit_event BEFORE UPDATE OR DELETE ON public.production_unit_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 6. Entregas al cliente (registro explícito; también las registra Logística con la misma estructura).
CREATE TABLE public.order_deliveries (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
 delivered_at timestamptz NOT NULL, received_by text NOT NULL CHECK(length(btrim(received_by)) BETWEEN 1 AND 160),
 evidence text CHECK(evidence IS NULL OR length(evidence)<=500),
 source text NOT NULL CHECK(source IN ('tablero','logistica')),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_order_delivery BEFORE UPDATE OR DELETE ON public.order_deliveries FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.order_delivery_units (
 laboratory_id uuid NOT NULL, delivery_id uuid NOT NULL, unit_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,delivery_id,unit_id), UNIQUE(laboratory_id,unit_id),
 FOREIGN KEY(laboratory_id,delivery_id) REFERENCES public.order_deliveries(laboratory_id,id),
 FOREIGN KEY(laboratory_id,unit_id) REFERENCES public.production_units(laboratory_id,id)
);
CREATE TRIGGER immutable_order_delivery_unit BEFORE UPDATE OR DELETE ON public.order_delivery_units FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 7. Notas internas de la orden (privadas del laboratorio). Estados abierta → resuelta | cancelada → archivada.
CREATE TABLE public.order_notes (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 4000),
 category text NOT NULL DEFAULT 'operativa' CHECK(category IN ('operativa','calidad','logistica','inventarios','coordinacion')),
 type text NOT NULL DEFAULT 'aviso' CHECK(type IN ('aviso','tarea','recordatorio','incidencia')),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('baja','normal','alta','critica')),
 status text NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','resuelta','cancelada','archivada')),
 responsible_user_id uuid, due_date date,
 links jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(links)='object' AND pg_column_size(links)<=2048),
 mentions uuid[] NOT NULL DEFAULT '{}' CHECK(cardinality(mentions)<=20),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,responsible_user_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,updated_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX order_notes_order ON public.order_notes(laboratory_id,order_id,created_at DESC);
CREATE FUNCTION public.guard_order_note() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status='archivada'
  OR NOT (NEW.status=OLD.status OR (OLD.status='abierta' AND NEW.status IN ('resuelta','cancelada','archivada'))
          OR (OLD.status IN ('resuelta','cancelada') AND NEW.status='archivada'))
 THEN RAISE EXCEPTION 'order note transition not allowed'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_note() FROM PUBLIC;
CREATE TRIGGER guard_order_note BEFORE UPDATE ON public.order_notes FOR EACH ROW EXECUTE FUNCTION public.guard_order_note();

-- 8. Comandos.
INSERT INTO public.commands(name) VALUES ('revisarOrden'),('aprobarOrden'),('incorporarOrden'),('actualizarOrden'),
 ('avanzarUnidad'),('moverUnidad'),('regresarUnidad'),('iniciarUnidad'),('entregarOrden'),
 ('guardarNotaOrden'),('cambiarEstadoNotaOrden'),('guardarEstacion'),('guardarRuta'),('guardarVersionRuta'),('publicarVersionRuta'),
 ('guardarAsignacionRuta');

-- 9. Privilegios del runtime (src/privilegios/022_flujo.js).
GRANT SELECT,INSERT ON public.stations,public.production_lines,public.production_routes,public.route_versions,public.route_nodes,
 public.catalog_item_routing,public.order_admin,public.order_events,public.order_reviews,public.order_price_lines,
 public.production_units,public.production_unit_events,public.order_deliveries,public.order_delivery_units,public.order_notes TO innovatech_api;
GRANT UPDATE(label,kind,ordinal,on_board,responsible_user_id,site_id,active,revision) ON public.stations TO innovatech_api;
GRANT UPDATE(label,active,revision) ON public.production_lines TO innovatech_api;
GRANT UPDATE(name,line_id,variant,active,revision) ON public.production_routes TO innovatech_api;
GRANT UPDATE(status,notes,published_by,published_at,archived_at) ON public.route_versions TO innovatech_api;
GRANT UPDATE(node_code,label,station_id,node_type,estimated_minutes),DELETE ON public.route_nodes TO innovatech_api;
GRANT DELETE ON public.route_versions TO innovatech_api;
GRANT UPDATE(line_id,route_id,revision) ON public.catalog_item_routing TO innovatech_api;
GRANT UPDATE(priority,site_id,committed_due_date,review_status,incorporation_status,amount,amount_source,price_list_id,discount_pct,
 approved_at,approved_by,delivered_at,revision) ON public.order_admin TO innovatech_api;
GRANT UPDATE(node_ordinal,station_id,entered_at,started_at,status,quality_status,delivered_at,revision) ON public.production_units TO innovatech_api;
GRANT UPDATE(body,category,type,priority,status,responsible_user_id,due_date,links,mentions,updated_by,revision) ON public.order_notes TO innovatech_api;
-- La incorporación lee el modo configurado (001); su cambio sigue siendo exclusivo del propietario.
GRANT SELECT ON public.incorporation_config,public.incorporation_config_versions TO innovatech_api;
