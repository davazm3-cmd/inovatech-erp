-- CA-027: la invitación de una persona del laboratorio puede proponer la recepción global, como propone sus roles.
-- Al aceptarla (accept_user_invitation de 057 pasa la invitación a «vinculada»), este disparador crea el contexto de
-- recepción con sus grants en la misma transacción, igual que admin_set_global_reception (175). Si falla, se revierte
-- también el vínculo. Una invitación del portal nunca propone recepción global.
ALTER TABLE public.user_invitations ADD COLUMN proposed_global_reception boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.capture_activate_reception_invitation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid;context_key uuid:=gen_random_uuid();
BEGIN
 IF NEW.status<>'vinculada' OR OLD.status='vinculada' OR NOT NEW.proposed_global_reception THEN RETURN NEW; END IF;
 lab:=public.single_laboratory();
 IF NEW.laboratory_id<>lab OR NEW.linked_user_id IS NULL
  OR EXISTS(SELECT 1 FROM public.capture_portal_invitation_intents WHERE laboratory_id=lab AND invitation_id=NEW.id)
 THEN RAISE EXCEPTION 'INVITACION_INVALIDA: recepción global incoherente'; END IF;
 INSERT INTO public.order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty,active)
  VALUES(lab,context_key,NEW.linked_user_id,'lab_staff',NULL,NULL,'reception',true);
 INSERT INTO public.order_context_grants(laboratory_id,context_id,permission)
  VALUES(lab,context_key,'orders.create'),(lab,context_key,'orders.read');
 INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),NEW.invited_by,NULL,'captura','contexto_recepcion',context_key,'recepcion_global_asignada',
   jsonb_build_object('user_id',NEW.linked_user_id,'invitation_id',NEW.id,'reason','Propuesta en la invitación'));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_activate_reception_invitation() FROM PUBLIC;
CREATE TRIGGER capture_activate_reception_invitation AFTER UPDATE OF status ON public.user_invitations
 FOR EACH ROW EXECUTE FUNCTION public.capture_activate_reception_invitation();
