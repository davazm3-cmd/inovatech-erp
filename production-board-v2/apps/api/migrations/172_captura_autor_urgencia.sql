-- CA-129: quien marca urgente un trabajo es distinto de quien fija el porcentaje.
-- Los registros anteriores conservan NULL: no se atribuye su decisión a otra persona.
ALTER TABLE public.work_versions
 ADD COLUMN urgent_marked_by uuid,
 ADD CONSTRAINT work_versions_urgent_marked_by_fk
  FOREIGN KEY(laboratory_id,urgent_marked_by) REFERENCES public.users(laboratory_id,id),
 ADD CONSTRAINT work_versions_urgent_marked_only_when_urgent
  CHECK(urgent_marked_by IS NULL OR urgent IS TRUE);
CREATE INDEX work_versions_urgent_marked_by_fk_idx
 ON public.work_versions(laboratory_id,urgent_marked_by)
 WHERE urgent_marked_by IS NOT NULL;
