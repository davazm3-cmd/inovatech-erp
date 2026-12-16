// Examinador de la auditoría (docs/specs/SPEC-AUDITORIA.md, RAU-62 y RAU-66). Por cada caso prepara el código ANTERIOR a un arreglo,
// sin historial de Git, corre ahí una red (reglas, pruebas o agente) y guarda lo que respondió. No califica: eso lo hace otro,
// con las respuestas a la vista. Nunca escribe en el repositorio de trabajo.
//
// Uso (desde production-board-v2):
//   node dev/erp/auditoria/examinar.mjs --casos casos.json --salida <carpeta> [--plazo 900] [--carriles 2] [--examen] -- <programa> [argumentos…]
// casos.json: [{"id","commit","modulo"?,"alcance"?:[rutas],"enfoque"?}]. En los argumentos se sustituyen {id}, {modulo}, {alcance}
// y {enfoque}. {commit} no existe a propósito: la red no debe poder buscar el arreglo.
// --examen abre los casos reservados. Se permite una sola vez y con el árbol sin cambios (RAU-66).
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const HUELLA_RESERVA = '4e5765706aaf0f0f4ffe7d9ddde2d3d170d49eda56270d9ea93afbfa2d398eda';
const CAMPOS = new Set(['id', 'commit', 'modulo', 'alcance', 'enfoque']);
const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8', maxBuffer: 1 << 28}).trim();

/** Los resultados no se versionan: la carpeta va fuera del repositorio o en una ruta que Git ignore. */
export function revisarSalida(raiz, salida) {
  const rel = path.relative(raiz, salida);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return;
  if (spawnSync('git', ['check-ignore', '-q', path.join(salida, 'caso.json')], {cwd: raiz}).status !== 0) {
    throw new Error(`${salida} está en el repositorio y Git no la ignora: los resultados no se versionan.`);
  }
}

/** Rechaza casos mal formados o que lleven pistas: solo se admiten los campos que la red puede conocer. */
export function validarCasos(casos) {
  if (!Array.isArray(casos) || !casos.length) throw new Error('La lista de casos está vacía.');
  const ids = new Set();
  for (const c of casos) {
    const ajenos = Object.keys(c).filter((k) => !CAMPOS.has(k));
    if (ajenos.length) throw new Error(`El caso ${c.id} trae campos que podrían dar la respuesta: ${ajenos.join(', ')}.`);
    if (!/^[\w-]{1,60}$/.test(c.id ?? '')) throw new Error(`Identificador no válido: ${c.id}.`);
    if (!/^[0-9a-f]{7,40}$/.test(c.commit ?? '')) throw new Error(`Commit no válido en ${c.id}.`);
    if (ids.has(c.id)) throw new Error(`Caso repetido: ${c.id}.`);
    ids.add(c.id);
  }
  return casos;
}

/** Candado de la reserva: sin --examen no se toca ningún caso reservado; con --examen, solo casos reservados y una vez. */
export function revisarReserva({commits, texto, examen, usado, limpio}) {
  if (texto == null) throw new Error('No encuentro reservados.txt: sin él no puedo saber si un caso está reservado.');
  if (createHash('sha256').update(texto).digest('hex') !== HUELLA_RESERVA) throw new Error('reservados.txt cambió: su huella no es la de RAU-66.');
  const reserva = texto.split(/\s+/).filter(Boolean);
  const es = (c) => reserva.some((r) => r.startsWith(c) || c.startsWith(r));
  const dentro = commits.filter(es).length;
  if (!examen) {
    if (dentro) throw new Error(`${dentro} casos son del examen reservado. Se abre una sola vez, con --examen.`);
    return;
  }
  if (usado) throw new Error('El examen reservado ya se usó. No se repite (RAU-66).');
  if (!limpio) throw new Error('Hay cambios sin commit: el examen se corre sobre redes congeladas.');
  if (dentro !== commits.length) throw new Error('El examen solo admite casos reservados.');
}

export const sustituir = (args, caso) => args.map((a) => a.replace(/\{(id|modulo|alcance|enfoque)\}/g,
  (_, k) => (Array.isArray(caso[k]) ? caso[k].map((r) => `- ${r}`).join('\n') : caso[k] ?? '')));

/** Copia el árbol del commit padre, sin .git. Los agentes son los de hoy; los ganchos de la copia se quitan. */
export function prepararCopia({raiz, commit, destino, agentes}) {
  mkdirSync(destino, {recursive: true});
  const tar = execFileSync('git', ['archive', '--format=tar', `${commit}^`], {cwd: raiz, maxBuffer: 1 << 30});
  execFileSync('tar', ['-x', '-C', destino], {input: tar});
  rmSync(path.join(destino, '.claude', 'settings.json'), {force: true});
  if (agentes && existsSync(agentes)) cpSync(agentes, path.join(destino, '.claude', 'agents'), {recursive: true});
}

function correr([programa, ...args], {cwd, plazo}) {
  return new Promise((listo) => {
    const inicio = Date.now(); let texto = '', error = '', vencido = false;
    const env = {...process.env}; delete env.CLAUDECODE;
    const p = spawn(programa, args, {cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true});
    const reloj = setTimeout(() => { vencido = true; try { process.kill(-p.pid, 'SIGKILL'); } catch { /* ya terminó */ } }, plazo * 1000);
    p.stdout.on('data', (d) => { texto += d; });
    p.stderr.on('data', (d) => { error += d; });
    const fin = (codigo, causa) => {
      clearTimeout(reloj);
      // Sin respuesta cuenta como no ejecutado, y lo no ejecutado cuenta como no encontrado (RAU-66).
      const estado = vencido || causa || !texto.trim() ? 'no_ejecutado' : 'ejecutado';
      listo({estado, codigo, causa: vencido ? 'plazo vencido' : causa ?? null, segundos: Math.round((Date.now() - inicio) / 1000), texto, error: error.slice(-4000)});
    };
    p.on('error', (e) => fin(null, e.message));
    p.on('close', (codigo) => fin(codigo));
  });
}

export async function examinar({raiz, casos, salida, comando, plazo = 900, carriles = 2, agentes = null}) {
  mkdirSync(salida, {recursive: true});
  const cola = [...casos], resumen = [];
  const carril = async () => {
    for (let caso = cola.shift(); caso; caso = cola.shift()) {
      const base = mkdtempSync(path.join(tmpdir(), 'examen-'));
      let r;
      try {
        prepararCopia({raiz, commit: caso.commit, destino: path.join(base, 'erp'), agentes});
        r = await correr(sustituir(comando, caso), {cwd: path.join(base, 'erp'), plazo});
      } catch (e) {
        r = {estado: 'no_ejecutado', codigo: null, causa: e.message, segundos: 0, texto: '', error: ''};
      } finally { rmSync(base, {recursive: true, force: true}); }
      writeFileSync(path.join(salida, `${caso.id}.json`), JSON.stringify({id: caso.id, ...r}, null, 1));
      resumen.push({id: caso.id, estado: r.estado, codigo: r.codigo, causa: r.causa, segundos: r.segundos});
    }
  };
  await Promise.all(Array.from({length: Math.min(carriles, casos.length)}, carril));
  return resumen;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const corte = process.argv.indexOf('--');
    if (corte < 0 || corte === process.argv.length - 1) throw new Error('Falta «-- <programa> [argumentos…]».');
    const propios = process.argv.slice(2, corte), comando = process.argv.slice(corte + 1);
    const valor = (n) => { const i = propios.indexOf(n); return i < 0 ? null : propios[i + 1]; };
    const raiz = git(path.dirname(fileURLToPath(import.meta.url)), 'rev-parse', '--show-toplevel');
    // La carpeta privada vive en el repositorio principal, no en cada worktree.
    const principal = path.dirname(git(raiz, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
    const banco = path.join(principal, '_privado', 'auditoria', 'banco');
    if (!valor('--casos') || !valor('--salida')) throw new Error('Faltan --casos y --salida.');
    const casos = validarCasos(JSON.parse(readFileSync(valor('--casos'), 'utf8')));
    const salida = path.resolve(valor('--salida'));
    revisarSalida(raiz, salida);
    const examen = propios.includes('--examen'), reserva = path.join(banco, 'reservados.txt'), usado = path.join(banco, 'examen-usado.json');
    revisarReserva({commits: casos.map((c) => c.commit), texto: existsSync(reserva) ? readFileSync(reserva, 'utf8') : null, examen,
      usado: existsSync(usado), limpio: !git(raiz, 'status', '--porcelain')});
    if (examen) writeFileSync(usado, JSON.stringify({fecha: new Date().toISOString(), redes: git(raiz, 'rev-parse', 'HEAD'), casos: casos.length}, null, 1), {flag: 'wx'});
    const resumen = await examinar({raiz, casos, salida, comando, plazo: Number(valor('--plazo') ?? 900),
      carriles: Number(valor('--carriles') ?? 2), agentes: path.join(raiz, '.claude', 'agents')});
    console.table(resumen);
    if (resumen.some((r) => r.estado !== 'ejecutado')) process.exitCode = 2;
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
