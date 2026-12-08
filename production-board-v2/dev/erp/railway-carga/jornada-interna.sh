#!/bin/sh
# DÍAS, HORAS Y DATOS FICTICIOS (David, 2026-12-07): se corre a cualquier hora y cualquier día reales. reanclar.mjs --al-reloj
# deja la copia en una mañana hábil de sus datos y el arnés mide con ese reloj ficticio; importa la velocidad con 26 000 órdenes.
# Hijo de entorno-prueba.mjs (caso vol26k_jornada) para la jornada real de 60 min en Railway. Ver carga-26k.sh jornada.
# Copia nueva de la base anual, estirada a 8:00–20:00; sondeos en frío de Salud y del tablero, cada uno con su API recién
# arrancada; estadísticas de consultas en cero; prueba de uso real (20 sesiones, 3600 s); top de consultas y auditoría.
set -u
J=$1; DB=innovatech_erp_local_test_vol26k_jornada
q() { psql -h 127.0.0.1 -p 55465 -d postgres -v ON_ERROR_STOP=1 -At "$@"; }
paso() { echo "== $1 $(date -u +%H:%M:%S)"; }
paso clonar;  node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_vol26k_base || exit 10
paso reanclar; node dev/erp/volumen/reanclar.mjs --al-reloj --horario 8-20 > "$J/reanclar.json" || exit 11
paso frio-salud;   node dev/erp/railway-carga/sondeo-frio.mjs salud   > "$J/frio-salud.json"   || echo "sondeo salud falló $?"
paso frio-tablero; node dev/erp/railway-carga/sondeo-frio.mjs tablero > "$J/frio-tablero.json" || echo "sondeo tablero falló $?"
q -c 'SELECT pg_stat_statements_reset()' > /dev/null || exit 12
# Conexiones de la copia, una muestra por minuto (no hay docker stats en Railway).
(
  while :; do
    q -F, -c "SELECT now(),count(*),count(*) FILTER (WHERE state='active'),count(*) FILTER (WHERE state LIKE 'idle in%'),
      count(*) FILTER (WHERE wait_event_type='Lock') FROM pg_stat_activity WHERE datname='$DB'" >> "$J/conexiones.csv"
    sleep 60
  done
) &
muestreo=$!
paso uso-real
ERP_COMPOSE_PROJECT=railway-rendimiento node dev/erp/volumen/verificar-concurrencia.mjs --uso-real --horario 8-20 \
  --resultado "$J/uso-real.json" --modo mixto --primera-fria --pausa-ms 60000 --segundos 3600 --preparar-cola \
  --diagnostico-event-loop
s=$?
kill $muestreo
paso pgss
q -c "SELECT coalesce(json_agg(t),'[]') FROM (SELECT queryid::text,calls,round(total_exec_time::numeric,1) AS total_ms,
  round(mean_exec_time::numeric,2) AS mean_ms,rows,left(query,400) AS query FROM pg_stat_statements
  ORDER BY total_exec_time DESC LIMIT 60) t" > "$J/pgss.json"
paso auditoria
node apps/api/src/auditar-inventario.js > "$J/auditoria-inventario.txt" 2>&1; echo "auditoria salió $?" >> "$J/auditoria-inventario.txt"
paso fin
exit $s
