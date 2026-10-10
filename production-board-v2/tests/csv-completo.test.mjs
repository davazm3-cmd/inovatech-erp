import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepararCsv, celdaCsv} from '../apps/api/src/csv.js';

test('el artefacto conserva más de 20 000 filas, bytes, hash y escapes', async () => {
  async function* rows() {for (let i = 0; i < 20001; i++) yield [String(i), 'Paciente ficticio, "prueba"\nsegunda línea', '=1+1'];}
  const csv = await prepararCsv(['Folio', 'Texto', 'Fórmula'], rows());
  try {
    const chunks = []; for await (const b of csv.abrir()) chunks.push(b);
    const body = Buffer.concat(chunks);
    assert.equal(csv.rows, 20001); assert.equal(csv.bytes, body.length);
    assert.equal(csv.sha256, createHash('sha256').update(body).digest('hex'));
    assert.ok(body.toString().includes('20000,"Paciente ficticio'));
    assert.equal(celdaCsv('=1+1'), "'=1+1");
  } finally {await csv.limpiar();}
});

test('una fuente interrumpida rechaza la generación antes de exponer un archivo', async () => {
  async function* rows() {yield ['primera']; throw new Error('fuente interrumpida');}
  await assert.rejects(prepararCsv(['Folio'], rows()), /fuente interrumpida/);
});
