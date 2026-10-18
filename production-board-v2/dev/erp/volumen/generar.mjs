// Generador de volumen (H-21, PRU-09 de la auditoría técnica del 2026-10-06) con los COMANDOS REALES de la API en proceso.
// Cada orden recorre su ciclo completo: alta v2 → aprobación con incorporación → reservas del despachador → surtido a
// custodia → consumo → avance por la ruta → Calidad → entrega → pago. Un ~3 % se cancela y las últimas `--abiertas` órdenes
// quedan en estados intermedios (trabajo en curso). `--completar` lleva a entrega las abiertas de una corrida anterior.
//
// SOLO sobre una base de PRUEBA del arnés (innovatech_erp_local_test_<caso> con la marca «entorno-prueba»): nunca sobre la
// base de trabajo. Los datos son de ejemplo (clientes y variantes de la semilla; paciente «Volumen · SINTÉTICO»).
//
// Uso (dentro del arnés o con ERP_DB_NAME de una base de prueba conservada):
//   node dev/erp/volumen/generar.mjs --ordenes 2000 [--procesos 4] [--abiertas 60] [--semilla 7]
//   node dev/erp/volumen/generar.mjs --completar [--procesos 4]
// Con --procesos P > 1 lanza P procesos hijos con N/P órdenes cada uno (semillas distintas) y suma sus conteos.
import {spawn} from 'node:child_process';
import {appendFileSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos, ALMACEN_PRINCIPAL} from '../../../apps/api/test-erp/helpers.js';
import {createDispatcher} from '../../../apps/api/src/dispatcher.js';
import {PACIENTE_VOLUMEN as PACIENTE, exigirBaseDePrueba} from './comun.mjs';

const args = process.argv.slice(2);
const opcion = (nombre, def) => {const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : def;};
const completar = args.includes('--completar');
const hijo = args.includes('--hijo');
const N = Number(opcion('--ordenes', completar ? '0' : '100'));
const P = Math.max(1, Number(opcion('--procesos', '1')));
const ABIERTAS = Number(opcion('--abiertas', '0'));
const SEMILLA = Number(opcion('--semilla', '7'));
const MANIFIESTO=opcion('--manifiesto',null);
if (!Number.isInteger(N) || N < 0 || !Number.isInteger(P) || !Number.isInteger(ABIERTAS) || ABIERTAS < 0 || (!completar && (N < 1 || ABIERTAS > N))) {
  throw new Error('Volumen, procesos y abiertas deben ser enteros válidos');
}
const lab = config.labId;

await exigirBaseDePrueba(owner, config.db.database);
if(MANIFIESTO)writeFileSync(MANIFIESTO,'',{flag:'wx',mode:0o600});

if (!hijo) {
  // Preparación única antes de los hijos: Almacén, Finanzas y Administración ven pagos y costos (rol de DEC-5), como lo
  // asignaría el administrador.
  const app = await nuevaApp();
  const http = cliente(app);
  const admin = await sesion('admin');
  const finanzas = await sesion('finanzas');
  const yaTiene = (await owner.query(`SELECT count(*)::int n FROM user_roles ur JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id)
    WHERE ur.laboratory_id=$1 AND r.label='Pagos y costos' AND ur.user_id=$2`, [lab, finanzas.user])).rows[0].n;
  if (!yaTiene) await pagosYCostos(http, admin, ['almacen', 'finanzas', 'admin']);
  await app.close();
}

if (P > 1 && !hijo) {
  const t0 = performance.now();
  const yo = fileURLToPath(import.meta.url);
  const ejecuciones = await Promise.allSettled(Array.from({length: P}, (_, i) => new Promise((ok, mal) => {
    const n = Math.floor(N / P) + (i < N % P ? 1 : 0), a = Math.floor(ABIERTAS / P) + (i < ABIERTAS % P ? 1 : 0);
    const hijoArgs = [yo, '--hijo', '--procesos', '1', '--semilla', String(SEMILLA + (i + 1) * 1000)];
    if (completar) hijoArgs.push('--completar', '--parte', String(i), '--partes', String(P));
    else hijoArgs.push('--ordenes', String(n), '--abiertas', String(a));
    if(MANIFIESTO)hijoArgs.push('--manifiesto',`${MANIFIESTO}.${i+1}.jsonl`);
    const p = spawn(process.execPath, hijoArgs, {env: process.env, stdio: ['ignore', 'pipe', 'inherit']});
    let salida = '';
    p.stdout.on('data', d => {salida += d; process.stdout.write(`[${i + 1}] ${d}`);});
    p.on('exit', code => {
      const fin = salida.split('\n').find(l => l.startsWith('FIN '));
      if (code !== 0 || !fin) mal(Object.assign(new Error(`el proceso ${i + 1} terminó con ${code}`),{stats:fin?JSON.parse(fin.slice(fin.indexOf('{'))):null}));
      else ok(JSON.parse(fin.slice(fin.indexOf('{'))));
    });
  })));
  const resultados = ejecuciones.filter(r => r.status === 'fulfilled').map(r => r.value);
  const fallos = ejecuciones.filter(r => r.status === 'rejected');
  const total = {};
  for (const r of resultados) for (const [k, v] of Object.entries(r)) total[k] = (total[k] ?? 0) + v;
  for(const r of fallos)for(const [k,v] of Object.entries(r.reason.stats??{}))total[k]=(total[k]??0)+v;
  console.log('FIN', `${((performance.now() - t0) / 1000).toFixed(1)}s`, JSON.stringify(total));
  await owner.end();
  if (fallos.length) console.error('Generación incompleta:', fallos.map(r => r.reason.message).join('; '));
  process.exit(fallos.length || (!completar && total.ordenes !== N) ? 1 : 0);
}

// ── Un proceso generador ───────────────────────────────────────────────────────────────────────────────────────────
let rnd = SEMILLA;
const r01 = () => {rnd = (rnd * 1103515245 + 12345) % 2147483648; return rnd / 2147483648;};
const pick = a => a[Math.floor(r01() * a.length)];
const app = await nuevaApp();
const http = cliente(app);
const runtime = new pg.Pool({...config.db, max: 2});
// Al borrar la base (el arnés, al terminar) se cierran las conexiones inactivas: que eso no tumbe el proceso.
runtime.on('error', () => {});
owner.on('error', () => {});
const S = {};
let renovadas = 0;
async function renovarSesiones() {
  if (Date.now() - renovadas < 20 * 60 * 1000) return;
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'calidad', 'almacen', 'logistica', 'finanzas']) S[u] = await sesion(u);
  renovadas = Date.now();
}
await renovarSesiones();

// Clientes y variantes de la semilla de desarrollo (datos de ejemplo).
const CLIENTES = ['CLN-001', 'CLN-002', 'CLN-003', 'CLN-004', 'IND-009', 'IND-010'];
const VARIANTES = ['Corona de zirconio · EJEMPLO', 'Corona metal-cerámica · EJEMPLO', 'Carilla de porcelana · EJEMPLO', 'Puente de zirconio · EJEMPLO',
  'Inlay de composite · EJEMPLO', 'Prótesis total · EJEMPLO', 'Guarda oclusal · EJEMPLO', 'Corona sobre implante · EJEMPLO', 'Retenedor · EJEMPLO',
  'Prótesis parcial acrílica · EJEMPLO', 'Modelo de trabajo · EJEMPLO', 'Esquelético · EJEMPLO'];
const hoyMas = async d => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $2)::date+$1::int)::text AS d", [d, config.laboratoryTimezone])).rows[0].d;
const SKUS = (await owner.query('SELECT id,code,unit FROM skus WHERE laboratory_id=$1 AND active ORDER BY code', [lab])).rows;
const stats = {};
const cuenta = (k, n = 1) => {stats[k] = (stats[k] ?? 0) + n;};
const avisar = (k, detalle) => {cuenta(k); if (stats[k] <= 2) console.error(k, String(detalle).slice(0, 300));};
const lotes = {};
let usoLote = 0;

// Recepción general de todos los artículos en lotes nuevos (comando real de Inventarios).
async function reabastecer() {
  const vence = await hoyMas(700);
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: ALMACEN_PRINCIPAL, reference: `VOL ${randomUUID().slice(0, 8)}`,
    lines: SKUS.map(s => ({sku_id: s.id, new_lot: {code: `VOL-${randomUUID().slice(0, 10)}`, expires_at: vence}, quantity: '60000'}))});
  if (r.status !== 201) {avisar('recepcion_fallida', `${r.status} ${JSON.stringify(r.body)}`); return;}
  r.body.lines.forEach((l, i) => {lotes[SKUS[i].id] = l.lot_id;});
  usoLote = 0;
  cuenta('recepciones');
}
async function procesar(orderId) {
  const ids = (await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND quarantined_at IS NULL ORDER BY sequence', [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const errores = [];
  await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  if (errores.length) avisar('eventos_error', errores[0].message);
}
let ctxPago = null;
const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
const resultados = checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})}));
const ETAPAS = ['revision', 'aprobada', 'surtida', 'consumida', 'terminada', 'entregada', 'pagada'];
const llega = (objetivo, etapa) => ETAPAS.indexOf(objetivo) >= ETAPAS.indexOf(etapa);

// Lleva una orden desde su estado actual hasta `objetivo`; cada paso detecta lo que ya está hecho.
async function avanzar(orderId, objetivo) {
  if (!llega(objetivo, 'aprobada')) return;
  let oa = (await owner.query('SELECT approved_at,cancelled_at,delivered_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  if (oa.cancelled_at) return;
  if (!oa.approved_at) {
    const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
    // La fecha comprometida sale de la sugerencia de la cotización. Si la cotización falla o no sugiere fecha, se registra con su
    // estado y código y la orden no se aprueba: así una falla de la API bajo carga se ve como tal y no como un 400 de formato.
    const qr = await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
    if (qr.status !== 200 || !qr.body?.suggested_committed_due_date) {
      avisar(`cotizacion_${qr.status}_${qr.body?.code ?? 'sin_fecha_sugerida'}`, JSON.stringify(qr.body).slice(0, 300)); return;
    }
    const q = qr.body;
    const ap = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision,
      priority: pick(['normal', 'normal', 'alta', 'urgente']), committed_due_date: q.suggested_committed_due_date, incorporar: true});
    if (ap.status !== 200) {avisar(`aprobacion_${ap.status}_${ap.body?.code}`, JSON.stringify(ap.body)); return;}
    cuenta('aprobadas');
  }
  await procesar(orderId);
  if (!llega(objetivo, 'surtida')) return;
  if (usoLote++ > 150) await reabastecer();
  const res = (await owner.query(`SELECT r.id,r.work_id,r.sku_id,r.warehouse_id,(r.quantity-r.fulfilled)::text q FROM stock_reservations r
    WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.status IN ('reservada','faltante') ORDER BY r.id`, [lab, orderId])).rows;
  const lineas = res.filter(x => x.warehouse_id === res[0]?.warehouse_id && lotes[x.sku_id]);
  if (lineas.length) {
    const s = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: lineas[0].warehouse_id,
      lines: lineas.map(x => ({reservation_id: x.id, lot_id: lotes[x.sku_id], quantity: x.q}))});
    if (s.status === 201) cuenta('surtidos'); else avisar(`surtido_${s.status}_${s.body?.code}`, JSON.stringify(s.body));
  }
  if (!llega(objetivo, 'consumida')) return;
  const ups = (await owner.query('SELECT id,work_id,revision::text AS revision,status FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number', [lab, orderId])).rows;
  const custodia = (await owner.query(`SELECT k.work_id,k.lot_id,sum(k.assigned)::text q FROM inventory_delivery_custody k WHERE k.laboratory_id=$1 AND k.order_id=$2 AND k.assigned>0
    GROUP BY k.work_id,k.lot_id`, [lab, orderId])).rows;
  for (const u of ups.filter(x => x.status === 'en_flujo')) {
    const consumo = custodia.filter(x => x.work_id === u.work_id).map(x => ({lot_id: x.lot_id, quantity: x.q}));
    if (!consumo.length) continue;
    const c = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: u.id, warehouse_id: null, lines: consumo});
    if (c.status === 201) cuenta('consumos'); else avisar(`consumo_${c.status}_${c.body?.code}`, JSON.stringify(c.body));
  }
  if (!llega(objetivo, 'terminada')) return;
  for (const u of ups.filter(x => x.status === 'en_flujo')) {
    let rev = (await owner.query('SELECT revision::text r FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, u.id])).rows[0].r, enCalidad = false;
    for (let k = 0; k < 25; k++) {
      const a = await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.id}/avance`, {expected_revision: rev});
      if (a.status === 409 && a.body.code === 'CALIDAD_PENDIENTE') {enCalidad = true; break;}
      if (a.status !== 200) {avisar(`avance_${a.status}_${a.body?.code}`, JSON.stringify(a.body)); break;}
      cuenta('avances'); rev = a.body.revision;
      if (a.body.station === 'calidad') {enCalidad = true; break;}
    }
    if (!enCalidad) continue;
    const cuerpo = {expected_revision: rev, checklist_id: checklist.id, checklist_version: checklist.current_version, results: resultados, outcome: 'aprobada'};
    let ins = await http.post(S.calidad, `/api/v1/calidad/unidades/${u.id}/inspeccion`, cuerpo);
    if (ins.status === 422 && ins.body.code === 'JUSTIFICACION_REQUERIDA') {
      ins = await http.post(S.calidad, `/api/v1/calidad/unidades/${u.id}/inspeccion`, {...cuerpo, materials_justification: 'Volumen sintético'});
    }
    if (ins.status === 200) cuenta('inspecciones'); else avisar(`inspeccion_${ins.status}_${ins.body?.code}`, JSON.stringify(ins.body));
  }
  if (!llega(objetivo, 'entregada')) return;
  oa = (await owner.query('SELECT delivered_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  if (!oa.delivered_at) {
    const en = await http.post(S.logistica, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción (volumen sintético)'});
    if (en.status !== 200) {avisar(`entrega_${en.status}_${en.body?.code}`, JSON.stringify(en.body)); return;}
    cuenta('entregadas');
  }
  if (!llega(objetivo, 'pagada')) return;
  const cargo = (await owner.query(`SELECT c.id,(c.amount-coalesce((SELECT sum(pa.amount) FROM payment_applications pa WHERE pa.laboratory_id=c.laboratory_id AND pa.charge_id=c.id),0))::text b,
    c.customer_id FROM charges c WHERE c.laboratory_id=$1 AND c.order_id=$2`, [lab, orderId])).rows[0];
  if (!cargo || Number(cargo.b) <= 0) return;
  ctxPago ??= (await http.get(S.finanzas, '/api/v1/finanzas/contadores')).body.contextos_pago[0]?.context_id;
  // Un conflicto de revisión obliga a releer la cuenta. Cada POST usa una nueva
  // llave; nunca repetir el cuerpo rechazado ni ocultar un reintento agotado.
  for(let intento=0;intento<8;intento++){
    const r=await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cargo.customer_id}`);
    if(r.status!==200){avisar(`cuenta_${r.status}_${r.body?.code}`,JSON.stringify(r.body));return;}
    const cta=r.body;
    const p=await http.post(S.finanzas,'/api/v1/finanzas/pagos',{context_id:ctxPago,customer_id:cargo.customer_id,amount:cargo.b,method:'efectivo',
      received_on:cta.hoy,expected_account_revision:cta.revision,applications:[{charge_id:cargo.id,amount:cargo.b}]});
    if(p.status===201){cuenta('pagos');return;}
    if(p.status!==409||p.body?.code!=='SALDO_CAMBIO'||intento===7){avisar(`pago_${p.status}_${p.body?.code}`,JSON.stringify(p.body));return;}
    cuenta('saldo_cambio_reintentos');
    await new Promise(resolve=>setTimeout(resolve,Math.min(75,5*2**intento)));
  }
}

await reabastecer();
const t0 = performance.now();
if (completar) {
  const parte = Number(opcion('--parte', '0')), partes = Number(opcion('--partes', '1'));
  const abiertas = (await owner.query(`SELECT oa.order_id FROM order_admin oa
      JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
      WHERE oa.laboratory_id=$1 AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL AND h.patient_reference=$2
      ORDER BY o.submitted_at, o.id`, [lab, PACIENTE])).rows.filter((_, i) => i % partes === parte);
  for (const {order_id} of abiertas) {
    await renovarSesiones();
    try {await avanzar(order_id, r01() < 0.7 ? 'pagada' : 'entregada');} catch (e) {avisar('error_inesperado', e.message);}
  }
  cuenta('completadas', abiertas.length);
} else {
  for (let i = 0; i < N; i++) {
    await renovarSesiones();
    try {await unaOrden(i);} catch (e) {
      // Un fallo inesperado (p. ej. una sentencia que pasa el statement_timeout con la máquina cargada) no detiene el volumen:
      // se cuenta y se informa; la orden queda en el estado al que llegó.
      avisar('error_inesperado', e.message);
    }
    if ((i + 1) % 100 === 0) console.log(`${i + 1}/${N} ${(performance.now() - t0) / 1000 | 0}s`);
  }
}
async function unaOrden(i) {
  const nTrab = 3 + Math.floor(r01() * 5);
  const works = Array.from({length: nTrab}, () => ({variant: pick(VARIANTES), quantity: String(1 + Math.floor(r01() * 2))}));
  let o;
  try {
    o = await capturarOrden(http, S.recepcion, {customerCode: pick(CLIENTES), patient: PACIENTE, works});
  } catch (e) {avisar('captura_fallida', e.message); return;}
  cuenta('ordenes'); cuenta('trabajos', o.workIds.length);
  if(MANIFIESTO)appendFileSync(MANIFIESTO,JSON.stringify({orden_id:o.orderId,operacion_id:o.operationId,trabajos:o.workIds,semilla:SEMILLA,indice:i})+'\n');
  const x = r01();
  if (i >= N - ABIERTAS) {
    await avanzar(o.orderId, x < 0.2 ? 'revision' : x < 0.4 ? 'surtida' : x < 0.8 ? 'consumida' : 'terminada');
  } else if (x < 0.03) {
    const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
    const c = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Cancelada (volumen sintético)'});
    if (c.status === 200) cuenta('canceladas'); else avisar(`cancelacion_${c.status}_${c.body?.code}`, JSON.stringify(c.body));
  } else {
    await avanzar(o.orderId, x < 0.73 ? 'pagada' : 'entregada');
  }
}
console.log('FIN', `${((performance.now() - t0) / 1000).toFixed(1)}s`, JSON.stringify(stats));
await app.close(); await runtime.end(); await owner.end();
// avisar() registra rechazos y fallos; nunca convertir un lote incompleto en éxito del encadenamiento.
const errores = Object.keys(stats).filter(k => /fallid|error|_(?:4|5)\d\d(?:_|$)/.test(k));
if (errores.length || (!completar && stats.ordenes !== N)) process.exitCode = 1;
