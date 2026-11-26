#!/bin/sh
# Proceso principal del servicio de carga: túnel al PostgreSQL de Railway y realm de pruebas falso; luego espera.
# Las corridas se lanzan por `railway ssh` (ver LEEME.md).
set -eu
: "${PG_INTERNO:?falta PG_INTERNO (host privado del PostgreSQL del entorno)}"
mkdir -p /datos/h
socat TCP-LISTEN:55465,bind=127.0.0.1,fork,reuseaddr TCP:"$PG_INTERNO":5432 &
node /app/dev/erp/railway-carga/oidc-stub.mjs &
echo "carga lista: túnel 127.0.0.1:55465 -> $PG_INTERNO:5432; commit ${ERP_COMMIT:-?}"
exec sleep infinity
