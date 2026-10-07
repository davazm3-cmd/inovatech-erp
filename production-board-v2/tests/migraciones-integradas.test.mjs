// Job «Las migraciones integradas no se editan» de la CI (../.github/workflows/ci.yml), revisión de la etapa 3 del
// 2026-10-06 (R30): además de rechazar editar, borrar o renombrar una migración integrada, rechaza una migración nueva que
// ordene antes de la última ya integrada o que repita su número (el migrador exige el prefijo íntegro de la lista ordenada:
// toda base ya migrada dejaría de arrancar), dos nuevas con el mismo número y un nombre fuera del formato NNN_tema.sql.
// La prueba ejecuta el script del job tal como está en ci.yml (bash -e, como GitHub Actions) sobre un repositorio de git
// desechable en la carpeta temporal del sistema, con migraciones de ejemplo: no toca este repositorio ni la red.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync, renameSync, appendFileSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';

// El bloque `run: |` del paso del job `migraciones`, sin la sangría de YAML.
function scriptDelJob() {
  const lineas = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8').split('\n');
  const job = lineas.findIndex(l => /^ {2}migraciones:\s*$/.test(l));
  assert.ok(job >= 0, 'ci.yml tiene el job migraciones');
  const fin = lineas.findIndex((l, i) => i > job && /^ {2}[a-z][a-z0-9_-]*:\s*$/.test(l));
  const run = lineas.findIndex((l, i) => i > job && (fin < 0 || i < fin) && /^\s+run: \|\s*$/.test(l));
  assert.ok(run > job, 'el job migraciones tiene un paso con run: |');
  const sangria = lineas[run].search(/\S/), bloque = [];
  for (let i = run + 1; i < lineas.length; i++) {
    if (lineas[i].trim() === '') {bloque.push(''); continue;}
    if (lineas[i].search(/\S/) <= sangria) break;
    bloque.push(lineas[i]);
  }
  const margen = Math.min(...bloque.filter(Boolean).map(l => l.search(/\S/)));
  return bloque.map(l => l.slice(margen)).join('\n');
}
const SCRIPT = scriptDelJob();
const DIR = 'production-board-v2/apps/api/migrations';
const INTEGRADAS = ['001_capture.sql', '058_version_esquema.sql', '059_demanda_vigente_en_linea.sql', '061_exportacion_y_costos_compra.sql',
  '062_correcciones_destajo_nomina.sql'];
let raiz, repo, base, ENV, n = 0;

// Entorno mínimo y explícito: sin la configuración global ni de sistema de git (firmas, ganchos) y sin variables GIT_* que
// apunten a otro repositorio.
const git = (...args) => {
  const r = spawnSync('git', args, {cwd: repo, env: ENV, encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const escribir = (ruta, texto = `-- ${ruta} (ejemplo)\nSELECT 1;\n`) => {
  mkdirSync(dirname(join(repo, ruta)), {recursive: true});
  writeFileSync(join(repo, ruta), texto);
};
// Rama nueva desde la base con los cambios indicados, confirmados en un commit.
function escenario(cambios) {
  git('checkout', '-q', '-f', '-B', `escenario-${++n}`, base);
  git('clean', '-fdq');
  cambios();
  git('add', '-A');
  git('commit', '-q', '-m', `escenario ${n}`);
}
const correr = ({baseDelPr = base, antes = ''} = {}) => {
  const r = spawnSync('bash', ['-e', '-c', SCRIPT], {cwd: repo, env: {...ENV, BASE_PR: baseDelPr, ANTES: antes}, encoding: 'utf8'});
  return {codigo: r.status, salida: `${r.stdout}${r.stderr}`};
};
const nueva = nombre => () => escribir(`${DIR}/${nombre}`);
const nuevas = (...nombres) => () => nombres.forEach(x => escribir(`${DIR}/${x}`));

before(() => {
  raiz = mkdtempSync(join(tmpdir(), 'migraciones-ci-'));
  repo = join(raiz, 'repo');
  mkdirSync(repo);
  writeFileSync(join(raiz, 'gitconfig-vacio'), '');
  ENV = {PATH: process.env.PATH, HOME: raiz, LANG: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(raiz, 'gitconfig-vacio'),
    GIT_CEILING_DIRECTORIES: raiz, GIT_AUTHOR_NAME: 'Prueba', GIT_AUTHOR_EMAIL: 'prueba@ejemplo.test', GIT_COMMITTER_NAME: 'Prueba',
    GIT_COMMITTER_EMAIL: 'prueba@ejemplo.test'};
  git('init', '-q');
  for (const m of INTEGRADAS) escribir(`${DIR}/${m}`);
  escribir('production-board-v2/README.md', 'repositorio de ejemplo\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  base = git('rev-parse', 'HEAD');
});
after(() => {if (raiz) rmSync(raiz, {recursive: true, force: true});});

test('una migración nueva con el número siguiente pasa; también varias, aunque dejen un número vacante', () => {
  escenario(nueva('063_tema_nuevo.sql'));
  let r = correr();
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, /Última integrada en la base: 062_correcciones_destajo_nomina\.sql/);
  escenario(nuevas('063_uno.sql', '065_otro.sql'));
  r = correr();
  assert.equal(r.codigo, 0, r.salida);
});

test('R30: la 060 vacante, o cualquier nueva que ordene antes de la última integrada, se rechaza con el número siguiente libre', () => {
  for (const nombre of ['060_tema_vacante.sql', '061_otra.sql', '005_muy_vieja.sql', '062_a_antes.sql']) {
    escenario(nueva(nombre));
    const r = correr();
    assert.equal(r.codigo, 1, `${nombre}: ${r.salida}`);
    assert.match(r.salida, new RegExp(`${nombre.replace('.', '\\.')} ordena antes que 062_correcciones_destajo_nomina\\.sql`), nombre);
    assert.match(r.salida, /Use el número siguiente libre: 063 o mayor/, nombre);
  }
});

test('R30: el número de la última integrada se rechaza aunque el nombre ordene después', () => {
  escenario(nueva('062_zz_despues.sql'));
  const r = correr();
  assert.equal(r.codigo, 1, r.salida);
  assert.match(r.salida, /062_zz_despues\.sql repite el número de 062_correcciones_destajo_nomina\.sql/);
});

test('dos migraciones nuevas con el mismo número se rechazan', () => {
  escenario(nuevas('063_a.sql', '063_b.sql'));
  const r = correr();
  assert.equal(r.codigo, 1, r.salida);
  assert.match(r.salida, /Dos migraciones nuevas usan el número 063/);
});

test('un archivo nuevo fuera del formato NNN_tema.sql en la carpeta de migraciones se rechaza', () => {
  for (const nombre of ['063-Tema.sql', '063_tema.SQL', '63_tema.sql', 'notas.md', 'sub/063_tema.sql']) {
    escenario(nueva(nombre));
    const r = correr();
    assert.equal(r.codigo, 1, `${nombre}: ${r.salida}`);
    assert.match(r.salida, /se llama NNN_tema\.sql/, nombre);
  }
});

test('editar, borrar o renombrar una migración integrada se sigue rechazando', () => {
  for (const [caso, cambio] of [
    ['editar', () => appendFileSync(join(repo, DIR, '061_exportacion_y_costos_compra.sql'), '-- cambio\n')],
    ['borrar', () => rmSync(join(repo, DIR, '062_correcciones_destajo_nomina.sql'))],
    ['renombrar', () => renameSync(join(repo, DIR, '062_correcciones_destajo_nomina.sql'), join(repo, DIR, '063_correcciones_destajo_nomina.sql'))],
  ]) {
    escenario(cambio);
    const r = correr();
    assert.equal(r.codigo, 1, `${caso}: ${r.salida}`);
    assert.match(r.salida, /Una migración ya integrada no se edita, borra ni renombra/, caso);
  }
});

test('sin base de comparación no hay nada que verificar; en un push la base es el commit anterior', () => {
  escenario(nueva('060_tema_vacante.sql'));
  for (const sinBase of [{baseDelPr: '', antes: ''}, {baseDelPr: '', antes: '0000000000000000000000000000000000000000'}, {baseDelPr: '', antes: 'f'.repeat(40)}]) {
    const r = correr(sinBase);
    assert.equal(r.codigo, 0, `${JSON.stringify(sinBase)}: ${r.salida}`);
    assert.match(r.salida, /Sin base de comparación/);
  }
  const push = correr({baseDelPr: '', antes: base});
  assert.equal(push.codigo, 1, push.salida);
  assert.match(push.salida, /060_tema_vacante\.sql ordena antes que 062/);
});

test('los archivos nuevos fuera de la carpeta de migraciones no cuentan', () => {
  escenario(() => {escribir('production-board-v2/apps/api/src/semillas/060_equipos.js'); escribir('production-board-v2/otra/001_x.sql');});
  const r = correr();
  assert.equal(r.codigo, 0, r.salida);
});
