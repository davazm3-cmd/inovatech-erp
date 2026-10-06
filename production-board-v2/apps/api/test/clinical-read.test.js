import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
// O-2 · lectura de datos dentales persistidos (decisiones D1–D7) sobre PostgreSQL REAL (base sintética de regresión).
// Sesiones SINTÉTICAS: la autorización clínica depende de sesión, contexto y relaciones persistidas, no de OIDC; el
// recorrido con OIDC real está en tests/lectura-clinica-oidc-browser.test.mjs. Fixtures propios (prefijo O2-<tag>):
// dentistas, clientes, relaciones, usuarios, contextos, sesiones y órdenes creadas por HTTP. Ningún dato ajeno se toca.
// Oráculo: consulta independiente de work_versions.details (revisión vigente) desde otra conexión (owner).
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const L=config.labId,TAG='O2-'+randomUUID().slice(0,8);
// Contenido dental que nunca debe aparecer en una respuesta no autorizada.
const DENTAL_MARKERS=['"positions"','"tooth"','"absent"','"material"','"support"','"guide"','"tone"','"arch"','"variant"','Cerámica demo','Resina demo','vita-classical','ips-natural-die','MARCA-O2'];
const noDental=(body,where)=>{for(const m of DENTAL_MARKERS) assert.ok(!body.includes(m),`${where}: contiene ${m}`);};
let app,bridge,basic;const fx={};

const dentist=async name=>{const id=randomUUID();await owner.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,`${name} ${TAG}`]);return id;};
const customer=async(kind,name)=>{const id=randomUUID();await owner.query('INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,$3,$4)',[L,id,kind,`${name} ${TAG}`]);return id;};
const link=(c,d)=>owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)',[L,c,d]);
async function user(name) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,`${name} ${TAG}`]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
async function context(u,kind,cust,dent,permissions,orderIds=[]) {
 const id=randomUUID();
 await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[L,id,u.id,kind,cust,dent]);
 for(const p of permissions) await owner.query('INSERT INTO order_context_grants VALUES($1,$2,$3)',[L,id,p]);
 for(const o of orderIds) await owner.query('INSERT INTO order_context_orders VALUES($1,$2,$3)',[L,id,o]);
 return id;
}
const headers=(u,ctx)=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf,...(ctx?{'x-order-context':ctx}:{})});
const res=r=>({status:r.statusCode,body:r.body,json:()=>JSON.parse(r.body)});
const detail=async(u,ctx,order)=>res(await app.inject({url:`/api/v1/orders/${order}`,headers:headers(u,ctx)}));
const POSITIONS=[
 {tooth:14,absent:false,support:'natural',role:'abutment',treatments:['bridge'],material:'Cerámica demo',component:'',confirmed:true},
 {tooth:15,absent:true,support:'none',role:'pontic',treatments:['bridge'],material:'Resina demo',component:'',confirmed:true},
 {tooth:16,absent:null,support:'natural',role:'abutment',treatments:[],material:'',component:'',confirmed:false}];
const DETAILS={variant:'bridge',arch:'upper',colors:{work:{guide:'vita-classical',tone:'A2'},substrate:{guide:'ips-natural-die',tone:'ND2'},gum:{guide:'',tone:''}},positions:POSITIONS};
async function createOrder(u,ctx,cust,dent,{dental=DETAILS,withBasic=true}={}) {
 const key=randomUUID();
 const works=[{client_work_key:randomUUID(),category:bridge.category,catalog_item_id:bridge.catalog_item_id,catalog_item_version:String(bridge.catalog_item_version),quantity:'1',unit:bridge.unit,details_schema_version:bridge.details_schema_version,details:dental},
  ...(withBasic?[{client_work_key:randomUUID(),category:basic.category,catalog_item_id:basic.catalog_item_id,catalog_item_version:String(basic.catalog_item_version),quantity:'1',unit:basic.unit,details_schema_version:'synthetic-v1',details:{}}]:[])];
 const payload={contract_version:'2',customer_id:cust,context_id:ctx,header:{patient_reference:`PACIENTE O2 SINTÉTICO ${TAG}`,requesting_dentist_id:dent,origin_channel:'ensayo'},works};
 const r=res(await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(u,ctx),'idempotency-key':key},payload}));
 assert.equal(r.status,201,r.body);
 return {id:r.json().order_id,key,payload,receipt:r};
}
// Oráculo independiente: revisión vigente de cada trabajo dental y sus campos aprobados (sin confirmed).
async function oracle(order) {
 const rows=(await owner.query(`SELECT w.id work_id,w.work_revision::text,v.details_schema_version,v.details FROM works w
  JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 AND v.details_schema_version LIKE 'dental-v1/%' ORDER BY w.position`,[L,order])).rows;
 return rows.map(r=>({work_id:r.work_id,work_revision:r.work_revision,details_schema_version:r.details_schema_version,details:{variant:r.details.variant,arch:r.details.arch,
  colors:{work:r.details.colors.work,substrate:r.details.colors.substrate,gum:r.details.colors.gum},
  positions:r.details.positions.map(({confirmed,...p})=>{void confirmed;return p;})}}));
}
const dentalWorks=body=>body.works.filter(w=>'clinical_details_status' in w);
async function assertAuthorized(u,ctx,order,where) {
 const r=await detail(u,ctx,order);assert.equal(r.status,200,`${where}: ${r.body}`);
 const got=dentalWorks(r.json());const expected=await oracle(order);
 assert.deepEqual(got.map(w=>w.clinical_details_status),expected.map(()=> 'authorized'),where);
 assert.deepEqual(got.map(w=>({work_id:w.work_id,work_revision:w.work_revision,details_schema_version:w.details_schema_version,details:w.details})),expected,`${where}: igual a PostgreSQL`);
 for(const w of got) for(const p of w.details.positions) assert.deepEqual(Object.keys(p).sort(),['absent','component','material','role','support','tooth','treatments'],`${where}: campos aprobados`);
 assert.ok(!r.body.includes('"confirmed"'),`${where}: sin confirmed`);
 const plain=r.json().works.filter(w=>!('clinical_details_status' in w));assert.ok(plain.every(w=>!('details' in w)),`${where}: trabajo básico sin details`);
 return r;
}
async function assertNotAuthorized(u,ctx,order,where) {
 const r=await detail(u,ctx,order);assert.equal(r.status,200,`${where}: lee la parte operativa (${r.body})`);
 assert.ok(dentalWorks(r.json()).length>0);
 assert.ok(dentalWorks(r.json()).every(w=>w.clinical_details_status==='not_authorized'&&!('details' in w)),`${where}: not_authorized`);
 noDental(r.body,where);return r;
}
async function assertDenied(u,ctx,order,status,where) {
 const r=await detail(u,ctx,order);assert.equal(r.status,status,`${where}: ${r.body}`);noDental(r.body,where);return r;
}

before(async()=>{
 app=await createApp(config);
 fx.DA=await dentist('DENTISTA A');fx.DB=await dentist('DENTISTA B');fx.DC=await dentist('DENTISTA C');
 fx.CLIN=await customer('clinic','CLÍNICA O2');fx.CLIN2=await customer('clinic','CLÍNICA O2 BIS');fx.IND=await customer('independent_dentist','INDEPENDIENTE O2');
 for(const [c,d] of [[fx.CLIN,fx.DA],[fx.CLIN,fx.DB],[fx.CLIN2,fx.DA],[fx.IND,fx.DA],[fx.IND,fx.DC]]) await link(c,d);
 fx.a=await user('USUARIO A');fx.a2=await user('USUARIO A2');fx.b=await user('USUARIO B');fx.c=await user('USUARIO C');
 fx.rec=await user('RECEPCIÓN');fx.adm=await user('ADMIN CLÍNICA');fx.tech=await user('TÉCNICO');fx.labadm=await user('ADMIN LAB');fx.noread=await user('SIN LECTURA');
 fx.aClin=await context(fx.a,'clinic_dentist',fx.CLIN,fx.DA,['orders.create','orders.read']);
 fx.aClin2=await context(fx.a,'clinic_dentist',fx.CLIN2,fx.DA,['orders.create','orders.read']);
 fx.aInd=await context(fx.a,'independent_dentist',fx.IND,fx.DA,['orders.create','orders.read','orders.economy.read']);
 fx.a2Clin=await context(fx.a2,'clinic_dentist',fx.CLIN,fx.DA,['orders.read']);
 fx.bClin=await context(fx.b,'clinic_dentist',fx.CLIN,fx.DB,['orders.create','orders.read']);
 fx.cInd=await context(fx.c,'independent_dentist',fx.IND,fx.DC,['orders.create','orders.read']);
 fx.recClin=await context(fx.rec,'lab_staff',fx.CLIN,null,['orders.create','orders.read']);
 fx.admClin=await context(fx.adm,'clinic_admin',fx.CLIN,null,['orders.read','orders.economy.read']);
 fx.noreadClin=await context(fx.noread,'clinic_dentist',fx.CLIN,fx.DA,['orders.create']);
 const catalog=(await app.inject({url:'/api/v1/alta/catalogo',headers:headers(fx.a,fx.aClin)})).json().items;
 bridge=catalog.find(i=>i.details_schema_version==='dental-v1/bridge');basic=catalog.find(i=>i.details_schema_version==='synthetic-v1'&&i.category==='guardas');
 assert.ok(bridge&&basic,'catálogo sintético con variante de puente y guardas');
 fx.O1=await createOrder(fx.a,fx.aClin,fx.CLIN,fx.DA);                      // clinic_dentist, capturada por el propio dentista
 fx.OI=await createOrder(fx.a,fx.aInd,fx.IND,fx.DA);                        // independent_dentist
 fx.OR=await createOrder(fx.rec,fx.recClin,fx.CLIN,fx.DA);                  // capturada por recepción para el dentista A
 fx.OB=await createOrder(fx.b,fx.bClin,fx.CLIN,fx.DB);                      // otro dentista de la misma clínica
 fx.OC2=await createOrder(fx.a,fx.aClin2,fx.CLIN2,fx.DA);                   // mismo dentista, otra clínica
 fx.tech.ctx=await context(fx.tech,'technician',null,null,['orders.read'],[fx.O1.id]);
 fx.labadm.ctx=await context(fx.labadm,'lab_admin',null,null,['orders.read'],[fx.O1.id]);
});
after(async()=>{await app?.close();await owner.end();});

test('O2-1 positivos: clinic_dentist e independent_dentist leen exactamente lo persistido (revisión vigente, campos aprobados)',async()=>{
 await assertAuthorized(fx.a,fx.aClin,fx.O1.id,'clinic_dentist');
 await assertAuthorized(fx.a,fx.aInd,fx.OI.id,'independent_dentist');
});
test('O2-2 otro usuario con su propio contexto autorizado para el mismo dentista y cliente: acceso permitido',async()=>{
 await assertAuthorized(fx.a2,fx.a2Clin,fx.O1.id,'otro usuario, mismo dentista y cliente');
 // La relación, no el capturista: la orden capturada por recepción para el dentista A también es legible por A.
 await assertAuthorized(fx.a,fx.aClin,fx.OR.id,'dentista solicitante de una orden capturada por recepción');
});
test('O2-3 otro dentista dentro de la MISMA clínica: sin datos dentales',async()=>{
 await assertDenied(fx.b,fx.bClin,fx.O1.id,404,'dentista B sobre orden de A (misma clínica)');
 await assertAuthorized(fx.b,fx.bClin,fx.OB.id,'dentista B sobre su propia orden');
});
test('O2-4 mismo dentista en otro cliente/contexto: sin datos de la orden ajena',async()=>{
 await assertDenied(fx.a,fx.aClin2,fx.O1.id,404,'contexto de otra clínica');
 await assertDenied(fx.a,fx.aInd,fx.O1.id,404,'contexto independiente sobre orden de clínica');
 await assertDenied(fx.a,fx.aClin,fx.OC2.id,404,'contexto de la clínica 1 sobre orden de la clínica 2');
});
test('O2-5 independent_dentist del mismo cliente con solicitante distinto: lectura operativa sí, dental nunca',async()=>{
 await assertNotAuthorized(fx.c,fx.cInd,fx.OI.id,'independiente C sobre orden de A');
});
test('O2-6 contexto ajeno, sin orders.read y revocaciones: rechazo y sin datos dentales',async()=>{
 await assertDenied(fx.b,fx.aClin,fx.O1.id,403,'contexto de otro usuario');
 await assertDenied(fx.noread,fx.noreadClin,fx.O1.id,403,'sin orders.read');
 await assertDenied(fx.a,null,fx.O1.id,403,'sin contexto ni permiso v1 (v1 no revela v2)');
 // Escenario propio de revocaciones: cada una se aplica, se comprueba y se restaura antes de la siguiente.
 const D=await dentist('DENTISTA R'),C=await customer('clinic','CLÍNICA R');await link(C,D);
 const u=await user('USUARIO R'),ctx=await context(u,'clinic_dentist',C,D,['orders.create','orders.read']);
 const o=await createOrder(u,ctx,C,D);await assertAuthorized(u,ctx,o.id,'antes de revocar');
 const cases=[
  ['contexto inactivo',403,'UPDATE order_contexts SET active=$3 WHERE laboratory_id=$1 AND id=$2',ctx],
  ['cliente inactivo',403,'UPDATE customers SET active=$3 WHERE laboratory_id=$1 AND id=$2',C],
  ['relación cliente–dentista inactiva',403,'UPDATE customer_dentists SET active=$3 WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$4',C,D],
  ['dentista inactivo',403,'UPDATE dentists SET active=$3 WHERE laboratory_id=$1 AND id=$2',D],
  ['usuario inactivo',401,'UPDATE users SET active=$3 WHERE laboratory_id=$1 AND id=$2',u.id],
  ['sesión revocada',401,'UPDATE sessions SET revoked=NOT $3 WHERE laboratory_id=$1 AND token_hash=$2',digest(u.token)],
 ];
 for(const [name,status,sql,a,b] of cases) {
  const args=b?[L,a,false,b]:[L,a,false];
  await owner.query(sql,args);
  try {await assertDenied(u,ctx,o.id,status,name);}
  finally {await owner.query(sql,b?[L,a,true,b]:[L,a,true]);}
  await assertAuthorized(u,ctx,o.id,`restaurado tras ${name}`);
 }
 const exp=(await owner.query('SELECT expires_at FROM sessions WHERE token_hash=$1',[digest(u.token)])).rows[0].expires_at;
 await owner.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",[digest(u.token)]);
 try {await assertDenied(u,ctx,o.id,401,'sesión vencida');} finally {await owner.query('UPDATE sessions SET expires_at=$2 WHERE token_hash=$1',[digest(u.token),exp]);}
 await owner.query("UPDATE sessions SET last_seen_at=now()-interval '31 minutes' WHERE token_hash=$1",[digest(u.token)]);
 await assertDenied(u,ctx,o.id,401,'sesión inactiva más de 30 minutos');
 await owner.query('UPDATE sessions SET last_seen_at=now() WHERE token_hash=$1',[digest(u.token)]);
 await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[L,ctx]);
 try {await assertDenied(u,ctx,o.id,403,'orders.read retirado');} finally {await owner.query("INSERT INTO order_context_grants VALUES($1,$2,'orders.read')",[L,ctx]);}
 await assertAuthorized(u,ctx,o.id,'restaurado tras retirar orders.read');
});
test('O2-7 recepción que capturó, personal del laboratorio y administrador de clínica: sin lectura dental',async()=>{
 await assertNotAuthorized(fx.rec,fx.recClin,fx.OR.id,'recepción que capturó la orden');
 await assertNotAuthorized(fx.rec,fx.recClin,fx.O1.id,'recepción del cliente');
 await assertNotAuthorized(fx.adm,fx.admClin,fx.O1.id,'administrador de clínica');
 await assertNotAuthorized(fx.tech,fx.tech.ctx,fx.O1.id,'técnico con la orden asignada');
 await assertNotAuthorized(fx.labadm,fx.labadm.ctx,fx.O1.id,'lab_admin con la orden en alcance');
});
test('O2-8 presencia true/false/null y material indicado/vacío: respuesta idéntica a PostgreSQL, sin completar',async()=>{
 const r=await assertAuthorized(fx.a,fx.aClin,fx.O1.id,'valores');
 const pos=dentalWorks(r.json())[0].details.positions;
 assert.deepEqual(pos.map(p=>[p.tooth,p.absent,p.material]),[[14,false,'Cerámica demo'],[15,true,'Resina demo'],[16,null,'']]);
 const db=(await owner.query(`SELECT v.details->'positions' p FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.position=1`,[L,fx.O1.id])).rows[0].p;
 assert.deepEqual(db.map(p=>[p.tooth,p.absent,p.material]),[[14,false,'Cerámica demo'],[15,true,'Resina demo'],[16,null,'']]);
});
test('O2-9 JSON dental inválido o con campos desconocidos en la revisión vigente: unavailable, sin filtración; la revisión vigente manda',async()=>{
 const addRevision=async(order,details)=>{
  const w=(await owner.query("SELECT w.id,v.* FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.position=1",[L,order])).rows[0];
  const c=await owner.connect();
  try {await c.query('BEGIN');
   await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
    VALUES($1,$2,2,$3,$4,$5,$6,$7,$8,$9,$10)`,[L,w.id,w.catalog_item_id,w.catalog_item_version,w.description,w.quantity,w.unit,w.instructions,w.details_schema_version,details]);
   await c.query('UPDATE works SET work_revision=2 WHERE laboratory_id=$1 AND id=$2',[L,w.id]);await c.query('COMMIT');}
  catch(e){await c.query('ROLLBACK');throw e;} finally {c.release();}
 };
 const invalid=[['campo desconocido en posición',{...DETAILS,positions:[{...POSITIONS[0],nota:'MARCA-O2 clínica libre'}]}],
  ['campo desconocido raíz',{...DETAILS,observaciones:'MARCA-O2 texto'}],
  ['estructura inválida',{variant:'bridge',arch:'upper',positions:'MARCA-O2'}],
  ['variante distinta del esquema',{...DETAILS,variant:'mixed'}]];
 for(const [name,details] of invalid) {
  const o=await createOrder(fx.a,fx.aClin,fx.CLIN,fx.DA);await addRevision(o.id,details);
  const r=await detail(fx.a,fx.aClin,o.id);assert.equal(r.status,200,r.body);
  const w=dentalWorks(r.json());assert.deepEqual(w.map(x=>[x.clinical_details_status,'details' in x]),[['unavailable',false]],name);
  noDental(r.body,name);
 }
 // Revisión 2 válida: se lee la vigente (work_revision 2), no la 1.
 const o=await createOrder(fx.a,fx.aClin,fx.CLIN,fx.DA);const changed={...DETAILS,positions:[{...POSITIONS[0],material:'Resina demo'}]};
 await addRevision(o.id,changed);
 const r=await assertAuthorized(fx.a,fx.aClin,o.id,'revisión vigente 2');
 assert.deepEqual(dentalWorks(r.json()).map(w=>[w.work_revision,w.details.positions[0].material]),[['2','Resina demo']]);
});
test('O2-10 listado, acuse, replay y recuperación: sin contenido dental',async()=>{
 noDental(fx.O1.receipt.body,'acuse');
 const replay=res(await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(fx.a,fx.aClin),'idempotency-key':fx.O1.key},payload:fx.O1.payload}));
 assert.equal(replay.status,201,replay.body);assert.deepEqual(replay.json(),fx.O1.receipt.json());noDental(replay.body,'replay');
 const op=res(await app.inject({url:`/api/v1/operations/${fx.O1.key}`,headers:headers(fx.a,fx.aClin)}));
 assert.equal(op.status,200,op.body);assert.equal(op.json().result.order_id,fx.O1.id);noDental(op.body,'recuperación');
 const list=res(await app.inject({url:'/api/v1/orders',headers:headers(fx.a,fx.aClin)}));
 assert.equal(list.status,200,list.body);assert.ok(list.json().items.some(i=>i.operational?.order_id===fx.O1.id||i.order_id===fx.O1.id),'la orden aparece en el listado');
 noDental(list.body,'listado');
});
