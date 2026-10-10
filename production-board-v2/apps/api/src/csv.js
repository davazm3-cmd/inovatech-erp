import {createHash} from 'node:crypto';
import {mkdtemp, open, rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export function celdaCsv(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Termina y verifica el artefacto ANTES de enviarlo. No retiene toda la exportación en memoria.
// rows es un iterable asíncrono de filas ya autorizadas; ninguna política de negocio vive aquí.
export async function prepararCsv(head, rows) {
  const dir = await mkdtemp(join(tmpdir(), 'innovatech-csv-'));
  const path = join(dir, 'exportacion.csv');
  const hash = createHash('sha256');
  const limpiar = () => rm(dir, {recursive: true, force: true});
  let file, count = 0, bytes = 0;
  try {
    file = await open(path, 'wx', 0o600);
    const escribir = async text => {
      const b = Buffer.from(text); hash.update(b); bytes += b.length;
      await file.writeFile(b);
    };
    await escribir(`\uFEFF${head.map(celdaCsv).join(',')}\r\n`);
    for await (const row of rows) {await escribir(`${row.map(celdaCsv).join(',')}\r\n`); count++;}
    await file.close(); file = null;
    return {rows: count, bytes, sha256: hash.digest('hex'), limpiar, abrir() {
      const stream = createReadStream(path);
      stream.once('close', () => {limpiar().catch(() => {});});
      return stream;
    }};
  } catch (e) {await file?.close().catch(() => {}); await limpiar(); throw e;}
}
