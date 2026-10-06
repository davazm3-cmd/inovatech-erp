#!/bin/bash
# Pila PROPIA del ensayo manual (perfil h021-review): PostgreSQL 55437, Keycloak 58085, API 3104, Vite 3004 (127.0.0.1).
#   dev/ensayo-piloto/ensayo.sh arrancar | cerrar | estado
# arrancar: comprueba puertos libres, levanta el proyecto compose propio, migra, siembra, prepara fixtures sintéticos y
#           arranca API (sin dispatcher) y Vite en segundo plano. cerrar: detiene API y Vite (verificados por línea de
#           órdenes) y hace `down` SIN -v. No toca servicios de otras sesiones.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)";PB="$(cd "$DIR/../.." && pwd)";cd "$PB" || exit 2
PROJ="${ENSAYO_PROYECTO:-innovatech-ensayo-piloto}";C=dev/compose.h021-review.yml
NODE="${ENSAYO_NODE_BIN:-$(dirname "$(command -v node)")}";RUN="${TMPDIR:-/tmp}/innovatech-ensayo-piloto";mkdir -p "$RUN"
ENVV=(env -i HOME="$HOME" PATH="$NODE:/usr/local/bin:/usr/bin:/bin" APP_MODE=local-synthetic APP_PROFILE=h021-review)
listener(){ lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null | head -1; }
stopport(){ pid=$(listener "$1");[ -z "$pid" ] && { echo "puerto $1 libre";return 0; }
 cmd=$(ps -o command= -p "$pid");case "$cmd" in *"$2"*) kill "$pid";for i in $(seq 1 20);do [ -z "$(listener "$1")" ] && break;sleep 0.3;done;echo "detenido $1 (pid $pid)";; *) echo "NO PROPIO en $1: no se toca";return 1;; esac; }
case "${1:-}" in
 arrancar)
  for p in 3004 3104 55437 58085; do [ -n "$(listener $p)" ] && { echo "puerto $p ocupado: no se arranca";exit 1; }; done
  docker compose -p "$PROJ" -f "$C" up -d --wait || exit 1
  "${ENVV[@]}" node apps/api/src/migrate.js && "${ENVV[@]}" node apps/api/src/seed.js && "${ENVV[@]}" node dev/ensayo-piloto/preparar.mjs || exit 1
  nohup "${ENVV[@]}" node dev/ensayo-piloto/lanzar-api.mjs > "$RUN/api.log" 2>&1 &
  (cd apps/web && nohup "${ENVV[@]}" node ../../node_modules/vite/bin/vite.js > "$RUN/web.log" 2>&1 &)
  for i in $(seq 1 60); do [ -n "$(listener 3104)" ] && [ -n "$(listener 3004)" ] && break; sleep 0.5; done
  echo "Ensayo listo: http://127.0.0.1:3004  (API 3104 pid $(listener 3104), Vite pid $(listener 3004); registros en $RUN)";;
 cerrar)
  stopport 3104 dev/ensayo-piloto/lanzar-api.mjs;stopport 3004 vite/bin/vite.js
  docker compose -p "$PROJ" -f "$C" down;echo "Pila cerrada (volumen ${PROJ}_orders-postgres conservado)";;
 estado)
  echo "API: $(listener 3104)  Vite: $(listener 3004)";docker ps --filter label=com.docker.compose.project="$PROJ" --format '{{.Names}} {{.Status}}';;
 *) echo "uso: $0 arrancar|cerrar|estado";exit 2;;
esac
