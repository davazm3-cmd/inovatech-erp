// Reparte en el tiempo el volumen generado por dev/erp/volumen/generar.mjs (H-21): las órdenes generadas, que nacen en
// minutos, pasan a cubrir `--dias` días hasta hoy, con todos sus instantes interpolados (repartir.sql). Así las ventanas de
// las lecturas (30 o 60 días del tablero, 90 de Inteligencia) ven lo que verían en ese escenario. Después, VACUUM ANALYZE.
// SOLO sobre una base de prueba con la marca «entorno-prueba»; se conecta como dueño (session_replication_role).
// Uso: node dev/erp/volumen/repartir.mjs --dias 365
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../../../apps/api/src/config.js';
import {PACIENTE_VOLUMEN} from './comun.mjs';

const args = process.argv.slice(2);
const opcion = (nombre, def) => {const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : def;};
const dias = Number(opcion('--dias', '365'));
if (!Number.isInteger(dias) || dias < 1 || dias > 3650) throw new Error('--dias: entero de 1 a 3650');
const config = cargarConfig();
if (config.environment !== 'desarrollo' || !/_test_/.test(config.db.database)) throw new Error('solo una base de prueba (APP_ENV=desarrollo, innovatech_erp_local_test_<caso>)');
const c = new pg.Client(ownerDb(config));
await c.connect();
try {
  const marca = (await c.query("SELECT coalesce(shobj_description(oid,'pg_database'),'') AS m FROM pg_database WHERE datname=current_database()")).rows[0].m;
  if (marca !== 'entorno-prueba') throw new Error(`la base ${config.db.database} no lleva la marca «entorno-prueba»: no se reparte`);
  const t0 = (await c.query(`SELECT min(o.submitted_at)::text AS t FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
    WHERE h.patient_reference=$1`, [PACIENTE_VOLUMEN])).rows[0].t;
  if (!t0) throw new Error('no hay órdenes generadas por el volumen');
  const inicio = performance.now();
  await c.query("SELECT set_config('volumen.t0',$1,false),set_config('volumen.periodo',$2,false)", [t0, `${dias} days`]);
  c.on('notice', n => console.log(`  ${n.message}`));
  await c.query(readFileSync(new URL('./repartir.sql', import.meta.url), 'utf8'));
  await c.query('VACUUM ANALYZE');
  const meses = (await c.query(`SELECT to_char(date_trunc('month',submitted_at),'YYYY-MM') AS mes,count(*)::int AS n FROM orders GROUP BY 1 ORDER BY 1`)).rows;
  console.log(`repartido en ${dias} días desde ${t0} (${((performance.now() - inicio) / 1000).toFixed(1)} s); órdenes por mes: ${meses.map(m => `${m.mes}=${m.n}`).join(' ')}`);
} finally {await c.end();}
