// Sondeo del arranque en frío (jornada en Railway, David 2026-11-19): una API recién arrancada, con las mismas opciones que
// api-concurrente.mjs, recibe UNA petición de la ruta pedida y luego otra igual ya caliente. Desglosa cada una en:
//  · sql_ms: tiempo de pared con al menos una consulta en curso (unión de intervalos), y la suma por sentencia;
//  · cpu_js_ms: CPU del proceso (usuario + sistema) durante la petición: armado en la API;
//  · resto: espera de pool, red y E/S que no es ni SQL en curso ni CPU.
// Solo mide; no toca el ERP. Ejecutar como hijo de entorno-prueba.mjs tras clonar-evidencia.mjs.
// Uso: node dev/erp/railway-carga/sondeo-frio.mjs salud|tablero > resultado.json
import pg from 'pg';
import {performance} from 'node:perf_hooks';
import {randomUUID} from 'node:crypto';
import {config,owner,sesion,nuevaApp} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from '../volumen/comun.mjs';

const RUTAS = {
  salud: [{metodo: 'GET', path: '/api/v1/inteligencia/salud', presupuesto_ms: 2000}],
  tablero: [{metodo: 'POST', path: '/api/v1/produccion/tablero/consultas', body: {}, presupuesto_ms: 2000},
    {metodo: 'GET', path: '/api/v1/produccion/tablero', pagina: true, presupuesto_ms: 2000}],
};
const ruta = process.argv[2];
if (!RUTAS[ruta]) throw Error('ruta: salud | tablero');
await exigirBaseDePrueba(owner, config.db.database);

// Registro de cada consulta del proceso (las del runtime y las de fondo): inicio, fin y primeras palabras del texto.
const consultas = [];
const original = pg.Client.prototype.query;
pg.Client.prototype.query = function (...args) {
  const texto = typeof args[0] === 'string' ? args[0] : (args[0]?.text ?? args[0]?.name ?? '');
  const inicio = performance.now(), r = original.apply(this, args);
  const fin = () => consultas.push({inicio, fin: performance.now(), texto: String(texto).replace(/\s+/g, ' ').slice(0, 160)});
  if (r && typeof r.then === 'function') r.then(fin, fin);
  return r;
};

const union = iv => {let total = 0, a = null, b = null;
  for (const [s, e] of iv.sort((x, y) => x[0] - y[0])) {if (a === null || s > b) {if (a !== null) total += b - a; a = s; b = e;} else b = Math.max(b, e);}
  return a === null ? 0 : total + (b - a);};

const arranque = performance.now();
const app = await nuevaApp({calentarConexiones: true, dispatcher: true, planificador: true, refrescador: true, registro: true});
const base = await app.listen({host: '127.0.0.1', port: 0});
const arranqueMs = performance.now() - arranque;
const s = await sesion('admin');

async function pedir({metodo, path, body}, consultaId) {
  const url = new URL(consultaId ? `${path}?consulta_id=${consultaId}&limit=50` : path, base);
  const headers = {cookie: `innovatech_session=${s.token}`, origin: config.origin, 'x-csrf-token': s.csrf};
  // Igual que el arnés: los POST llevan su clave de idempotencia.
  if (body !== undefined) {headers['content-type'] = 'application/json'; headers['idempotency-key'] = randomUUID();}
  const desde = consultas.length, cpu0 = process.cpuUsage(), t0 = performance.now();
  const res = await fetch(url, {method: metodo, headers, body: body === undefined ? undefined : JSON.stringify(body)});
  const texto = await res.text();
  const t1 = performance.now(), cpu = process.cpuUsage(cpu0);
  let json = null; try {json = JSON.parse(texto);} catch {}
  const dentro = consultas.slice(desde).filter(q => q.inicio >= t0 && q.fin <= t1);
  const fondo = q => /business_events|pg_try_advisory|health_record_|FROM sessions/.test(q.texto);
  const propias = dentro.filter(q => !fondo(q));
  const sqlMs = union(propias.map(q => [q.inicio, q.fin]));
  const cpuMs = (cpu.user + cpu.system) / 1000, totalMs = t1 - t0;
  const top = Object.values(propias.reduce((m, q) => {const k = q.texto.slice(0, 90);
    (m[k] ??= {sentencia: k, n: 0, ms: 0}).n++; m[k].ms += q.fin - q.inicio; return m;}, {}))
    .sort((a, b) => b.ms - a.ms).slice(0, 8).map(x => ({...x, ms: Math.round(x.ms)}));
  return {res: {status: res.status, bytes: texto.length, json},
    medida: {path, status: res.status, bytes: texto.length, total_ms: Math.round(totalMs), sql_en_curso_ms: Math.round(sqlMs),
      sql_suma_ms: Math.round(propias.reduce((a, q) => a + q.fin - q.inicio, 0)), consultas: propias.length,
      consultas_fondo: dentro.length - propias.length, cpu_js_ms: Math.round(cpuMs),
      resto_ms: Math.round(Math.max(0, totalMs - sqlMs - cpuMs)), top}};
}

async function vuelta() {
  const pasos = []; let consultaId = null;
  for (const paso of RUTAS[ruta]) {
    const {res, medida} = await pedir(paso, paso.pagina ? consultaId : null);
    if (!paso.pagina && res.json?.consulta_id) consultaId = res.json.consulta_id;
    // Contenido, no solo el código: respuesta JSON no vacía y, en el tablero, con filas.
    const valido = res.status >= 200 && res.status < 300 && res.json && typeof res.json === 'object'
      && (paso.pagina ? Array.isArray(res.json.items) : paso.body === undefined ? Object.keys(res.json).length > 0 : !!res.json.consulta_id);
    pasos.push({...medida, presupuesto_ms: paso.presupuesto_ms, contenido_valido: !!valido,
      filas: Array.isArray(res.json?.items) ? res.json.items.length : null, claves: Object.keys(res.json ?? {}).slice(0, 12),
      ...(res.status >= 400 ? {error: {code: res.json?.code, message: res.json?.message}} : {})});
  }
  return pasos;
}

const fria = await vuelta();
await new Promise(r => setTimeout(r, 2000));
const caliente = await vuelta();
console.log(JSON.stringify({tipo: 'sondeo_frio', ruta, base: config.db.database, arranque_ms: Math.round(arranqueMs),
  rss_mb: Math.round(process.memoryUsage().rss / 1048576), fria, caliente}, null, 1));
await app.close();
await owner.end();
