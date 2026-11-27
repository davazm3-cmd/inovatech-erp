// S2-B R26 (sucursal obligatoria si la clínica tiene sucursales activas) y R33 (la urgencia depende solo de la casilla por cliente; los segmentos se borraron: C1, David 2026-11-27).
// Respuestas 26 y 33 del cuestionario, David 2026-10-22. Datos SINTÉTICOS.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {urgenciaHabilitadaCliente} from '../src/dominio/captura-urgencia-cliente.js';
let app,http,admin,customer,branch;
before(async()=>{
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
  customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
});
after(async()=>{
  if(app)await app.close();await owner.end();
});
test('R26 la casilla es automática: se deriva de las sucursales activas y el valor enviado se ignora',async()=>{
  const url=`/api/v1/captura/clientes/${customer}/politicas`;
  const body=async br=>{const g=await http.get(admin,url);assert.equal(g.status,200,JSON.stringify(g.body));
    return {who_creates_orders:'ambos',visibility:['ordenes'],branch_required:br,expected_revision:g.body.policy?.revision??'0',reason:'Política S2B SINTÉTICA'};};
  const made=await http.post(admin,`/api/v1/captura/clientes/${customer}/sucursales`,{name:'Sucursal S2B SINTÉTICA',address:null,phone:null,email:null,active:true,expected_revision:'0',reason:'Sucursal S2B SINTÉTICA'});
  assert.equal(made.status,200,JSON.stringify(made.body));branch=made.body.branch_id;
  const a=await http.post(admin,url,await body(false));assert.equal(a.status,200,JSON.stringify(a.body));
  assert.equal((await http.get(admin,url)).body.policy.branch_required,true);
  assert.equal((await owner.query('SELECT branch_required FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].branch_required,true);
  const rev=(await owner.query('SELECT revision::text r FROM customer_branches WHERE laboratory_id=$1 AND id=$2',[config.labId,branch])).rows[0].r;
  const off=await http.post(admin,`/api/v1/captura/clientes/${customer}/sucursales`,{branch_id:branch,name:'Sucursal S2B SINTÉTICA',address:null,phone:null,email:null,active:false,expected_revision:rev,reason:'Baja S2B SINTÉTICA'});
  assert.equal(off.status,200,JSON.stringify(off.body));
  const b=await http.post(admin,url,await body(true));assert.equal(b.status,200,JSON.stringify(b.body));
  assert.equal((await http.get(admin,url)).body.policy.branch_required,false);
});
test('R33/C1 los segmentos no existen (migración 231): la urgencia depende solo de la casilla del cliente',async()=>{
  assert.equal((await owner.query("SELECT 1 FROM information_schema.tables WHERE table_name IN('customer_segments','customer_segment_scopes')")).rowCount,0);
  const rev=(await owner.query('SELECT (coalesce(max(revision),0)+1)::text r FROM customer_urgency_versions WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].r;
  await owner.query("INSERT INTO customer_urgency_versions(laboratory_id,customer_id,revision,urgent_allowed,actor_id,reason)VALUES($1,$2,$3,false,$4,'C1 SINTÉTICO')",[config.labId,customer,rev,USERS.admin]);
  assert.equal(await urgenciaHabilitadaCliente(owner,config,customer),false);
  const l=await http.get(admin,'/api/v1/captura/urgencia-clientes');assert.equal(l.status,200,JSON.stringify(l.body));
  assert.equal(l.body.items.find(i=>i.id===customer).por_segmento,undefined);
});
test('R33/C1 el ajuste captura.urgencia ya no existe',async()=>{
  const {ambito}=await import('../src/ajustes/index.js');
  assert.equal(ambito('captura.urgencia'),null);
});
