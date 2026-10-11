// Reparte en el tiempo el volumen generado por dev/erp/volumen/generar.mjs (H-21): las órdenes generadas, que nacen en
// minutos, pasan a cubrir `--dias` días hasta hoy, con todos sus instantes interpolados (repartir.sql). Así las ventanas de
// las lecturas (30 o 60 días del tablero, 90 de Inteligencia) ven lo que verían en ese escenario. Después, VACUUM ANALYZE.
// SOLO sobre una base de prueba con la marca «entorno-prueba»; se conecta como dueño (session_replication_role).
// Uso: node dev/erp/volumen/repartir.mjs --dias 365 [--laborables] [--semilla-anterior]
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../../../apps/api/src/config.js';
import {resolverLaboratorio} from '../../../apps/api/src/laboratorio.js';
import {PACIENTE_VOLUMEN} from './comun.mjs';

const args = process.argv.slice(2);
const opcion = (nombre, def) => {const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : def;};
const dias = Number(opcion('--dias', '365'));
const laborables = args.includes('--laborables');
const semillaAnterior=args.includes('--semilla-anterior');
if (!Number.isInteger(dias) || dias < 1 || dias > 3650) throw new Error('--dias: entero de 1 a 3650');
let config = cargarConfig();
if (config.environment !== 'desarrollo' || !/_test_/.test(config.db.database)) throw new Error('solo una base de prueba (APP_ENV=desarrollo, innovatech_erp_local_test_<caso>)');
const c = new pg.Client(ownerDb(config));
await c.connect();
try {
  const marca = (await c.query("SELECT coalesce(shobj_description(oid,'pg_database'),'') AS m FROM pg_database WHERE datname=current_database()")).rows[0].m;
  if (marca !== 'entorno-prueba') throw new Error(`la base ${config.db.database} no lleva la marca «entorno-prueba»: no se reparte`);
  config=await resolverLaboratorio(c,config);
  const primeraOrden = (await c.query(`SELECT min(o.submitted_at)::text AS t FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
    WHERE h.patient_reference=$1 AND o.laboratory_id=$2`, [PACIENTE_VOLUMEN,config.labId])).rows[0].t;
  if (!primeraOrden) throw new Error('no hay órdenes generadas por el volumen');
  const t0=(await c.query(`SELECT least($2::timestamptz,min(op.created_at))::text AS t
    FROM stock_receptions sr JOIN operations op ON (op.laboratory_id,op.actor_id,op.operation_id)=(sr.laboratory_id,sr.actor_id,sr.operation_id)
    WHERE sr.laboratory_id=$1 AND sr.reference LIKE 'VOL %'`,[config.labId,primeraOrden])).rows[0].t;
  if (laborables) {
    const {n,operaciones,huellas}=(await c.query(`SELECT count(*)::int AS n,count(op.operation_id)::int AS operaciones,count(DISTINCT op.request_hash)::int AS huellas
      FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
      LEFT JOIN operations op ON op.laboratory_id=o.laboratory_id AND op.order_id=o.id AND op.command='enviarOrden'
        AND op.contract_version=2 AND op.status='confirmed' AND op.http_status=201 AND op.result->>'order_id'=o.id::text
      WHERE o.laboratory_id=$1 AND h.patient_reference=$2`,[config.labId,PACIENTE_VOLUMEN])).rows[0];
    if(n===0||n!==operaciones||n!==huellas)throw new Error(`Altas independientes sin acreditar: ${JSON.stringify({n,operaciones,huellas})}; no usar un grafo replicado.`);
  }
  const inicio = performance.now();
  await c.query("SELECT set_config('volumen.t0',$1,false),set_config('volumen.periodo',$2,false),set_config('volumen.primera_orden',$3,false)", [t0, `${dias} days`,primeraOrden]);
  await c.query("SELECT set_config('volumen.laborables',$1,false),set_config('volumen.zona',$2,false)", [String(laborables), config.laboratoryTimezone]);
  await c.query("SELECT set_config('volumen.semilla_anterior',$1,false)",[String(semillaAnterior)]);
  c.on('notice', n => console.log(`  ${n.message}`));
  await c.query('BEGIN');
  try{
    await c.query(readFileSync(new URL('./repartir.sql', import.meta.url), 'utf8'));
    // Revalidar el conjunto completo antes del commit. Los disparadores ALWAYS
    // siguen activos con replica; no cambiar productores ni reglas del ERP.
    await c.query('SELECT public.health_production_rebuild(),public.health_custody_rebuild(),public.health_material_rebuild()');
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}
  await c.query('VACUUM ANALYZE');
  const meses = (await c.query(`SELECT to_char(date_trunc('month',submitted_at),'YYYY-MM') AS mes,count(*)::int AS n FROM orders GROUP BY 1 ORDER BY 1`)).rows;
  console.log(`repartido en ${dias} días desde ${t0} (${((performance.now() - inicio) / 1000).toFixed(1)} s); órdenes por mes: ${meses.map(m => `${m.mes}=${m.n}`).join(' ')}`);
  if (laborables) {
    const summary=(await c.query(`WITH dias AS (SELECT (o.submitted_at AT TIME ZONE $2)::date AS dia,count(*)::int AS n
      FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
      WHERE h.patient_reference=$1 GROUP BY 1)
      SELECT count(*)::int AS dias,sum(n)::int AS ordenes,min(n)::int AS minimo,max(n)::int AS maximo,
        count(*) FILTER (WHERE extract(isodow FROM dia)>5)::int AS fines_semana FROM dias`, [PACIENTE_VOLUMEN,config.laboratoryTimezone])).rows[0];
    if(summary.fines_semana || (summary.ordenes===26000 && (summary.dias!==260 || summary.minimo!==100 || summary.maximo!==100))) {
      throw new Error(`Reparto laborable inválido: ${JSON.stringify(summary)}`);
    }
    console.log(`Calendario sintético verificado, sin modelar feriados: ${JSON.stringify(summary)}`);
  }
} finally {await c.end();}
