// Ejecutar únicamente tras clonar-evidencia.mjs, como hijo de entorno-prueba.mjs.
// El clon ya recibió las migraciones actuales; este proceso prueba el arranque
// habitual sobre ese mismo año sin precalentar lecturas de negocio.
// node dev/erp/entorno-prueba.mjs --caso arranque_anual99 --sin-servidores -- \
//   node dev/erp/volumen/clonar-evidencia.mjs <base_anual_marcada> \
//   dev/erp/volumen/verificar-arranque-anual.mjs
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {config,owner,nuevaApp} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';

let app;
try {
  assert.equal(config.environment,'desarrollo');
  assert.equal(config.db.port,55465,'se exige el clúster exclusivo de volumen');
  assert.equal(process.env.ERP_COMPOSE_PROJECT,'inovatech-escala-20261009');
  assert.match(config.db.database,/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/);
  await exigirBaseDePrueba(owner,config.db.database);

  const migracion=(await owner.query("SELECT count(*)::int AS n FROM schema_migrations WHERE name='099_demanda_original_diferencias.sql'")).rows[0];
  assert.equal(migracion.n,1,'falta la migración 099 en el clon');

  const eventos=[];
  const started=performance.now();
  app=await nuevaApp({calentarConexiones:true,dispatcher:true,planificador:true,registro:e=>eventos.push(e)});
  const url=await app.listen({host:'127.0.0.1',port:0});
  const arranqueMs=performance.now()-started;
  const response=await fetch(new URL('/api/v1/session',url),{redirect:'manual'});
  assert.equal(response.status,401,'la API debe responder sin sesión al estar lista');
  // La comprobación exacta de volumen se hace DESPUÉS de medir onReady: un
  // count(*) previo calentaría páginas de órdenes y falsearía el arranque frío.
  const facts=(await owner.query('SELECT count(*)::int AS ordenes FROM orders WHERE laboratory_id=(SELECT id FROM laboratory_context)')).rows[0];
  assert.ok(facts.ordenes>=26000,'la copia no representa el volumen anual');
  const warm=eventos.find(e=>e.evento==='conexiones_calientes');
  assert.ok(warm,'faltó la evidencia de calentamiento habitual');
  assert.ok(warm.conexiones>=0&&warm.conexiones<=config.db.max,'conteo de conexiones calientes inválido');
  // Fastify cierra onReady a los 10 s; no se altera su plazo ni el de SQL runtime.
  assert.ok(arranqueMs<10000,'el arranque anual alcanzó el límite preliminar de Fastify');
  console.log(JSON.stringify({tipo:'arranque_anual_099',base:config.db.database,ordenes:facts.ordenes,
    migracion_099:true,arranque_ms:Math.round(arranqueMs),presupuesto_preliminar_ms:10000,
    conexiones_calientes:warm.conexiones,lecturas_calentamiento:warm.lecturas,
    calentamiento_ms:warm.duracion_ms,session_sin_autorizacion:response.status,aprobado:true}));
} finally {
  await app?.close();
  await owner.end();
}
