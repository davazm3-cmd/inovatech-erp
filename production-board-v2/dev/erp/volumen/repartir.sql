-- Reparte en el tiempo el volumen generado (H-21; mismo método que a7/backdate.sql de la auditoría del 2026-10-06). SOLO en una
-- base de prueba del arnés (marca «entorno-prueba»): dev/erp/volumen/repartir.mjs lo comprueba antes y fija volumen.t0 (alta de
-- la primera orden generada) y volumen.periodo (p. ej. '365 days').
-- La k-ésima orden generada (por submitted_at) pasa a ahora − periodo × (1 − k/N); todo instante intermedio se interpola entre
-- las dos órdenes vecinas (así el tiempo muerto entre lotes no deja huecos). Las columnas date de cada fila se desplazan los
-- mismos días que su columna de referencia. --semilla-anterior desplaza también la apertura antes del año generado.
-- session_replication_role=replica omite disparadores normales mientras se reescriben fechas sintéticas;
-- las marcas inmutables y productores ALWAYS permanecen activos.
SET session_replication_role = replica;
SET statement_timeout = 0;
CREATE TEMP TABLE volumen_bp AS
  WITH habiles AS (SELECT array_agg(d ORDER BY d) AS dias FROM (
    SELECT d::date AS d FROM generate_series((clock_timestamp() AT TIME ZONE current_setting('volumen.zona'))::date-520,
      (clock_timestamp() AT TIME ZONE current_setting('volumen.zona'))::date,interval '1 day') d
    WHERE extract(isodow FROM d)<=5 ORDER BY d DESC LIMIT 260) h),
  g AS (SELECT submitted_at AS o, row_number() OVER (ORDER BY submitted_at, id) AS k, count(*) OVER () AS n
             FROM orders WHERE submitted_at >= current_setting('volumen.primera_orden')::timestamptz)
  SELECT o, CASE WHEN current_setting('volumen.laborables')='true' THEN
    ((h.dias[((k-1)*260/n+1)::int]::timestamp+interval '8 hours'
      +interval '8 hours'*(((k-1)*260%n)::double precision/n)) AT TIME ZONE current_setting('volumen.zona'))
    ELSE clock_timestamp() - current_setting('volumen.periodo')::interval * (1 - k::double precision / n) END AS n FROM g CROSS JOIN habiles h
  UNION ALL SELECT clock_timestamp() + interval '1 second', clock_timestamp() + interval '1 second';
-- La recepción inicial y su operación preceden al alta; también deben anteceder
-- al consumo después del reparto. No tocar la semilla anterior a esta operación.
INSERT INTO volumen_bp SELECT current_setting('volumen.t0')::timestamptz,min(n)-interval '1 second'
 FROM volumen_bp HAVING current_setting('volumen.t0')::timestamptz<min(o);
CREATE INDEX ON volumen_bp(o);
ANALYZE volumen_bp;
CREATE FUNCTION pg_temp.volumen_f(t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $f$
  SELECT CASE WHEN t IS NULL THEN t
    WHEN t < current_setting('volumen.t0')::timestamptz THEN
      CASE WHEN current_setting('volumen.semilla_anterior')='true' THEN
        t+(SELECT n-o FROM volumen_bp WHERE o=current_setting('volumen.t0')::timestamptz ORDER BY n LIMIT 1) ELSE t END
    ELSE coalesce((
    SELECT b1.n + (t - b1.o) * (extract(epoch FROM (b2.n - b1.n)) / greatest(extract(epoch FROM (b2.o - b1.o)), 0.000001))
    FROM (SELECT o, n FROM volumen_bp WHERE o <= t ORDER BY o DESC LIMIT 1) b1
    CROSS JOIN LATERAL (SELECT o, n FROM volumen_bp WHERE o > b1.o ORDER BY o LIMIT 1) b2), t) END
$f$;
DO $$
DECLARE r record; t0 timestamptz := current_setting('volumen.t0')::timestamptz; sets text; cond text; ref text; n bigint;
BEGIN
 FOR r IN SELECT c.relname,
     array_agg(a.attname::text ORDER BY a.attnum) FILTER (WHERE a.atttypid='timestamptz'::regtype) ts,
     array_agg(a.attname::text ORDER BY a.attnum) FILTER (WHERE a.atttypid='date'::regtype) ds
   FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
   WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname NOT IN ('sessions','schema_migrations','laboratory_context','read_queries','read_query_items','production_board_versions','read_versions','read_version_items','health_changes','history_changes','history_change_days','unit_changes','innovatech_database_identity')
   GROUP BY c.relname
 LOOP
   CONTINUE WHEN r.ts IS NULL;
   ref := CASE WHEN 'created_at'=ANY(r.ts) THEN 'created_at' ELSE r.ts[1] END;
   SELECT string_agg(format('%I = pg_temp.volumen_f(%I)', x, x), ', ') INTO sets FROM unnest(r.ts) x;
   IF r.ds IS NOT NULL THEN
     SELECT sets || ', ' || string_agg(format('%I = CASE WHEN %I IS NOT NULL AND (%I >= %L OR current_setting(''volumen.semilla_anterior'')=''true'') THEN %I + ((pg_temp.volumen_f(%I) AT TIME ZONE current_setting(''volumen.zona''))::date - (%I AT TIME ZONE current_setting(''volumen.zona''))::date) ELSE %I END', d, ref, ref, t0, d, ref, ref, d), ', ')
       INTO sets FROM unnest(r.ds) d;
   END IF;
   SELECT string_agg(format('%I >= %L', x, t0), ' OR ') INTO cond FROM unnest(r.ts) x;
   IF current_setting('volumen.semilla_anterior')='true' THEN cond:='true'; END IF;
   EXECUTE format('UPDATE public.%I SET %s WHERE %s', r.relname, sets, cond);
   GET DIAGNOSTICS n = ROW_COUNT;
   IF n > 0 THEN RAISE NOTICE '% filas en %', n, r.relname; END IF;
 END LOOP;
END $$;
RESET session_replication_role;
