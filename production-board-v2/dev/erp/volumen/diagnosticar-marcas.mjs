// Diagnóstico en copia del arnés; altera exclusivamente la función de la copia
// para emitir NOTICE del disparador. No es una medición de rendimiento.
import pg from 'pg';
import {readFileSync} from 'node:fs';
import {owner,config,nuevaApp,cliente,sesion} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
await exigirBaseDePrueba(owner,config.db.database);
console.log(JSON.stringify({triggers:(await owner.query(`SELECT c.relname,g.tgname,p.proname FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid JOIN pg_proc p ON p.oid=g.tgfoid
  WHERE NOT g.tgisinternal AND c.relname IN ('operations','read_queries','read_query_items') ORDER BY c.relname,g.tgname`)).rows}));
console.log(JSON.stringify({pendientes:(await owner.query(`SELECT type,count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND published_at IS NULL AND quarantined_at IS NULL GROUP BY type`,[config.labId])).rows}));
const sql=readFileSync(new URL('../../../apps/api/migrations/096_marcas_lecturas_temporales.sql',import.meta.url),'utf8');
await owner.query(sql.replace('BEGIN\n',"BEGIN\n RAISE NOTICE 'CAMBIO % %',TG_TABLE_NAME,TG_OP;\n"));
const connect=pg.Client.prototype.connect;
pg.Client.prototype.connect=function(...args){this.on('notice',n=>console.log(n.message));return connect.apply(this,args);};
let app;
try{app=await nuevaApp({calentarConexiones:true});const http=cliente(app),s=await sesion('admin');
  const marks=async()=>Number((await owner.query('SELECT count(*) AS n FROM health_changes WHERE laboratory_id=$1',[config.labId])).rows[0].n);
  for(const path of ['/api/v1/produccion/resumen','/api/v1/produccion/tablero/consultas','/api/v1/tablero/ordenes/consultas']){
    const before=await marks(),r=path.endsWith('consultas')?await http.post(s,path,{}):await http.get(s,path);
    console.log(JSON.stringify({path,status:r.status,marcas:await marks()-before}));
  }
}finally{await app?.close();await owner.end();pg.Client.prototype.connect=connect;}
