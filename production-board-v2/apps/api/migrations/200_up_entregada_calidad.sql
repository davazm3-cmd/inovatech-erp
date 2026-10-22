-- 200 · Una UP entregada tiene calidad aprobada (hoja de ruta, paso 8: «ninguna orden llega a Entrega sin inspección
-- aprobada»). La API ya lo impide (solo entrega UP «lista», y «lista» exige aprobada por el CHECK de 022), pero la base
-- aceptaba un UPDATE directo a «entregada» con calidad pendiente o rechazada. Ninguna ruta cambia la calidad de una UP
-- entregada: la inspección exige la UP en Calidad y el regreso no aplica a entregadas. Número 200: 195–199 los reserva Captura.
ALTER TABLE public.production_units
 ADD CONSTRAINT production_units_entregada_calidad CHECK(status<>'entregada' OR quality_status='aprobada');
