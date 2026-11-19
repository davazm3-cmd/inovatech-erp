#!/bin/sh
# Punto 8 (David, 2026-11-19): la corrida sobrevive si el Mac se apaga o se corta `railway ssh`. Lanza el comando en una
# sesión propia (setsid + nohup), con su salida y su pid en la carpeta de resultados, que debe estar en un volumen de
# Railway. Los resultados quedan ahí hasta que bajar-resultados.sh los copia al Mac.
# Uso: sh dev/erp/railway-carga/lanzar-desacoplado.sh <carpeta> <nombre> <comando…>
set -eu
R=$1; N=$2; shift 2
case "$R" in /datos/*) ;; *) echo "la carpeta debe estar en el volumen /datos"; exit 2;; esac
mkdir -p "$R"
[ -e "$R/$N.pid" ] && kill -0 "$(cat "$R/$N.pid")" 2>/dev/null && { echo "$N ya corre (pid $(cat "$R/$N.pid"))"; exit 2; }
cd /app
setsid nohup "$@" > "$R/$N.log" 2>&1 < /dev/null &
echo $! > "$R/$N.pid"
echo "$N lanzado: pid $(cat "$R/$N.pid"), salida en $R/$N.log"
