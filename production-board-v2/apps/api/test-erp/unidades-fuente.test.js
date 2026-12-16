import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner as ownerBase,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
import {listaUnidades,leerUnidades,sinImportesUnidades} from '../src/modulos/produccion.js';
import {authFor} from '../src/security.js';
import {crearLecturaTablero} from '../src/dominio/tablero-produccion.js';
import {crearCacheLectura,congelarLectura} from '../src/dominio/salud-cache.js';
import {poolRuntime,dbConLaboratorio} from '../src/conexiones.js';
import {ownerDb} from '../src/config.js';
import pg from 'pg';
// Desde la 249 `health_changes`, `history_changes` y `unit_changes` tienen RLS: la caché de Salud solo reutiliza si la sesión lleva el laboratorio
// (como el pool de la API). El propietario de esta suite lo lleva fijado; bypasea RLS igual, así que lo medido es la misma lógica de reutilización.
const owner=new pg.Pool(dbConLaboratorio(ownerDb(config),config.labId));
const lab=config.labId,runtime=poolRuntime(config);
after(async()=>{await runtime.end();await owner.end();await ownerBase.end();});
const renew=()=>owner.query("UPDATE unit_change_state SET fingerprint=public.unit_change_fingerprint() WHERE id='unidades'");
const valid=async()=> (await owner.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid;
const read=async(cfg=config,onQuery=null)=>{
 const c=await runtime.connect();let producers=0;
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const proxy={query:async(...args)=>{const text=typeof args[0]==='string'?args[0]:args[0].text;
   if(text.startsWith('WITH elegibles AS MATERIALIZED'))producers++;
   const result=await c.query(...args);if(onQuery)await onQuery(text,result);return result;}};
  return {rows:(await listaUnidades(proxy,cfg,30,{detalleEntregadas:false})).rows,producers};
 }finally{await c.query('ROLLBACK');c.release();}
};

test('filas sin importes se comparten solo por fuente inmutable; permisos y reloj se evalúan en cada lectura',async()=>{
 const c=await runtime.connect(),cfg={...config},req={query:{dias_entregadas:30}};
 const sinEconomia={grants:[]},conEconomia={grants:[{permission:'finanzas.leer',scope:'laboratorio'}]};
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const source=(await listaUnidades(c,cfg,30)).rows;
  assert.ok(Object.isFrozen(source));assert.ok(source.every(row=>Object.isFrozen(row)));
  const denied=await leerUnidades(c,cfg,req,sinEconomia);
  const allowed=await leerUnidades(c,cfg,req,conEconomia);
  const deniedAgain=await leerUnidades(c,cfg,req,sinEconomia);
  assert.strictEqual(allowed.items,source,'permiso económico recibe la fuente intacta');
  assert.strictEqual(denied.items,deniedAgain.items,'misma fuente evita otra copia completa');
  assert.notStrictEqual(denied.items,source);
  assert.deepEqual(denied.items,source.map(({amount_share,...row})=>row),'filas, orden y campos iguales al código anterior');
  assert.ok(denied.items.every(row=>!Object.hasOwn(row,'amount_share')));
  assert.ok(allowed.items.some(row=>Object.hasOwn(row,'amount_share')));
  assert.ok(Object.isFrozen(denied.items)&&denied.items.every(row=>Object.isFrozen(row)));
  assert.throws(()=>{denied.items[0].priority='mutado';},TypeError);
  assert.throws(()=>{denied.items.push({});},TypeError);
  const nested=denied.items.find(row=>row.flow_measure)?.flow_measure;
  assert.ok(nested&&Object.isFrozen(nested));
  assert.throws(()=>{nested.visits=-1;},TypeError);
  assert.equal(source[0].priority,allowed.items[0].priority,'ni la proyección ni su consumidor modifican la fuente');
  const otherSource=(await listaUnidades(c,{...config},30)).rows;
  assert.notStrictEqual(otherSource,source);
  assert.notStrictEqual(sinImportesUnidades(otherSource),denied.items,'otra fuente no reutiliza la proyección');
 }finally{await c.query('ROLLBACK');c.release();}
});

test('RAW conserva todas las filas mientras captura, corrección y cancelación actualizan la cartera sin UP',async()=>{
 assert.equal(await valid(),true);
 const cfg={...config},app=await nuevaApp(),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
 try{
  const before=await read(cfg);assert.equal(before.producers,1);assert.ok(before.rows.length);
  const created=await capturarOrden(http,recepcion,{patient:'Fuente Unidades · SINTÉTICO'}),path='/api/v1/tablero/ordenes/'+created.orderId;
  for(const stage of ['captura','correccion','cancelacion']){
   if(stage==='correccion'){const detail=await http.get(admin,path);const result=await http.post(admin,path+'/datos',{expected_revision:detail.body.revision,priority:'alta',reason:'Fuente Unidades · SINTÉTICO'});assert.equal(result.status,200);}
   if(stage==='cancelacion'){const detail=await http.get(admin,path);const result=await http.post(admin,path+'/cancelacion',{expected_revision:detail.body.revision,reason:'Fuente Unidades · SINTÉTICO'});assert.equal(result.status,200);}
   const actual=await read(cfg),canonical=await read({...config});
   assert.equal(actual.producers,0,stage+' no vuelve a ejecutar las UP');
   assert.deepEqual(actual.rows,before.rows);assert.deepEqual(actual.rows,canonical.rows);
   const detail=await http.get(admin,path);assert.equal(detail.status,200);
   assert.equal(detail.body.estado_general==='cancelada',stage==='cancelacion');
  }
 }finally{await app.close();}
});

test('cambio de orden anterior a incorporación con commit invertido invalida RAW aunque MAX xid no cambie',async()=>{
 const cfg={...config},app=await nuevaApp(),http=cliente(app),recepcion=await sesion('recepcion');
 const created=await capturarOrden(http,recepcion,{patient:'Commit invertido UP · SINTÉTICO'}),unit=randomUUID();
 const a=await owner.connect(),b=await owner.connect();
 try{
  await a.query('BEGIN');await a.query(`UPDATE order_admin SET committed_due_date=current_date+17,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,[lab,created.orderId]);
  await b.query('BEGIN');await b.query(`INSERT INTO production_units(laboratory_id,id,code,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,entered_at,status,quality_status,created_by)
   SELECT laboratory_id,$2,'fixture',$3,$4,line_id,route_id,route_version,node_ordinal,station_id,clock_timestamp(),'en_flujo','pendiente',created_by
   FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[lab,unit,created.orderId,created.workIds[0]]);await b.query('COMMIT');
  let oldHorizon,newHorizon;const horizon=(text,result)=>{if(text.includes(' AS ultima_transaccion'))oldHorizon=result.rows[0].ultima_transaccion;};
  const old=await read(cfg,horizon);assert.equal(old.producers,1);const oldRow=old.rows.find(x=>x.unit_id===unit);assert.ok(oldRow);
  await a.query('COMMIT');const fresh=await read(cfg,(text,result)=>{if(text.includes(' AS ultima_transaccion'))newHorizon=result.rows[0].ultima_transaccion;}),canonical=await read({...config});
  assert.ok(oldHorizon);assert.equal(newHorizon,oldHorizon,'El xid UNIT posterior mantiene MAX mientras ORDER confirma tarde');
  assert.equal(fresh.producers,1,'Commit temprano tardío obliga productor');assert.deepEqual(fresh.rows,canonical.rows);
  assert.notEqual(fresh.rows.find(x=>x.unit_id===unit).committed_due_date,oldRow.committed_due_date);
  await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unit]);
  const removed=await read(cfg);assert.equal(removed.producers,1);assert.ok(!removed.rows.some(x=>x.unit_id===unit),'Borrado última UP no se omite al resolver scopes');
 }finally{await a.query('ROLLBACK');await b.query('ROLLBACK');a.release();b.release();await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unit]);await app.close();}
});

test('las 39 dependencias y sus productores completos se certifican; cualquier disable incluso reversible falla cerrado',async()=>{
 const sources=(await owner.query("SELECT DISTINCT tgrelid::regclass::text AS name FROM pg_trigger WHERE tgname='unit_record_change'")).rows;assert.equal(sources.length,39);
 const c=await owner.connect();
 try{for(const {name}of sources){assert.match(name,/^[a-z0-9_]+$/);await c.query('BEGIN');
   try{await c.query(`ALTER TABLE public.${name} DISABLE TRIGGER unit_record_change`);assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,false);
    await c.query(`ALTER TABLE public.${name} ENABLE ALWAYS TRIGGER unit_record_change`);assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,false,'xmin detecta disable→enable sin lector');
   }finally{await c.query('ROLLBACK');}
   assert.equal(await valid(),true);
  }
 }finally{c.release();}
});

test('UUID cero conserva DML válida como GLOBAL, log/state rechazan DML y grants por columna invalidan',async()=>{
 const c=await owner.connect();
 try{await c.query('BEGIN');
  const inserted=await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id)
   SELECT laboratory_id,'00000000-0000-0000-0000-000000000000',captured_by,submitted_by,contract_version,customer_id,capture_context_id FROM orders WHERE laboratory_id=$1 LIMIT 1`,[lab]);
  assert.equal(inserted.rowCount,1);assert.equal((await c.query("SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1 AND id='00000000-0000-0000-0000-000000000000'",[lab])).rows[0].n,1);
  assert.ok((await c.query("SELECT 1 FROM unit_changes WHERE laboratory_id=$1 AND transaction_id=pg_current_xact_id() AND scope_kind='global'",[lab])).rowCount);
 }finally{await c.query('ROLLBACK');c.release();}
 const rights=(await runtime.query(`SELECT has_table_privilege(current_user,'unit_changes','INSERT,UPDATE,DELETE,TRUNCATE') AS log,
   has_any_column_privilege(current_user,'unit_changes','INSERT,UPDATE') AS columns,
   has_table_privilege(current_user,'unit_change_state','INSERT,UPDATE,DELETE,TRUNCATE') AS state,
   has_function_privilege(current_user,'public.unit_record_change()','EXECUTE') AS mutator`)).rows[0];assert.deepEqual(rights,{log:false,columns:false,state:false,mutator:false});
 for(const [table,privilege]of [['unit_changes','UPDATE(scope_id)'],['unit_changes','INSERT(scope_id)'],['unit_change_state','UPDATE(fingerprint)'],['unit_change_state','INSERT(fingerprint)']]){
  await owner.query(`GRANT ${privilege} ON ${table} TO innovatech_api`);
  try{assert.equal(await valid(),false);}finally{await owner.query(`REVOKE ${privilege} ON ${table} FROM innovatech_api`);await renew();}
 }
 assert.equal(await valid(),true);
});

test('DDL/REVOKE entre preflight y VERSION conserva RR y cálculo canónico; errores de productor no reintentan',async()=>{
 const c=await runtime.connect();let revoked=false,producers=0;
 const cache=crearCacheLectura({fuente:'unidades',calcular:async client=>{producers++;return (await client.query('SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1',[lab])).rows;}});
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const proxy={query:async(...args)=>{const result=await c.query(...args);if(!revoked&&typeof args[0]==='string'&&args[0].includes(' AS disponible')){revoked=true;await owner.query('REVOKE SELECT ON unit_changes FROM innovatech_api');}return result;}};
  const result=await cache(proxy,{lab});assert.equal(producers,1);assert.ok(result[0].n>0);assert.equal((await c.query('SELECT 1 AS alive')).rows[0].alive,1);
 }finally{await c.query('ROLLBACK');if(revoked){await owner.query('GRANT SELECT ON unit_changes TO innovatech_api');await renew();}c.release();}
 const reader=await runtime.connect();let failures=0;
 try{await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const bad=crearCacheLectura({fuente:'unidades',calcular:client=>{failures++;return client.query('SELECT * FROM public.unit_changes_absent_for_test');}});
  await assert.rejects(bad(reader,{lab}),e=>e.code==='42P01');assert.equal(failures,1);assert.equal((await reader.query('SELECT 1 AS alive')).rows[0].alive,1);
 }finally{await reader.query('ROLLBACK');reader.release();}
});

test('ANALYZE no revoca certificado ni reuso; forma parcial/WHEN/args y adjunto desconocido fallan conservadores',async()=>{
 const cfg={...config};assert.equal((await read(cfg)).producers,1);
 await owner.query('ANALYZE unit_changes');await owner.query('ANALYZE unit_change_state');
 assert.equal(await valid(),true);assert.equal((await read(cfg)).producers,0);
 const c=await owner.connect();
 try{
  for(const variant of [
   "AFTER UPDATE OF header_revision ON public.orders FOR EACH ROW EXECUTE FUNCTION public.unit_record_change('order','id')",
   "AFTER INSERT OR UPDATE OR DELETE ON public.orders FOR EACH ROW WHEN(false) EXECUTE FUNCTION public.unit_record_change('order','id')",
   "AFTER INSERT OR UPDATE OR DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.unit_record_change('work','id')"]){
   await c.query('BEGIN');try{await c.query('DROP TRIGGER unit_record_change ON public.orders');await c.query('CREATE TRIGGER unit_record_change '+variant);await c.query('ALTER TABLE orders ENABLE ALWAYS TRIGGER unit_record_change');assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,false);}finally{await c.query('ROLLBACK');}
  }
  // Fuentes de la 263 (materiales de Consumo): un ámbito o un momento distintos en stock_movements también fallan cerrados.
  for(const variant of [
   "AFTER INSERT OR UPDATE OR DELETE ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION public.unit_record_change('global','-')",
   "BEFORE INSERT OR UPDATE OR DELETE ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION public.unit_record_change('work','work_id')"]){
   await c.query('BEGIN');try{await c.query('DROP TRIGGER unit_record_change ON public.stock_movements');await c.query('CREATE TRIGGER unit_record_change '+variant);
    await c.query('ALTER TABLE stock_movements ENABLE ALWAYS TRIGGER unit_record_change');
    assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,false,variant);}finally{await c.query('ROLLBACK');}
  }
  // El alta de un lote no marca (ningún material existente lo usa todavía).
  await c.query('BEGIN');
  try{
   await c.query("INSERT INTO stock_lots(laboratory_id,id,sku_id,code) SELECT laboratory_id,gen_random_uuid(),sku_id,'MARCA-'||left(gen_random_uuid()::text,8) FROM stock_lots WHERE laboratory_id=$1 LIMIT 1",[lab]);
   assert.equal((await c.query('SELECT 1 FROM unit_changes WHERE laboratory_id=$1 AND transaction_id=pg_current_xact_id()',[lab])).rowCount,0,'alta de lote');
  }finally{await c.query('ROLLBACK');}
  await c.query('BEGIN');
  try{const id=randomUUID();const inserted=await c.query(`INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,category,uploaded_by,operation_id)
    SELECT laboratory_id,$2,'oraculo_desconocido',$3,file_name,media_type,byte_size,sha256,visibility,category,uploaded_by,operation_id FROM attachments WHERE laboratory_id=$1 LIMIT 1`,[lab,id,randomUUID()]);assert.equal(inserted.rowCount,1);
   assert.ok((await c.query("SELECT 1 FROM unit_changes WHERE laboratory_id=$1 AND transaction_id=pg_current_xact_id() AND scope_kind='global'",[lab])).rowCount);
  }finally{await c.query('ROLLBACK');}
 }finally{c.release();}
 assert.equal(await valid(),true);
});

test('DDL confirmado entre lecturas calientes calcula SQL completo tras disable/write/enable sin lector intermedio',async()=>{
 const cfg={...config},before=await read(cfg),row=before.rows.find(x=>x.status==='en_flujo');assert.ok(row);const next=row.priority==='normal'?'alta':'normal';
 const writer=await owner.connect();
 try{
  await writer.query('BEGIN');await writer.query('ALTER TABLE order_admin DISABLE TRIGGER unit_record_change');
  await writer.query('UPDATE order_admin SET priority=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,row.order_id,next]);
  // Captura revisa el ciclo con un disparador diferido sobre order_admin: se resuelve antes del DDL.
  await writer.query('SET CONSTRAINTS ALL IMMEDIATE');
  await writer.query('ALTER TABLE order_admin ENABLE ALWAYS TRIGGER unit_record_change');await writer.query('COMMIT');
  assert.equal(await valid(),false);const actual=await read(cfg),canonical=await read({...config});
  assert.equal(actual.producers,1);assert.deepEqual(actual.rows,canonical.rows);assert.equal(actual.rows.find(x=>x.unit_id===row.unit_id).priority,next);
 }finally{
  await writer.query('ROLLBACK');writer.release();
  await owner.query('UPDATE order_admin SET priority=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,row.order_id,row.priority]);await renew();
 }
 assert.equal(await valid(),true);
});

test('log inmutable incluso replica y reuso nunca omite redacciones/reloj/cartera de diez perfiles',async()=>{
 const c=await owner.connect();
 try{await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
  for(const sql of ['UPDATE unit_changes SET scope_id=scope_id','DELETE FROM unit_changes','TRUNCATE unit_changes']){
   await c.query('SAVEPOINT guard');await assert.rejects(c.query(sql),/solo admiten altas/);await c.query('ROLLBACK TO SAVEPOINT guard');await c.query('RELEASE SAVEPOINT guard');
  }
 }finally{await c.query('ROLLBACK');c.release();}
 const app=await nuevaApp(),http=cliente(app);
 try{
  const user=randomUUID(),role=randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[lab,user,'Oráculo sólo Producción · SINTÉTICO']);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)',[lab,role,'Oráculo sólo Producción']);
  await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope) VALUES($1,$2,$3,'produccion.leer','laboratorio')",[randomUUID(),lab,role]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)',[lab,user,role]);
  const actors=['admin','coordinador','tecnico','calidad','almacen','logistica','finanzas','direccion','recepcion',user];
  const shared={...config};let allowed=0;
  assert.equal((await app.inject({url:'/api/v1/produccion/unidades'})).statusCode,401);
  for(const name of actors){
   const session=await sesion(name),client=await runtime.connect();
   try{await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const auth=await authFor(client,config,session.token),req={query:{dias_entregadas:30}};
    const actual=await leerUnidades(client,shared,req,auth),canonical=await leerUnidades(client,{...config},req,auth);
    assert.deepEqual(actual,canonical,'Todo JSON, reloj y redacción para '+name);
    if(!actual.economy_visible)assert.ok(actual.items.every(x=>!Object.hasOwn(x,'amount_share')));
   }finally{await client.query('ROLLBACK');client.release();}
   const response=await http.get(session,'/api/v1/produccion/unidades');assert.ok([200,403].includes(response.status));if(response.status===200)allowed++;
  }
  assert.ok(allowed>0);
 }finally{await app.close();}
});


test('RR antiguo no recibe ni reemplaza la entrada nueva al terminar una comprobación de commit tardío',async()=>{
 const ids=Array.from({length:3},()=>({id:randomUUID(),display_name:'RR Unidades · SINTÉTICO'}));
 for(const row of ids)assert.equal((await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[lab,row.id,row.display_name])).rowCount,1);
 const clients=await Promise.all(Array.from({length:5},()=>owner.connect())),[a,b,warm,old,fresh]=clients;
 let resolveEntered,resolveRelease,pending,pause=true;
 const entered=new Promise(r=>{resolveEntered=r;}),release=new Promise(r=>{resolveRelease=r;});
 const query=async c=>(await c.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[lab,ids.slice(0,2).map(x=>x.id)])).rows;
 const cache=crearCacheLectura({fuente:'unidades',calcular:async c=>congelarLectura({items:await query(c)})});
 const begin=c=>c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'),ctx={lab};
 const delayed={query:async(...args)=>{const result=await old.query(...args);if(pause&&typeof result.rows[0]?.cambio==='boolean'){assert.equal(result.rows[0].cambio,true);pause=false;resolveEntered();await release;}return result;}};
 try{
  await a.query('BEGIN');await a.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[lab,ids[0].id,'Primer commit tardío · SINTÉTICO']);
  await b.query('BEGIN');await b.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[lab,ids[1].id,'Segundo commit tardío · SINTÉTICO']);
  await owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[lab,ids[2].id,'Horizonte posterior · SINTÉTICO']);
  await begin(warm);await cache(warm,ctx);await a.query('COMMIT');
  await begin(old);const expected={items:await query(old)};pending=cache(delayed,ctx);
  await Promise.race([entered,pending.then(()=>{throw new Error('No llegó a la comprobación tardía');})]);
  await b.query('COMMIT');await begin(fresh);const current=await cache(fresh,ctx);
  assert.equal(current.items.find(x=>x.id===ids[1].id).display_name,'Segundo commit tardío · SINTÉTICO');
  resolveRelease();assert.deepEqual(await pending,expected);
  await warm.query('ROLLBACK');await begin(warm);assert.equal(await cache(warm,ctx),current,'Conserva identidad de la entrada publicada por el lector nuevo');
 }finally{
  resolveRelease();await pending?.catch(()=>{});for(const c of clients){await c.query('ROLLBACK');c.release();}
  for(const row of ids)await owner.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[lab,row.id,row.display_name]);
 }
});


test('fuente específica conserva intervalo temporal: frontera exacta y lector con reloj anterior',async()=>{
 const c=await runtime.connect();let producers=0;
 const day=86400000,boundary=30*day;
 const cache=crearCacheLectura({fuente:'unidades',vigencia:x=>x.hasta,vigenciaDesde:x=>x.desde,calcular:async(_c,ctx)=>{
  producers++;return congelarLectura(ctx.ahora<boundary?{incluida:true,desde:-Infinity,hasta:boundary}:{incluida:false,desde:boundary,hasta:Infinity});
 }});
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal((await cache(c,{lab,ahora:boundary-1})).incluida,true);
  assert.equal((await cache(c,{lab,ahora:boundary})).incluida,false,'La frontera exacta vence sin una escritura');
  assert.equal((await cache(c,{lab,ahora:boundary-1})).incluida,true,'El reloj anterior calcula su propia ventana');
  assert.equal((await cache(c,{lab,ahora:boundary+1})).incluida,false);assert.equal(producers,3,'El lector anterior no sustituye la ventana nueva');
 }finally{await c.query('ROLLBACK');c.release();}
});

// LIS-30 (David, 2026-12-15): con `toleranciaMs`, el lector que cruza la frontera mientras espera o calcula recibe ese resultado.
test('tolerancia de frontera: el lector que la cruza no calcula por su cuenta, y la entrada vencida no se alarga',async()=>{
 const c=await runtime.connect();let producers=0,reloj;
 const boundary=30*86400000;
 const cache=crearCacheLectura({fuente:'unidades',vigencia:x=>x.hasta,vigenciaDesde:x=>x.desde,calcular:async()=>{
  producers++;return congelarLectura(reloj<boundary?{incluida:true,desde:-Infinity,hasta:boundary}:{incluida:false,desde:boundary,hasta:Infinity});
 }});
 const leer=(ahora,opciones)=>{reloj=ahora;return cache(c,{lab,ahora},undefined,opciones);};
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal((await leer(boundary-1)).incluida,true);
  assert.equal((await leer(boundary,{toleranciaMs:1000})).incluida,false,'la entrada ya vencida al llegar se vuelve a calcular');
  assert.equal(producers,2);
  assert.equal((await leer(boundary-500,{toleranciaMs:1000})).incluida,false,'el lector que empezó antes recibe la nueva');
  assert.equal(producers,2,'sin calcular');
  assert.equal((await leer(boundary-5000,{toleranciaMs:1000})).incluida,true,'fuera de la tolerancia calcula su ventana');
  assert.equal((await leer(boundary-500)).incluida,true,'sin la opción, todo sigue exacto');
  assert.equal(producers,4);
 }finally{await c.query('ROLLBACK');c.release();}
});

test('tolerancia de frontera con un cálculo en vuelo: quien ya esperaba lo recibe; quien llegó después comparte uno nuevo',async()=>{
 const cs=await Promise.all(Array.from({length:4},()=>runtime.connect()));let producers=0,boundary;
 const reloj=async c=>Number((await c.query('SELECT (extract(epoch FROM clock_timestamp())*1000)::text AS t')).rows[0].t);
 const cache=crearCacheLectura({fuente:'unidades',vigencia:x=>x.hasta,vigenciaDesde:x=>x.desde,calcular:async c=>{
  producers++;const t=await reloj(c);await new Promise(r=>setTimeout(r,1500));
  return congelarLectura(t<boundary?{hora:1,desde:-Infinity,hasta:boundary}:{hora:2,desde:boundary,hasta:Infinity});
 }});
 const leer=c=>cache(c,{lab},undefined,{toleranciaMs:60_000});
 try{for(const c of cs)await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  boundary=await reloj(cs[0])+700;
  const antes=[leer(cs[0]),leer(cs[1])];
  await new Promise(r=>setTimeout(r,1000));
  const despues=[leer(cs[2]),leer(cs[3])];
  assert.deepEqual((await Promise.all(antes)).map(x=>x.hora),[1,1],'los que esperaban cuando cruzó');
  assert.deepEqual((await Promise.all(despues)).map(x=>x.hora),[2,2],'los que llegaron después, nunca la hora anterior');
  assert.equal(producers,2,'uno por hora: los que llegaron después comparten');
 }finally{for(const c of cs){await c.query('ROLLBACK');c.release();}}
});

test('SAVEPOINT registra xid principal y rollback elimina la marca; ventanas 30/3650 se enlazan sin mezclar fuentes',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');const xid=(await c.query('SELECT pg_current_xact_id()::text AS xid')).rows[0].xid;
  await c.query('SAVEPOINT marca');
  const id=randomUUID();assert.equal((await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[lab,id,'SAVEPOINT · SINTÉTICO'])).rowCount,1);
  const marks=await c.query('SELECT DISTINCT transaction_id::text AS xid FROM unit_changes WHERE laboratory_id=$1 AND transaction_id=$2::xid8',[lab,xid]);
  assert.deepEqual(marks.rows,[{xid}],'La subtransacción conserva el xid principal');
  await c.query('ROLLBACK TO SAVEPOINT marca');
  assert.equal((await c.query('SELECT count(*)::int AS n FROM unit_changes WHERE laboratory_id=$1 AND transaction_id=$2::xid8',[lab,xid])).rows[0].n,0);
  await c.query('ROLLBACK');await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const cfg={...config};let producers=0;
  const proxy={query:async(...args)=>{if((typeof args[0]==='string'?args[0]:args[0].text)?.startsWith('WITH elegibles AS MATERIALIZED'))producers++;return c.query(...args);}};
  for(const [index,dias] of [30,3650,30].entries()){
   const actual=(await listaUnidades(proxy,cfg,dias,{detalleEntregadas:false})).rows;
   const canonical=(await listaUnidades(c,{...config},dias,{detalleEntregadas:false})).rows;
   assert.deepEqual(actual,canonical);assert.equal(producers,Math.min(index+1,2),'30→3650→30 conserva cachés separadas y reutiliza la ventana inicial');
  }
 }finally{await c.query('ROLLBACK');c.release();}
});

test('padre de UP entregada hace400d cambia RAW3650 y conserva RAW30',async()=>{
 const app=await nuevaApp(),unit=randomUUID(),cfg={...config};
 // Mide las lecturas SQL del productor, que son las mismas con o sin el hilo del tablero; pide el modelo completo, que solo
 // existe en el hilo principal (sprint 8).
 const tablero=crearLecturaTablero({...cfg,tablero:{hilo:false}}),admin=await sesion('admin');let ncQueries=0;
 const leerTop=async()=>{const c=await runtime.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const auth=await authFor(c,config,admin.token);const proxy={query:async(...args)=>{const text=typeof args[0]==='string'?args[0]:args[0].text;if(text.includes('FROM nonconformities x JOIN production_units'))ncQueries++;return c.query(...args);}};return await tablero(proxy,auth);}finally{await c.query('ROLLBACK');c.release();}};
 const leer=async dias=>{const c=await runtime.connect();let producers=0;try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const proxy={query:async(...args)=>{if((typeof args[0]==='string'?args[0]:args[0].text)?.startsWith('WITH elegibles AS MATERIALIZED'))producers++;return c.query(...args);}};return {rows:(await listaUnidades(proxy,cfg,dias,{detalleEntregadas:false})).rows,producers};}finally{await c.query('ROLLBACK');c.release();}};
 try{
  const own=await capturarOrden(cliente(app),await sesion('recepcion'),{patient:'Entregada400 · SINTÉTICO'});
  assert.equal((await owner.query(`INSERT INTO production_units(laboratory_id,id,code,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,entered_at,status,quality_status,created_by)
   SELECT laboratory_id,$2,'fixture',$3,$4,line_id,route_id,route_version,node_ordinal,station_id,clock_timestamp()-interval '401 days','en_flujo','pendiente',created_by FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[lab,unit,own.orderId,own.workIds[0]])).rowCount,1);
  assert.equal((await owner.query("UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp()-interval '400 days',revision=revision+1 WHERE laboratory_id=$1 AND id=$2",[lab,unit])).rowCount,1);
  const a=await leer(30),b=await leer(3650);await leerTop();assert.equal(ncQueries,1);assert.ok(!a.rows.some(x=>x.unit_id===unit));assert.ok(b.rows.some(x=>x.unit_id===unit));
  assert.equal((await owner.query('UPDATE order_admin SET committed_due_date=current_date+23,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,own.orderId])).rowCount,1);
  const x=await leer(30),y=await leer(3650);await leerTop();assert.equal(ncQueries,2,'El productor global completo vuelve a leer NC y contexto aunque RAW30 se conserve');assert.equal(x.producers,0);assert.deepEqual(x.rows,a.rows);assert.equal(y.producers,1);assert.notDeepEqual(y.rows.find(z=>z.unit_id===unit),b.rows.find(z=>z.unit_id===unit));
 }finally{try{await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unit]);}finally{await app.close();}}
});

test('OLD y NEW de referencias de trabajo y unidad quedan marcados aun con reparent administrativo reversible',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  const pair=(await c.query(`SELECT pu.id,pu.order_id,pu.work_id,w2.id AS next_work,w2.order_id AS next_order FROM production_units pu
   JOIN works w2 ON w2.laboratory_id=pu.laboratory_id AND w2.order_id<>pu.order_id
   WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' LIMIT 1`,[lab])).rows[0];assert.ok(pair);
  await c.query('SET LOCAL session_replication_role=replica');
  const nextOrder=randomUUID(),nextWork=randomUUID(),nextUnit=randomUUID();
  assert.equal((await c.query('UPDATE order_admin SET order_id=$3 WHERE laboratory_id=$1 AND order_id=$2',[lab,pair.order_id,nextOrder])).rowCount,1);
  assert.equal((await c.query('UPDATE works SET id=$3 WHERE laboratory_id=$1 AND id=$2',[lab,pair.work_id,nextWork])).rowCount,1);
  assert.equal((await c.query('UPDATE production_units SET id=$3,order_id=$4,work_id=$5 WHERE laboratory_id=$1 AND id=$2',[lab,pair.id,nextUnit,pair.next_order,pair.next_work])).rowCount,1);
  const xid=(await c.query('SELECT pg_current_xact_id()::text AS xid')).rows[0].xid;
  const marks=(await c.query('SELECT scope_kind,scope_id::text FROM unit_changes WHERE laboratory_id=$1 AND transaction_id=$2::xid8',[lab,xid])).rows;
  for(const [kind,id] of [['order',pair.order_id],['order',nextOrder],['work',pair.work_id],['work',nextWork],['unit',pair.id],['unit',nextUnit]])assert.ok(marks.some(x=>x.scope_kind===kind&&x.scope_id===id),kind+' OLD/NEW');
 }finally{await c.query('ROLLBACK');c.release();}
});

test('trigger o regla auxiliar que suprime marcas/certificado revoca fuente aun con recertificación owner',async()=>{
 const c=await owner.connect();
 try{
  for(const table of ['unit_changes','unit_change_state'])for(const kind of ['trigger','rule']){
   await c.query('BEGIN');
   if(kind==='trigger'){
    await c.query('CREATE FUNCTION public.fixture_suprime_units() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$');
    await c.query(`CREATE TRIGGER fixture_suprime BEFORE INSERT ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.fixture_suprime_units()`);
   }else await c.query(`CREATE RULE fixture_suprime AS ON INSERT TO public.${table} DO INSTEAD NOTHING`);
   assert.equal((await c.query('SELECT public.unit_change_fingerprint() AS value')).rows[0].value,null,table+'/'+kind);
   assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,false);
   await c.query('ROLLBACK');assert.equal(await valid(),true);
  }
 }finally{await c.query('ROLLBACK');c.release();}
});
