-- Tipo de cliente «laboratorio» (laboratorio, 2026-11-24, COB-03; David, 2026-11-28, CX-09, opción A): permite segmentar a los
-- clientes entre odontólogos y laboratorios (hay odontólogos con fresadora que solo piden el diseño). Es una cuenta propia como
-- la del dentista independiente; no trae lista de precios ni segmento de precio propios (no revive lo retirado en 231 y 232).
ALTER TABLE public.customers DROP CONSTRAINT customers_kind_check;
ALTER TABLE public.customers ADD CONSTRAINT customers_kind_check CHECK(kind IN ('independent_dentist','clinic','laboratorio'));

-- Misma función que 221 (cuerpo sin cambios salvo el tipo admitido); CREATE OR REPLACE conserva sus permisos.
CREATE OR REPLACE FUNCTION public.crm_upsert_customer(actor uuid,operation uuid,target uuid,target_kind text,new_name text,make_active boolean)
RETURNS TABLE(created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); cur public.customers;
BEGIN
 PERFORM public.require_command_authority_any(lab,actor,operation,ARRAY['guardarCliente','guardarDentista','importarClientes','importarDentistas'],'dentistas.gestionar');
 IF target IS NULL OR target_kind NOT IN ('independent_dentist','clinic','laboratorio') OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 200 OR make_active IS NULL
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
