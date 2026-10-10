// Retención de la clave de idempotencia por intención (apps/web/src/lib/intentos.js, H-01): prueba de unidad sin pilas
// (entra en `npm test`). Mientras el resultado de un comando es incierto (red caída o 5xx), reenviar el mismo cuerpo lleva
// la misma clave; un acuse (2xx) o un rechazo (4xx) cierran el intento; otro cuerpo es otra intención; una clave explícita
// se respeta. `enviar` es un doble del transporte que registra la clave de cada envío.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MENSAJE_INCIERTO, crearIntentos, enviarConIntentos, esIncierto, firmaArchivo } from '../apps/web/src/lib/intentos.js';

class ErrorHttp extends Error {
  constructor(status) { super(`HTTP ${status}`); this.status = status; }
}
const falloDeRed = () => new TypeError('Failed to fetch');

// Emisor de prueba: claves deterministas y un transporte que responde con la cola de resultados indicada.
function emisor(resultados) {
  let n = 0;
  const intentos = crearIntentos(() => `clave-${++n}`);
  const claves = [];
  const enviar = async (path, body, { key }) => {
    claves.push(key);
    const r = resultados.shift();
    if (r instanceof Error) throw r;
    return { ok: true, path, body, key, ...r };
  };
  const mandar = async (path, body, opciones) => {
    try { return await enviarConIntentos(intentos, enviar, path, body, opciones); } catch (e) { return e; }
  };
  return { intentos, claves, mandar };
}

const CAJA = '/logistica/caja';
const EFECTIVO = { customer_id: 'c1', amount: '137.25', receipt_reference: 'R-1' };

test('tras un 503 el mismo cuerpo reutiliza la clave, y tras el acuse la siguiente es nueva', async () => {
  const { claves, mandar } = emisor([new ErrorHttp(503), {}, {}]);
  const e = await mandar(CAJA, EFECTIVO);
  assert.equal(e.status, 503);
  assert.equal(e.incierto, true, 'el error sale marcado como incierto');
  await mandar(CAJA, { ...EFECTIVO });
  await mandar(CAJA, EFECTIVO);
  assert.deepEqual(claves, ['clave-1', 'clave-1', 'clave-2']);
});

test('tras un fallo de red el mismo cuerpo reutiliza la clave', async () => {
  const { claves, mandar } = emisor([falloDeRed(), falloDeRed(), {}]);
  const e = await mandar(CAJA, EFECTIVO);
  assert.ok(e instanceof TypeError);
  assert.equal(e.incierto, true);
  await mandar(CAJA, EFECTIVO);
  await mandar(CAJA, EFECTIVO);
  assert.deepEqual(claves, ['clave-1', 'clave-1', 'clave-1'], 'cada reintento incierto conserva la clave hasta el acuse');
});

test('cualquier 5xx es incierto (500, 502, 504)', async () => {
  const { claves, mandar } = emisor([new ErrorHttp(500), new ErrorHttp(502), new ErrorHttp(504), {}]);
  for (let i = 0; i < 4; i++) await mandar(CAJA, EFECTIVO);
  assert.deepEqual(claves, ['clave-1', 'clave-1', 'clave-1', 'clave-1']);
});

test('tras un 4xx el siguiente envío usa una clave nueva y el error no se marca como incierto', async () => {
  const { claves, mandar } = emisor([new ErrorHttp(422), new ErrorHttp(409), {}]);
  const e = await mandar(CAJA, EFECTIVO);
  assert.equal(e.status, 422);
  assert.equal(e.incierto, undefined);
  await mandar(CAJA, EFECTIVO);
  await mandar(CAJA, EFECTIVO);
  assert.deepEqual(claves, ['clave-1', 'clave-2', 'clave-3']);
});

test('tras un 2xx el siguiente envío del mismo cuerpo usa una clave nueva', async () => {
  const { claves, mandar } = emisor([{}, {}]);
  const r = await mandar(CAJA, EFECTIVO);
  assert.equal(r.key, 'clave-1');
  await mandar(CAJA, EFECTIVO);
  assert.deepEqual(claves, ['clave-1', 'clave-2']);
});

test('otro cuerpo u otra ruta llevan otra clave; la intención incierta anterior se conserva', async () => {
  const { claves, intentos, mandar } = emisor([new ErrorHttp(503), {}, {}, {}]);
  await mandar(CAJA, EFECTIVO);
  await mandar(CAJA, { ...EFECTIVO, amount: '138.00' });
  await mandar('/logistica/caja/otra', EFECTIVO);
  assert.equal(intentos.pendiente(CAJA, EFECTIVO), 'clave-1', 'el primer cuerpo sigue pendiente de confirmar');
  await mandar(CAJA, EFECTIVO);
  assert.deepEqual(claves, ['clave-1', 'clave-2', 'clave-3', 'clave-1']);
  assert.equal(intentos.pendiente(CAJA, EFECTIVO), null, 'con el acuse se libera');
});

test('una clave explícita se respeta y no se registra', async () => {
  const { claves, intentos, mandar } = emisor([new ErrorHttp(503), {}, {}]);
  await mandar(CAJA, EFECTIVO, { key: 'mia' });
  assert.equal(intentos.pendiente(CAJA, EFECTIVO), null);
  await mandar(CAJA, EFECTIVO, { key: 'mia' });
  await mandar(CAJA, EFECTIVO);
  assert.deepEqual(claves, ['mia', 'mia', 'clave-1']);
});

test('dos envíos simultáneos del mismo cuerpo comparten la clave (doble clic)', async () => {
  const { claves, mandar } = emisor([{}, {}]);
  await Promise.all([mandar(CAJA, EFECTIVO), mandar(CAJA, EFECTIVO)]);
  assert.deepEqual(claves, ['clave-1', 'clave-1']);
});

test('las opciones del transporte pasan sin cambios y el acuse se devuelve tal cual', async () => {
  const intentos = crearIntentos(() => 'k');
  let recibidas;
  const r = await enviarConIntentos(intentos, async (path, body, opciones) => { recibidas = opciones; return { folio: 'CJ-1' }; },
    CAJA, EFECTIVO, { headers: { 'X-Order-Context': 'ctx' } });
  assert.deepEqual(r, { folio: 'CJ-1' });
  assert.deepEqual(recibidas, { headers: { 'X-Order-Context': 'ctx' }, key: 'k' });
});

test('esIncierto: solo un 4xx es definitivo', () => {
  assert.equal(esIncierto(new ErrorHttp(400)), false);
  assert.equal(esIncierto(new ErrorHttp(499)), false);
  assert.equal(esIncierto(new ErrorHttp(500)), true);
  assert.equal(esIncierto(new ErrorHttp(503)), true);
  assert.equal(esIncierto(falloDeRed()), true);
  assert.equal(esIncierto(new SyntaxError('JSON inválido')), true);
});

test('firmaArchivo: el mismo archivo y destino dan la misma huella; otro archivo, otra', async () => {
  const archivo = { name: 'acuse.pdf', size: 2048, lastModified: 1760000000000, type: 'application/pdf' };
  const { claves, mandar } = emisor([falloDeRed(), {}, {}]);
  await mandar('/archivos', firmaArchivo({ entidad: 'envio', id: 'e1', file: archivo, visibilidad: 'operacional', categoria: 'evidencia_entrega' }));
  await mandar('/archivos', firmaArchivo({ entidad: 'envio', id: 'e1', file: { ...archivo }, visibilidad: 'operacional', categoria: 'evidencia_entrega' }));
  await mandar('/archivos', firmaArchivo({ entidad: 'envio', id: 'e1', file: { ...archivo, size: 4096 }, visibilidad: 'operacional', categoria: 'evidencia_entrega' }));
  assert.deepEqual(claves, ['clave-1', 'clave-1', 'clave-2']);
});

test('el aviso de resultado incierto dice que pudo guardarse y que reintentar no duplica', () => {
  assert.match(MENSAJE_INCIERTO, /No se pudo confirmar si se guardó/);
  assert.match(MENSAJE_INCIERTO, /no se duplicará/);
  assert.doesNotMatch(MENSAJE_INCIERTO, /conectar/);
});
