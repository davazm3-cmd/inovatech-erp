// Errores controlados de Captura › Clientes (hallado por el lint de la API, 2026-11-18). El `for` de `controlada` no tenía
// llaves: el segundo `if` quedaba fuera del ciclo y lanzaba ReferenceError, así que una revisión vieja daba 500 en lugar
// de 409 y una sucursal ajena 500 en lugar de 422. Datos SINTÉTICOS.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,customer;
before(async()=>{
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
  customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
});
after(async()=>{if(app)await app.close();await owner.end();});
test('políticas con una revisión vieja responden 409 REVISION_CAMBIO, no 500',async()=>{
  const url=`/api/v1/captura/clientes/${customer}/politicas`;
  const g=await http.get(admin,url);assert.equal(g.status,200,JSON.stringify(g.body));
  const vieja=String(Number(g.body.policy?.revision??'0')+50);
  const r=await http.post(admin,url,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:vieja,reason:'Revisión vieja SINTÉTICA'});
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'REVISION_CAMBIO');
});
test('sucursal con una revisión vieja responde 409, no 500',async()=>{
  const url=`/api/v1/captura/clientes/${customer}/sucursales`;
  const made=await http.post(admin,url,{name:'Sucursal errores SINTÉTICA '+randomUUID().slice(0,6),address:null,phone:null,email:null,active:false,expected_revision:'0',reason:'Alta SINTÉTICA'});
  assert.equal(made.status,200,JSON.stringify(made.body));
  const r=await http.post(admin,url,{branch_id:made.body.branch_id,name:'Sucursal errores SINTÉTICA',address:null,phone:null,email:null,active:false,expected_revision:'99',reason:'Revisión vieja SINTÉTICA'});
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'REVISION_CAMBIO');
});
