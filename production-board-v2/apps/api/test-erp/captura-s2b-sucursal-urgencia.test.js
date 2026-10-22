// S2-B R26 (sucursal obligatoria si la clínica tiene sucursales activas) y R33 (urgencia por segmento Premium).
// Respuestas 26 y 33 del cuestionario, David 2026-10-22. Datos SINTÉTICOS.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {urgenciaHabilitadaCliente,urgenciaPorSegmento} from '../src/dominio/captura-urgencia-cliente.js';
let app,http,admin,customer,segmento,branch,previo;
const sufijo=randomUUID().slice(0,8);
const ajuste=async(scope,payload)=>{
  const op=randomUUID(),rev=(await owner.query('SELECT(coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].r;
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','S2B33','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,'S2-B SINTÉTICO')",[config.labId,scope,rev,payload,USERS.admin,op]);
  await owner.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
};
before(async()=>{
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
  customer=(await owner.query("SELECT customer_id,segment_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0];
  previo=customer.segment_id;customer=customer.customer_id;
  segmento=randomUUID();
  await owner.query("INSERT INTO customer_segments(laboratory_id,id,code,name,discount_pct)VALUES($1,$2,$3,$4,0)",[config.labId,segmento,'s2b-'+sufijo,'Segmento SINTÉTICO '+sufijo]);
});
after(async()=>{
  await owner.query('UPDATE customer_profiles SET segment_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer,previo]);
  await ajuste('captura.urgencia',{segmentos_permiten:[]});
  if(app)await app.close();await owner.end();
});
test('R26 la casilla es automática: se deriva de las sucursales activas y el valor enviado se ignora',async()=>{
  const url=`/api/v1/captura/clientes/${customer}/politicas`;
  const body=async br=>{const g=await http.get(admin,url);assert.equal(g.status,200,JSON.stringify(g.body));
    return {who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:br,expected_revision:g.body.policy?.revision??'0',reason:'Política S2B SINTÉTICA'};};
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
test('R33 sin lista o con lista vacía ningún segmento permite urgencia',async()=>{
  await owner.query('UPDATE customer_profiles SET segment_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer,segmento]);
  await ajuste('captura.urgencia',{segmentos_permiten:[]});
  assert.equal(await urgenciaPorSegmento(owner,config,customer),false);
});
test('R33 el segmento listado permite urgencia; uno inactivo o ajeno no; aparece en urgencia-clientes',async()=>{
  await ajuste('captura.urgencia',{segmentos_permiten:[segmento]});
  assert.equal(await urgenciaPorSegmento(owner,config,customer),true);
  assert.equal(await urgenciaHabilitadaCliente(owner,config,customer),true);
  const l=await http.get(admin,'/api/v1/captura/urgencia-clientes');assert.equal(l.status,200,JSON.stringify(l.body));
  assert.equal(l.body.items.find(i=>i.id===customer).por_segmento,true);
  await owner.query('UPDATE customer_profiles SET segment_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer]);
  assert.equal(await urgenciaPorSegmento(owner,config,customer),false);
  await owner.query('UPDATE customer_profiles SET segment_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer,segmento]);
  await owner.query('UPDATE customer_segments SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,segmento]);
  assert.equal(await urgenciaPorSegmento(owner,config,customer),false);
  await owner.query('UPDATE customer_segments SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,segmento]);
});
test('R33 el ajuste rechaza ids que no son uuid y repetidos',async()=>{
  const {ambito}=await import('../src/ajustes/index.js');const e=ambito('captura.urgencia').esquema;
  assert.equal(e.safeParse({segmentos_permiten:['no-uuid']}).success,false);
  assert.equal(e.safeParse({segmentos_permiten:[segmento,segmento]}).success,false);
  assert.equal(e.safeParse({segmentos_permiten:[segmento]}).success,true);
});
