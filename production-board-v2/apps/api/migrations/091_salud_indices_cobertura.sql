-- Cobertura y frescura de Salud: recorrer solo las inspecciones aprobadas en
-- orden de UP y obtener el último instante sin descargar toda la historia.
-- Sin cambios a filtros, fórmulas ni privilegios.
CREATE INDEX quality_inspections_health_approved ON public.quality_inspections(laboratory_id,unit_id) WHERE outcome='aprobada';
CREATE INDEX piecework_versions_health_recent ON public.piecework_participation_versions(laboratory_id,created_at DESC);
CREATE INDEX inventory_consumptions_health_recent ON public.inventory_consumptions(laboratory_id,created_at DESC);
