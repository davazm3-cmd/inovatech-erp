WITH tablas AS (
  SELECT c.oid,c.xmin::text AS revision,c.relrowsecurity,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','f','m')
    AND c.relname NOT IN (
      'health_changes','history_changes','history_new_orders','unit_changes',
      'sessions','oidc_attempts','read_queries','read_query_items',
      -- Estado derivado de cortes P6. Sus cambios no alteran la fuente de
      -- negocio de Salud/Historial/Unidades y no llevan sus disparadores.
      'read_query_vectors','production_board_versions','production_board_private',
      'production_board_current','production_board_retired_versions',
      'production_board_state','production_board_covered_transactions')
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND a.atttypid='uuid'::regtype AND NOT a.attisdropped)),
  cobertura AS (SELECT t.oid,t.revision,t.relrowsecurity,t.relkind,g.xmin::text AS cambio,g.tgenabled,g.tgfoid,h.xmin::text AS truncado,h.tgenabled AS truncate_enabled,h.tgfoid AS truncate_function
    FROM tablas t LEFT JOIN pg_trigger g ON g.tgrelid=t.oid AND g.tgname='health_record_change'
    LEFT JOIN pg_trigger h ON h.tgrelid=t.oid AND h.tgname='health_record_truncate')
 SELECT current_setting('transaction_isolation') AS aislamiento,
   (extract(epoch FROM clock_timestamp())*1000)::text AS ahora_ms,
   pg_postmaster_start_time()::text AS instancia,(SELECT oid::text FROM pg_database WHERE datname=current_database()) AS base,
   pg_current_snapshot()::text AS snapshot,
   (SELECT h.transaction_id::text FROM public.health_changes h WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time() ORDER BY h.transaction_id DESC LIMIT 1) AS ultima_transaccion,
   coalesce((SELECT bool_and(coalesce(relkind='r' AND NOT relrowsecurity AND tgenabled='A' AND tgfoid='public.health_record_change()'::regprocedure
     AND truncate_enabled='A' AND truncate_function='public.health_record_change()'::regprocedure,false)) FROM cobertura),false) AS completa,
   (SELECT g.xmin::text FROM pg_trigger g WHERE g.tgrelid='public.health_changes'::regclass AND g.tgname='health_changes_immutable'
     AND g.tgenabled='A' AND g.tgfoid='public.health_changes_immutable()'::regprocedure) AS guarda,
   'public.health_changes'::regclass::oid::text AS registro,
   (SELECT c.relkind='r' AND NOT c.relrowsecurity AND has_table_privilege(c.oid,'SELECT') FROM pg_class c
     WHERE c.oid='public.health_changes'::regclass) AS registro_valido,
   (SELECT md5(string_agg(oid::text||':'||revision||':'||coalesce(cambio,'')||':'||coalesce(truncado,''),',' ORDER BY oid)) FROM cobertura) AS tablas,
   (SELECT md5(string_agg(c.oid::text||':'||c.xmin::text||':'||r.xmin::text,',' ORDER BY c.oid,r.oid)) FROM pg_class c
     JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_rewrite r ON r.ev_class=c.oid WHERE n.nspname='public') AS vistas,
   (SELECT md5(string_agg(p.oid::text||':'||p.xmin::text,',' ORDER BY p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS funciones;
