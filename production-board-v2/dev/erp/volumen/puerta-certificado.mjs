// Puerta previa a medir (David, 2026-11-19): la copia del arnés debe tener válidos los certificados de los registros de
// cambios de unidades e historial (migraciones 100 y 101) y activas las tres guardas. Si no, las cachés de unidades e
// historial reconstruyen en cada petición («modo degradado») y la corrida no mide la operación normal: sale con código 3.
// Solo lectura, como dueño, en una transacción REPEATABLE READ READ ONLY. Nunca escribe la huella ni el certificado.
// Uso (hijo de entorno-prueba.mjs): node dev/erp/volumen/puerta-certificado.mjs [--salida archivo.json]
import {writeFileSync} from 'node:fs';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';

const i=process.argv.indexOf('--salida'),salida=i<0?null:process.argv[i+1];
const config=cargarConfig();
if(config.environment!=='desarrollo'||!/_test_/.test(config.db.database))throw Error('solo una base de prueba (APP_ENV=desarrollo, innovatech_erp_local_test_<caso>)');
const c=new pg.Client(ownerDb(config));
await c.connect();
let r;
try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  r=(await c.query(`SELECT current_database() AS base,now() AS instante,
      public.unit_change_valid() AS unidades_valida,public.history_change_valid() AS historial_valida,
      (SELECT json_object_agg(tgname,tgenabled::text) FROM pg_trigger
        WHERE tgname IN ('unit_changes_immutable','history_changes_immutable','health_changes_immutable')) AS guardas`)).rows[0];
  await c.query('COMMIT');
}finally{await c.end();}
const guardasOk=['unit_changes_immutable','history_changes_immutable','health_changes_immutable'].every(g=>r.guardas?.[g]==='A');
const ok=r.unidades_valida===true&&r.historial_valida===true&&guardasOk;
const informe={puerta:'certificado',ok,...r,motivo:ok?null:[!r.unidades_valida&&'unit_change_valid() = false',
  !r.historial_valida&&'history_change_valid() = false',!guardasOk&&'guarda ausente o no ALWAYS'].filter(Boolean).join('; ')};
const texto=JSON.stringify(informe);
if(salida)writeFileSync(salida,texto+'\n');
console.log(texto);
if(!ok){console.error('PUERTA CERRADA: modo degradado; la corrida no arranca');process.exit(3);}
