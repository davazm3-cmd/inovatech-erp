#!/bin/sh
# Gancho Stop de Claude Code (.claude/settings.json): antes de que una sesión dé por terminado su turno, corre lint, build
# y las pruebas sin base (npm test, que leen el build) si el código cambió desde la última vez que pasaron. Si fallan,
# devuelve la salida a Claude (código 2) para que corrija o lo reporte. No sustituye npm run verificar (gancho pre-push)
# ni las suites del arnés.
#
# - Solo mira código: production-board-v2 sin docs/, .github/workflows y .githooks. Un cambio solo documental no corre nada.
# - Guarda la huella del último resultado en el directorio de Git de este worktree (no se versiona).
# - Sobre una misma huella avisa una sola vez: si Claude termina de nuevo sin cambiar código, lo deja terminar. Así una
#   sesión de revisión, o una falla ajena a la tarea, se reporta en lugar de entrar en bucle.
raiz="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$raiz" ] || exit 0
cd "$raiz" 2>/dev/null || exit 0
dir=production-board-v2
[ -f "$dir/package.json" ] || exit 0
# Las pruebas crean repositorios desechables: sin variables de Git heredadas (incidente del 2026-11-22, .githooks/pre-push).
unset $(git rev-parse --local-env-vars)

# Node 22 (.nvmrc): si el de la sesión es otro y hay nvm, se usa el del proyecto.
if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" != 22 ] && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null 2>&1 && nvm use 22 >/dev/null 2>&1
fi
node_mayor=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)
# La huella cubre el código y el entorno (versión de Node y dependencias instaladas): arreglar el entorno tras un aviso
# «No ejecutada» cambia la huella y la verificación vuelve a correr.
huella=$({
  echo "node $node_mayor"
  git hash-object -- "$dir/node_modules/.package-lock.json" 2>/dev/null || echo sin-dependencias
  git ls-tree HEAD "$dir/" .github/workflows/ .githooks/ 2>/dev/null | grep -v "$dir/docs\$"
  git diff HEAD -- "$dir" .github/workflows .githooks ":(exclude)$dir/docs"
  git ls-files -o --exclude-standard -- "$dir" .github/workflows .githooks ":(exclude)$dir/docs" | while IFS= read -r f; do
    printf '%s ' "$f"; git hash-object -- "$f" 2>/dev/null || echo borrado
  done
} | git hash-object --stdin)
estado="$(git rev-parse --absolute-git-dir)/claude-verificar-al-terminar"
# Dos líneas: la última huella aprobada y la última avisada. Cualquiera de las dos deja terminar sin correr nada.
grep -qx -e "ok $huella" -e "aviso $huella" "$estado" 2>/dev/null && exit 0
anotar() { # $1 = ok | aviso: sustituye solo su línea
  otra=$(grep -v "^$1 " "$estado" 2>/dev/null)
  { [ -n "$otra" ] && echo "$otra"; echo "$1 $huella"; } > "$estado"
}

avisar() { # $1 = motivo; el resto de la explicación ya está en stderr
  anotar aviso
  {
    echo "[verificar-al-terminar] $1"
    echo "Si la falla viene de tu cambio, corrígela sin desactivar pruebas ni rebajar reglas (AGENTS.md, §Verificación)."
    echo "Si ya fallaba antes, o corregirla queda fuera de tu tarea o de tu rol, no la corrijas: repórtala a David como"
    echo "fallida o no ejecutada, con esta salida. Este aviso no se repite mientras el código no cambie."
  } >&2
  exit 2
}

[ "$node_mayor" = 22 ] || avisar "No ejecutada: hace falta Node 22 (.nvmrc) y la sesión no lo tiene."
[ -d "$dir/node_modules" ] || avisar "No ejecutada: faltan dependencias. Desde $dir: npm ci --ignore-scripts --no-audit --no-fund"

salida=$(mktemp "${TMPDIR:-/tmp}/verificar-al-terminar.XXXXXX") || exit 0
trap 'rm -f "$salida"' EXIT
cd "$dir" || exit 0
if ! npm run lint >"$salida" 2>&1 </dev/null; then
  tail -n 80 "$salida" >&2
  avisar "Fallida: npm run lint (arriba, sus últimas 80 líneas)."
fi
if ! npm run build >"$salida" 2>&1 </dev/null; then
  tail -n 60 "$salida" >&2
  avisar "Fallida: npm run build (arriba, sus últimas 60 líneas)."
fi
if ! npm test >"$salida" 2>&1 </dev/null; then
  # La salida es TAP: se muestran las pruebas fallidas con su detalle y el resumen final.
  { grep -A 25 '^not ok' "$salida" | head -n 200; tail -n 9 "$salida"; } >&2
  avisar "Fallida: npm test, pruebas sin base (arriba, cada «not ok» con su detalle y el resumen)."
fi
anotar ok
exit 0
