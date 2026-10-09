// Cronometra con volumen las lecturas principales de cada módulo y las compara con su presupuesto (H-21, PRU-09 de la
// auditoría técnica del 2026-10-06). API en proceso (app.inject) sobre una base de PRUEBA con volumen generado
// (generar.mjs + repartir.mjs). Además de cada lectura (mediana de --repeticiones):
//  · tablero: N usuarios refrescan a la vez las seis lecturas del tablero principal (apps/web/src/lib/operacion.js);
//  · inteligencia concurrente: 16 lecturas de Inteligencia a la vez (ARQ-03): todas 200 y sin secciones en error;
//  · meta de salud: antes de medir la portada de Inteligencia se pone una meta a salud.cobertura_global con el comando real
//    de Configuración, el caso en que la portada calcula la salud del dato (PRU-01).
// Falla (código 1) si una lectura responde 5xx o pasa su presupuesto (o el de la ronda del tablero). Los presupuestos son
// para el ejecutor de CI con unas 2 000 órdenes repartidas en 1 año; --factor los multiplica (p. ej. para otro volumen).
//
// Uso: node dev/erp/volumen/medir.mjs [--repeticiones 3] [--factor 1] [--usuarios 20] [--filtro <regex>] [--salida <json>]
//                                     [--sin-presupuesto] [--sin-carga] [--sin-meta-salud] [--sin-calentar]
import {writeFileSync} from 'node:fs';
import {owner, sesion, nuevaApp, cliente, config} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';

const args = process.argv.slice(2);
const opcion = (nombre, def) => {const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : def;};
const REP = Number(opcion('--repeticiones', '3')), FACTOR = Number(opcion('--factor', '1')), USUARIOS = Number(opcion('--usuarios', '20'));
const filtro = opcion('--filtro', null) ? new RegExp(opcion('--filtro')) : null;
const salida = opcion('--salida', null), conPresupuesto = !args.includes('--sin-presupuesto');
await exigirBaseDePrueba(owner, config.db.database);
const lab = config.labId;

// Lecturas principales por módulo con su presupuesto en ms (mediana). {orden}, {up}, {cliente}, {sku}, {lote} y {almacen} se
// sustituyen por registros de la base. Perfil: quien la lee en la operación (admin tiene «Pagos y costos»).
const LECTURAS = [
  // Órdenes
  ['/api/v1/tablero/ordenes', 600], ['/api/v1/tablero/ordenes?dias_historial=60', 600], ['/api/v1/tablero/ordenes/{orden}', 500],
  ['/api/v1/tablero/ordenes/{orden}/actividad', 500], ['/api/v1/tablero/ordenes/sin-avance', 800], ['/api/v1/tablero/ordenes.csv', 3000],
  // Producción y Calidad
  ['/api/v1/produccion/unidades?dias_entregadas=30', 800], ['/api/v1/produccion/estructura', 500], ['/api/v1/produccion/historial?dias=30', 400],
  ['/api/v1/produccion/historial?dias=365', 1500], ['/api/v1/produccion/eventos', 800], ['/api/v1/produccion/trazabilidad', 800],
  ['/api/v1/produccion/unidades/{up}/eventos', 500], ['/api/v1/calidad/no-conformidades', 800], ['/api/v1/calidad/retrabajos', 800],
  // Inventarios
  ['/api/v1/inventario/resumen', 800], ['/api/v1/inventario/existencias', 800], ['/api/v1/inventario/reservas', 1000],
  ['/api/v1/inventario/surtido-consumo', 600], ['/api/v1/inventario/consumo-up', 1000], ['/api/v1/inventario/consumo-up/{up}', 500],
  ['/api/v1/inventario/diferencias', 4000], ['/api/v1/inventario/material-entregado', 1000], ['/api/v1/inventario/valor', 800],
  ['/api/v1/inventario/reportes', 1500], ['/api/v1/inventario/kardex?sku_id={sku}', 800], ['/api/v1/inventario/articulos/{sku}', 800],
  ['/api/v1/inventario/lotes/{lote}', 800], ['/api/v1/inventario/ordenes/{orden}/reservas', 500],
  // Finanzas
  ['/api/v1/finanzas/resumen', 800], ['/api/v1/finanzas/cargos', 1000], ['/api/v1/finanzas/aging', 1000], ['/api/v1/finanzas/cuentas/{cliente}', 800],
  ['/api/v1/finanzas/rentabilidad/ordenes', 1500], ['/api/v1/finanzas/rentabilidad/ordenes/{orden}', 800], ['/api/v1/finanzas/pagos', 800],
  // Inteligencia (la portada se mide con la meta de salud puesta)
  ['/api/v1/inteligencia/hoy', 1000], ['/api/v1/inteligencia/salud', 2000], ['/api/v1/inteligencia/metas', 1000],
  ['/api/v1/inteligencia/produccion', 1000], ['/api/v1/inteligencia/calidad', 1000], ['/api/v1/inteligencia/productividad', 1500],
  ['/api/v1/inteligencia/rentabilidad', 1500], ['/api/v1/inteligencia/clientes', 1000], ['/api/v1/inteligencia/finanzas', 1000],
  ['/api/v1/inteligencia/inventario', 1500], ['/api/v1/inteligencia/logistica', 1000], ['/api/v1/inteligencia/operacional', 800],
  ['/api/v1/inteligencia/estrategias', 1500],
  // Destajo, Equipos, Logística, Dentistas y Configuración
  ['/api/v1/destajo/unidades', 1500], ['/api/v1/equipos', 500], ['/api/v1/equipos/uso', 1000], ['/api/v1/logistica/resumen', 500],
  ['/api/v1/logistica/custodia', 800], ['/api/v1/logistica/flujo', 800], ['/api/v1/dentistas/clientes', 800], ['/api/v1/dentistas/estadisticas', 800],
  ['/api/v1/dentistas/clientes/{cliente}/portal', 1000], ['/api/v1/configuracion/auditoria', 800],
].map(([url, presupuesto]) => ({url, presupuesto: Math.round(presupuesto * FACTOR)}));
// Ronda del tablero principal (las seis lecturas de useOperacion) y su presupuesto con USUARIOS simultáneos.
const TABLERO = ['/api/v1/tablero/ordenes?dias_historial=60', '/api/v1/produccion/unidades?dias_entregadas=30', '/api/v1/produccion/estructura',
  '/api/v1/produccion/historial?dias=30', '/api/v1/calidad/no-conformidades', '/api/v1/inteligencia/operacional'];
// La ronda vigila sobre todo que nadie reciba 503 (pool agotado); su tiempo, con holgura para el ejecutor de CI (2 núcleos).
const PRESUPUESTO_RONDA = Math.round(8000 * FACTOR);
const BI_CONCURRENTE = {url: '/api/v1/inteligencia/inventario?periodo=30d', n: 16};

// Como server.js: las conexiones del pool se calientan al arrancar y se conservan (§13.17; --sin-calentar para comparar).
const app = await nuevaApp({calentarConexiones: !args.includes('--sin-calentar')});
const http = cliente(app);
const S = {};
for (const u of ['admin', 'direccion', 'coordinador', 'calidad', 'tecnico']) S[u] = await sesion(u);
const q1 = async (sql, p = [lab]) => (await owner.query(sql, p)).rows[0] ?? {};
const ids = {
  orden: (await q1(`SELECT o.id FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND oa.delivered_at IS NOT NULL ORDER BY (SELECT count(*) FROM works w WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id) DESC,o.submitted_at DESC LIMIT 1`)).id,
  cliente: (await q1("SELECT customer_id AS id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'")).id,
  sku: (await q1("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-ZIR-DISCO'")).id,
};
ids.up = (await q1('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number LIMIT 1', [lab, ids.orden])).id;
ids.lote = (await q1('SELECT lot_id AS id FROM stock_movements WHERE laboratory_id=$1 AND sku_id=$2 ORDER BY created_at DESC LIMIT 1', [lab, ids.sku])).id;
const sustituir = url => url.replace(/\{(\w+)\}/g, (_, k) => ids[k]);
const pedir = async (s, url) => {
  const t0 = performance.now();
  const r = await app.inject({url, headers: {cookie: `innovatech_session=${s.token}`, origin: config.origin}});
  return {ms: performance.now() - t0, status: r.statusCode, bytes: r.body.length, body: r.body};
};
const mediana = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// Meta de salud con el comando real de Configuración (la portada calcula entonces la salud del dato).
if (!args.includes('--sin-meta-salud')) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inteligencia.metas')).body;
  const metas = cur?.payload?.metas ?? {};
  if (metas['salud.cobertura_global'] === undefined) {
    const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inteligencia.metas', {expected_revision: cur.revision,
      payload: {...(cur.payload ?? {}), metas: {...metas, 'salud.cobertura_global': 90}}, reason: 'Prueba de volumen: meta de salud del dato'});
    if (r.status !== 200) throw new Error(`no se pudo poner la meta de salud: ${r.status} ${JSON.stringify(r.body)}`);
  }
}

const resultados = [], fallas = [];
for (const l of LECTURAS.filter(x => !filtro || filtro.test(x.url))) {
  const url = sustituir(l.url), tiempos = [];
  let r = await pedir(S.admin, url); // calentamiento (planes, cachés del proceso)
  for (let i = 0; i < REP && r.status < 500; i++) {r = await pedir(S.admin, url); tiempos.push(r.ms);}
  const ms = tiempos.length ? Math.round(mediana(tiempos)) : null;
  const x = {url: l.url, status: r.status, ms_mediana: ms, ms_max: tiempos.length ? Math.round(Math.max(...tiempos)) : null, bytes: r.bytes, presupuesto: l.presupuesto};
  resultados.push(x);
  if (r.status >= 500) fallas.push(`${l.url}: ${r.status}`);
  else if (r.status !== 200) fallas.push(`${l.url}: respondió ${r.status} ${r.body.slice(0, 160)}`);
  else if (conPresupuesto && ms > l.presupuesto) fallas.push(`${l.url}: ${ms} ms > ${l.presupuesto} ms`);
  console.log(`${String(ms ?? '—').padStart(6)} ms  ${String(r.status).padStart(3)}  ≤${String(l.presupuesto).padStart(5)}  ${l.url}  ${r.bytes} B`);
}

let tablero = null, bi = null;
if (!args.includes('--sin-carga') && (!filtro || filtro.test('carga'))) {
  // Ronda del tablero: USUARIOS × sus lecturas a la vez (peor caso alineado, como al empezar el turno). Cada perfil pide
  // solo las que su permiso le deja ver, como la web (useOperacion).
  const perfiles = ['admin', 'coordinador', 'direccion', 'calidad', 'tecnico'];
  const permitidas = {};
  for (const p of perfiles) {
    permitidas[p] = [];
    for (const u of TABLERO) if ((await pedir(S[p], u)).status === 200) permitidas[p].push(u);
  }
  const t0 = performance.now(), estados = {};
  const lat = await Promise.all(Array.from({length: USUARIOS}, (_, i) => Promise.all(permitidas[perfiles[i % perfiles.length]].map(async u => {
    const r = await pedir(S[perfiles[i % perfiles.length]], u);
    estados[r.status] = (estados[r.status] ?? 0) + 1;
    return r.ms;
  }))));
  const ronda = Math.round(performance.now() - t0);
  tablero = {usuarios: USUARIOS, peticiones: lat.flat().length, ronda_ms: ronda, presupuesto: PRESUPUESTO_RONDA, estados, p50_ms: Math.round(mediana(lat.flat()))};
  if (Object.keys(estados).some(s => s !== '200')) fallas.push(`tablero con ${USUARIOS} usuarios: estados ${JSON.stringify(estados)}`);
  else if (conPresupuesto && ronda > PRESUPUESTO_RONDA) fallas.push(`tablero con ${USUARIOS} usuarios: ronda de ${ronda} ms > ${PRESUPUESTO_RONDA} ms`);
  console.log(`tablero: ${JSON.stringify(tablero)}`);
  // Inteligencia concurrente (ARQ-03): ninguna lectura de BI retiene su conexión mientras lee otro módulo.
  const t1 = performance.now(), est = {};
  const rs = await Promise.all(Array.from({length: BI_CONCURRENTE.n}, () => pedir(S.direccion, BI_CONCURRENTE.url)));
  for (const r of rs) est[r.status] = (est[r.status] ?? 0) + 1;
  const secciones = rs.reduce((a, r) => a + (r.body.match(/"estado":"no_disponible"/g)?.length ?? 0), 0);
  bi = {url: BI_CONCURRENTE.url, concurrentes: BI_CONCURRENTE.n, total_ms: Math.round(performance.now() - t1), estados: est, secciones_no_disponibles: secciones};
  if (est['200'] !== BI_CONCURRENTE.n || secciones) fallas.push(`Inteligencia con ${BI_CONCURRENTE.n} lecturas a la vez: ${JSON.stringify(bi)}`);
  console.log(`inteligencia concurrente: ${JSON.stringify(bi)}`);
}

const conteos = (await owner.query(`SELECT (SELECT count(*) FROM orders)::int ordenes,(SELECT count(*) FROM works)::int trabajos,
  (SELECT count(*) FROM production_units)::int ups,(SELECT count(*) FROM production_unit_events)::int eventos_up,(SELECT count(*) FROM stock_reservations)::int reservas,
  (SELECT count(*) FROM stock_movements)::int movimientos,(SELECT count(*) FROM inventory_consumptions)::int consumos,
  (SELECT count(*) FROM charges)::int cargos,(SELECT count(*) FROM payments)::int pagos,
  (SELECT to_char(min(submitted_at),'YYYY-MM-DD')||' a '||to_char(max(submitted_at),'YYYY-MM-DD') FROM orders) AS periodo`)).rows[0];
console.log(`volumen: ${JSON.stringify(conteos)}`);
if (salida) writeFileSync(salida, JSON.stringify({conteos, factor: FACTOR, lecturas: resultados, tablero, inteligencia_concurrente: bi, fallas}, null, 1));
await app.close(); await owner.end();
if (fallas.length) {
  console.error(`\n${fallas.length} lectura(s) fuera de presupuesto o con error:\n  ${fallas.join('\n  ')}`);
  process.exit(1);
}
console.log('\nTodas las lecturas dentro de su presupuesto.');
