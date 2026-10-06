import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, esperarBloqueadas, afirmarEsperaEn} from './helpers.js';

// Avances simultáneos de una misma unidad de producción, sobre PostgreSQL real. Dos operaciones distintas que vieron la misma
// revisión: una avanza y la otra recibe el conflicto de revisión (nunca «inexistente» ni un segundo avance). El reintento de una
// misma operación (misma clave) devuelve el mismo acuse con un solo efecto. La fila de la unidad se retiene en una transacción
// de la prueba para fijar el orden de llegada: la primera en esperar es la primera en seguir.
// Cada petición concurrente usa su propia sesión (TRX-04): dos peticiones de una misma sesión ya se ordenan antes de llegar a
// la unidad (cada petición actualiza last_seen_at de su sesión, y la que llega después espera a que termine la primera). El
// reintento de la misma operación usa dos sesiones del MISMO usuario, porque la clave de operación es por usuario. Cada prueba
// afirma en qué candado espera cada petición.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['recepcion', 'coordinador', 'tecnico']) S[u] = await sesion(u);
  S.coordinador2 = await sesion('coordinador');
  S.tecnico2 = await sesion('tecnico');
});
after(async () => {await app.close(); await owner.end();});

// Orden nueva aprobada e incorporada: su UP con la revisión y la estación en que quedó.
async function unidadNueva() {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO'});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = (await owner.query('SELECT id,revision::text AS revision,station_id,node_ordinal FROM production_units WHERE laboratory_id=$1 AND order_id=$2',
    [lab, orderId])).rows[0];
  return {orderId, unitId: u.id, revision: u.revision, stationId: u.station_id, node: u.node_ordinal};
}
const avance = (who, u, extra = {}, key = randomUUID()) =>
  http.post(who, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: u.revision, ...extra}, {key});
// Dónde esperan: el avance, en la fila de la UP (unidadParaActualizar); el reintento de la MISMA operación, al reservar su
// clave (INSERT INTO operations) en el bloqueo de intención de esa clave (intent_key_lock, que toma el disparador de operations).
const EN_UNIDAD = {sentencia: /^SELECT 1 FROM production_units WHERE .*FOR UPDATE/, tabla: 'production_units'};
const EN_CLAVE_OPERACION = {sentencia: /^INSERT INTO operations\(/, tabla: 'advisory'};
// Con la fila de la UP retenida por el propietario: lanza `primero` y espera a que quede esperando esa fila, bloqueado por el
// propietario; lanza `segundo` y espera a que quede bloqueado por la primera petición en `esperaSegundo` (nunca en su sesión);
// después suelta la fila.
async function enOrden(unitId, primero, segundo, esperaSegundo) {
  const c = await owner.connect();
  let a, b;
  try {
    await c.query('BEGIN');
    const duenio = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, unitId]);
    a = primero();
    const [p] = await esperarBloqueadas(e => e.por.includes(duenio), {que: 'primera petición esperando la UP retenida'});
    afirmarEsperaEn(p, EN_UNIDAD, 'la primera petición');
    b = segundo();
    const [s] = await esperarBloqueadas(e => e.pid !== p.pid && e.por.includes(p.pid), {que: 'segunda petición bloqueada por la primera'});
    afirmarEsperaEn(s, esperaSegundo);
  } finally {await c.query('COMMIT'); c.release();}
  return Promise.all([a, b]);
}
// Lo que un avance escribe: salidas de la UP, participaciones de destajo, eventos de la orden, consumos y nodo actual.
const huella = async u => (await owner.query(`SELECT
    (SELECT count(*)::int FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='salida') AS salidas,
    (SELECT count(*)::int FROM piecework_participations WHERE laboratory_id=$1 AND unit_id=$2) AS participaciones,
    (SELECT count(*)::int FROM order_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='up_avanzo') AS eventos,
    (SELECT count(*)::int FROM inventory_consumptions WHERE laboratory_id=$1 AND production_unit_id=$2) AS consumos,
    (SELECT node_ordinal FROM production_units WHERE laboratory_id=$1 AND id=$2) AS nodo,
    (SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2) AS revision`, [lab, u.unitId])).rows[0];

test('dos avances distintos de la misma UP a la vez: uno avanza y el otro recibe el conflicto de revisión, sin duplicar nada', async () => {
  const u = await unidadNueva();
  const responsable = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-01'", [lab])).rows[0].id;
  const participacion = {responsable_staff_id: responsable, completitud: 'completa', tiempo_min: 20};
  const antes = await huella(u);
  const [a, b] = await enOrden(u.unitId, () => avance(S.coordinador, u, {participacion}), () => avance(S.coordinador2, u, {participacion}), EN_UNIDAD);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual([b.status, b.body.code], [409, 'REVISION_CAMBIO'], `la segunda operación vio la misma revisión: ${JSON.stringify(b.body)}`);
  const despues = await huella(u);
  assert.deepEqual([despues.salidas - antes.salidas, despues.participaciones - antes.participaciones, despues.eventos - antes.eventos,
    despues.consumos - antes.consumos, despues.nodo - antes.nodo], [1, 1, 1, 0, 1], 'un solo avance, una participación, un evento; ningún consumo');
  // La operación rechazada queda registrada como tal y no escribió nada.
  const rechazada = (await owner.query(`SELECT status,http_status,result->>'code' AS code FROM operations WHERE laboratory_id=$1 AND command='avanzarUnidad'
    AND status='rejected' AND result->>'code'='REVISION_CAMBIO' AND created_at>clock_timestamp()-interval '1 minute'`, [lab])).rows;
  assert.ok(rechazada.length >= 1);
});

test('reintento de la misma operación (misma clave) mientras la primera espera: mismo acuse, un solo efecto', async () => {
  const u = await unidadNueva();
  const antes = await huella(u);
  const key = randomUUID();
  // Dos sesiones del mismo técnico: el reintento espera la clave de la primera, que espera la UP retenida.
  const [a, b] = await enOrden(u.unitId, () => avance(S.tecnico, u, {}, key), () => avance(S.tecnico2, u, {}, key), EN_CLAVE_OPERACION);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual([b.status, b.body], [a.status, a.body], 'el reintento reproduce el acuse guardado');
  const despues = await huella(u);
  assert.deepEqual([despues.salidas - antes.salidas, despues.eventos - antes.eventos, despues.nodo - antes.nodo], [1, 1, 1]);
  // Y un tercer envío con la misma clave, ya terminado, también.
  const c = await avance(S.tecnico, u, {}, key);
  assert.deepEqual([c.status, c.body], [a.status, a.body]);
  assert.deepEqual(await huella(u), despues);
});
