import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {fechaDiaTexto} from '../../../shared/fechas-texto.js';

// Bloque F (docs/ERP-PENDIENTES.md, IMP-06): aviso de saldo vencido (regla «Saldo vencido», finanzas.vencido) evaluado bajo
// demanda (POST /api/v1/finanzas/avisos-vencidos/evaluacion, `evaluarSaldosVencidos`) sobre PostgreSQL real.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['finanzas', 'coordinador', 'lectura', 'tecnico', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const operaciones = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n;
const avisos = async () => (await owner.query(`SELECT id,entity,entity_id,title,body,severity,audience_permission,(created_at AT TIME ZONE $2)::date::text AS dia
  FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.vencido' ORDER BY title`, [lab, config.laboratoryTimezone])).rows;
async function regla(panel) {
  const r = (await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).body.items.find(x => x.kind === 'finanzas.vencido');
  const w = await http.post(S.admin, '/api/v1/configuracion/avisos/reglas/finanzas.vencido', {expected_revision: r.revision, panel, email: r.email,
    audience_permission: r.audience_permission});
  assert.equal(w.status, 200, JSON.stringify(w.body));
}

test('saldo vencido bajo demanda: con finanzas.cobranza; un aviso por cliente y día para la audiencia de la regla, sin importes; con la regla apagada no avisa', async () => {
  const hoy = (await owner.query("SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d", [config.laboratoryTimezone])).rows[0].d;
  // Clientes con algún cargo con saldo y vencimiento anterior a hoy, calculado aparte en SQL.
  const vencidos = (await owner.query(`SELECT ch.customer_id,cu.display_name,count(*)::int AS n,min(ch.due_date)::text AS primero FROM charges ch
    JOIN customers cu ON cu.id=ch.customer_id WHERE ch.laboratory_id=$1 AND ch.due_date<$2::date
    AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)+coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0)
    GROUP BY ch.customer_id,cu.display_name ORDER BY cu.display_name`, [lab, hoy])).rows;
  assert.ok(vencidos.length > 0, 'la semilla tiene clientes con saldo vencido');
  // La semilla de demostración ya registró avisos de ejemplo (uno por cargo) al sembrar: los de hoy cuentan como el aviso
  // del día de ese cliente. La evaluación solo avisa a los demás.
  const antes = await avisos();
  const avisadosHoy = new Set(antes.filter(a => a.dia === hoy).map(a => a.entity_id));
  const nuevos = vencidos.filter(v => !avisadosHoy.has(v.customer_id));
  assert.ok(nuevos.length > 0, 'hay clientes con saldo vencido sin aviso de hoy');

  // Sin permiso de cobranza: 403 antes de reservar la operación.
  for (const quien of [S.coordinador, S.lectura, S.tecnico]) {
    const r = await http.post(quien, '/api/v1/finanzas/avisos-vencidos/evaluacion', {});
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(await operaciones(r.key), 0);
  }

  // La regla apagada (Configuración › Notificaciones) no avisa: el ajuste tiene efecto real.
  await regla(false);
  let r = await http.post(S.finanzas, '/api/v1/finanzas/avisos-vencidos/evaluacion', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.evaluados, r.body.notificados], [String(vencidos.length), '0']);
  assert.deepEqual(await avisos(), antes);

  // Encendida: un aviso por cliente con su número de cargos vencidos y el más antiguo, para la audiencia de la regla.
  await regla(true);
  r = await http.post(S.finanzas, '/api/v1/finanzas/avisos-vencidos/evaluacion', {});
  assert.deepEqual([r.body.evaluados, r.body.notificados], [String(vencidos.length), String(nuevos.length)]);
  const previos = new Set(antes.map(a => a.id));
  const emitidos = (await avisos()).filter(a => !previos.has(a.id));
  assert.deepEqual(emitidos.map(a => [a.entity, a.entity_id, a.title, a.body, a.severity, a.audience_permission]).sort(),
    nuevos.map(v => ['cliente', v.customer_id, `Saldo vencido: ${v.display_name}`, `${v.n} cargo(s) vencido(s); el más antiguo venció el ${fechaDiaTexto(v.primero)}.`,
      'advertencia', 'finanzas.leer']).sort());
  assert.ok(emitidos.every(a => !/\$|\d+\.\d{2}/.test(a.body)), 'el aviso no lleva importes');
  const [aud] = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='vencidos_evaluados'", [lab, r.key])).rows;
  assert.deepEqual(aud.data, {evaluados: String(vencidos.length), notificados: String(nuevos.length)});

  // Mismo día: no se repite.
  r = await http.post(S.finanzas, '/api/v1/finanzas/avisos-vencidos/evaluacion', {});
  assert.deepEqual([r.body.evaluados, r.body.notificados], [String(vencidos.length), '0']);
  assert.equal((await avisos()).length, antes.length + nuevos.length);

  // Audiencia: Finanzas lo recibe en su panel; el técnico (sin finanzas.leer) no.
  const lista = async s => (await http.get(s, '/api/v1/avisos?limit=100')).body.items.filter(a => a.kind === 'finanzas.vencido').length;
  assert.equal(await lista(S.finanzas), antes.length + nuevos.length);
  assert.equal(await lista(S.tecnico), 0);
});
