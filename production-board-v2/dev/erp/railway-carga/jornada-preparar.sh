#!/bin/sh
# DÍAS, HORAS Y DATOS FICTICIOS (David, 2026-12-07): se corre a cualquier hora y cualquier día reales. reanclar.mjs --al-reloj
# deja la copia en una mañana hábil de sus datos y el arnés mide con ese reloj ficticio; importa la velocidad con 26 000 órdenes.
# Repetición de la jornada 26k, paso 1 de 2 (opción 2 de David, 2026-11-19): copia y reanclaje, ANTES de reiniciar pgcarga.
# Hijo de entorno-prueba.mjs --conservar en el servicio carga:
#   node dev/erp/entorno-prueba.mjs --caso $CASO --sin-servidores --conservar -- sh dev/erp/railway-carga/jornada-preparar.sh $R
# El reanclaje ya no toca las guardas (reanclar.mjs); la puerta 1 comprueba aquí el certificado y se repite en medir.
set -u
R=$1; mkdir -p "$R"
paso() { echo "== $1 $(date -u +%H:%M:%S)"; }
paso clonar;   node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_vol26k_base || exit 10
paso reanclar; node dev/erp/volumen/reanclar.mjs --al-reloj --horario 8-20 > "$R/reanclar.json" || exit 11
paso puerta-1; node dev/erp/volumen/puerta-certificado.mjs --salida "$R/puerta-1-preparar.json" || exit 3
paso fin
