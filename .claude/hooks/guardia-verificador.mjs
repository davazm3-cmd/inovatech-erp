// Gancho PreToolUse (Bash) del subagente verificador-navegador, declarado en su frontmatter (.claude/agents/). Bloquea los
// comandos que modifican fuentes, Git o la base de trabajo, o que corren suites con base o navegador fuera del arnés aislado
// (AGENTS.md, §Verificación y §Continuidad). Es una lista de exclusión: reduce el riesgo, no lo elimina; el agente además
// compara `git status --porcelain` al principio y al final. Salida 2 = bloqueado, con el motivo en stderr para el agente.
let entrada = '';
for await (const trozo of process.stdin) entrada += trozo;
let comando = '';
try { comando = String(JSON.parse(entrada)?.tool_input?.command ?? ''); } catch { process.exit(0); }

const reglas = [
  [/\b(sed|perl)\s+(-\w*\s+)*-\w*i/, 'edición en sitio (sed -i / perl -i)'],
  [/(^|[;&|(]\s*|\s)(rm|mv|cp|rsync|truncate|chmod|chown|ln|touch|mkdir|tee|patch|dd)\s/, 'escritura o borrado de archivos'],
  [/\bgit\s+(-{1,2}[\w-]+(=\S+|\s+[^-\s]\S*)?\s+)*(checkout|switch|reset|restore|commit|push|pull|merge|rebase|stash|clean|add|rm|mv|apply|am|cherry-pick|revert|branch|tag|worktree|config|update-ref|fetch)\b/, 'operación de Git que cambia el repositorio'],
  [/\bgh\s/, 'GitHub CLI'],
  [/\bnpm\s+(ci|install|i|uninstall|update|version|publish|run\s+(instalar|erp:(down|up|migrate|seed|reset|sincronizar|deploy)))\b/, 'instala dependencias o toca la base o los entornos de trabajo'],
  [/\b(docker(-compose)?\s+(compose\s+)?(down|rm|stop|kill|restart|volume|system|exec|run|prune)|dropdb|createdb|psql|pg_restore|pg_dump)\b/, 'Docker o base de datos fuera del arnés'],
  [/\b(railway|kill|pkill|killall)\b/, 'despliegue o procesos de otras sesiones'],
];
for (const [patron, motivo] of reglas) {
  if (patron.test(comando)) bloquear(motivo);
}
// La verificación completa (muchas suites seguidas, registros donde se pida) la corre la sesión, no el verificador.
if (/\b(test:navegador-completo|navegador-completo\.mjs)\b/.test(comando)) {
  bloquear('navegador completo: lo corre la sesión que invoca, no el verificador (verificador-navegador.md, paso 4)');
}
// Suites con base o navegador: solo a través del arnés aislado.
if (/\bnpm\s+(run\s+)?(test:api|erp:test)\b|\bnode\s+(--\S+\s+)*--test\b[^;&|]*(tests\/\S*(e2e|browser)|test-erp\/)/.test(comando) &&
    !/dev\/erp\/entorno-prueba\.mjs/.test(comando)) {
  bloquear('suite con base o navegador fuera del arnés dev/erp/entorno-prueba.mjs');
}
// Redirecciones: solo a /dev/null, a descriptores o a temporales.
for (const [, destino] of comando.matchAll(/(?<![<>&\d])\d?>>?\s*([^\s;&|]+)/g)) {
  const limpio = destino.replace(/^["']|["']$/g, '');
  if (!limpio.includes('..') &&
      /^&\d$|^\/dev\/null$|^(\/private)?\/tmp\/|^\/var\/folders\/|^\$\{?TMPDIR|^(\.\/)?(production-board-v2\/)?test-results\//.test(limpio)) continue;
  bloquear(`redirección a ${limpio}`);
}
process.exit(0);

function bloquear(motivo) {
  process.stderr.write(`[guardia-verificador] Bloqueado: ${motivo}. El verificador no modifica fuentes, Git ni la base de ` +
    'trabajo, y corre las suites solo con dev/erp/entorno-prueba.mjs (AGENTS.md). Si la prueba lo necesita, repórtalo como ' +
    '«no ejecutada» con el motivo.\n');
  process.exit(2);
}
