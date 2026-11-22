// Las pruebas que crean repositorios desechables no deben tocar el repositorio desde el que se corren aunque hereden GIT_DIR, como
// pasa dentro del gancho pre-push (incidente del 2026-11-22). Se corre erp-recuperacion-codigo-cleanup con GIT_DIR apuntando a un
// repositorio desechable «víctima» y se comprueba que queda intacto: configuración, referencias, HEAD, índice y registro.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, readFile, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const SUITE = 'tests/erp-recuperacion-codigo-cleanup.test.mjs';
// Sin variables de Git ni NODE_TEST_CONTEXT (con ella, la suite hija reportaría a esta y no por su salida).
const sinGit = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && k !== 'NODE_TEST_CONTEXT'));

async function huella(repo) {
  const git = (...a) => spawnSync('git', a, {cwd: repo, encoding: 'utf8', env: sinGit()}).stdout;
  const hash = async f => createHash('sha256').update(await readFile(join(repo, '.git', f))).digest('hex');
  return {
    config: await readFile(join(repo, '.git', 'config'), 'utf8'),
    refs: git('for-each-ref', '--format=%(refname) %(objectname)'),
    head: git('rev-parse', 'HEAD'),
    indice: await hash('index'),
    registro: git('log', '--all', '--format=%H %s'),
    archivos: (await readdir(repo)).sort().join(','),
  };
}

test('erp-recuperacion-codigo-cleanup con GIT_DIR heredado deja intacto ese repositorio', async t => {
  const victima = await mkdtemp(join(tmpdir(), 'inovatech-git-victima-'));
  t.after(() => rm(victima, {recursive: true, force: true}));
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], {cwd: victima, encoding: 'utf8', env: sinGit()});
    assert.equal(r.status, 0, r.stderr);
  };
  git('init', '--quiet', '-b', 'rama-victima');
  git('config', 'user.name', 'Víctima sintética');
  git('config', 'user.email', 'victima@example.invalid');
  await writeFile(join(victima, 'LEEME.txt'), 'repositorio desechable\n');
  git('add', 'LEEME.txt');
  git('commit', '--quiet', '-m', 'inicial');
  const antes = await huella(victima);

  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', SUITE], {cwd: RAIZ, encoding: 'utf8', env: {...sinGit(), GIT_DIR: join(victima, '.git')}});
  assert.equal(r.status, 0, `la suite debe pasar con GIT_DIR heredado:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /^# fail 0$/m);

  assert.deepEqual(await huella(victima), antes, 'el repositorio de GIT_DIR queda intacto');
});
