import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// 081 (volumen en CI, 2026-10-09; ERP-PENDIENTES §13.17): la demanda vigente de cada trabajo se guarda desplegada
// (inventory_work_demand_current y sus líneas) y la escriben disparadores en la transacción que la cambia. Estas pruebas fijan:
//  · equivalencia: para TODOS los trabajos de la base de prueba, la tabla da lo mismo que la reconstrucción desde los eventos con
//    la definición de la 059 (copiada aquí tal cual, sin pasar por las funciones), con correcciones, material adicional,
//    resoluciones autorizadas y cobertura. Este archivo corre al final (orden alfabético): las pruebas anteriores dejan esa
//    historia;
//  · que un evento nuevo actualiza la tabla en su misma transacción, y que un rollback (completo o a un savepoint) no la deja a
//    medias;
//  · las guardas: el runtime solo lee; nadie escribe fuera de inventory_work_demand_refresh.
let app, http, runtime;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

// Definición de la 059 (inventory_work_demand_event + inventory_work_demand), con k.lab y k.work en lugar de los parámetros.
const EVENTO_059 = `SELECT e.id AS event_id,e.sequence AS event_sequence,
  e.published_at IS NOT NULL AS published,e.quarantined_at IS NOT NULL AS quarantined,e.selected_resolution_version AS resolution_version,d AS work_demand
 FROM public.business_events e
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
 WHERE e.laboratory_id=k.lab AND e.type='orden_enviada'
   AND e.order_id=(SELECT w.order_id FROM public.works w WHERE w.laboratory_id=k.lab AND w.id=k.work)
   AND d->>'work_id'=k.work::text AND (e.content->>'origin') IS DISTINCT FROM 'material_adicional'
 ORDER BY e.sequence DESC LIMIT 1`;
const DEMANDA_059 = `WITH ev AS (${EVENTO_059}),
 res AS (SELECT CASE WHEN jsonb_typeof(x->'lines')='array' THEN x->'lines' ELSE '[]'::jsonb END AS lines FROM ev
   JOIN public.event_resolutions r ON r.laboratory_id=k.lab AND r.event_id=ev.event_id AND r.version=ev.resolution_version
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.authorized_demand)='array' THEN r.authorized_demand ELSE '[]'::jsonb END) x
   WHERE x->>'work_id'=k.work::text LIMIT 1)
 SELECT ev.event_id,ev.published,ev.quarantined,ev.resolution_version,EXISTS(SELECT 1 FROM res) AS replaced,l.kind,
  CASE WHEN (l.line->>'sku_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (l.line->>'sku_id')::uuid END AS sku_id,
  l.line->>'unit' AS unit,
  CASE WHEN (l.line->>'quantity') ~ '^(0|[1-9][0-9]*)(\\.[0-9]+)?$' THEN (l.line->>'quantity')::numeric END AS quantity
 FROM ev CROSS JOIN LATERAL (
   SELECT 'linea'::text AS kind,x AS line FROM jsonb_array_elements(coalesce((SELECT lines FROM res),
     CASE WHEN jsonb_typeof(ev.work_demand->'lines')='array' THEN ev.work_demand->'lines' ELSE '[]'::jsonb END)) x
   UNION ALL
   SELECT 'cobertura',x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev.work_demand->'material_coverage')='array'
     THEN ev.work_demand->'material_coverage' ELSE '[]'::jsonb END) x) l`;
// Una fila de la demanda como texto comparable (cantidades con su escala: 1.50 no es 1.5).
const FILA = () => `jsonb_build_array(d.event_id,d.published,d.quarantined,d.resolution_version,d.replaced,d.kind,d.sku_id,d.unit,d.quantity::text)::text`;

// Diferencias entre la tabla (a través de inventory_work_demand, que la lee) y la definición de la 059, para los trabajos `filtro`.
async function diferencias(c, filtro = 'TRUE', params = []) {
  return (await c.query(`WITH k AS (SELECT w.laboratory_id AS lab,w.id AS work FROM works w WHERE w.laboratory_id=$1 AND ${filtro})
    SELECT k.work,t.filas AS tabla,r.filas AS referencia,h.event_id::text AS h_evento,ev.event_id::text AS r_evento,
      h.resolution_version AS h_version,ev.resolution_version AS r_version,h.replaced AS h_reemplazada,
      coalesce(ev.event_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.event_resolutions r2
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r2.authorized_demand)='array' THEN r2.authorized_demand ELSE '[]'::jsonb END) x
        WHERE r2.laboratory_id=k.lab AND r2.event_id=ev.event_id AND r2.version=ev.resolution_version AND x->>'work_id'=k.work::text),false) AS r_reemplazada
    FROM k
    LEFT JOIN inventory_work_demand_current h ON (h.laboratory_id,h.work_id)=(k.lab,k.work)
    LEFT JOIN LATERAL (${EVENTO_059}) ev ON TRUE
    CROSS JOIN LATERAL (SELECT coalesce(array_agg(z.f ORDER BY z.f),'{}') AS filas FROM (SELECT ${FILA()} AS f FROM public.inventory_work_demand(k.lab,k.work) d) z) t
    CROSS JOIN LATERAL (SELECT coalesce(array_agg(z.f ORDER BY z.f),'{}') AS filas FROM (SELECT ${FILA()} AS f FROM (${DEMANDA_059}) d) z) r
    WHERE h.work_id IS NULL OR t.filas IS DISTINCT FROM r.filas OR h.event_id IS DISTINCT FROM ev.event_id
      OR h.resolution_version IS DISTINCT FROM ev.resolution_version OR (ev.event_id IS NOT NULL AND h.replaced IS DISTINCT FROM
        EXISTS(SELECT 1 FROM public.event_resolutions r2
          CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r2.authorized_demand)='array' THEN r2.authorized_demand ELSE '[]'::jsonb END) x
          WHERE r2.laboratory_id=k.lab AND r2.event_id=ev.event_id AND r2.version=ev.resolution_version AND x->>'work_id'=k.work::text))
      OR (ev.event_id IS NULL AND (h.replaced OR h.resolution_version IS NOT NULL))
    ORDER BY 1`, [lab, ...params])).rows;
}

test('081: para todos los trabajos, la demanda guardada es la de la 059 reconstruida desde los eventos', async () => {
  const total = (await owner.query('SELECT count(*)::int AS n FROM works WHERE laboratory_id=$1', [lab])).rows[0].n;
  assert.ok(total > 10, `pocos trabajos que comparar: ${total}`);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM inventory_work_demand_current WHERE laboratory_id=$1', [lab])).rows[0].n, total,
    'cada trabajo tiene su fila de demanda vigente');
  assert.deepEqual(await diferencias(owner), []);
  // La comparación cubre lo que mueve la demanda vigente, no solo capturas simples.
  const cobertura = (await owner.query(`SELECT
      (SELECT count(*)::int FROM works w WHERE w.laboratory_id=$1 AND (SELECT count(*) FROM business_events e
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
        WHERE e.laboratory_id=w.laboratory_id AND e.order_id=w.order_id AND e.type='orden_enviada' AND d->>'work_id'=w.id::text
          AND (e.content->>'origin') IS DISTINCT FROM 'material_adicional')>1) AS corregidos,
      (SELECT count(*)::int FROM works w WHERE w.laboratory_id=$1 AND EXISTS(SELECT 1 FROM business_events e
        WHERE e.laboratory_id=w.laboratory_id AND e.order_id=w.order_id AND e.type='orden_enviada' AND e.content->>'origin'='material_adicional')) AS con_adicional,
      (SELECT count(*)::int FROM inventory_work_demand_current WHERE laboratory_id=$1 AND replaced) AS reemplazados,
      (SELECT count(*)::int FROM inventory_work_demand_current h JOIN business_events e ON (e.laboratory_id,e.id)=(h.laboratory_id,h.event_id)
        WHERE h.laboratory_id=$1 AND e.selected_resolution_version IS NOT NULL AND NOT h.replaced) AS resolucion_sin_trabajo,
      (SELECT count(*)::int FROM inventory_work_demand_current_lines WHERE laboratory_id=$1 AND kind='cobertura') AS cobertura,
      (SELECT count(*)::int FROM inventory_work_demand_current h JOIN business_events e ON (e.laboratory_id,e.id)=(h.laboratory_id,h.event_id)
        WHERE h.laboratory_id=$1 AND e.published_at IS NULL) AS sin_publicar`, [lab])).rows[0];
  assert.ok(cobertura.corregidos > 0, `ningún trabajo con su demanda corregida: ${JSON.stringify(cobertura)}`);
  assert.ok(cobertura.con_adicional > 0, `ninguna orden con material adicional: ${JSON.stringify(cobertura)}`);
  assert.ok(cobertura.reemplazados > 0, `ningún trabajo con resolución autorizada: ${JSON.stringify(cobertura)}`);
  assert.ok(cobertura.cobertura > 0, `ninguna línea de cobertura: ${JSON.stringify(cobertura)}`);
});

test('081: el estimado de la línea de material y inventory_estimated_quantity dan la suma de la 059 por artículo', async () => {
  // Pares: cada artículo de la demanda de la 059 de cada trabajo, cada reserva y un trabajo inexistente.
  const {rows} = await owner.query(`WITH k AS (SELECT w.laboratory_id AS lab,w.id AS work FROM works w WHERE w.laboratory_id=$1),
    ref AS (SELECT k.lab,k.work,d.sku_id AS sku,sum(d.quantity) AS q FROM k CROSS JOIN LATERAL (${DEMANDA_059}) d
      WHERE d.sku_id IS NOT NULL GROUP BY 1,2,3),
    pares AS (SELECT lab,work,sku FROM ref UNION SELECT laboratory_id,work_id,sku_id FROM stock_reservations WHERE laboratory_id=$1
      UNION SELECT $1::uuid,gen_random_uuid(),(SELECT id FROM skus WHERE laboratory_id=$1 LIMIT 1))
    SELECT p.work,p.sku,ml.estimated::text AS linea,public.inventory_estimated_quantity(p.lab,p.work,p.sku)::text AS funcion,
      coalesce(ref.q,0)::numeric(14,4)::text AS referencia
    FROM pares p LEFT JOIN ref ON (ref.lab,ref.work,ref.sku)=(p.lab,p.work,p.sku)
    CROSS JOIN LATERAL public.inventory_material_line(p.lab,p.work,p.sku) ml`, [lab]);
  assert.ok(rows.length > 10 && rows.some(r => Number(r.referencia) > 0), 'sin estimados que comparar');
  assert.deepEqual(rows.filter(r => r.linea !== r.referencia || r.funcion !== r.referencia), []);
});

test('081: un evento nuevo actualiza la demanda en su misma transacción; un rollback no la deja a medias', async () => {
  // Alta real (src/orders.js): el evento de la captura deja la demanda guardada al confirmarse.
  const o = await capturarOrden(http, S.recepcion, {works: [{variant: 'Corona de zirconio · EJEMPLO', quantity: '2'}, {variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}]});
  assert.deepEqual(await diferencias(owner, 'w.order_id=$2', [o.orderId]), []);
  const guardada = async (c, work) => (await c.query(`SELECT h.event_id::text AS evento,
      (SELECT coalesce(json_agg(json_build_array(l.position,l.kind,l.sku_id,l.quantity::text) ORDER BY l.position),'[]') FROM inventory_work_demand_current_lines l
        WHERE (l.laboratory_id,l.work_id)=(h.laboratory_id,h.work_id)) AS lineas
    FROM inventory_work_demand_current h WHERE h.laboratory_id=$1 AND h.work_id=$2`, [lab, work])).rows[0];
  const antes = await Promise.all(o.workIds.map(w => guardada(owner, w)));
  assert.ok(antes.every(a => a.evento && a.lineas.length > 0), `la captura no dejó demanda guardada: ${JSON.stringify(antes)}`);
  const original = (await owner.query("SELECT id,content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [lab, o.orderId])).rows;
  assert.equal(original.length, 1);
  // Un evento nuevo con la demanda del primer trabajo cambiada (cantidad 7 en su primera línea), escrito por el runtime.
  const objetivo = original[0].content.demand.findIndex(d => d.work_id === o.workIds[0] && Array.isArray(d.lines) && d.lines.length > 0);
  assert.ok(objetivo >= 0, 'el primer trabajo no tiene líneas de demanda');
  const insertar = c => c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content)
    SELECT laboratory_id,gen_random_uuid(),order_id,actor_id,operation_id,type,revision,schema_version,jsonb_set(content,$3::text[],'"7"')
    FROM business_events WHERE laboratory_id=$1 AND id=$2 RETURNING id::text`, [lab, original[0].id, `{demand,${objetivo},lines,0,quantity}`]);

  for (const modo of ['rollback', 'savepoint']) {
    const c = await runtime.connect();
    try {
      await c.query('BEGIN');
      if (modo === 'savepoint') await c.query('SAVEPOINT negocio');
      const nuevo = (await insertar(c)).rows[0].id;
      // Dentro de la transacción, la demanda guardada ya es la del evento nuevo y coincide con la 059.
      const dentro = await guardada(c, o.workIds[0]);
      assert.equal(dentro.evento, nuevo, `${modo}: la tabla no tomó el evento nuevo en su transacción`);
      assert.equal(dentro.lineas[0][3], '7', `${modo}: la cantidad nueva no está en la tabla`);
      assert.deepEqual(await diferencias(c, 'w.order_id=$2', [o.orderId]), [], `${modo}: dentro de la transacción la tabla difiere de la 059`);
      assert.equal((await c.query('SELECT quantity::text AS q FROM inventory_work_demand($1,$2) LIMIT 1', [lab, o.workIds[0]])).rows[0].q, '7');
      // Otra conexión sigue viendo la demanda confirmada.
      assert.deepEqual(await guardada(owner, o.workIds[0]), antes[0], `${modo}: otra conexión ve la demanda sin confirmar`);
      if (modo === 'savepoint') {
        await c.query('ROLLBACK TO SAVEPOINT negocio');
        assert.deepEqual(await guardada(c, o.workIds[0]), antes[0], 'el rollback al savepoint no devolvió la demanda');
        await c.query('COMMIT');
      } else {
        await c.query('ROLLBACK');
      }
    } finally {c.release();}
    assert.deepEqual(await Promise.all(o.workIds.map(w => guardada(owner, w))), antes, `${modo}: la demanda quedó a medias`);
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [lab, o.orderId])).rows[0].n, 1);
  }
  assert.deepEqual(await diferencias(owner, 'w.order_id=$2', [o.orderId]), []);
});

test('081: el runtime solo lee la demanda guardada y nadie la escribe fuera de inventory_work_demand_refresh', async () => {
  const w = (await owner.query('SELECT work_id FROM inventory_work_demand_current WHERE laboratory_id=$1 AND event_id IS NOT NULL LIMIT 1', [lab])).rows[0].work_id;
  const rechazo = async (c, sql, params, patron) => {
    await c.query('BEGIN');
    try {await assert.rejects(c.query(sql, params), patron, sql);} finally {await c.query('ROLLBACK');}
  };
  const rc = await runtime.connect();
  try {
    assert.ok((await rc.query('SELECT count(*)::int AS n FROM inventory_work_demand_current_lines WHERE laboratory_id=$1', [lab])).rows[0].n > 0);
    const denegado = e => e.code === '42501';
    await rechazo(rc, 'UPDATE inventory_work_demand_current SET replaced=NOT replaced WHERE laboratory_id=$1 AND work_id=$2', [lab, w], denegado);
    await rechazo(rc, 'DELETE FROM inventory_work_demand_current_lines WHERE laboratory_id=$1 AND work_id=$2', [lab, w], denegado);
    await rechazo(rc, "INSERT INTO inventory_work_demand_current_lines(laboratory_id,work_id,position,kind) VALUES($1,$2,999,'linea')", [lab, w], denegado);
    await rechazo(rc, 'SELECT public.inventory_work_demand_refresh($1,$2)', [lab, w], denegado);
  } finally {rc.release();}
  const oc = await owner.connect();
  try {
    const guarda = /solo la escribe inventory_work_demand_refresh/;
    await rechazo(oc, 'UPDATE inventory_work_demand_current SET replaced=NOT replaced WHERE laboratory_id=$1 AND work_id=$2', [lab, w], guarda);
    await rechazo(oc, 'DELETE FROM inventory_work_demand_current_lines WHERE laboratory_id=$1 AND work_id=$2', [lab, w], guarda);
    await rechazo(oc, 'TRUNCATE inventory_work_demand_current_lines', [], guarda);
    // El recálculo explícito (como dueño) deja exactamente lo mismo.
    const antes = (await oc.query('SELECT to_jsonb(l) AS x FROM inventory_work_demand_current_lines l WHERE laboratory_id=$1 AND work_id=$2 ORDER BY position', [lab, w])).rows;
    await oc.query('BEGIN');
    await oc.query('SELECT public.inventory_work_demand_refresh($1,$2)', [lab, w]);
    assert.equal((await oc.query("SELECT current_setting('innovatech.demanda_vigente',true) AS v")).rows[0].v, '', 'la marca de escritura quedó puesta');
    assert.deepEqual((await oc.query('SELECT to_jsonb(l) AS x FROM inventory_work_demand_current_lines l WHERE laboratory_id=$1 AND work_id=$2 ORDER BY position', [lab, w])).rows, antes);
    await oc.query('ROLLBACK');
  } finally {oc.release();}
});
