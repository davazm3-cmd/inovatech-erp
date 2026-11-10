-- Importación de dentistas desde Excel (ARR-06, laboratorio y David 2026-11-09; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md §2).
-- La carga crea dentistas, sus vínculos con clínicas y, para el independiente, su cuenta propia, con las mismas funciones
-- controladas que el alta, bajo su propio comando `importarDentistas`: se registra el comando y se amplía la lista de
-- comandos que admiten crm_upsert_customer (213), crm_upsert_dentist y crm_set_dentist_link (021). Los cuerpos no cambian.
-- CREATE OR REPLACE conserva los permisos de las funciones. No crea tablas, datos ni valores de fábrica.
INSERT INTO public.commands(name) VALUES ('importarDentistas') ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.crm_upsert_customer(actor uuid,operation uuid,target uuid,target_kind text,new_name text,make_active boolean)
RETURNS TABLE(created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); cur public.customers;
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista','importarClientes','importarDentistas'],'dentistas.gestionar');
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

CREATE OR REPLACE FUNCTION public.crm_upsert_dentist(actor uuid,operation uuid,target uuid,new_name text,make_active boolean)
RETURNS TABLE(created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista','importarDentistas'],'dentistas.gestionar');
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

CREATE OR REPLACE FUNCTION public.crm_set_dentist_link(actor uuid,operation uuid,target_customer uuid,target_dentist uuid,make_active boolean)
RETURNS TABLE(changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); was boolean;
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista','vincularDentista','importarDentistas'],'dentistas.gestionar');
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
