import test,{before,after}from 'node:test';import assert from 'node:assert/strict';
import {randomUUID}from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden,aprobarOrden}from './helpers.js';
const lab=config.labId;let app,http,admin,reception,coord,fin;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');reception=await sesion('recepcion');coord=await sesion('coordinador');fin=await sesion('finanzas');});
after(async()=>{await app?.close();await owner.end();});
const run=Date.now().toString(36);
async function cotizar(o){await aprobarOrden(http,coord,o.orderId);
 const r=(await owner.query('SELECT amount::text a FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,o.orderId])).rows[0].a;assert.ok(r,'la aprobación fija el importe vigente');return r;}
const agrupar=ids=>http.post(admin,'/api/v1/captura/casos',{order_ids:ids,group_id:null});
const miembros=async ids=>(await owner.query('SELECT order_id,group_id FROM order_group_members WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[]) ORDER BY order_id,seq',[lab,ids])).rows;
const estado=async ids=>(await owner.query('SELECT order_id,revision::text,review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[]) ORDER BY order_id',[lab,ids])).rows;

test('CA-208: dos órdenes del mismo paciente forman un caso con total 4,900 solo de importes; quitar exige motivo',async()=>{
 const patient=`Caso S37 SINTÉTICO ${run}`;
 const a=await capturarOrden(http,reception,{patient}),b=await capturarOrden(http,reception,{patient});
 const ta=await cotizar(a),tb=await cotizar(b);const ctxA=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[lab,ctxA,USERS.admin,a.customerId]);for(const permission of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,ctxA,permission]);
 const before=await estado([a.orderId,b.orderId]);
 const g=await agrupar([a.orderId,b.orderId]);assert.equal(g.status,200,JSON.stringify(g.body));
 assert.deepEqual(await estado([a.orderId,b.orderId]),before,'agrupar no cambia las órdenes');
 const lectura=await http.raw(admin,{url:`/api/v1/captura/ordenes/${a.orderId}/caso`,headers:{'x-order-context':ctxA}});
 assert.equal(lectura.status,200,JSON.stringify(lectura.body));
 const suma=(BigInt(ta.replace('.',''))+BigInt(tb.replace('.',''))).toString().padStart(3,'0');
 assert.equal(lectura.body.current.total,`${suma.slice(0,-2)}.${suma.slice(-2)}`,'total del caso = suma de importes (R-xxx: 1,100 + 3,800 = 4,900)');
 const rows=await miembros([a.orderId,b.orderId]);assert.equal(rows.length,2);assert.ok(rows.every(r=>r.group_id===g.body.group_id));
 const again=await agrupar([a.orderId]);assert.notEqual(again.status,200,'una orden no queda en dos casos sin pasar por el mismo caso');
 const blank=await http.post(admin,`/api/v1/captura/casos/${g.body.group_id}/quitar`,{order_id:a.orderId,reason:''});
 assert.equal(blank.status,400,JSON.stringify(blank.body));
 assert.equal((await miembros([a.orderId])).length,1,'sigue en el caso');
 const ok=await http.post(admin,`/api/v1/captura/casos/${g.body.group_id}/quitar`,{order_id:a.orderId,reason:'Separación SINTÉTICA S37'});
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 assert.deepEqual(await estado([a.orderId,b.orderId]),before);
});

test('CA-208: otro paciente -> 422 PACIENTE_DISTINTO (V-285); otro cliente -> 422 CLIENTE_DISTINTO (V-286)',async()=>{
 const a=await capturarOrden(http,reception,{patient:`Caso S37 A SINTÉTICO ${run}`});
 const otroPaciente=await capturarOrden(http,reception,{patient:`Caso S37 B SINTÉTICO ${run}`});
 const g=await agrupar([a.orderId]);assert.equal(g.status,200,JSON.stringify(g.body));
 const p=await http.post(admin,'/api/v1/captura/casos',{order_ids:[otroPaciente.orderId],group_id:g.body.group_id});
 assert.deepEqual([p.status,p.body.code],[422,'PACIENTE_DISTINTO'],JSON.stringify(p.body));
 assert.match(p.body.message,/^La orden .+ es de otro paciente \(.+\)\. Un caso junta órdenes del mismo paciente\.$/);
 const otroCliente=await capturarOrden(http,reception,{patient:`Caso S37 A SINTÉTICO ${run}`,customerCode:'CLN-002'});
 const c=await http.post(admin,'/api/v1/captura/casos',{order_ids:[otroCliente.orderId],group_id:g.body.group_id});
 assert.deepEqual([c.status,c.body.code],[422,'CLIENTE_DISTINTO'],JSON.stringify(c.body));
 assert.match(c.body.message,/^La orden .+ es de otro cliente\.$/);
 assert.equal((await miembros([otroPaciente.orderId,otroCliente.orderId])).length,0);
});

test('CA-208: una orden entregada se agrupa sin cambiar su estado; el motivo de solo espacios no quita del caso',async()=>{
 const patient=`Caso S37 entregada SINTÉTICO ${run}`;
 const a=await capturarOrden(http,reception,{patient}),b=await capturarOrden(http,reception,{patient});
 await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,b.orderId]);
 const before=await estado([a.orderId,b.orderId]);
 const g=await agrupar([a.orderId,b.orderId]);assert.equal(g.status,200,JSON.stringify(g.body));
 assert.equal((await miembros([a.orderId,b.orderId])).length,2,'la entregada entra al caso');
 assert.deepEqual(await estado([a.orderId,b.orderId]),before);
 const blank=await http.post(admin,`/api/v1/captura/casos/${g.body.group_id}/quitar`,{order_id:b.orderId,reason:'    '});
 assert.ok([400,422].includes(blank.status),`motivo de solo espacios: ${blank.status} ${JSON.stringify(blank.body)}`);
 assert.equal((await miembros([b.orderId])).length,1,'sigue en el caso');
});

test('CA-200: archivar es marca de vista por persona: queda en bitácora y en la historia del laboratorio, no en la de la clínica; no toca importes ni estado; el aviso sigue llegando',async()=>{
 const o=await capturarOrden(http,reception,{customerCode:'CLN-008',patient:`Archivo S37 SINTÉTICO ${run}`});await cotizar(o);
 const snap=async()=>(await owner.query('SELECT revision::text r,amount::text a,amount_source s,review_status st FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,o.orderId])).rows[0];
 const eventos=async()=>(await owner.query('SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2',[lab,o.orderId])).rows[0].n;
 const antes=await snap(),ev=await eventos(),vista=`/api/v1/captura/ordenes/${o.orderId}/archivo-vista`;
 assert.equal((await http.post(admin,vista+'/archivar',{})).status,200);
 assert.equal((await http.get(coord,vista)).body.archived,false,'otra persona no hereda la marca');
 assert.deepEqual(await snap(),antes,'estado e importes intactos');assert.equal(await eventos(),ev,'no entra en la historia de la clínica (order_events)');
 const aud=(await owner.query("SELECT count(*)::int n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_archivada_vista'",[lab,o.orderId])).rows[0].n;assert.equal(aud,1);
 const h=await http.get(admin,vista+'/historia');assert.equal(h.status,200);assert.deepEqual(h.body.items.map(i=>i.action),['archivar']);
 const d=await http.get(admin,`/api/v1/tablero/ordenes/${o.orderId}`);assert.equal(d.status,200);
 const c=await http.post(admin,`/api/v1/tablero/ordenes/${o.orderId}/cancelacion`,{expected_revision:d.body.revision,reason:'Cancelada archivada S37 SINTÉTICA'});assert.equal(c.status,200,JSON.stringify(c.body));
 assert.ok((await owner.query("SELECT 1 FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.orden_cancelada' AND entity_id=$2",[lab,o.orderId])).rows.length>=1,'el aviso llega aunque la vista esté archivada');
 assert.equal((await http.get(admin,vista)).body.archived,true,'la cancelación no desarchiva');
 assert.equal((await http.post(admin,vista+'/restaurar',{})).status,200);assert.equal((await http.get(admin,vista)).body.archived,false);
});

test('CA-194: cancelar con un pago aplicado por una persona avisa a cobranza sin tocar el dinero aplicado ni el cargo',async()=>{
 const tz=config.laboratoryTimezone,ok=(r,s=200)=>{assert.equal(r.status,s,JSON.stringify(r.body));return r.body;};
 const cli=(await owner.query("SELECT cu.id FROM customers cu JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)WHERE cu.laboratory_id=$1 AND cp.code='CLN-008'",[lab])).rows[0];
 const ctx=ok(await http.get(fin,'/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
 const rev=async()=>ok(await http.get(fin,`/api/v1/finanzas/cuentas/${cli.id}`)).revision;
 const o=await capturarOrden(http,reception,{customerCode:'CLN-008',patient:`Cobranza S37 SINTÉTICO ${run}`});await aprobarOrden(http,coord,o.orderId);
 const cargo=(await owner.query("SELECT id,amount::text a FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[lab,o.orderId])).rows[0];
 const hoy=(await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text d',[tz])).rows[0].d;
 const pago=ok(await http.post(fin,'/api/v1/finanzas/pagos',{context_id:ctx,customer_id:cli.id,amount:'25.00',method:'transferencia',reference:'Prueba S37 CA-194 · SINTÉTICO',received_on:hoy,expected_account_revision:await rev(),applications:[{charge_id:cargo.id,amount:'25.00'}]}),201);
 const apps=async()=>(await owner.query('SELECT amount::text a FROM payment_applications WHERE laboratory_id=$1 AND payment_id=$2 ORDER BY created_at',[lab,pago.payment_id])).rows;
 const antes=await apps();
 const d=ok(await http.get(admin,`/api/v1/tablero/ordenes/${o.orderId}`));
 ok(await http.post(admin,`/api/v1/tablero/ordenes/${o.orderId}/cancelacion`,{expected_revision:d.revision,reason:'Cancelada con pago S37 SINTÉTICA'}));
 assert.deepEqual(await apps(),antes,'el pago aplicado por la persona no se toca');
 assert.ok((await owner.query("SELECT 1 FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.orden_cancelada' AND entity_id=$2",[lab,o.orderId])).rows.length>=1,'aviso a cobranza');
 // D28: con dinero aplicado por una persona el cargo y el importe quedan para que Finanzas decida.
 assert.equal((await owner.query('SELECT amount::text a FROM charges WHERE laboratory_id=$1 AND id=$2',[lab,cargo.id])).rows[0].a,cargo.a,'el cargo no se modifica');
 ok(await http.post(fin,`/api/v1/finanzas/pagos/${pago.payment_id}/reverso`,{expected_account_revision:await rev(),reason:'Cierre S37 CA-194 · SINTÉTICO'}));
 ok(await http.post(fin,`/api/v1/finanzas/cargos/${cargo.id}/decision`,{decision:'se_acredita',reason:'Cierre S37 CA-194 · SINTÉTICO',expected_account_revision:await rev()}),201);
});
