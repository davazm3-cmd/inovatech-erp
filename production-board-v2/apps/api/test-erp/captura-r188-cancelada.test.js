import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env;
before(async()=>{
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 const c=await owner.connect();try{await c.query('BEGIN');
  const operation=randomUUID(),revision=(await c.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','r188-sintetico')",[config.labId,USERS.admin,operation]);
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana R188 SINTÉTICA')",[config.labId,revision,{valor:24,unidad:'horas'},USERS.admin,operation]);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,revision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
});
after(async()=>{await app?.close();await owner.end();});
const path=id=>`/api/v1/captura/ordenes/${id}`;
const read=(id,suffix)=>http.raw(admin,{url:path(id)+suffix,headers:{'x-order-context':env.context}});

test('R188: una cancelada no anuncia cotización vigente ni la imprime, conserva el desglose histórico',async()=>{
 const item=await conceptoSonda(env,definicionSonda({display_name:'Corona R188 SINTÉTICA'}),{prices:{unico:'1300.00'}});
 const created=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]}))]));
 const id=created.order_id,quote=await cotizarSonda(env,id);assert.equal(quote.total,'1300.00');
 const beforeQuote=await read(id,'/cotizacion');assert.equal(beforeQuote.status,200,JSON.stringify(beforeQuote.body));assert.equal(beforeQuote.body.current.quote.total,'1300.00');
 const beforeDocument=await read(id,'/documento-clinica');assert.equal(beforeDocument.status,200,JSON.stringify(beforeDocument.body));assert.equal(beforeDocument.body.commercial.quote.total,'1300.00');
 const scan=await env.post(path(id)+'/escaneos',{context_id:env.context,url:'https://example.com/r188-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const draft=await env.dto(id),sent=await env.post(path(id)+'/enviar',{context_id:env.context,expected_revision:draft.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const received=await env.dto(id),date=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
 const accepted=await env.post(path(id)+'/aceptacion',{context_id:env.context,expected_revision:received.admin_revision,expected_order_revision:received.revision,quote_revision:quote.quote_revision,priority:'normal',site_id:null,observations:null,commitments:received.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso R188 SINTÉTICO'}))});assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','r188-prueba','Cancelación R188 SINTÉTICA',$3)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),JSON.stringify({exige_orden_relacionada:false})]);
 const state=await env.dto(id),cancelled=await env.post(path(id)+'/cancelacion',{context_id:env.context,expected_revision:state.admin_revision,reason_code:'r188-prueba',reason_text:'Cancelación R188 SINTÉTICA'});assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
 const current=await read(id,'/cotizacion');assert.equal(current.status,200,JSON.stringify(current.body));assert.deepEqual(current.body,{current:null,initial:null});
 const preview=await read(id,'/cotizacion/preview');assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body,null);
 const document=await read(id,'/documento-clinica');assert.equal(document.status,200,JSON.stringify(document.body));assert.equal(document.body.state,'Cancelada');assert.equal('commercial' in document.body,false);
 const printed=await env.post(path(id)+'/documento-clinica/impresion',{context_id:env.context,expected_revision:document.body.revision});assert.equal(printed.status,200,JSON.stringify(printed.body));assert.equal('commercial' in printed.body.document,false);
 const history=await read(id,'/historia');assert.equal(history.status,200,JSON.stringify(history.body));assert.equal(history.body.cancelled_quotes.length,1);assert.equal(history.body.cancelled_quotes[0].total,'1300.00');assert.ok(history.body.cancelled_quotes[0].lines.length>0);assert.equal(history.body.cancelled_quotes[0].works[0].total,'1300.00');
 assert.equal((await owner.query('SELECT amount FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].amount,null);
 const persisted=(await owner.query('SELECT total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,id,quote.quote_revision])).rows[0];assert.equal(persisted.total,'1300.00');
 assert.ok((await owner.query('SELECT count(*)::int AS n FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,id,quote.quote_revision])).rows[0].n>0);
});
