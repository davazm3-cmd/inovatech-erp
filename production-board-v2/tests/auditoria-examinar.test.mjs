import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {examinar, revisarReserva, revisarSalida, sustituir, validarCasos} from '../dev/erp/auditoria/examinar.mjs';

const catalogo = JSON.parse(readFileSync(new URL('../dev/erp/auditoria/banco/clases.json', import.meta.url), 'utf8'));

test('el catálogo tiene cada clase una vez, con red, forma de detectarla y casos', () => {
  assert.equal(new Set(catalogo.clases.map((c) => c.id)).size, catalogo.clases.length);
  for (const c of catalogo.clases) {
    assert.ok(catalogo.redes[c.red], `${c.id}: red desconocida`);
    assert.ok(c.nombre && c.como && c.casos.length, `${c.id}: incompleta`);
    for (const k of c.casos) assert.match(k.commit, /^[0-9a-f]{8}$/);
  }
  assert.equal(catalogo.clases.flatMap((c) => c.casos).length, 147);
});

test('un caso con la respuesta, repetido o mal formado se rechaza', () => {
  assert.throws(() => validarCasos([{id: 'a', commit: 'abcdef1', fallo: 'x'}]), /podrían dar la respuesta/);
  assert.throws(() => validarCasos([{id: 'a', commit: 'abcdef1'}, {id: 'a', commit: 'abcdef2'}]), /repetido/);
  assert.throws(() => validarCasos([{id: '../a', commit: 'abcdef1'}]), /Identificador/);
  assert.throws(() => validarCasos([{id: 'a', commit: 'HEAD'}]), /Commit/);
});

test('sin la lista reservada, o con ella alterada, no corre nada', () => {
  assert.throws(() => revisarReserva({commits: ['abcdef1'], texto: null}), /No encuentro/);
  assert.throws(() => revisarReserva({commits: ['abcdef1'], texto: 'abcdef1\n'}), /huella/);
});

test('la salida no puede quedar versionada', () => {
  const raiz = mkdtempSync(path.join(tmpdir(), 'salida-'));
  try {
    execFileSync('git', ['init', '-q'], {cwd: raiz});
    writeFileSync(path.join(raiz, '.gitignore'), 'privado/\n');
    assert.throws(() => revisarSalida(raiz, path.join(raiz, 'resultados')), /no la ignora/);
    assert.doesNotThrow(() => revisarSalida(raiz, path.join(raiz, 'privado', 'r')));
    assert.doesNotThrow(() => revisarSalida(raiz, path.join(tmpdir(), 'otra')));
  } finally { rmSync(raiz, {recursive: true, force: true}); }
});

test('la sustitución no ofrece el commit a la red', () => {
  assert.deepEqual(sustituir(['{modulo}: {alcance} {commit}'], {commit: 'abc', modulo: 'Equipos', alcance: ['a.js', 'b.js']}), ['Equipos: - a.js\n- b.js {commit}']);
});

test('corre sobre el código anterior, sin historial, y marca lo que no respondió', async () => {
  const base = mkdtempSync(path.join(tmpdir(), 'examinar-')), raiz = path.join(base, 'repo');
  try {
    mkdirSync(path.join(raiz, '.claude'), {recursive: true});
    const git = (...a) => execFileSync('git', ['-c', 'user.name=p', '-c', 'user.email=p@example.test', '-c', 'core.hooksPath=/dev/null', ...a], {cwd: raiz, encoding: 'utf8'}).trim();
    git('init', '-q');
    writeFileSync(path.join(raiz, 'a.txt'), 'con fallo'); writeFileSync(path.join(raiz, '.claude', 'settings.json'), '{}');
    git('add', 'a.txt', '.claude/settings.json'); git('commit', '-qm', 'uno');
    writeFileSync(path.join(raiz, 'a.txt'), 'arreglado'); git('add', 'a.txt'); git('commit', '-qm', 'dos');
    const commit = git('rev-parse', 'HEAD'), salida = path.join(base, 'salida');
    const guion = `const fs=require('fs');if('{id}'==='mudo')process.exit(0);if('{id}'==='lento')setTimeout(()=>{},60000);else console.log(fs.readFileSync('a.txt','utf8'),fs.existsSync('.git'),fs.existsSync('.claude/settings.json'))`;
    const casos = ['bien', 'mudo', 'lento'].map((id) => ({id, commit}));
    const r = await examinar({raiz, casos, salida, comando: [process.execPath, '-e', guion], plazo: 3, carriles: 3});
    assert.deepEqual(Object.fromEntries(r.map((x) => [x.id, x.estado])), {bien: 'ejecutado', mudo: 'no_ejecutado', lento: 'no_ejecutado'});
    assert.equal(JSON.parse(readFileSync(path.join(salida, 'bien.json'), 'utf8')).texto.trim(), 'con fallo false false');
    assert.equal(JSON.parse(readFileSync(path.join(salida, 'lento.json'), 'utf8')).causa, 'plazo vencido');
    assert.equal(readdirSync(salida).length, 3);
    assert.ok(!existsSync(path.join(raiz, 'salida')));
  } finally { rmSync(base, {recursive: true, force: true}); }
});
