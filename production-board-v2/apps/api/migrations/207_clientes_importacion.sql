-- Importación de clientes desde Excel (respuesta 25 del cuestionario de Captura, David 2026-10-22).
-- La carga crea clínicas con las mismas funciones controladas que el alta (crm_upsert_customer) bajo su propio comando
-- `importarClientes`: se registra el comando y se amplía la lista de comandos que la función admite. CREATE OR REPLACE
-- conserva los permisos de la función (021). No crea tablas, datos ni valores de fábrica.
INSERT INTO public.commands(name) VALUES ('importarClientes') ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.crm_upsert_customer(actor uuid,operation uuid,target uuid,target_kind text,new_name text,make_active boolean)
RETURNS TABLE(created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); cur public.customers;
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista','importarClientes'],'dentistas.gestionar');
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
