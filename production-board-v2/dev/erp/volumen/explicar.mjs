// Captura las consultas SQL de una lectura GET con sus tiempos y, con --explain, corre EXPLAIN (ANALYZE, BUFFERS) de las más
// lentas como dueño en una transacción de solo lectura (H-21). SOLO sobre una base de prueba con la marca «entorno-prueba».
// Uso: node dev/erp/volumen/explicar.mjs <url> [--umbral 50] [--explain] [--perfil admin] [--salida <archivo>]
import {writeFileSync} from 'node:fs';
import pg from 'pg';
import {owner, sesion, nuevaApp, config} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';

const args = process.argv.slice(2);
const opcion = (nombre, def) => {const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : def;};
const url = args[0], umbral = Number(opcion('--umbral', '50')), explain = args.includes('--explain'), perfil = opcion('--perfil', 'admin');
if (!url?.startsWith('/api/')) throw new Error('uso: explicar.mjs <url /api/...> [--umbral ms] [--explain]');
await exigirBaseDePrueba(owner, config.db.database);
let captura = null;
const original = pg.Client.prototype.query;
pg.Client.prototype.query = function (text, values, cb) {
  const sql = typeof text === 'string' ? text : text?.text;
  if (!captura || typeof sql !== 'string' || /^(BEGIN|COMMIT|ROLLBACK|SET|SELECT set_config)/i.test(sql.trim())) return original.call(this, text, values, cb);
  const reg = {text: sql, values: Array.isArray(values) ? values : (text?.values ?? [])}, t0 = performance.now();
  const p = original.call(this, text, values, cb);
  if (p && typeof p.then === 'function') p.then(() => {reg.ms = performance.now() - t0; captura?.push(reg);}, () => {reg.ms = performance.now() - t0; reg.error = true; captura?.push(reg);});
  return p;
};
const app = await nuevaApp();
const s = await sesion(perfil);
const h = {cookie: `innovatech_session=${s.token}`, origin: config.origin};
await app.inject({url, headers: h}); // calentamiento
captura = [];
const t0 = performance.now();
const r = await app.inject({url, headers: h});
const total = performance.now() - t0;
const q = captura; captura = null;
const lentas = q.filter(x => x.ms >= umbral).sort((a, b) => b.ms - a.ms);
const out = [`${url} status=${r.statusCode} total=${Math.round(total)}ms consultas=${q.length} suma_sql=${Math.round(q.reduce((a, x) => a + x.ms, 0))}ms bytes=${r.body.length}`];
for (const x of lentas.slice(0, 10)) out.push(`  ${Math.round(x.ms)}ms ${x.text.replace(/\s+/g, ' ').slice(0, 200)}`);
console.log(out.join('\n'));
if (explain) {
  const planes = [];
  for (const x of lentas.slice(0, 4)) {
    const c = await owner.connect();
    try {
      await c.query('BEGIN READ ONLY');
      const plan = (await c.query(`EXPLAIN (ANALYZE, BUFFERS) ${x.text}`, x.values)).rows.map(row => row['QUERY PLAN']).join('\n');
      planes.push(`-- ${Math.round(x.ms)} ms\n${x.text}\n-- parámetros: ${JSON.stringify(x.values).slice(0, 300)}\n${plan}\n`);
    } catch (e) {planes.push(`-- error ${e.message}`);} finally {await c.query('ROLLBACK'); c.release();}
  }
  const salida = opcion('--salida', null);
  if (salida) writeFileSync(salida, `${out.join('\n')}\n\n${planes.join('\n')}`);
  else console.log(planes.join('\n'));
}
await app.close(); await owner.end();
