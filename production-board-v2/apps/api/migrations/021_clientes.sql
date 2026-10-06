-- 021: clientes y condiciones comerciales (Dentistas, Configuración → Dentistas/Precios, Finanzas).
-- Cliente responsable = customers (clínica o dentista independiente, ACC-01); dentista solicitante = dentists;
-- su relación N:M = customer_dentists. Esas tres tablas siguen protegidas: el runtime solo las cambia mediante las
-- funciones crm_* (SECURITY DEFINER) que comprueban en la base la operación reservada y el permiso dentistas.gestionar.
-- Los datos descriptivos viven en perfiles editables con revisión optimista. No hay datos fiscales (AGENTS.md:15).

-- 1. Listas de precios por variante de catálogo. El precio es dato del laboratorio, nunca constante de código.
CREATE TABLE public.price_lists (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 is_default boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code)
);
CREATE UNIQUE INDEX price_lists_one_default ON public.price_lists(laboratory_id) WHERE is_default AND active;
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.price_lists FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

CREATE TABLE public.price_list_items (
 laboratory_id uuid NOT NULL, price_list_id uuid NOT NULL, catalog_item_id uuid NOT NULL,
 price numeric(14,2) NOT NULL CHECK(price>=0), revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,price_list_id,catalog_item_id),
 FOREIGN KEY(laboratory_id,price_list_id) REFERENCES public.price_lists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,catalog_item_id) REFERENCES public.catalog_items(laboratory_id,id)
);
CREATE FUNCTION public.guard_price_item() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.price_list_id,NEW.catalog_item_id) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.price_list_id,OLD.catalog_item_id)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'price item identity is immutable and revision must increase by one'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_price_item() FROM PUBLIC;
CREATE TRIGGER guard_price_item BEFORE UPDATE ON public.price_list_items FOR EACH ROW EXECUTE FUNCTION public.guard_price_item();

-- 2. Segmentos de cliente: descuento sobre la lista y lista asociada (Configuración → Precios y segmentos).
CREATE TABLE public.customer_segments (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 description text CHECK(description IS NULL OR length(description)<=500),
 discount_pct numeric(7,4) NOT NULL DEFAULT 0 CHECK(discount_pct>=0 AND discount_pct<=100),
 price_list_id uuid, active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,code),
 FOREIGN KEY(laboratory_id,price_list_id) REFERENCES public.price_lists(laboratory_id,id)
);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.customer_segments FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- 3. Perfil del cliente (1:1 con customers). Estado del ciclo comercial y condiciones; efectos del estado
--    (bloquear altas) se leen de la configuración versionada `clientes.estados`, nunca de aquí.
CREATE TABLE public.customer_profiles (
 laboratory_id uuid NOT NULL, customer_id uuid NOT NULL,
 code text CHECK(code IS NULL OR code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
 legal_name text CHECK(legal_name IS NULL OR length(btrim(legal_name)) BETWEEN 1 AND 200),
 status text NOT NULL DEFAULT 'prospecto' CHECK(status IN ('prospecto','activo','suspendido','inactivo')),
 address text CHECK(address IS NULL OR length(address)<=500),
 phone text CHECK(phone IS NULL OR length(phone)<=40),
 email text CHECK(email IS NULL OR email ~ '^[^@\s]{1,64}@[^@\s]{1,190}$'),
 schedule text CHECK(schedule IS NULL OR length(schedule)<=200),
 preferred_channels text[] NOT NULL DEFAULT '{}' CHECK(preferred_channels <@ ARRAY['whatsapp','telefono','email','app']::text[]),
 segment_id uuid, price_list_id uuid,
 credit_days integer CHECK(credit_days IS NULL OR credit_days BETWEEN 0 AND 365),
 credit_limit numeric(14,2) CHECK(credit_limit IS NULL OR credit_limit>=0),
 site_id uuid, zone_code text CHECK(zone_code IS NULL OR zone_code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,customer_id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,segment_id) REFERENCES public.customer_segments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,price_list_id) REFERENCES public.price_lists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,site_id) REFERENCES public.sites(laboratory_id,id)
);
CREATE UNIQUE INDEX customer_profiles_code ON public.customer_profiles(laboratory_id,code) WHERE code IS NOT NULL;
CREATE FUNCTION public.guard_profile_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id OR NEW.revision IS DISTINCT FROM OLD.revision+1
 THEN RAISE EXCEPTION 'profile identity is immutable and revision must increase by one'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_profile_revision() FROM PUBLIC;
CREATE FUNCTION public.guard_customer_profile_key() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN RAISE EXCEPTION 'immutable profile owner'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_customer_profile_key() FROM PUBLIC;
CREATE TRIGGER guard_profile_revision BEFORE UPDATE ON public.customer_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_profile_revision();
CREATE TRIGGER guard_profile_key BEFORE UPDATE ON public.customer_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_customer_profile_key();

CREATE TABLE public.customer_contacts (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, customer_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
 role_label text CHECK(role_label IS NULL OR length(btrim(role_label)) BETWEEN 1 AND 120),
 phone text CHECK(phone IS NULL OR length(phone)<=40),
 email text CHECK(email IS NULL OR email ~ '^[^@\s]{1,64}@[^@\s]{1,190}$'),
 is_billing boolean NOT NULL DEFAULT false, is_primary boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id)
);
CREATE INDEX customer_contacts_customer ON public.customer_contacts(laboratory_id,customer_id);
CREATE TRIGGER guard_master_revision BEFORE UPDATE ON public.customer_contacts FOR EACH ROW EXECUTE FUNCTION public.guard_master_revision();

-- Configuración de la cuenta matriz / portal (vista interna). Sin las opciones contrarias a ACC-03.
CREATE TABLE public.customer_portal_settings (
 laboratory_id uuid NOT NULL, customer_id uuid NOT NULL,
 who_creates_orders text NOT NULL DEFAULT 'dentistas' CHECK(who_creates_orders IN ('dentistas','solo_clinica','ambos')),
 who_approves_charges text NOT NULL DEFAULT 'laboratorio' CHECK(who_approves_charges IN ('clinica','laboratorio','ambos')),
 visibility text[] NOT NULL DEFAULT ARRAY['ordenes']::text[]
  CHECK(visibility <@ ARRAY['ordenes','estado_cuenta','historial','tipos_trabajo','alertas']::text[]),
 billing_contact_id uuid,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,customer_id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,billing_contact_id) REFERENCES public.customer_contacts(laboratory_id,id)
);
CREATE TRIGGER guard_profile_revision BEFORE UPDATE ON public.customer_portal_settings FOR EACH ROW EXECUTE FUNCTION public.guard_profile_revision();
CREATE TRIGGER guard_profile_key BEFORE UPDATE ON public.customer_portal_settings FOR EACH ROW EXECUTE FUNCTION public.guard_customer_profile_key();

-- 4. Perfil y preferencias del dentista (1:1 con dentists).
CREATE TABLE public.dentist_profiles (
 laboratory_id uuid NOT NULL, dentist_id uuid NOT NULL,
 code text CHECK(code IS NULL OR code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
 specialty text CHECK(specialty IS NULL OR specialty IN ('prostodoncia','removible','implantologia','ortodoncia','endodoncia','general')),
 phone text CHECK(phone IS NULL OR length(phone)<=40),
 email text CHECK(email IS NULL OR email ~ '^[^@\s]{1,64}@[^@\s]{1,190}$'),
 preferred_channel text CHECK(preferred_channel IS NULL OR preferred_channel IN ('whatsapp','telefono','email','app')),
 classification text CHECK(classification IS NULL OR classification IN ('a','b','c','riesgo','nuevo')),
 preferences jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(preferences)='object' AND pg_column_size(preferences)<=16384),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,dentist_id),
 FOREIGN KEY(laboratory_id,dentist_id) REFERENCES public.dentists(laboratory_id,id)
);
CREATE UNIQUE INDEX dentist_profiles_code ON public.dentist_profiles(laboratory_id,code) WHERE code IS NOT NULL;
CREATE FUNCTION public.guard_dentist_profile_key() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN IF NEW.dentist_id IS DISTINCT FROM OLD.dentist_id THEN RAISE EXCEPTION 'immutable profile owner'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_dentist_profile_key() FROM PUBLIC;
CREATE TRIGGER guard_profile_revision BEFORE UPDATE ON public.dentist_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_profile_revision();
CREATE TRIGGER guard_profile_key BEFORE UPDATE ON public.dentist_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_dentist_profile_key();

-- 5. Notas internas y alertas CRM sobre clientes o dentistas. Solo alta (autor = sesión); una alerta puede
--    marcarse resuelta una sola vez. Nunca visibles en el portal.
CREATE TABLE public.crm_notes (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id), id uuid NOT NULL,
 entity text NOT NULL CHECK(entity IN ('cliente','dentista')), entity_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('nota','alerta')),
 severity text CHECK(severity IS NULL OR severity IN ('info','advertencia','critica')),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 4000),
 author_id uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 resolved_at timestamptz, resolved_by uuid,
 CHECK((kind='alerta')=(severity IS NOT NULL)),
 CHECK((resolved_at IS NULL)=(resolved_by IS NULL)), CHECK(kind='alerta' OR resolved_at IS NULL),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,author_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,resolved_by) REFERENCES public.users(laboratory_id,id)
);
CREATE INDEX crm_notes_entity ON public.crm_notes(laboratory_id,entity,entity_id,created_at DESC);
CREATE FUNCTION public.guard_crm_note() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.resolved_at IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.entity,NEW.entity_id,NEW.kind,NEW.severity,NEW.body,NEW.author_id,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.entity,OLD.entity_id,OLD.kind,OLD.severity,OLD.body,OLD.author_id,OLD.operation_id,OLD.created_at)
 THEN RAISE EXCEPTION 'crm notes are append-only; an alert is resolved once'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_crm_note() FROM PUBLIC;
CREATE TRIGGER guard_crm_note BEFORE UPDATE OR DELETE ON public.crm_notes FOR EACH ROW EXECUTE FUNCTION public.guard_crm_note();

-- 6. Rutas controladas de escritura sobre las tablas protegidas. Comprueban, bajo bloqueo, actor activo, permiso
--    dentistas.gestionar con alcance laboratorio y que la operación del actor está reservada por uno de los
--    comandos admitidos. La identidad (id, kind) nunca cambia; desactivar no borra ni reasigna órdenes.
CREATE FUNCTION public.require_command_authority_any(lab uuid,actor uuid,operation uuid,commands text[],permission text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cmd text;
BEGIN
 SELECT o.command INTO cmd FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.status IS NULL;
 IF cmd IS NULL OR NOT (cmd=ANY(commands)) THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 PERFORM public.require_command_authority(lab,actor,operation,cmd,permission);
END $$;
REVOKE ALL ON FUNCTION public.require_command_authority_any(uuid,uuid,uuid,text[],text) FROM PUBLIC;

CREATE FUNCTION public.crm_upsert_customer(actor uuid,operation uuid,target uuid,target_kind text,new_name text,make_active boolean)
RETURNS TABLE(created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); cur public.customers;
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista'],'dentistas.gestionar');
 IF target IS NULL OR target_kind NOT IN ('independent_dentist','clinic') OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 200 OR make_active IS NULL
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: cliente, tipo y nombre (1 a 200) obligatorios'; END IF;
 SELECT * INTO cur FROM public.customers c WHERE c.laboratory_id=lab AND c.id=target FOR UPDATE;
 IF NOT FOUND THEN
  INSERT INTO public.customers(laboratory_id,id,kind,display_name,active) VALUES(lab,target,target_kind,btrim(new_name),make_active);
  RETURN QUERY SELECT true;
 ELSE
  IF cur.kind<>target_kind THEN RAISE EXCEPTION 'TIPO_INMUTABLE: el tipo de cliente no cambia'; END IF;
  UPDATE public.customers c SET display_name=btrim(new_name),active=make_active WHERE c.laboratory_id=lab AND c.id=target;
  RETURN QUERY SELECT false;
 END IF;
END $$;

CREATE FUNCTION public.crm_upsert_dentist(actor uuid,operation uuid,target uuid,new_name text,make_active boolean)
RETURNS TABLE(created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista'],'dentistas.gestionar');
 IF target IS NULL OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 160 OR make_active IS NULL
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: dentista y nombre (1 a 160) obligatorios'; END IF;
 PERFORM 1 FROM public.dentists d WHERE d.laboratory_id=lab AND d.id=target FOR UPDATE;
 IF NOT FOUND THEN
  INSERT INTO public.dentists(laboratory_id,id,display_name,active) VALUES(lab,target,btrim(new_name),make_active);
  RETURN QUERY SELECT true;
 ELSE
  UPDATE public.dentists d SET display_name=btrim(new_name),active=make_active WHERE d.laboratory_id=lab AND d.id=target;
  RETURN QUERY SELECT false;
 END IF;
END $$;

CREATE FUNCTION public.crm_set_dentist_link(actor uuid,operation uuid,target_customer uuid,target_dentist uuid,make_active boolean)
RETURNS TABLE(changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); was boolean;
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista','vincularDentista'],'dentistas.gestionar');
 IF target_customer IS NULL OR target_dentist IS NULL OR make_active IS NULL THEN RAISE EXCEPTION 'DATOS_INVALIDOS: argumentos nulos'; END IF;
 PERFORM 1 FROM public.customers c WHERE c.laboratory_id=lab AND c.id=target_customer FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CLIENTE_INEXISTENTE'; END IF;
 PERFORM 1 FROM public.dentists d WHERE d.laboratory_id=lab AND d.id=target_dentist FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'DENTISTA_INEXISTENTE'; END IF;
 SELECT cd.active INTO was FROM public.customer_dentists cd WHERE cd.laboratory_id=lab AND cd.customer_id=target_customer AND cd.dentist_id=target_dentist FOR UPDATE;
 IF NOT FOUND THEN
  IF NOT make_active THEN RETURN QUERY SELECT false; RETURN; END IF;
  INSERT INTO public.customer_dentists(laboratory_id,customer_id,dentist_id,active) VALUES(lab,target_customer,target_dentist,true);
  RETURN QUERY SELECT true; RETURN;
 END IF;
 IF was IS DISTINCT FROM make_active THEN
  UPDATE public.customer_dentists cd SET active=make_active WHERE cd.laboratory_id=lab AND cd.customer_id=target_customer AND cd.dentist_id=target_dentist;
 END IF;
 RETURN QUERY SELECT was IS DISTINCT FROM make_active;
END $$;

DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['crm_upsert_customer(uuid,uuid,uuid,text,text,boolean)','crm_upsert_dentist(uuid,uuid,uuid,text,boolean)','crm_set_dentist_link(uuid,uuid,uuid,uuid,boolean)'] LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f);
 EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO innovatech_api',f);
END LOOP; END $$;

INSERT INTO public.commands(name) VALUES ('guardarCliente'),('guardarDentista'),('vincularDentista'),('guardarContactoCliente'),
 ('guardarPortalCliente'),('registrarNotaCrm'),('resolverAlertaCrm'),('guardarListaPrecios'),('guardarPrecio'),('guardarSegmento');

-- 7. Privilegios del runtime (src/privilegios/021_clientes.js).
GRANT SELECT,INSERT ON public.price_lists,public.price_list_items,public.customer_segments,public.customer_profiles,
 public.customer_contacts,public.customer_portal_settings,public.dentist_profiles,public.crm_notes TO innovatech_api;
GRANT UPDATE(code,name,is_default,active,revision) ON public.price_lists TO innovatech_api;
GRANT UPDATE(price,revision) ON public.price_list_items TO innovatech_api;
GRANT UPDATE(name,description,discount_pct,price_list_id,active,revision) ON public.customer_segments TO innovatech_api;
GRANT UPDATE(code,legal_name,status,address,phone,email,schedule,preferred_channels,segment_id,price_list_id,credit_days,credit_limit,site_id,zone_code,revision)
 ON public.customer_profiles TO innovatech_api;
GRANT UPDATE(name,role_label,phone,email,is_billing,is_primary,active,revision) ON public.customer_contacts TO innovatech_api;
GRANT UPDATE(who_creates_orders,who_approves_charges,visibility,billing_contact_id,revision) ON public.customer_portal_settings TO innovatech_api;
GRANT UPDATE(code,specialty,phone,email,preferred_channel,classification,preferences,revision) ON public.dentist_profiles TO innovatech_api;
GRANT UPDATE(resolved_at,resolved_by) ON public.crm_notes TO innovatech_api;
