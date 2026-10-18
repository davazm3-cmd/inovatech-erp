-- R172–174: explicit native edit intent, distinct from private draft/conversion.
INSERT INTO public.commands(name) VALUES('editarCapturaOrden') ON CONFLICT DO NOTHING;
