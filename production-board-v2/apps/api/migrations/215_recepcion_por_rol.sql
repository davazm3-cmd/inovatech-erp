-- Captura por rol (David, 2026-10-23): toda persona del laboratorio cuyo rol o concesión directa tenga `ordenes.crear`
-- captura para cualquier cliente, sin asignar aparte la recepción global (175/188). Su contexto de recepción nace la
-- primera vez que la API lista sus contextos (GET /order-contexts) y lo reactiva si estaba retirado. Sin `ordenes.crear`
-- el contexto no habilita captura: la API exige el permiso del laboratorio en cada alta (CA-027), así que quitar el rol
-- basta para retirar la captura.
CREATE FUNCTION public.capture_ensure_role_reception(actor uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory();who public.users%ROWTYPE;context public.order_contexts%ROWTYPE;context_key uuid;
BEGIN
 SELECT * INTO who FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor;
 IF NOT FOUND OR NOT who.active OR who.system_kind IS NOT NULL THEN RETURN NULL; END IF;
 -- La autoridad se comprueba aquí, no en quien llama: rol o concesión directa del laboratorio.
 IF NOT EXISTS(
   SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission='ordenes.crear' AND g.scope='laboratorio'
   UNION ALL
   SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
    WHERE ur.laboratory_id=lab AND ur.user_id=actor AND rp.permission='ordenes.crear' AND rp.scope='laboratorio')
 THEN RETURN NULL; END IF;
 -- Una cuenta del portal de clientes nunca recibe captura del laboratorio (173 ya le impide roles y concesiones internas).
 IF EXISTS(SELECT 1 FROM public.capture_portal_lifecycle p JOIN public.order_contexts c ON (c.laboratory_id,c.id)=(p.laboratory_id,p.context_id)
   WHERE p.laboratory_id=lab AND c.user_id=actor) THEN RETURN NULL; END IF;
 SELECT * INTO context FROM public.order_contexts c WHERE c.laboratory_id=lab AND c.user_id=actor
  AND c.kind='lab_staff' AND c.customer_id IS NULL AND c.capture_duty='reception' FOR UPDATE;
 IF context.id IS NOT NULL AND context.active THEN RETURN context.id; END IF;
 IF context.id IS NULL THEN
  context_key:=gen_random_uuid();
  INSERT INTO public.order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty,active)
   VALUES(lab,context_key,actor,'lab_staff',NULL,NULL,'reception',true);
 ELSE
  context_key:=context.id;
  UPDATE public.order_contexts SET active=true WHERE laboratory_id=lab AND id=context_key;
 END IF;
 INSERT INTO public.order_context_grants(laboratory_id,context_id,permission)
  VALUES(lab,context_key,'orders.create'),(lab,context_key,'orders.read') ON CONFLICT DO NOTHING;
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),actor,NULL,'captura','contexto_recepcion',context_key,'recepcion_global_asignada',
   jsonb_build_object('user_id',actor,'reason','Por su rol: ordenes.crear'));
 RETURN context_key;
END $$;
REVOKE ALL ON FUNCTION public.capture_ensure_role_reception(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_ensure_role_reception(uuid) TO innovatech_api;

-- La asignación y el retiro manuales (175) y la propuesta en la invitación (188) dejan de usarse: el rol decide.
REVOKE EXECUTE ON FUNCTION public.admin_set_global_reception(uuid,uuid,uuid,boolean,text) FROM innovatech_api;
