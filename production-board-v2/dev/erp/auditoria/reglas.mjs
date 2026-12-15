// Corre las reglas de la red 1 (SPEC-AUDITORIA, RAU-62). Solo lee.
//   node dev/erp/auditoria/reglas.mjs [--raiz <carpeta del repo>] [--regla <id>] [--json]   avisos del código
//   node dev/erp/auditoria/reglas.mjs --admision [--regla <id>]                             antes y después de cada arreglo de origen
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {abrirFuente} from './reglas/comun.mjs';
import {REGLAS} from './reglas/codigo.mjs';

const toca = (a, x) => a.archivo === x.archivo && (!x.contiene || `${a.codigo} ${a.mensaje}`.includes(x.contiene));

export function correrRegla(regla, fuente) {
  const todos = regla.revisar(fuente);
  return {avisos: todos.filter((a) => !(regla.excepciones ?? []).some((x) => toca(a, x))), exceptuados: todos.filter((a) => (regla.excepciones ?? []).some((x) => toca(a, x))).length};
}

/** Condiciones 1 y 2 de RAU-62: avisa en el código anterior al arreglo y calla en el ya arreglado. */
export function admitir(regla, antes, despues, caso) {
  const en = (f) => correrRegla(regla, f).avisos.filter((a) => toca(a, caso)).length;
  const previos = en(antes), quedan = en(despues);
  return {previos, quedan, detecta: previos > 0, calla: quedan === 0};
}

function conArbol(raiz, ref, usar) {
  const base = mkdtempSync(path.join(tmpdir(), 'reglas-'));
  try {
    const tar = execFileSync('git', ['archive', '--format=tar', ref, 'production-board-v2/apps', 'production-board-v2/deploy'], {cwd: raiz, maxBuffer: 1 << 30});
    execFileSync('tar', ['-x', '-C', base], {input: tar});
    return usar(abrirFuente(base));
  } finally { rmSync(base, {recursive: true, force: true}); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
  const raiz = path.resolve(arg('--raiz') ?? execFileSync('git', ['rev-parse', '--show-toplevel'], {cwd: path.dirname(fileURLToPath(import.meta.url)), encoding: 'utf8'}).trim());
  const reglas = REGLAS.filter((r) => !arg('--regla') || r.id === arg('--regla'));
  if (!reglas.length) { console.error('No existe esa regla.'); process.exit(1); }
  if (process.argv.includes('--admision')) {
    const filas = [];
    for (const regla of reglas) for (const caso of regla.casos) {
      const r = conArbol(raiz, `${caso.commit}^`, (a) => conArbol(raiz, caso.commit, (d) => admitir(regla, a, d, caso)));
      filas.push({regla: regla.id, arreglo: caso.commit, ...r});
    }
    console.table(filas);
    if (filas.some((x) => !x.detecta || !x.calla)) process.exitCode = 1;
  } else {
    const fuente = abrirFuente(raiz), salida = reglas.map((r) => ({id: r.id, clase: r.clase, nombre: r.nombre, ...correrRegla(r, fuente)}));
    if (process.argv.includes('--json')) console.log(JSON.stringify({reglas: salida, ilegibles: fuente.ilegibles}, null, 1));
    else {
      for (const r of salida) { console.log(`\n${r.id} · ${r.nombre} · ${r.avisos.length} avisos, ${r.exceptuados} exceptuados`); for (const a of r.avisos) console.log(`  ${a.archivo.replace('production-board-v2/', '')}:${a.linea} ${a.mensaje}\n     ${a.codigo.slice(0, 150)}`); }
      if (fuente.ilegibles.length) console.log('\nSin analizar:', fuente.ilegibles);
    }
  }
}
