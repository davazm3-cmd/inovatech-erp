-- CA-027: asignación administrativa explícita de recepción global.
-- El contexto y sus grants se crean solo mediante esta función controlada.
INSERT INTO public.commands(name) VALUES ('asignarRecepcionGlobal') ON CONFLICT DO NOTHING;

-- No se recicla la identidad de un contexto. Desactivar conserva órdenes y operaciones históricas.
CREATE UNIQUE INDEX order_contexts_one_global_reception_per_user
 ON public.order_contexts(laboratory_id,user_id)
 WHERE kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception';

CREATE FUNCTION public.admin_set_global_reception(actor uuid,operation uuid,target uuid,want_active boolean,why text)
RETURNS TABLE(context_id uuid,changed boolean,active boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();who public.users%ROWTYPE;context public.order_contexts%ROWTYPE;did_change boolean:=false;context_key uuid;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'asignarRecepcionGlobal','configuracion.usuarios');
 IF target IS NULL OR want_active IS NULL OR why IS NULL OR length(btrim(why)) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: usuario, estado y motivo obligatorios';END IF;
 IF actor=target THEN RAISE EXCEPTION 'AUTOMODIFICACION_NO_PERMITIDA: contexto propio';END IF;
 SELECT * INTO who FROM public.users u WHERE u.laboratory_id=lab AND u.id=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'USUARIO_INEXISTENTE: usuario ajeno al laboratorio';END IF;
 IF who.system_kind IS NOT NULL THEN RAISE EXCEPTION 'USUARIO_SISTEMA: cuenta del planificador';END IF;
 IF want_active AND NOT who.active THEN RAISE EXCEPTION 'DATOS_INVALIDOS: reactive primero al usuario';END IF;
 SELECT * INTO context FROM public.order_contexts c WHERE c.laboratory_id=lab AND c.user_id=target
  AND c.kind='lab_staff' AND c.customer_id IS NULL AND c.capture_duty='reception' FOR UPDATE;
 IF context.id IS NULL THEN
  IF NOT want_active THEN RETURN QUERY SELECT NULL::uuid,false,false;RETURN;END IF;
  context_key:=gen_random_uuid();
  INSERT INTO public.order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty,active)
   VALUES(lab,context_key,target,'lab_staff',NULL,NULL,'reception',true);
  INSERT INTO public.order_context_grants(laboratory_id,context_id,permission)
   VALUES(lab,context_key,'orders.create'),(lab,context_key,'orders.read');
  did_change:=true;
 ELSE
  context_key:=context.id;
  IF NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=lab AND g.context_id=context_key AND g.permission='orders.create')
   OR NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=lab AND g.context_id=context_key AND g.permission='orders.read')
  THEN RAISE EXCEPTION 'DATOS_INVALIDOS: contexto de recepción sin grants de captura';END IF;
  IF context.active IS DISTINCT FROM want_active THEN
   UPDATE public.order_contexts SET active=want_active WHERE laboratory_id=lab AND id=context_key;
   did_change:=true;
  END IF;
 END IF;
 IF did_change THEN
  UPDATE public.users SET auth_revision=auth_revision+1 WHERE laboratory_id=lab AND id=target;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
   VALUES(lab,gen_random_uuid(),actor,operation,'captura','contexto_recepcion',context_key,
    CASE WHEN want_active THEN 'recepcion_global_asignada' ELSE 'recepcion_global_retirada' END,
    jsonb_build_object('user_id',target,'reason',btrim(why)));
 END IF;
 RETURN QUERY SELECT context_key,did_change,want_active;
END $$;
REVOKE ALL ON FUNCTION public.admin_set_global_reception(uuid,uuid,uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_global_reception(uuid,uuid,uuid,boolean,text) TO innovatech_api;
