import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// Captura por rol (David, 2026-10-23; 215): quien tiene `ordenes.crear` por su rol captura para cualquier cliente. Su
// contexto de recepción nace al listar sus contextos; quitar el rol retira la captura sin tocar el contexto. Sustituye la
// asignación aparte de «Recepción global» (175/188), que ya no existe en la API ni en la pantalla.
const lab=config.labId;
let app,http,persona,rolCaptura;
const contexto=async user=>(await owner.query(`SELECT id,active FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2
 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception'`,[lab,user])).rows;
const asignaciones=async ctx=>Number((await owner.query(`SELECT count(*) AS n FROM audit_entries WHERE laboratory_id=$1
 AND entity='contexto_recepcion' AND entity_id=$2 AND action='recepcion_global_asignada'`,[lab,ctx])).rows[0].n);
const captura=async s=>(await http.get(s,'/api/v1/captura/contextos')).body.items.find(c=>c.kind==='lab_staff'&&c.can_capture);

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 rolCaptura=(await owner.query(`SELECT r.id FROM roles r JOIN role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.id)
  WHERE r.laboratory_id=$1 AND r.label='Atención a clientes' AND p.permission='ordenes.crear' AND p.scope='laboratorio'`,[lab])).rows[0]?.id;
 assert.ok(rolCaptura,'la semilla contiene el rol de Atención a clientes con ordenes.crear');
 persona=randomUUID();
 await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Captura por rol · SINTÉTICO')",[lab,persona]);
 await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)',[lab,persona,rolCaptura]);
});
after(async()=>{await app?.close();await owner.end();});

test('captura por rol: el contexto de recepción nace al listar, una sola vez, y la Captura lo ofrece',async()=>{
 assert.deepEqual(await contexto(persona),[]);
 const s=await sesion(persona);
 const r=await http.get(s,'/api/v1/order-contexts');
 assert.equal(r.status,200,JSON.stringify(r.body));
 const item=r.body.items.find(i=>i.capture_all_customers);
 assert.ok(item,'lista el contexto que captura para cualquier cliente');
 assert.deepEqual((await contexto(persona)).map(x=>x.id),[item.context_id]);
 const grants=(await owner.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY permission',[lab,item.context_id])).rows.map(x=>x.permission);
 assert.deepEqual(grants,['orders.create','orders.read']);
 assert.equal((await captura(s))?.context_id,item.context_id);
 // Listar otra vez no crea otro contexto ni otra entrada de bitácora.
 assert.equal((await http.get(s,'/api/v1/order-contexts')).status,200);
 assert.equal((await contexto(persona)).length,1);
 assert.equal(await asignaciones(item.context_id),1);
});

test('captura por rol: sin el rol no captura; con el rol de vuelta, el mismo contexto se reactiva',async()=>{
 const [{id}]=await contexto(persona);
 await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2',[lab,persona]);
 const sin=await sesion(persona);
 assert.equal((await http.get(sin,'/api/v1/order-contexts')).status,200);
 assert.equal(await captura(sin),undefined,'sin ordenes.crear el contexto no habilita captura');
 // Retirado por otra vía (p. ej. datos anteriores a 215) y con el rol de vuelta: se reactiva el mismo, no se duplica.
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[lab,id]);
 await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)',[lab,persona,rolCaptura]);
 const con=await sesion(persona);
 assert.equal((await http.get(con,'/api/v1/order-contexts')).status,200);
 assert.deepEqual(await contexto(persona),[{id,active:true}]);
 assert.equal((await captura(con))?.context_id,id);
 assert.equal(await asignaciones(id),2);
});

test('captura por rol: un rol sin ordenes.crear no recibe contexto, y la API ya no asigna la recepción aparte',async()=>{
 const s=await sesion('almacen');
 assert.equal((await http.get(s,'/api/v1/order-contexts')).status,200);
 assert.deepEqual(await contexto(USERS.almacen),[]);
 const admin=await sesion('admin');
 const r=await http.post(admin,`/api/v1/configuracion/usuarios/${USERS.almacen}/recepcion-global`,{active:true,reason:'Ya no existe · SINTÉTICO'});
 assert.equal(r.status,404,JSON.stringify(r.body));
 const runtime=poolRuntime(config, {max:1});
 try{
  // La función comprueba la autoridad en la base aunque se llame directo.
  assert.equal((await runtime.query('SELECT public.capture_ensure_role_reception($1) AS ctx',[USERS.almacen])).rows[0].ctx,null);
  await assert.rejects(runtime.query('SELECT public.admin_set_global_reception($1,$2,$3,true,$4)',[USERS.admin,USERS.almacen,randomUUID(),'x']),e=>e.code==='42501');
 }finally{await runtime.end();}
 assert.deepEqual(await contexto(USERS.almacen),[]);
});
