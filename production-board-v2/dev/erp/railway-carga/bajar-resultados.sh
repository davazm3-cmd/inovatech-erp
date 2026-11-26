#!/bin/sh
# En el Mac: copia cada N segundos la carpeta de resultados de un servicio de Railway a la carpeta fija del Mac (nunca a una
# temporal). Si el Mac se apaga, los resultados siguen en el volumen de Railway; al volver se relanza y completa la copia.
# Usa solo el HOME aislado y su llave (no ~/.ssh, que es de otra cuenta).
# Uso: sh bajar-resultados.sh <servicio> <carpeta en Railway> <carpeta fija del Mac> [segundos=300]
set -u
S=$1; R=$2; DEST=$3; CADA=${4:-300}
case "$DEST" in "/Users/dav/Documents/APPS IA/inovatech-resultados-rendimiento/"*) ;; *) echo "destino fuera de la carpeta fija"; exit 2;; esac
H=/Users/dav/.config/railway-inovatech-home
mkdir -p "$DEST"
while :; do
  HOME=$H RAILWAY_CALLER=skill:use-railway@1.6.1 RAILWAY_AGENT_SESSION=carga26k-20261118 railway ssh -i $H/.ssh/id_ed25519 \
    --project 12d066fd-d400-4c6d-b3bf-e662475ea46f --service "$S" --environment rendimiento -- sh -c "tar -C '$R' -cf - . | base64" \
    | base64 -d | tar -C "$DEST" -xf - && echo "copiado $(date -u +%H:%M:%S)" || echo "copia falló $(date -u +%H:%M:%S)"
  [ -e "$DEST/salida.txt" ] && { echo "corrida terminada: copia final hecha"; exit 0; }
  sleep "$CADA"
done
