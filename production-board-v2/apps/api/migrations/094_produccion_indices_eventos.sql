-- Lecturas por UP: solo regresos y último técnico, sin recorrer eventos que no aplican.
-- No guarda proyecciones nuevas ni cambia estados o comandos de producción.
CREATE INDEX production_unit_events_returns ON public.production_unit_events(laboratory_id,unit_id)
 WHERE type='regreso';
CREATE INDEX production_unit_events_technician ON public.production_unit_events(laboratory_id,unit_id,seq DESC)
 INCLUDE(technician_staff_id) WHERE technician_staff_id IS NOT NULL;
