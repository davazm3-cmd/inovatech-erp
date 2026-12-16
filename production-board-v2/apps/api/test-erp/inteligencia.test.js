import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS, pagosYCostos} from './helpers.js';
import {operacion, sid, FINANZAS_ID} from '../src/semillas/_util.js';
import {ambito} from '../src/ajustes/index.js';
import {alertas, TOPE_FILAS, ULTIMAS_SQL} from '../src/dominio/inteligencia.js';
import {leerCalendarioPlazos} from '../src/dominio/captura-fechas.js';
import {diasHabilesAtrasoCaptura} from '../../../shared/captura-fechas.mjs';

// Inteligencia de Negocios sobre PostgreSQL real. Cada prueba crea sus propios datos y compara los indicadores con
// consultas INDEPENDIENTES a la base (otra formulación, misma definición). No dependen del orden de ejecución.
let app, http;
const S = {};
const lab = config.labId, tz = config.laboratoryTimezone;
const q = async (sql, args = []) => (await owner.query(sql, args)).rows;
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const kpi = (body, id) => body.kpis.find(k => k.id === id);
const LECTURAS = ['/api/v1/inteligencia/resumen', '/api/v1/inteligencia/hoy', '/api/v1/inteligencia/produccion', '/api/v1/inteligencia/calidad',
  '/api/v1/inteligencia/productividad', '/api/v1/inteligencia/rentabilidad', '/api/v1/inteligencia/clientes', '/api/v1/inteligencia/finanzas',
  '/api/v1/inteligencia/inventario', '/api/v1/inteligencia/logistica', '/api/v1/inteligencia/salud', '/api/v1/inteligencia/operacional',
  '/api/v1/inteligencia/estrategias', '/api/v1/inteligencia/metas', '/api/v1/inteligencia/hechos?kpi=calidad.nc', '/api/v1/inteligencia/alertas/ordenes_vencidas'];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'lectura', 'recepcion', 'finanzas']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['admin', 'lectura', 'finanzas'];

test('CA-002: un borrador privado no suma a por revisar ni al historial de clientes BI', async () => {
  const customer = (await uno("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [lab])).customer_id;
  const context = (await uno(`SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND customer_id IS NULL AND capture_duty='reception' AND kind='lab_staff' LIMIT 1`,
    [lab, USERS.recepcion])).id;
  const dentist = (await uno('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1', [lab, customer])).dentist_id;
  const item = await uno(`SELECT ci.id,ci.current_version,cv.unit,cv.details_schema_version FROM catalog_items ci
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE ci.laboratory_id=$1 AND ci.category='fija' AND cv.enabled LIMIT 1`, [lab]);
  assert.ok(item, 'la semilla provee un concepto sintético para el borrador');
  const antes = await http.get(S.coordinador, '/api/v1/inteligencia/hoy');
  assert.equal(antes.status, 200, JSON.stringify(antes.body));
  const agenda = body => body.agenda.find(x => x.id === 'por_revisar').conteo;
  const historia = async () => (await uno(`WITH u AS (${ULTIMAS_SQL}) SELECT total::int,ultima FROM u WHERE customer_id=$2`, [lab, customer]));
  const previa = await historia();
  const id = randomUUID(), work = randomUUID(), c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema)
      VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')`, [lab, id, USERS.recepcion, customer, context]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id)
      VALUES($1,$2,1,'Borrador BI SINTÉTICO',$3)`, [lab, id, dentist]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [lab, work, id]);
    await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,details_schema_version,details)
      VALUES($1,$2,1,$3,$4,'Trabajo BI SINTÉTICO',1,$5,$6,'{}')`, [lab, work, item.id, item.current_version, item.unit, item.details_schema_version]);
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    await c.query('COMMIT');
  } catch (error) {await c.query('ROLLBACK'); throw error;}
  finally {c.release();}
  const persisted = await uno(`SELECT o.submitted_at,a.review_status FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.id=$2`, [lab, id]);
  assert.equal(persisted.submitted_at, null);
  assert.equal(persisted.review_status, 'borrador');
  const despues = await http.get(S.coordinador, '/api/v1/inteligencia/hoy');
  assert.equal(despues.status, 200, JSON.stringify(despues.body));
  assert.equal(agenda(despues.body), agenda(antes.body));
  assert.deepEqual(await historia(), previa);
});

// Usuario sintético con concesiones directas (para combinaciones que ningún rol sembrado tiene).
async function usuarioCon(permisos) {
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `Prueba BI ${id.slice(0, 6)} · SINTÉTICO`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, id, p]);
  }
  return sesion(id);
}
// Pago manual sintético recibido hoy (como lo registraría Finanzas; ese módulo aún no existe en esta copia). Queda sin
// aplicar (anticipo): se usa el cliente SUSPENDIDO de la semilla, al que ninguna prueba aprueba órdenes, para que el
// anticipo no se aplique a cargos de otras pruebas (p. ej., flujo.test.js con CLN-001).
async function pagoHoy(monto) {
  const customer = (await uno("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-006' AND status='suspendido'", [lab])).customer_id;
  const op = await operacion(owner, config, {actor: FINANZAS_ID, command: 'registrarPago'});
  await owner.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id)
    VALUES($1,$2,$3,$4,'transferencia','SPEI-PRUEBA-BI',(now() AT TIME ZONE $5)::date,$6,$7,$8)`,
  [lab, randomUUID(), customer, monto, tz, sid(`contexto:lab_admin:${FINANZAS_ID}`), FINANZAS_ID, op]);
}
const estrategiaBase = (extra = {}) => ({titulo: `Estrategia de prueba ${randomUUID().slice(0, 5)} · SINTÉTICA`, descripcion: null, kpi_id: null, linea_base: null, meta: null,
  modo_avance: 'manual', responsable_id: USERS.calidad, fecha_inicio: '2026-01-01', fecha_limite: '2027-12-31', ...extra});

test('permisos: 401 sin sesión, 403 sin inteligencia.leer o sin inteligencia.gestionar', async () => {
  assert.equal((await app.inject({url: '/api/v1/inteligencia/hoy'})).statusCode, 401);
  for (const url of LECTURAS) {
    assert.equal((await http.get(S.tecnico, url)).status, 403, `técnico: ${url}`);
    assert.equal((await http.get(S.recepcion, url)).status, 403, `recepción: ${url}`);
  }
  for (const url of LECTURAS.filter(u => !/rentabilidad|finanzas/.test(u))) assert.equal((await http.get(S.coordinador, url)).status, 200, `coordinación: ${url}`);
  // Sin inteligencia.gestionar (cuerpos válidos para que la respuesta sea la autorización, no la validación).
  for (const s of [S.tecnico, S.coordinador, S.lectura]) {
    assert.equal((await http.post(s, '/api/v1/inteligencia/estrategias', estrategiaBase())).status, 403);
    assert.equal((await http.post(s, '/api/v1/inteligencia/metas', {expected_revision: '1', metas: {'calidad.fpy': '90'}, motivo: 'prueba'})).status, 403);
    assert.equal((await http.post(s, '/api/v1/inteligencia/pronosticos', {semana_inicio: '2030-01-07'})).status, 403);
  }
});

test('economía: sin ordenes.economia ni finanzas.leer el servidor omite importes y rechaza lo económico', async () => {
  const hoy = (await http.get(S.coordinador, '/api/v1/inteligencia/hoy')).body;
  const cob = kpi(hoy, 'hoy.cobranza_dia');
  assert.equal(cob.estado, 'restringido');
  assert.equal(cob.valor, null);
  assert.equal(cob.comparador, null);
  assert.equal(hoy.fuentes.finanzas.ultimo_hecho, null);
  assert.ok(!hoy.alertas.items.some(a => a.economico), 'sin alertas económicas');
  assert.ok(!hoy.agenda.some(x => x.id === 'cargos_vencen'));
  for (const url of ['/api/v1/inteligencia/finanzas', '/api/v1/inteligencia/rentabilidad', '/api/v1/inteligencia/alertas/cartera_vencida',
    '/api/v1/inteligencia/hechos?kpi=finanzas.saldo_por_cobrar', '/api/v1/inteligencia/hechos?kpi=hoy.cobranza_dia']) {
    assert.equal((await http.get(S.coordinador, url)).status, 403, url);
  }
  const cli = (await http.get(S.coordinador, '/api/v1/inteligencia/clientes?periodo=90d')).body;
  assert.equal(kpi(cli, 'clientes.concentracion_top5').estado, 'restringido');
  assert.equal(cli.top_criterio, 'ordenes');
  assert.ok(cli.top.length > 0 && cli.top.every(x => x.ingreso_cargado === null && x.saldo_vencido === null));
  for (const url of ['/api/v1/inteligencia/hoy', '/api/v1/inteligencia/clientes?periodo=90d', '/api/v1/inteligencia/salud', '/api/v1/inteligencia/estrategias']) {
    assert.doesNotMatch(JSON.stringify((await http.get(S.coordinador, url)).body), /CAR-\d|PAG-\d/, `${url} no expone cargos ni pagos`);
  }
  // Con economía: valores presentes.
  const dir = (await http.get(S.lectura, '/api/v1/inteligencia/hoy')).body;
  assert.equal(kpi(dir, 'hoy.cobranza_dia').estado, 'ok');
  assert.match(kpi(dir, 'hoy.cobranza_dia').valor, /^\d+\.\d{2}$/);
  const fin = await http.get(S.finanzas, '/api/v1/inteligencia/finanzas?periodo=30d');
  assert.equal(fin.status, 200, 'finanzas.leer basta para la pestaña de finanzas');
  assert.ok(fin.body.kpis.length > 0 && fin.body.kpis.every(k => k.estado === 'ok' || k.estado === 'sin_datos'));
});

test('exactitud: los indicadores cuadran con consultas independientes a la base', async () => {
  const r = (await http.get(S.lectura, '/api/v1/inteligencia/produccion?periodo=30d')).body;
  const d = `(now() AT TIME ZONE '${tz}')::date-29`;
  const x = await uno(`SELECT
    (SELECT count(*) FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NULL AND (o.submitted_at AT TIME ZONE $2)::date>=${d})::text AS recibidas,
    (SELECT count(*) FROM order_admin WHERE laboratory_id=$1 AND (delivered_at AT TIME ZONE $2)::date>=${d})::text AS entregadas,
    (SELECT round(avg(extract(epoch FROM oa.delivered_at-o.submitted_at)/86400),1)::text FROM order_admin oa JOIN orders o ON o.id=oa.order_id
      WHERE oa.laboratory_id=$1 AND (oa.delivered_at AT TIME ZONE $2)::date>=${d}) AS ciclo,
    (SELECT count(*) FROM (SELECT DISTINCT unit_id FROM quality_inspections WHERE laboratory_id=$1 AND outcome='aprobada' AND (at AT TIME ZONE $2)::date>=${d}) t)::text AS liberadas`, [lab, tz]);
  assert.equal(kpi(r, 'produccion.ot_recibidas').valor, x.recibidas);
  assert.equal(kpi(r, 'produccion.ot_entregadas').valor, x.entregadas);
  assert.equal(kpi(r, 'produccion.ciclo_promedio').valor, x.ciclo);
  assert.equal(kpi(r, 'produccion.up_liberadas').valor, x.liberadas);
  assert.equal(kpi(r, 'produccion.entregas_por_dia').valor, (await uno('SELECT round($1::numeric/30,2)::text AS v', [x.entregadas])).v);
  assert.equal(r.periodo.dias, 30);
  // Comparador: misma definición sobre la ventana anterior y delta exacto.
  const rec = kpi(r, 'produccion.ot_recibidas');
  assert.equal(rec.comparador.delta, String(Number(rec.valor) - Number(rec.comparador.valor_anterior)));
  assert.equal(rec.comparador.etiqueta, 'vs. 30 días previos');

  const cal = (await http.get(S.lectura, '/api/v1/inteligencia/calidad?periodo=30d')).body;
  const y = await uno(`SELECT CASE WHEN count(*)>0 THEN round(100.0*count(*) FILTER (WHERE outcome='aprobada')/count(*),1)::text END AS fpy
    FROM quality_inspections WHERE laboratory_id=$1 AND attempt=1 AND (at AT TIME ZONE $2)::date>=${d}`, [lab, tz]);
  const z = await uno(`SELECT (SELECT count(*) FROM nonconformities WHERE laboratory_id=$1 AND (created_at AT TIME ZONE $2)::date>=${d})::text AS nc,
    (SELECT count(*) FROM reworks WHERE laboratory_id=$1 AND (created_at AT TIME ZONE $2)::date>=${d})::text AS rt`, [lab, tz]);
  assert.equal(kpi(cal, 'calidad.fpy').valor, y.fpy);
  assert.equal(kpi(cal, 'calidad.nc').valor, z.nc);
  assert.equal(kpi(cal, 'calidad.retrabajos').valor, z.rt);

  const fin = (await http.get(S.lectura, '/api/v1/inteligencia/finanzas?periodo=30d')).body;
  // AUD-68: el saldo vencido no cuenta lo por decidir (orden cancelada sin unidades de producción, sin decisión «se cobra» vigente:
  // una revertida no cuenta, AUD-81).
  const f = await uno(`WITH s AS (SELECT ch.due_date,ch.amount-coalesce(a.s,0)-coalesce(x.s,0) AS saldo,
        (oa.cancelled_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.order_id=ch.order_id)
          AND NOT EXISTS(SELECT 1 FROM collection_decisions d WHERE d.charge_id=ch.id AND d.decision='se_cobra'
            AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.decision_id=d.id))) AS pd FROM charges ch
      LEFT JOIN order_admin oa ON oa.order_id=ch.order_id
      LEFT JOIN (SELECT charge_id,sum(amount) s FROM payment_applications GROUP BY 1) a ON a.charge_id=ch.id
      LEFT JOIN (SELECT charge_id,sum(amount) s FROM charge_credits GROUP BY 1) x ON x.charge_id=ch.id WHERE ch.laboratory_id=$1)
    SELECT coalesce(sum(saldo) FILTER (WHERE saldo>0),0)::numeric(14,2)::text AS saldo,
      coalesce(sum(saldo) FILTER (WHERE saldo>0 AND due_date<(now() AT TIME ZONE $2)::date AND NOT pd),0)::numeric(14,2)::text AS vencido,
      (SELECT coalesce(sum(amount),0) FROM payments WHERE laboratory_id=$1 AND reversed_at IS NULL AND received_on>=${d})::numeric(14,2)::text AS cobrado FROM s`, [lab, tz]);
  assert.equal(kpi(fin, 'finanzas.saldo_por_cobrar').valor, f.saldo);
  assert.equal(kpi(fin, 'finanzas.vencido').valor, f.vencido);
  assert.equal(kpi(fin, 'finanzas.cobrado').valor, f.cobrado);
  // El aging reparte exactamente el saldo al corte: sus rangos más lo «por decidir», que va aparte (AUD-59).
  assert.equal((await uno('SELECT sum(x::numeric)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [[...fin.aging.tramos.map(b => b.monto), fin.aging.por_decidir.monto]])).t,
    f.saldo);

  const hoy = (await http.get(S.lectura, '/api/v1/inteligencia/hoy')).body;
  const h = await uno("SELECT count(DISTINCT order_id)::text AS n FROM production_units WHERE laboratory_id=$1 AND status IN ('en_flujo','lista')", [lab]);
  assert.equal(kpi(hoy, 'hoy.ot_en_produccion').valor, h.n);

  const inv = (await http.get(S.lectura, '/api/v1/inteligencia/inventario')).body;
  const i = await uno(`SELECT (SELECT count(*) FROM skus WHERE laboratory_id=$1 AND active)::text AS articulos,
    (SELECT count(*) FROM (SELECT lot_id FROM stock_balances WHERE laboratory_id=$1 GROUP BY lot_id HAVING sum(on_hand)>0) t)::text AS lotes`, [lab]);
  assert.equal(kpi(inv, 'inventario.articulos').valor, i.articulos);
  assert.equal(kpi(inv, 'inventario.lotes').valor, i.lotes);
  // Desde la fase 2 el valor viene de la valuación de Inventarios (dirección tiene inventario.costos); su exactitud se
  // prueba en inteligencia-f2.test.js.
  assert.equal(kpi(inv, 'inventario.valor').estado, 'ok');
});

test('detalle de hechos: las filas cuadran con el indicador y respetan filtros', async () => {
  for (const [id, url] of [['produccion.ot_recibidas', 'produccion'], ['produccion.ot_entregadas', 'produccion'], ['calidad.nc', 'calidad'], ['calidad.retrabajos', 'calidad'],
    ['logistica.entregas_registradas', 'logistica'], ['productividad.pasos_completados', 'productividad']]) {
    const tab = (await http.get(S.coordinador, `/api/v1/inteligencia/${url}?periodo=90d`)).body;
    const h = await http.get(S.coordinador, `/api/v1/inteligencia/hechos?kpi=${id}&periodo=90d`);
    assert.equal(h.status, 200, id);
    // El detalle trae hasta TOPE_FILAS filas y avisa cuando el indicador las rebasa (la base compartida de la suite crece con
    // cada archivo): las filas son el valor del indicador, o el tope con el aviso de truncado.
    const valor = Number(kpi(tab, id).valor);
    assert.equal(h.body.truncado, valor > TOPE_FILAS, `${id}: truncado solo si el indicador rebasa el tope`);
    assert.equal(h.body.filas.length, Math.min(valor, TOPE_FILAS), `${id}: filas = valor`);
    assert.ok(h.body.columnas.length > 0 && h.body.modulo);
    assert.doesNotMatch(JSON.stringify(h.body), /Paciente|patient/i, 'sin datos del paciente');
  }
  // Filtro por línea: las NC de la línea Fija coinciden con su fila del desglose por línea y con el indicador filtrado.
  const porLinea = (await http.get(S.coordinador, '/api/v1/inteligencia/calidad?periodo=90d')).body.por_linea.find(l => l.linea === 'fija');
  const hf = (await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=calidad.nc&periodo=90d&linea=fija')).body;
  assert.equal(hf.filas.length, porLinea.nc);
  const fija = (await http.get(S.coordinador, '/api/v1/inteligencia/productividad?periodo=90d&linea=fija')).body;
  assert.equal(fija.filtros.linea, 'fija');
  assert.ok(fija.por_linea.length > 0 && fija.por_linea.every(l => l.linea === 'fija'));
  const pasosFija = (await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=productividad.pasos_completados&periodo=90d&linea=fija')).body;
  const pasosValor = Number(kpi(fija, 'productividad.pasos_completados').valor);
  assert.equal(pasosFija.filas.length, Math.min(pasosValor, TOPE_FILAS));
  assert.equal(pasosFija.truncado, pasosValor > TOPE_FILAS);
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=no.existe')).status, 400);
  // El margen es el cálculo de Finanzas fase 2 (órdenes con costos completos); dirección ve ventas, costos y nómina.
  assert.equal((await http.get(S.lectura, '/api/v1/inteligencia/hechos?kpi=rentabilidad.margen_pct')).body.estado, 'ok');
});

test('hoy: una orden capturada y un pago recibido hoy mueven los indicadores del día', async () => {
  const antes = (await http.get(S.lectura, '/api/v1/inteligencia/hoy')).body;
  const {orderId} = await capturarOrden(http, S.recepcion, {patient: 'Paciente BI · SINTÉTICO'});
  await pagoHoy('1234.56');
  const despues = (await http.get(S.lectura, '/api/v1/inteligencia/hoy')).body;
  assert.equal(Number(kpi(despues, 'hoy.ordenes_ingresadas').valor), Number(kpi(antes, 'hoy.ordenes_ingresadas').valor) + 1);
  const esperado = (await uno('SELECT ($1::numeric+1234.56)::numeric(14,2)::text AS v', [kpi(antes, 'hoy.cobranza_dia').valor])).v;
  assert.equal(kpi(despues, 'hoy.cobranza_dia').valor, esperado);
  const folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).folio;
  const h = (await http.get(S.lectura, '/api/v1/inteligencia/hechos?kpi=hoy.ordenes_ingresadas')).body;
  assert.ok(h.filas.some(f => f.folio === folio), 'la orden nueva aparece en los hechos del día');
  // La base compartida puede superar el tope de este detalle; el indicador sigue
  // siendo completo y el contrato existente debe declarar el recorte.
  const total=Number((await uno(`SELECT count(*)::int AS n FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NULL
    AND o.submitted_at>=((now() AT TIME ZONE $2)::date::timestamp AT TIME ZONE $2)
    AND o.submitted_at<(((now() AT TIME ZONE $2)::date+1)::timestamp AT TIME ZONE $2)`,[lab,tz])).n);
  assert.equal(kpi(despues, 'hoy.ordenes_ingresadas').valor,String(total),'el indicador conserva el conteo completo');
  assert.equal(h.filas.length,Math.min(total,TOPE_FILAS));
  assert.equal(h.truncado,total>TOPE_FILAS,'el recorte nunca se presenta como detalle completo');
  assert.ok(despues.agenda.find(a => a.id === 'por_revisar').conteo >= 1);
});

test('periodos: validación y ventanas comparables (mismo tramo transcurrido)', async () => {
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/produccion?periodo=anual')).status, 400);
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/produccion?otro=1')).status, 400);
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/productividad?estacion=no_existe')).status, 400);
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/productividad?linea=no_existe')).status, 400);
  const sem = (await http.get(S.coordinador, '/api/v1/inteligencia/produccion?periodo=semana')).body.periodo;
  assert.equal(new Date(`${sem.desde}T12:00:00Z`).getUTCDay(), 1, 'la semana inicia en lunes (laboratorio.operacion)');
  assert.equal(new Date(`${sem.comparador.desde}T12:00:00Z`).getUTCDay(), 1);
  const mes = (await http.get(S.coordinador, '/api/v1/inteligencia/produccion?periodo=mes')).body.periodo;
  assert.match(mes.desde, /-01$/);
  assert.match(mes.comparador.desde, /-01$/);
  assert.equal(mes.hasta, (await uno('SELECT (now() AT TIME ZONE $1)::date::text AS d', [tz])).d);
  const def = (await http.get(S.coordinador, '/api/v1/inteligencia/produccion')).body.periodo;
  assert.equal(def.id, (await http.get(S.coordinador, '/api/v1/inteligencia/resumen')).body.periodo_default, 'sin periodo se usa el configurado');
});

test('alertas: reglas configuradas, detalle por rango y estado sin configuración', async () => {
  const hoy = (await http.get(S.lectura, '/api/v1/inteligencia/hoy')).body;
  assert.equal(hoy.alertas.configurada, true);
  // Fase 2: ya no hay alertas pendientes de módulo; las de Equipos e Inventarios son reglas configuradas (096).
  assert.deepEqual(hoy.alertas.pendientes, []);
  assert.deepEqual(hoy.alertas.sin_configurar, []);
  // Una orden cancelada (D2 (a), D27) ya no está vencida.
  // Respuesta 18: con calendario laboral vigente (otra prueba del grupo lo configura) solo cuenta un día hábil de atraso o
  // más; sin calendario, toda fecha compromiso anterior a hoy. En fin de semana las dos reglas dan números distintos.
  const fechaHoy = (await uno('SELECT (now() AT TIME ZONE $1)::date::text AS d', [tz])).d;
  const compromisos = (await q(`SELECT committed_due_date::text AS f FROM order_admin WHERE laboratory_id=$1 AND review_status='revisada_conforme'
    AND delivered_at IS NULL AND cancelled_at IS NULL AND committed_due_date<$2::date`, [lab, fechaHoy])).map(r => r.f);
  const calendario = await leerCalendarioPlazos(owner, {labId: lab}, fechaHoy);
  const venc = {n: calendario ? compromisos.filter(f => diasHabilesAtrasoCaptura({vencimiento: f, hoy: fechaHoy, calendar: calendario}) > 0).length : compromisos.length};
  const det = (await http.get(S.lectura, '/api/v1/inteligencia/alertas/ordenes_vencidas')).body;
  assert.deepEqual([det.registros, det.truncado], [det.items.length, false], 'el detalle dice cuántos registros hay en total');
  assert.equal(det.atraso_habiles, Boolean(calendario));
  assert.equal(det.items.length, venc.n);
  assert.equal(hoy.alertas.items.find(a => a.id === 'ordenes_vencidas')?.conteo ?? 0, venc.n);
  const inact = (await http.get(S.coordinador, '/api/v1/inteligencia/alertas/clientes_inactivos?rango=1-30')).body;
  assert.equal(inact.rango, '1-30');
  assert.equal(inact.items.length, inact.rangos.find(r => r.id === '1-30').conteo);
  assert.ok(inact.items.length > 0 && inact.items.every(x => x.dias >= 1 && x.dias <= 30 && x.historico === null), 'sin importes para coordinación');
  const cart = (await http.get(S.lectura, '/api/v1/inteligencia/alertas/cartera_vencida?rango=1-30')).body;
  assert.equal((await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [cart.items.map(x => x.saldo)])).t, cart.total);
  assert.equal((await http.get(S.lectura, '/api/v1/inteligencia/alertas/no_existe')).status, 400);
  // Sin reglas configuradas: no se inventan alertas.
  const sinCfg = await alertas(null, {alertasCfg: null});
  assert.deepEqual({configurada: sinCfg.configurada, items: sinCfg.items}, {configurada: false, items: []});
});

test('metas: lectura según permisos y guardado versionado que conserva las metas no visibles', async () => {
  const coord = (await http.get(S.coordinador, '/api/v1/inteligencia/metas')).body;
  const margen = coord.items.find(i => i.kpi_id === 'rentabilidad.margen_pct');
  assert.equal(margen.restringido, true);
  assert.equal(margen.valor, null);
  const gestorSinEconomia = await usuarioCon(['inteligencia.leer', 'inteligencia.gestionar']);
  const cur = (await http.get(S.admin, '/api/v1/inteligencia/metas')).body;
  const margenAntes = cur.items.find(i => i.kpi_id === 'rentabilidad.margen_pct').valor;
  assert.equal((await http.post(gestorSinEconomia, '/api/v1/inteligencia/metas',
    {expected_revision: cur.revision, metas: {'rentabilidad.margen_pct': '40'}, motivo: 'prueba sin economía'})).status, 403);
  assert.equal((await http.post(gestorSinEconomia, '/api/v1/inteligencia/metas', {expected_revision: cur.revision, metas: {'calidad.fpy': 'abc'}, motivo: 'x'})).status, 400);
  assert.equal((await http.post(gestorSinEconomia, '/api/v1/inteligencia/metas', {expected_revision: cur.revision, metas: {'no.existe': '1'}, motivo: 'x'})).status, 400);
  assert.equal((await http.post(gestorSinEconomia, '/api/v1/inteligencia/metas', {expected_revision: cur.revision, metas: {}, motivo: 'x'})).status, 400);
  const ok = await http.post(gestorSinEconomia, '/api/v1/inteligencia/metas', {expected_revision: cur.revision, metas: {'calidad.fpy': '92.5'}, motivo: 'Meta de prueba · SINTÉTICA'});
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.revision, String(Number(cur.revision) + 1));
  const stale = await http.post(gestorSinEconomia, '/api/v1/inteligencia/metas', {expected_revision: cur.revision, metas: {'calidad.fpy': '91'}, motivo: 'tarde'});
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'REVISION_CAMBIO');
  const despues = (await http.get(S.admin, '/api/v1/inteligencia/metas')).body;
  assert.equal(despues.items.find(i => i.kpi_id === 'calidad.fpy').valor, '92.5');
  assert.equal(despues.items.find(i => i.kpi_id === 'rentabilidad.margen_pct').valor, margenAntes, 'la meta económica no visible se conserva');
  const v = await uno("SELECT v.payload,v.reason FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.metas'", [lab]);
  assert.equal(v.payload.metas['calidad.fpy'], 92.5);
  assert.equal(v.reason, 'Meta de prueba · SINTÉTICA');
  assert.equal((await uno("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND action='metas_guardadas' AND operation_id=$2", [lab, ok.key])).n, 1);
  // La meta aparece en la tarjeta del indicador con su cumplimiento calculado.
  const cal = (await http.get(S.coordinador, '/api/v1/inteligencia/calidad?periodo=90d')).body;
  const fpy = kpi(cal, 'calidad.fpy');
  assert.equal(fpy.meta.valor, '92.5');
  if (fpy.valor !== null) assert.equal(fpy.meta.cumple, Number(fpy.valor) >= 92.5);
  // Restituye la meta para no alterar otras ejecuciones.
  assert.equal((await http.post(S.admin, '/api/v1/inteligencia/metas', {expected_revision: ok.body.revision, metas: {'calidad.fpy': null}, motivo: 'Restituir prueba'})).status, 200);
});

test('estrategias: alta, edición, avance, estados y bitácora con concurrencia optimista', async () => {
  assert.equal((await http.post(S.admin, '/api/v1/inteligencia/estrategias', estrategiaBase({fecha_limite: '2025-12-31'}))).status, 400, 'límite antes del inicio');
  assert.equal((await http.post(S.admin, '/api/v1/inteligencia/estrategias', estrategiaBase({modo_avance: 'kpi', kpi_id: 'calidad.fpy'}))).status, 400, 'kpi sin base/meta');
  assert.equal((await http.post(S.admin, '/api/v1/inteligencia/estrategias', estrategiaBase({linea_base: '1', meta: '2'}))).status, 400, 'base sin indicador');
  assert.equal((await http.post(S.admin, '/api/v1/inteligencia/estrategias', estrategiaBase({kpi_id: 'hoy.ordenes_ingresadas'}))).status, 400, 'indicador no vinculable');
  const noUser = await http.post(S.admin, '/api/v1/inteligencia/estrategias', estrategiaBase({responsable_id: randomUUID()}));
  assert.equal(noUser.status, 422);
  assert.equal(noUser.body.code, 'RESPONSABLE_INVALIDO');
  const igual = await http.post(S.admin, '/api/v1/inteligencia/estrategias', estrategiaBase({modo_avance: 'kpi', kpi_id: 'calidad.fpy', linea_base: '90', meta: '90.0'}));
  assert.equal(igual.status, 422);
  assert.equal(igual.body.code, 'META_IGUAL_A_BASE');

  const alta = await http.post(S.admin, '/api/v1/inteligencia/estrategias', estrategiaBase({kpi_id: 'calidad.fpy'}));
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  assert.match(alta.body.codigo, /^EST-\d{3,}$/);
  const id = alta.body.estrategia_id;
  const fila = await uno('SELECT status,progress_mode,progress_pct::text AS p,revision::text AS r FROM bi_strategies WHERE laboratory_id=$1 AND id=$2', [lab, id]);
  assert.deepEqual(fila, {status: 'en_curso', progress_mode: 'manual', p: '0.00', r: '1'});

  const av = await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/avance`, {expected_revision: '1', avance: '40', nota: 'Primer avance de prueba'});
  assert.equal(av.status, 200);
  assert.equal(av.body.avance, '40.00');
  const stale = await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/avance`, {expected_revision: '1', avance: '50'});
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'REVISION_CAMBIO');
  assert.equal((await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/avance`, {expected_revision: '2', avance: '101'})).status, 400);

  // Paso a avance derivado de un indicador con datos en el periodo de seguimiento.
  const ed = await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}`, {...estrategiaBase({titulo: 'Estrategia editada · SINTÉTICA', modo_avance: 'kpi',
    kpi_id: 'produccion.ot_recibidas', linea_base: '0', meta: '200'}), expected_revision: '2', nota: 'Vincular al indicador'});
  assert.equal(ed.status, 200, JSON.stringify(ed.body));
  const lista = (await http.get(S.coordinador, '/api/v1/inteligencia/estrategias')).body;
  const e = lista.items.find(x => x.id === id);
  assert.equal(e.titulo, 'Estrategia editada · SINTÉTICA');
  assert.equal(e.modo_avance, 'kpi');
  assert.ok(e.valor_actual !== null);
  const esperado = (await uno('SELECT least(100,greatest(0,round(($1::numeric-0)/(200-0)*100,1)))::text AS a', [e.valor_actual])).a;
  assert.equal(e.avance, esperado, 'avance derivado = (actual − base) ÷ (meta − base)');
  const derivado = await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/avance`, {expected_revision: '3', avance: '10'});
  assert.equal(derivado.status, 409);
  assert.equal(derivado.body.code, 'AVANCE_DERIVADO');

  // Estados: en curso ⇄ pausada → completada; los finales no se editan.
  assert.equal((await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/estado`, {expected_revision: '3', estado: 'en_curso'})).body.code, 'TRANSICION_INVALIDA');
  assert.equal((await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/estado`, {expected_revision: '3', estado: 'cancelada'})).status, 400, 'cancelar exige motivo');
  assert.equal((await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/estado`, {expected_revision: '3', estado: 'pausada'})).status, 200);
  assert.equal((await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/estado`, {expected_revision: '4', estado: 'en_curso'})).status, 200);
  assert.equal((await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/estado`, {expected_revision: '5', estado: 'completada', nota: 'Meta alcanzada'})).status, 200);
  const cerrada = await http.post(S.admin, `/api/v1/inteligencia/estrategias/${id}/estado`, {expected_revision: '6', estado: 'cancelada', nota: 'tarde'});
  assert.equal(cerrada.status, 409);
  assert.equal(cerrada.body.code, 'ESTRATEGIA_CERRADA');
  const db = await uno('SELECT status,closed_at IS NOT NULL AS cerrada,revision::text AS r FROM bi_strategies WHERE laboratory_id=$1 AND id=$2', [lab, id]);
  assert.deepEqual(db, {status: 'completada', cerrada: true, r: '6'});
  // La base repite la regla: una estrategia completada no se reabre ni se borra.
  await assert.rejects(owner.query("UPDATE bi_strategies SET status='en_curso',closed_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [lab, id]), /strategy transition not allowed/);
  await assert.rejects(owner.query('DELETE FROM bi_strategies WHERE laboratory_id=$1 AND id=$2', [lab, id]));

  const hist = (await http.get(S.coordinador, `/api/v1/inteligencia/estrategias/${id}/historial`)).body.items;
  assert.deepEqual(hist.map(h => h.tipo), ['estado', 'estado', 'estado', 'editada', 'avance', 'creada']);
  assert.equal(hist.find(h => h.tipo === 'avance').data.a, '40.00');
  assert.equal((await http.get(S.coordinador, `/api/v1/inteligencia/estrategias/${randomUUID()}/historial`)).status, 404);
});

test('estrategias con indicador económico: solo con permiso de economía y con importes ocultos para el resto', async () => {
  const gestorSinEconomia = await usuarioCon(['inteligencia.leer', 'inteligencia.gestionar']);
  const body = estrategiaBase({modo_avance: 'kpi', kpi_id: 'finanzas.vencido', linea_base: '6000', meta: '1000'});
  assert.equal((await http.post(gestorSinEconomia, '/api/v1/inteligencia/estrategias', body)).status, 403);
  const alta = await http.post(S.admin, '/api/v1/inteligencia/estrategias', body);
  assert.equal(alta.status, 201);
  const coord = (await http.get(S.coordinador, '/api/v1/inteligencia/estrategias')).body;
  const e = coord.items.find(x => x.id === alta.body.estrategia_id);
  assert.deepEqual({base: e.linea_base, meta: e.meta, actual: e.valor_actual, avance: e.avance, oculta: e.economia_oculta},
    {base: null, meta: null, actual: null, avance: null, oculta: true});
  assert.ok(!coord.kpis_disponibles.some(k => k.economico), 'sin indicadores económicos para elegir');
  const hist = (await http.get(S.coordinador, `/api/v1/inteligencia/estrategias/${alta.body.estrategia_id}/historial`)).body;
  assert.equal(hist.economia_oculta, true);
  assert.equal(hist.items[0].data.linea_base, null);
  const dir = (await http.get(S.lectura, '/api/v1/inteligencia/estrategias')).body.items.find(x => x.id === alta.body.estrategia_id);
  assert.equal(dir.linea_base, '6000.0000');
  assert.match(dir.valor_actual, /^\d+\.\d{2}$/);
  // Un gestor sin economía no edita una estrategia económica.
  const ed = await http.post(gestorSinEconomia, `/api/v1/inteligencia/estrategias/${alta.body.estrategia_id}`, {...estrategiaBase(), expected_revision: '1'});
  assert.equal(ed.status, 403);
});

test('pronóstico: registro ex ante, sin duplicados y precisión solo con semanas cerradas', async () => {
  const op = (await http.get(S.coordinador, '/api/v1/inteligencia/operacional')).body;
  assert.equal(op.retrabajos_activos_total, (await owner.query("SELECT count(*)::int AS n FROM reworks WHERE laboratory_id=$1 AND status<>'completado'", [lab])).rows[0].n);
  assert.ok(op.retrabajos_activos.every(x => !('total' in x)));
  assert.equal(op.pronostico.configurado, true);
  const prox = op.pronostico.proxima;
  assert.equal(new Date(`${prox.inicio}T12:00:00Z`).getUTCDay(), 1);
  assert.ok(prox.inicio > op.hoy, 'solo se pronostica una semana que no ha empezado');
  // Base: UP entregadas por semana completa, verificada con una consulta independiente.
  for (const s of op.pronostico.base) {
    const n = await uno(`SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND (delivered_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date`, [lab, tz, s.inicio, s.fin]);
    assert.equal(s.entregadas, n.n, `semana ${s.inicio}`);
  }
  assert.equal(op.pronostico.promedio, (await uno('SELECT round(avg(x),2)::text AS v FROM unnest($1::int[]) x', [op.pronostico.base.map(s => s.entregadas)])).v);
  assert.equal((await http.post(S.admin, '/api/v1/inteligencia/pronosticos', {semana_inicio: op.hoy})).body.code, 'SEMANA_CAMBIO');
  const existe = (await uno('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, prox.inicio])).n;
  const reg = await http.post(S.admin, '/api/v1/inteligencia/pronosticos', {semana_inicio: prox.inicio});
  if (existe) assert.equal(reg.body.code, 'PRONOSTICO_YA_REGISTRADO');
  else {
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    assert.equal(reg.body.pronostico, op.pronostico.promedio);
    const dup = await http.post(S.admin, '/api/v1/inteligencia/pronosticos', {semana_inicio: prox.inicio});
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, 'PRONOSTICO_YA_REGISTRADO');
  }
  const snap = await uno('SELECT predicted_units::text AS p,registered_on<week_start AS ex_ante FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, prox.inicio]);
  assert.equal(snap.ex_ante, true);
  // Una semana cerrada con pronóstico registrado (insertado como lo habría guardado el comando en su momento).
  let semana;
  for (;;) {
    semana = (await uno(`SELECT ($1::date-7*$2::int)::text AS s`, [op.pronostico.semana_actual, 100 + Math.floor(Math.random() * 400)])).s;
    if (!(await uno('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, semana])).n) break;
  }
  const opId = await operacion(owner, config, {actor: USERS.admin, command: 'registrarPronostico'});
  await owner.query(`INSERT INTO bi_forecast_snapshots(laboratory_id,id,method,week_start,week_end,registered_on,predicted_units,base_weeks,inputs,created_by,operation_id)
    VALUES($1,$2,'media_semanal_entregas',$3::date,$3::date+6,$3::date-1,4,4,'{"prueba":true}',$4,$5)`, [lab, randomUUID(), semana, USERS.admin, opId]);
  const after = (await http.get(S.coordinador, '/api/v1/inteligencia/operacional')).body;
  const fila = after.precision.historial.find(x => x.inicio === semana);
  assert.ok(fila, 'la semana cerrada aparece en el historial');
  const real = (await uno(`SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND (delivered_at AT TIME ZONE $2)::date BETWEEN $3::date AND $3::date+6`, [lab, tz, semana])).n;
  assert.equal(fila.real, real);
  assert.equal(fila.precision, (await uno('SELECT greatest(0,round((1-abs($1::int-4)/4.0)*100,1))::text AS p', [real])).p);
  assert.ok(after.precision.semanas_cerradas >= 1);
  assert.equal(kpi(after, 'operacional.precision_pronostico').estado, 'ok');
  // Inmutable y siempre ex ante en la base.
  await assert.rejects(owner.query('UPDATE bi_forecast_snapshots SET predicted_units=5 WHERE laboratory_id=$1 AND week_start=$2::date', [lab, semana]));
  await assert.rejects(owner.query(`INSERT INTO bi_forecast_snapshots(laboratory_id,id,method,week_start,week_end,registered_on,predicted_units,base_weeks,inputs,created_by,operation_id)
    VALUES($1,$2,'media_semanal_entregas','2031-01-06','2031-01-12','2031-01-06',1,4,'{}',$3,$4)`, [lab, randomUUID(), USERS.admin, opId]), /bi_forecast_ex_ante/);
});

test('salud del dato: coberturas medidas y conciliaciones que detectan registros contradictorios', async () => {
  // Lecturas exactas («Actualizar», P7 frescura): cada una debe reflejar la inconsistencia recién escrita.
  const antes = (await http.get(S.lectura, '/api/v1/inteligencia/salud?actualizar=1')).body;
  const regla = id => antes.conflictos.find(c => c.id === id);
  // Orden aprobada con importe pero sin cargo (inconsistencia creada a propósito fuera de la aplicación).
  const {orderId} = await capturarOrden(http, S.recepcion, {patient: 'Paciente conciliación · SINTÉTICO'});
  await owner.query(`UPDATE order_admin SET review_status='revisada_conforme',amount=100,amount_source='manual',approved_at=now(),approved_by=$3,revision=revision+1
    WHERE laboratory_id=$1 AND order_id=$2`, [lab, orderId, USERS.admin]);
  const despues = (await http.get(S.lectura, '/api/v1/inteligencia/salud?actualizar=1')).body;
  assert.equal(despues.conflictos.find(c => c.id === 'orden_aprobada_sin_cargo').conteo, regla('orden_aprobada_sin_cargo').conteo + 1);
  assert.equal(Number(kpi(despues, 'salud.conflictos').valor), Number(kpi(antes, 'salud.conflictos').valor) + 1);
  const cobertura = despues.coberturas.find(c => c.id === 'finanzas_cargo');
  assert.ok(cobertura.num < cobertura.den, 'la cobertura de cargos baja');
  // Coordinación no ve conciliaciones de cuentas por cobrar.
  const coord = (await http.get(S.coordinador, '/api/v1/inteligencia/salud')).body;
  assert.ok(!coord.conflictos.some(c => c.id === 'orden_aprobada_sin_cargo'));
  assert.equal(coord.coberturas.find(c => c.id === 'finanzas_cargo').restringida, true);
  const pend = await uno(`SELECT count(*)::int AS n FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.laboratory_id=$1 AND pu.status='en_flujo'
    AND s.kind='calidad' AND pu.quality_status='pendiente'`, [lab]);
  assert.equal(despues.brechas.find(b => b.id === 'inspeccion_pendiente').conteo, pend.n);
  const sinInicio = despues.coberturas.find(c => c.id === 'pasos_inicio');
  assert.equal(sinInicio.den, (await uno("SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND type='salida'", [lab])).n);
  assert.ok(Object.values(despues.fuentes).filter(f => !f.conectada).every(f => f.pendiente), 'fuentes no conectadas declaran su módulo');
  // Conciliación de Inventarios (auditoría de consistencia): sin diferencias es una sola fila; cada comprobación con
  // diferencias es su propio conflicto, con referencias legibles.
  assert.equal(despues.conflictos.find(c => c.id === 'inventario_conciliacion')?.conteo, 0);
  assert.ok(despues.brechas.some(b => b.id === 'inventario_sobrante_entregado'));
  const opId = randomUUID();
  await owner.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
    VALUES($1,$2,$3,'registrarMerma',$4,'confirmed',201,$5)`, [lab, USERS.admin, opId, `prueba-${opId}`, {operation_id: opId}]);
  const conDiferencia = (await http.get(S.lectura, '/api/v1/inteligencia/salud?actualizar=1')).body;
  const inv = conDiferencia.conflictos.find(c => c.id === 'inventario_operacion_sin_bitacora');
  assert.deepEqual([inv.conteo, inv.fuentes], [1, 'Inventarios (conciliación)']);
  assert.match(inv.ejemplos[0], /^registrarMerma · \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  assert.ok(!conDiferencia.conflictos.some(c => c.id === 'inventario_conciliacion'));
  assert.equal(Number(kpi(conDiferencia, 'salud.conflictos').valor), Number(kpi(despues, 'salud.conflictos').valor) + 1);
  // Con su entrada en la bitácora, la operación deja de ser una diferencia.
  await owner.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
    VALUES($1,$2,$3,$4,'inventarios','merma',NULL,'merma_registrada','{}')`, [lab, randomUUID(), USERS.admin, opId]);
  assert.equal((await http.get(S.lectura, '/api/v1/inteligencia/salud?actualizar=1')).body.conflictos.find(c => c.id === 'inventario_conciliacion')?.conteo, 0);
});

test('configuración: los ámbitos de Inteligencia validan y la semilla cumple su esquema', async () => {
  for (const scope of ['inteligencia.tablero', 'inteligencia.alertas', 'inteligencia.metas']) {
    const v = await uno("SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope=$2", [lab, scope]);
    assert.ok(ambito(scope).esquema.safeParse(v.payload).success, `${scope} vigente cumple el esquema`);
  }
  const alertasCfg = (await uno("SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.alertas'", [lab])).payload;
  const huecos = {...alertasCfg, rangos_cartera: [{id: 'a', etiqueta: 'A', min: 1, max: 30}, {id: 'b', etiqueta: 'B', min: 40, max: null}]};
  assert.equal(ambito('inteligencia.alertas').esquema.safeParse(huecos).success, false, 'rangos con huecos se rechazan');
  assert.equal(ambito('inteligencia.metas').esquema.safeParse({metas: {'hoy.ordenes_ingresadas': 3}}).success, false, 'solo indicadores con meta');
  // Lectura genérica (Configuración) con inteligencia.leer; escritura solo con permisos de gestión.
  const r = await http.get(S.coordinador, '/api/v1/configuracion/ajustes/inteligencia.tablero');
  assert.equal(r.status, 200);
  assert.equal(r.body.puede_editar, false);
  assert.equal((await http.get(S.coordinador, '/api/v1/configuracion/ajustes/inteligencia.metas')).status, 403, 'metas: lectura genérica solo para Configuración');
  const w = await http.post(S.admin, '/api/v1/configuracion/ajustes/inteligencia.tablero', {expected_revision: r.body.revision, payload: {periodo_default: 'siglo'}, reason: 'prueba'});
  assert.equal(w.status, 422);
});
