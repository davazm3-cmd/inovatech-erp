import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,admin,other,target,portalContext;
const route=()=>`/api/v1/configuracion/usuarios/${target}/recepcion-global`;
const body=(active,reason='Asignación CA027 SINTÉTICA')=>({active,reason});
const context=async()=> (await owner.query(`SELECT id,active FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2
 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception'`,[config.labId,target])).rows;
const count=async table=>Number((await owner.query(`SELECT count(*) AS n FROM ${table} WHERE laboratory_id=$1`,[config.labId])).rows[0].n);

before(async()=>{
 target=USERS.almacen;
 const clinic=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active LIMIT 1",[config.labId])).rows[0];
 assert.ok(clinic,'se requiere clínica sintética activa');portalContext=randomUUID();
 await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)
 VALUES($1,$2,$3,'clinic_staff',$4)`,[config.labId,portalContext,target,clinic.id]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,portalContext]);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');other=await sesion('almacen');
});
after(async()=>{await app?.close();await owner.end();});

test('CA-027: administración asigna, retira y reactiva el mismo contexto; conserva contexto portal',async()=>{
 assert.equal((await context()).length,0);
 const auditBefore=await count('audit_entries');
 const first=await http.post(admin,route(),body(true));
 assert.equal(first.status,200,JSON.stringify(first.body));
 assert.equal(first.body.changed,true);assert.equal(first.body.active,true);
 assert.match(first.body.context_id,/^[0-9a-f-]{36}$/);
 assert.deepEqual((await context()).map(x=>x.id),[first.body.context_id]);
 const grants=(await owner.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY permission',[config.labId,first.body.context_id])).rows.map(x=>x.permission);
 assert.deepEqual(grants,['orders.create','orders.read']);
 const portal=(await owner.query('SELECT active FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,portalContext])).rows[0];
 assert.equal(portal.active,true,'el contexto portal mixto permanece vigente');
 const repeated=await http.post(admin,route(),body(true),{key:first.key});
 assert.equal(repeated.status,200,JSON.stringify(repeated.body));
 assert.deepEqual(repeated.body,first.body);
 const noChange=await http.post(admin,route(),body(true,'Confirmación CA027 SINTÉTICA'));
 assert.equal(noChange.status,200,JSON.stringify(noChange.body));assert.equal(noChange.body.changed,false);
 const revoked=await http.post(admin,route(),body(false,'Retiro CA027 SINTÉTICO'));
 assert.equal(revoked.status,200,JSON.stringify(revoked.body));assert.equal(revoked.body.context_id,first.body.context_id);
 assert.deepEqual((await context()).map(x=>x.active),[false]);
 const restored=await http.post(admin,route(),body(true,'Reactivación CA027 SINTÉTICA'));
 assert.equal(restored.status,200,JSON.stringify(restored.body));assert.equal(restored.body.context_id,first.body.context_id);
 assert.deepEqual((await context()).map(x=>x.active),[true]);
 assert.equal(await count('audit_entries'),auditBefore+3,'solo los tres cambios generan auditoría');
});

test('CA-027: actor sin administrar accesos y automodificación se rechazan sin cambio',async()=>{
 const beforeRows=await context();
 const denied=await http.post(other,route(),body(false));
 assert.equal(denied.status,403,JSON.stringify(denied.body));
 const self=await http.post(admin,`/api/v1/configuracion/usuarios/${USERS.admin}/recepcion-global`,body(true));
 assert.equal(self.status,403,JSON.stringify(self.body));
 assert.deepEqual(await context(),beforeRows);
});
