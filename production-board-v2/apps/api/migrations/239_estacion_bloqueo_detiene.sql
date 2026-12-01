-- DEC-4 (David, 2026-11-30 y 2026-12-01): cada estación elige si el bloqueo de un equipo suyo «Detiene» (true) o «Solo avisa» (false).
-- Sin valor de fábrica: NULL = sin elegir, y la estación no detiene. Aditiva; sin datos de ejemplo.
ALTER TABLE public.stations ADD COLUMN block_stops boolean;
GRANT UPDATE(block_stops) ON public.stations TO innovatech_api;
