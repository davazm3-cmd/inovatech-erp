// $1 laboratory, $2 user. Private pending approvals intentionally do not require folio/submission.
export const CLINIC_APPROVAL_NOTICE_VISIBLE_SQL=`(n.kind NOT IN('captura.pedido_por_aprobar','captura.pedido_rechazado_clinica') OR EXISTS(
 SELECT 1 FROM capture_clinic_approval_notice_contexts m
 JOIN orders o ON(o.laboratory_id,o.id)=(m.laboratory_id,m.order_id)
 JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
 JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(m.laboratory_id,m.context_id,m.user_id)
 JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
 JOIN users u ON(u.laboratory_id,u.id)=(ctx.laboratory_id,ctx.user_id)
 WHERE m.laboratory_id=n.laboratory_id AND m.notification_id=n.id AND m.user_id=$2 AND ctx.active AND u.active AND cu.active AND ctx.customer_id=o.customer_id AND a.discarded_at IS NULL
 AND EXISTS(SELECT 1 FROM order_context_grants g WHERE g.laboratory_id=ctx.laboratory_id AND g.context_id=ctx.id AND g.permission='orders.read')
 AND EXISTS(SELECT 1 FROM customer_portal_settings ps WHERE ps.laboratory_id=cu.laboratory_id AND ps.customer_id=cu.id AND ps.capture_confirmed_at IS NOT NULL AND 'ordenes'=ANY(ps.visibility))
 AND((m.purpose='pendiente' AND ctx.kind='clinic_admin' AND EXISTS(SELECT 1 FROM order_clinic_approval_requests r WHERE r.laboratory_id=m.laboratory_id AND r.id=m.request_id AND NOT EXISTS(SELECT 1 FROM order_clinic_approvals d WHERE d.laboratory_id=r.laboratory_id AND d.request_id=r.id)))
 OR(m.purpose='rechazada' AND ctx.user_id=o.captured_by AND ctx.id=o.capture_context_id AND EXISTS(SELECT 1 FROM order_clinic_approvals d WHERE d.laboratory_id=m.laboratory_id AND d.request_id=m.request_id AND d.result='rechazada')
 AND((ctx.kind='clinic_staff' AND(NOT ctx.dentist_scope_restricted OR EXISTS(SELECT 1 FROM order_context_dentist_scope ds WHERE ds.laboratory_id=ctx.laboratory_id AND ds.context_id=ctx.id AND ds.dentist_id=h.requesting_dentist_id)) AND(NOT ctx.branch_scope_restricted OR EXISTS(SELECT 1 FROM order_context_branch_scope bs WHERE bs.laboratory_id=ctx.laboratory_id AND bs.context_id=ctx.id AND bs.branch_id=h.customer_branch_id)))
 OR(ctx.kind='clinic_dentist' AND ctx.dentist_id=h.requesting_dentist_id AND EXISTS(SELECT 1 FROM customer_dentists cd JOIN dentists dd ON(dd.laboratory_id,dd.id)=(cd.laboratory_id,cd.dentist_id) WHERE cd.laboratory_id=ctx.laboratory_id AND cd.customer_id=ctx.customer_id AND cd.dentist_id=ctx.dentist_id AND cd.active AND dd.active)))))))`;
