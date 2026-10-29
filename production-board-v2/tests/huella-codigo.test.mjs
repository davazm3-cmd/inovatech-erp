import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {huellaCodigo} from '../apps/api/src/huella.js';

// La huella es el árbol de production-board-v2 en Git: igual en dev y main cuando tienen los mismos archivos (David, 2026-10-29).
test('huella del código: árbol de Git de production-board-v2 y marca de cambios sin commit', () => {
  const raiz = fileURLToPath(new URL('..', import.meta.url));
  const arbol = execFileSync('git', ['-C', raiz, 'rev-parse', 'HEAD:./'], {encoding: 'utf8'}).trim().slice(0, 12);
  const sucio = execFileSync('git', ['-C', raiz, 'status', '--porcelain', '--', '.'], {encoding: 'utf8'}).trim() !== '';
  assert.equal(huellaCodigo(), sucio ? `${arbol}+cambios` : arbol);
  assert.equal(huellaCodigo('/'), 'desconocida');
});
