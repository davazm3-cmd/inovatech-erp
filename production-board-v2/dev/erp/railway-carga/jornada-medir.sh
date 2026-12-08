#!/bin/sh
# DÍAS, HORAS Y DATOS FICTICIOS (David, 2026-12-07): se corre a cualquier hora y cualquier día reales. reanclar.mjs --al-reloj
# deja la copia en una mañana hábil de sus datos y el arnés mide con ese reloj ficticio; importa la velocidad con 26 000 órdenes.
# Repetición de la jornada 26k, paso 2 de 2, DESPUÉS del reinicio de pgcarga. Corre en el servicio generador; la API medida
# corre en carga bajo relevo-remoto.mjs (ver lanzar-desacoplado.sh). La base ya existe: no pasa por entorno-prueba.mjs
# (que la recrearía), así que fija aquí las mismas variables que el arnés y exige una base de prueba.
# AUTOR_LEE=1 (LIS-30, David 2026-11-21): cada escritor lee su lista tras escribir; esas lecturas se informan aparte.
# Uso: CASO=vol26k_jornada RELEVO_URL=http://carga.railway.internal:3199 RELEVO_CLAVE=… sh dev/erp/railway-carga/jornada-medir.sh $R
set -u
R=$1; mkdir -p "$R"
: "${CASO:?falta CASO}" "${RELEVO_URL:?falta RELEVO_URL}" "${RELEVO_CLAVE:?falta RELEVO_CLAVE}"
# P7_PHASE_TRACE=1: reparto por petición (SQL, espera del pool y armado) en la API medida. Viaja a la API de carga en el cuerpo
# de /arrancar (api-remota.mjs reenvía P7_*); sus líneas p7_phase_trace caen en el log del relevo. Faltó en la corrida del 2026-11-19.
export APP_ENV=desarrollo ERP_DB_NAME=innovatech_erp_local_test_$CASO ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 ERP_COMPOSE_PROJECT=railway-rendimiento \
  P7_PHASE_TRACE=1
DB=$ERP_DB_NAME
q() { psql -h 127.0.0.1 -p 55465 -d postgres -v ON_ERROR_STOP=1 -At "$@"; }
paso() { echo "== $1 $(date -u +%H:%M:%S)"; }
[ -e "$R/uso-real.json" ] && { echo "ya hay resultados en $R: no se sobrescriben"; exit 2; }
paso puerta-1; node dev/erp/volumen/puerta-certificado.mjs --salida "$R/puerta-1-medir.json" || exit 3
q -c 'SELECT pg_stat_statements_reset()' > /dev/null || exit 12
(
  while :; do
    q -F, -c "SELECT now(),count(*),count(*) FILTER (WHERE state='active'),count(*) FILTER (WHERE state LIKE 'idle in%'),
      count(*) FILTER (WHERE wait_event_type='Lock') FROM pg_stat_activity WHERE datname='$DB'" >> "$R/conexiones.csv"
    sleep 60
  done
) &
muestreo=$!
paso uso-real
node dev/erp/volumen/verificar-concurrencia.mjs --uso-real --horario 8-20 --api-remota "$RELEVO_URL" \
  --puerta-caliente dev/erp/railway-carga/referencia-caliente-20261118.json \
  --resultado "$R/uso-real.json" --modo mixto --primera-fria --pausa-ms 60000 --segundos 3600 --preparar-cola \
  --diagnostico-event-loop ${AUTOR_LEE:+--autor-lee}
s=$?
kill $muestreo
paso pgss
q -c "SELECT coalesce(json_agg(t),'[]') FROM (SELECT queryid::text,calls,round(total_exec_time::numeric,1) AS total_ms,
  round(mean_exec_time::numeric,2) AS mean_ms,rows,left(query,400) AS query FROM pg_stat_statements
  ORDER BY total_exec_time DESC LIMIT 60) t" > "$R/pgss.json"
paso puerta-1-final; node dev/erp/volumen/puerta-certificado.mjs --salida "$R/puerta-1-final.json"
paso auditoria
node apps/api/src/auditar-inventario.js > "$R/auditoria-inventario.txt" 2>&1; echo "auditoria salió $?" >> "$R/auditoria-inventario.txt"
paso fin
echo "$s" > "$R/salida.txt"
exit $s
