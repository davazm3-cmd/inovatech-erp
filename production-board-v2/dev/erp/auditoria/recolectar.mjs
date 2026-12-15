// Recolector de la auditoría del ERP (docs/specs/SPEC-AUDITORIA.md, RAU-07; PLAN-AUDITORIA.md, S1). Junta, sin IA, lo que
// después leen los agentes: qué cambió y en qué módulo, dependencias, Semgrep contra lo ya revisado, alertas de Dependabot,
// fallos del CI y preguntas abiertas. Solo lee el repositorio; lo único que escribe es `datos.json` en una carpeta ignorada
// por Git. No toca la base, el portal ni producción.
//
//   node dev/erp/auditoria/recolectar.mjs                    escribe <repo principal>/_privado/auditoria/AAAA-MM-DD/datos.json
//   … --desde SHA    compara desde ese commit (por omisión, el del último informe completo: _privado/auditoria/base.json)
//   … --salida RUTA  otra carpeta (debe estar ignorada por Git o fuera del repositorio)
//
// Una herramienta que falta o falla no detiene a las demás: su sección queda «no ejecutado» con la causa, y nunca se
// confunde con «sin hallazgos». Salen del equipo: la lista de paquetes hacia npm, la descarga de reglas de Semgrep (con
// --metrics=off) y consultas a la API de GitHub del propio repositorio. El token de gh no se imprime ni se guarda.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {clasificar} from '../suites-por-cambio.mjs';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const app = join(repo, 'production-board-v2');
const REVISADO = fileURLToPath(new URL('./semgrep-revisado.json', import.meta.url));
const REGLAS = ['p/javascript', 'p/nodejsscan', 'p/sql-injection'];
const CARPETAS = ['apps/api/src', 'apps/web/src', 'deploy'];

export function ejecutar(cmd, args, {cwd = repo, env = process.env, timeout = 600000} = {}) {
  const r = spawnSync(cmd, args, {cwd, env, timeout, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});
  return {codigo: r.status, salida: r.stdout ?? '', error: r.stderr ?? '', fallo: r.error ? String(r.error.code ?? r.error.message) : null};
}
const noEjecutado = causa => ({estado: 'no ejecutado', causa: String(causa).replace(/\s+/g, ' ').trim().slice(0, 200)});
const causaDe = (cmd, r) => r.fallo === 'ENOENT' ? `${cmd} no está instalado` : r.fallo ?? (r.error.trim().split('\n').pop() || `${cmd} terminó con código ${r.codigo}`);
const leerJson = texto => {try {return JSON.parse(texto);} catch {return null;}};

// Archivo → módulo de la auditoría. Parte del mapa del selector de suites; aquí se afina lo que la SPEC audita aparte y lo
// que el selector trata como núcleo porque a él le basta con el humo.
const AFINADO = [
  [/\/(destajo|nomina)([/.-]|$)/i, 'nomina'],
  [/\/(avisos|avisos-catalogo|archivos|almacenamiento-archivos)\.js$/, 'avisos-archivos'],
  [/\/(cuarentena|surtido)\/|\/(CuarentenaPage\.jsx|surtido[^/]*\.js|almacen\.js|inventory\.js|stock-availability\.js|consumo-incremental\.js|espera-material\.js|consistencia-inventario\.js)$/, 'inventarios'],
  [/\/src\/(modulos|dominio)\/(historial-por-dias|tablero-hilo[^/]*)\.js$|\/shared\/flujo\/|\/shared\/produccion-codigo\.mjs$/, 'produccion'],
  [/\/src\/dominio\/crm\.js$/, 'dentistas'],
  [/\/shared\/dental-[^/]*\.mjs$/, 'captura'],
  [/\/shared\/pago-anticipado-textos\.mjs$/, 'finanzas'],
  [/\/shared\/reparto-colores\.mjs$/, 'logistica'],
];
export const MODULOS = ['captura', 'ordenes', 'produccion', 'inventarios', 'equipos', 'finanzas', 'nomina', 'dentistas', 'logistica',
  'configuracion', 'avisos-archivos', 'inteligencia', 'plataforma'];
export function moduloDe(ruta) {
  if (/\.(md|uml|puml)$/.test(ruta) || /^(docs|specs|\.specify|tools)\//.test(ruta)) return 'documentos';
  const p = ruta.replace(/^production-board-v2\//, '');
  if (p === ruta) return 'herramientas';
  if (p.startsWith('apps/api/migrations/')) return 'migraciones';
  if (/^(tests|apps\/api\/(test|test-[a-z]+))\//.test(p)) return 'pruebas';
  if (!/^(apps\/(api|web)\/src|shared)\//.test(p)) return 'herramientas';
  const afinado = AFINADO.find(([re]) => re.test(`/${p}`));
  if (afinado) return afinado[1];
  const m = [...clasificar([ruta]).modulos].find(x => MODULOS.includes(x));
  return m ?? 'plataforma';
}

export function cambios(desde, hasta, correr = ejecutar) {
  if (!desde) return {estado: 'ejecutado', linea_base: true, desde: null, hasta, total: 0, por_modulo: {}};
  const r = correr('git', ['diff', '--name-status', '--no-renames', '-z', desde, hasta]);
  if (r.codigo !== 0) return noEjecutado(causaDe('git', r));
  const partes = r.salida.split('\0').filter(Boolean), por = {};
  for (let i = 0; i + 1 < partes.length; i += 2) (por[moduloDe(partes[i + 1])] ??= []).push({cambio: partes[i], archivo: partes[i + 1]});
  const por_modulo = Object.fromEntries(Object.keys(por).sort().map(k => [k, por[k]]));
  return {estado: 'ejecutado', linea_base: false, desde, hasta, total: partes.length / 2, por_modulo};
}

export function dependencias(correr = ejecutar) {
  const r = correr('npm', ['audit', '--json', '--package-lock-only'], {cwd: app});
  const d = leerJson(r.salida);
  // npm audit sale con 1 cuando hay vulnerabilidades: eso no es un fallo. Sin `metadata` no hubo respuesta del registro.
  if (!d?.metadata?.vulnerabilities) return noEjecutado(d?.message ?? d?.error?.summary ?? causaDe('npm', r));
  const {critical, high, moderate, low} = d.metadata.vulnerabilities;
  const paquetes = Object.values(d.vulnerabilities ?? {}).map(v => ({paquete: v.name, gravedad: v.severity, directa: v.isDirect === true, rango: v.range}))
    .sort((a, b) => a.paquete.localeCompare(b.paquete));
  return {estado: 'ejecutado', critica: critical, alta: high, moderada: moderate, baja: low, paquetes};
}

// Un hallazgo se reconoce por regla, archivo y texto de la línea, no por su número: mover código no lo vuelve nuevo, pero
// cambiar la línea sí lo devuelve a revisión.
const reglaCorta = id => id.split('.').pop();
const huella = (regla, archivo, linea) => createHash('sha256').update(`${regla}\0${archivo}\0${linea.trim()}`).digest('hex').slice(0, 16);
export function compararSemgrep(d, revisado, leerLinea) {
  const quedan = new Map(Object.entries(revisado.hallazgos).map(([k, v]) => [k, v.veces]));
  const hallazgos = d.results.map(r => ({regla: reglaCorta(r.check_id), archivo: r.path, linea: r.start.line, columna: r.start.col}))
    .sort((a, b) => a.archivo.localeCompare(b.archivo) || a.linea - b.linea || a.columna - b.columna || a.regla.localeCompare(b.regla));
  const por_revisar = [];
  for (const h of hallazgos) {
    const k = huella(h.regla, h.archivo, leerLinea(h.archivo, h.linea));
    if ((quedan.get(k) ?? 0) > 0) quedan.set(k, quedan.get(k) - 1);
    else por_revisar.push({...h, huella: k});
  }
  const sin_terminar = d.errors.map(e => ({tipo: Array.isArray(e.type) ? e.type[0] : String(e.type), archivo: e.path ?? null, regla: e.rule_id ? reglaCorta(e.rule_id) : null}))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  // Lo revisado que ya no aparece solo cuenta como retirado si Semgrep terminó: sin terminar, quizá no lo vio.
  const ya_no_aparecen = sin_terminar.length ? null : [...quedan.values()].reduce((s, n) => s + n, 0);
  return {estado: 'ejecutado', completo: sin_terminar.length === 0, total: hallazgos.length, ya_revisados: hallazgos.length - por_revisar.length, por_revisar, ya_no_aparecen, sin_terminar};
}
const lectorDeLineas = () => {
  const cache = new Map();
  return (archivo, linea) => {
    if (!cache.has(archivo)) cache.set(archivo, readFileSync(join(app, archivo), 'utf8').split('\n'));
    return cache.get(archivo)[linea - 1] ?? '';
  };
};
// Mismas reglas y carpetas que ERP-AMENAZAS-STRIDE.md §3, con más tiempo por regla: con el de fábrica (5 s) 10 revisiones
// quedaban a medias; con 120 s terminan todas (medido el 2026-12-15, menos de 2 minutos en total).
const correrSemgrep = correr => correr('semgrep', ['scan', '--metrics=off', '--json', '--timeout', '120', '--timeout-threshold', '0',
  ...REGLAS.flatMap(r => ['--config', r]), ...CARPETAS], {cwd: app, timeout: 1200000});
export function semgrep(correr = ejecutar, {revisado = leerJson(readFileSync(REVISADO, 'utf8')), leerLinea = lectorDeLineas()} = {}) {
  const r = correrSemgrep(correr), d = leerJson(r.salida);
  if (!Array.isArray(d?.results)) return noEjecutado(causaDe('semgrep', r));
  return compararSemgrep(d, revisado, leerLinea);
}

// Cuenta de GitHub: la dueña del repositorio, que puede no ser la activa en gh.
function github(correr) {
  const url = correr('git', ['remote', 'get-url', 'origin']).salida.trim();
  const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?$/.exec(url);
  if (!m) return {causa: 'origin no es un repositorio de GitHub'};
  const t = correr('gh', ['auth', 'token', '-u', m[1]]);
  if (t.codigo !== 0 || !t.salida.trim()) return {causa: t.fallo === 'ENOENT' ? 'gh no está instalado' : `gh no tiene sesión de ${m[1]}`};
  const env = {...process.env, GH_TOKEN: t.salida.trim()};
  return {api: (ruta, jq) => {
    const r = correr('gh', ['api', '--paginate', `repos/${m[1]}/${m[2]}/${ruta}`, '--jq', jq], {env});
    if (r.codigo !== 0) return {causa: causaDe('gh', r)};
    return {filas: r.salida.split('\n').filter(Boolean).map(l => JSON.parse(l))};
  }};
}
export function dependabot(gh) {
  if (!gh.api) return noEjecutado(gh.causa);
  const r = gh.api('dependabot/alerts?state=open&per_page=100',
    '.[]|{numero:.number,gravedad:.security_advisory.severity,paquete:.dependency.package.name,alcance:.dependency.scope,archivo:.dependency.manifest_path}');
  if (!r.filas) return noEjecutado(r.causa);
  return {estado: 'ejecutado', abiertas: r.filas.length, alertas: r.filas.sort((a, b) => a.numero - b.numero)};
}
export function integracion(gh, desdeFecha) {
  if (!gh.api) return noEjecutado(gh.causa);
  const r = gh.api(`actions/runs?status=completed&per_page=100&created=${encodeURIComponent(`>=${desdeFecha}`)}`,
    '.workflow_runs[]|{id:.id,rama:.head_branch,commit:.head_sha,evento:.event,resultado:.conclusion,intento:.run_attempt}');
  if (!r.filas) return noEjecutado(r.causa);
  const fallo = x => ['failure', 'timed_out', 'startup_failure'].includes(x.resultado);
  const fallidas = [];
  for (const c of r.filas.filter(fallo).sort((a, b) => a.id - b.id)) {
    const j = gh.api(`actions/runs/${c.id}/jobs?per_page=100`, '.jobs[]|select(.conclusion=="failure" or .conclusion=="timed_out")|{trabajo:.name}');
    fallidas.push({...c, trabajos: j.filas ? j.filas.map(x => x.trabajo).sort() : null});
  }
  return {estado: 'ejecutado', desde: desdeFecha, terminadas: r.filas.length, fallidas,
    // Pasó al repetirla sobre el mismo commit: pista de prueba intermitente (RAU-24).
    aprobadas_al_repetir: r.filas.filter(x => x.intento > 1 && x.resultado === 'success').sort((a, b) => a.id - b.id)};
}

export function preguntas(texto) {
  const areas = {}, entregas = [], david = {}; let area = null, grupo = null, tabla = null, declarado = null;
  for (const l of texto.split('\n')) {
    const h = /^## (?:(\d+)\. )?(.+)$/.exec(l);
    if (h) {area = h[1] ? h[2].trim() : /^Decide David/.test(h[2]) ? 'david' : null; tabla = null; if (h[1]) areas[area] = {P1: 0, P2: 0, P3: 0};}
    if (l.startsWith('### ')) grupo = l.slice(4).replace(/`/g, '').trim();
    if (!l.startsWith('|')) {tabla = null; continue;}
    const c = l.slice(1, l.lastIndexOf('|')).split('|').map(x => x.trim());
    const total = /^\*\*Total\*\*$/.test(c[0]) ? Number(c[1].replace(/\D/g, '')) : NaN;
    if (Number.isInteger(total)) declarado = total;
    if (c[0] === 'id') {tabla = /^Prioridad$/.test(c[1]) ? 'abiertas' : /^Qué debe mandar/.test(c[1]) ? 'entregas' : area === 'david' ? 'david' : null; continue;}
    if (/^:?-+:?$/.test(c[0]) || !tabla) continue;
    if (tabla === 'abiertas' && area && /^P[123]$/.test(c[1])) areas[area][c[1]]++;
    else if (tabla === 'entregas') entregas.push(c[0]);
    else if (tabla === 'david') david[grupo] = (david[grupo] ?? 0) + 1;
  }
  const abiertas = Object.values(areas).reduce((s, a) => s + a.P1 + a.P2 + a.P3, 0);
  if (!Object.keys(areas).length) return noEjecutado('docs/PREGUNTAS-LABORATORIO.md cambió de formato');
  return {estado: 'ejecutado', laboratorio: abiertas, p1: Object.values(areas).reduce((s, a) => s + a.P1, 0), por_area: areas,
    entregas_pendientes: entregas.length, decide_david: Object.values(david).reduce((s, n) => s + n, 0), decide_david_por_grupo: david, conteo_declarado: declarado, conteo_coincide: declarado === abiertas};
}

const opcion = (args, n) => {const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined;};
const git = (...a) => {const r = ejecutar('git', a); return r.codigo === 0 ? r.salida.trim() : '';};

function principal(args) {
  // _privado/ vive solo en la carpeta principal del repositorio, aunque se corra desde otro worktree.
  const raizPrincipal = dirname(realpathSync(git('rev-parse', '--path-format=absolute', '--git-common-dir')));
  const carpeta = join(raizPrincipal, '_privado/auditoria');
  const fecha = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Mexico_City'}).format(new Date());
  const destino = opcion(args, '--salida') ?? join(carpeta, fecha);
  const archivo = join(destino, 'datos.json');
  // Los datos llevan fallas abiertas: si la carpeta está en un repositorio, tiene que estar ignorada.
  mkdirSync(destino, {recursive: true});
  const enRepo = ejecutar('git', ['rev-parse', '--is-inside-work-tree'], {cwd: destino}).salida.trim() === 'true';
  if (enRepo && ejecutar('git', ['check-ignore', '-q', archivo], {cwd: destino}).codigo !== 0) {
    throw new Error(`${destino} no está ignorada por Git: los datos de la auditoría no se versionan`);
  }
  const base = existsSync(join(carpeta, 'base.json')) ? leerJson(readFileSync(join(carpeta, 'base.json'), 'utf8')) : null;
  const pedido = opcion(args, '--desde') ?? base?.commit ?? null;
  const desde = pedido && git('rev-parse', '--verify', `${pedido}^{commit}`);
  if (pedido && !desde) throw new Error(`no existe el commit ${pedido}`);
  const hasta = git('rev-parse', 'HEAD');
  const desdeFecha = desde ? git('show', '-s', '--format=%cI', desde) : new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const seccion = (nombre, f) => {
    process.stderr.write(`[auditoria] ${nombre}…\n`);
    try {return f();} catch (e) {return noEjecutado(e?.message ?? e);}
  };
  const gh = github(ejecutar);
  const datos = {
    version: 1, generado: new Date().toISOString(), commit: hasta, rama: git('rev-parse', '--abbrev-ref', 'HEAD'),
    cambios_sin_commit: git('status', '--porcelain').split('\n').filter(Boolean).length,
    // Última origin/dev conocida; no hace fetch.
    detras_de_dev: Number(git('rev-list', '--count', 'HEAD..origin/dev') || 0),
    cambios: seccion('cambios por módulo', () => cambios(desde, hasta)),
    dependencias: seccion('npm audit', () => dependencias()),
    semgrep: seccion('Semgrep (unos 2 minutos)', () => semgrep()),
    dependabot: seccion('Dependabot', () => dependabot(gh)),
    integracion: seccion('corridas del CI', () => integracion(gh, desdeFecha)),
    preguntas: seccion('preguntas abiertas', () => preguntas(readFileSync(join(repo, 'docs/PREGUNTAS-LABORATORIO.md'), 'utf8'))),
  };
  writeFileSync(archivo, `${JSON.stringify(datos, null, 1)}\n`);
  const faltan = Object.entries(datos).filter(([, v]) => v?.estado === 'no ejecutado');
  console.log(archivo);
  for (const [n, v] of faltan) console.log(`no ejecutado · ${n}: ${v.causa}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {principal(process.argv.slice(2));} catch (e) {console.error(`[auditoria] ${e.message}`); process.exitCode = 1;}
}
