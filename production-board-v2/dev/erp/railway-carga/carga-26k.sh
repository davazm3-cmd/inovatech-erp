#!/bin/sh
# Prueba de carga con un año sintético (26 000 órdenes, 100 por día laborable) dentro de Railway.
# Mismo protocolo que la corrida del Mac del 2026-11-18 (escalones 5/10/20/40, modo mixto), sin topes de memoria ni CPU.
# Uso dentro del servicio de carga: sh dev/erp/railway-carga/carga-26k.sh [generar|escalones|todo|jornada]   (resultados en /datos)
set -u
cd /app
D=/datos; mkdir -p $D
paso=${1:-todo}
pg() { psql -h 127.0.0.1 -p 55465 -d "$1" -v ON_ERROR_STOP=1 -Atc "$2"; }
if [ "$paso" = generar ] || [ "$paso" = todo ]; then
  echo "== generar $(date -u)"
  node dev/erp/entorno-prueba.mjs --caso vol26k_base --sin-servidores --conservar -- sh -c \
    "node dev/erp/volumen/generar.mjs --ordenes 26000 --procesos ${PROCESOS:-8} --abiertas 60 && node dev/erp/volumen/repartir.mjs --dias 365 --laborables" \
    > $D/generar.log 2>&1
  echo "generar salió $? $(date -u)"; tail -5 $D/generar.log
  pg innovatech_erp_local_test_vol26k_base "SELECT pg_size_pretty(pg_database_size(current_database())),(SELECT count(*) FROM orders)"
fi
if [ "$paso" = escalones ] || [ "$paso" = todo ]; then
  for N in ${ESCALONES:-5 10 20 40}; do
    echo "== escalón $N $(date -u)"
    node dev/erp/entorno-prueba.mjs --caso vol26k_u$N --sin-servidores -- sh -c \
      "node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_vol26k_base \
       && psql -h 127.0.0.1 -p 55465 -d postgres -Atc 'SELECT pg_stat_statements_reset()' >/dev/null \
       && ERP_COMPOSE_PROJECT=railway-rendimiento node dev/erp/volumen/verificar-concurrencia.mjs --usuarios $N --resultado $D/u$N.json \
          --modo mixto --rondas 3 --segundos 300 --pausa-ms 60000 --intervalo-escritura-ms 360000 \
          --primera-fria --primero-corte-produccion --preparar-cola --escrituras --perfil-cpu; s=\$?; \
       psql -h 127.0.0.1 -p 55465 -d postgres -Atc \"SELECT coalesce(json_agg(t),'[]') FROM (SELECT queryid::text,calls, \
         round(total_exec_time::numeric,1) AS total_ms,round(mean_exec_time::numeric,2) AS mean_ms,rows,left(query,300) AS query \
         FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 40) t\" > $D/u$N.pgss.json; exit \$s" \
      > $D/u$N.log 2>&1
    echo "escalón $N salió $? $(date -u)"
  done
  cp /private/tmp/*.cpuprofile $D/ 2>/dev/null || true
fi
if [ "$paso" = jornada ]; then
  # Jornada real de 60 min (docs/ERP-P7-USO-REAL-PLAN.md §2–§3, David 2026-11-19). Detalle en jornada-interna.sh.
  J=$D/jornada; mkdir -p $J
  echo "== jornada $(date -u)"
  node dev/erp/entorno-prueba.mjs --caso vol26k_jornada --sin-servidores --conservar -- \
    sh dev/erp/railway-carga/jornada-interna.sh $J > $J/jornada.log 2>&1
  echo "jornada salió $? $(date -u)"
fi
echo "== fin $(date -u)"
