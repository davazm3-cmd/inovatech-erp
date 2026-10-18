-- Transactional serialization witness for repeatable-read duplicate checks.
-- No business state or shared-service operation; runtime cannot access the table.
CREATE TABLE public.capture_duplicate_serialization(
 laboratory_id uuid NOT NULL,dentist_id uuid NOT NULL,patient_key text NOT NULL CHECK(char_length(patient_key)<=600),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,dentist_id,patient_key),
 FOREIGN KEY(laboratory_id,dentist_id)REFERENCES public.dentists(laboratory_id,id)
);
CREATE FUNCTION public.captura_serializar_duplicado(lab uuid,dentist uuid,patient text)RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF lab IS DISTINCT FROM public.single_laboratory()OR dentist IS NULL OR patient IS NULL OR char_length(patient)>600 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 -- After waiting for the advisory lock, a stale RR snapshot cannot update a
 -- witness committed since that snapshot: PostgreSQL raises40001. The existing
 -- command runner rolls back the complete attempt and opens a fresh snapshot.
 INSERT INTO public.capture_duplicate_serialization(laboratory_id,dentist_id,patient_key)VALUES(lab,dentist,patient)
 ON CONFLICT(laboratory_id,dentist_id,patient_key)DO UPDATE SET revision=capture_duplicate_serialization.revision+1;
END $$;
REVOKE ALL ON FUNCTION public.captura_serializar_duplicado(uuid,uuid,text)FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_serializar_duplicado(uuid,uuid,text)TO innovatech_api;
