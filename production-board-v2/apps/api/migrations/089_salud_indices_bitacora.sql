-- Salud: las operaciones confirmadas sin marca de semilla se comprueban contra
-- su actor y operación, no recorriendo toda la bitácora por cada una.
-- No cambia el universo de auditoría ni concede privilegios nuevos.
CREATE INDEX operations_health_audit ON public.operations(laboratory_id,command,actor_id,operation_id)
 INCLUDE(created_at) WHERE status='confirmed' AND (result->>'semilla') IS DISTINCT FROM 'true';
CREATE INDEX audit_entries_health_operation ON public.audit_entries(laboratory_id,operation_id,actor_id);
