// S28-T4: CA-091, CA-096, CA-097, CA-100 y CA-101 (R-91, R-96, R-97, R-100, R-101). Datos SINTÉTICOS.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,defaultList,segList,segment;
const catalogo='/api/v1/captura/catalogo',precios='/api/v1/captura/precios';
const complete=(changes={})=>({category:'fija',display_name:'Concepto SINTÉTICO S28',unit:'conjunto',details_schema_version:'sin-detalles-v1',
  synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'pide_material',restoration_kind:'definitiva',
  business_days:0,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,
  allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,
  suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[],...changes});
const body=(concept,id=null,rev=null)=>({item_id:id,expected_revision:rev,reason:'Ensayo S28',concept});
const nombre=()=>`Concepto S28 ${randomUUID().slice(0,8)}`;
async function crear(def){const r=await http.post(admin,catalogo,body(def));assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}
async function lista(code,name,isDefault=false){
  const id=randomUUID();
  await owner.query('INSERT INTO price_lists(laboratory_id,id,code,name,is_default) VALUES($1,$2,$3,$4,$5)',[config.labId,id,code,name,isDefault]);return id;
}
before(async()=>{
  await owner.query(`INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')`,[randomUUID(),config.labId,USERS.admin]);
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
  defaultList=(await owner.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active',[config.labId])).rows[0]?.id??await lista('s28_default','Lista SINTÉTICA S28',true);
  segList=await lista('s28_segmento','Lista de segmento SINTÉTICA S28');segment=randomUUID();
  await owner.query('INSERT INTO customer_segments(laboratory_id,id,code,name,discount_pct,price_list_id) VALUES($1,$2,$3,$4,10,$5)',[config.labId,segment,'s28_conv','Convenio SINTÉTICO S28',segList]);
});
after(async()=>{if(app)await app.close();await owner.end();});

test('CA-091: activar un concepto sin unidad de cobro responde V-077 literal y no crea versión',async()=>{
  const name=nombre(),inactivo=complete({display_name:name,enabled:false,business_days:null,charge_unit:null});
  const a=await crear(inactivo);
  const r=await http.post(admin,catalogo,body({...inactivo,enabled:true},a.item_id,'1'));
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
  assert.match(r.body.detail??r.body.message??JSON.stringify(r.body),new RegExp(`${name} no tiene unidad de cobro en el catálogo\\. Pida a quien administra el catálogo que lo complete\\.`));
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2',[config.labId,a.item_id])).rows[0].n,1);
});

test('CA-091: cambiar la unidad crea versión nueva y deja el precio por revisar en Configuración › precios',async()=>{
  const name=nombre(),a=await crear(complete({display_name:name,charge_unit:'pieza'}));
  await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,\'unico\',250)',[config.labId,defaultList,a.item_id]);
  const r=await http.post(admin,catalogo,body(complete({display_name:name,charge_unit:'arcada'}),a.item_id,a.revision));
  assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.revision,'2');
  assert.deepEqual(r.body.precios_por_revisar.map(p=>[p.price_key,p.price]),[['unico','250.00']]);
  const matriz=await http.get(admin,'/api/v1/configuracion/precios');assert.equal(matriz.status,200,JSON.stringify(matriz.body));
  const fila=matriz.body.variantes.find(v=>v.catalog_item_id===a.item_id);
  assert.equal(fila.por_revisar,true);assert.equal(fila.por_revisar_de,'pieza');assert.equal(fila.por_revisar_a,'arcada');
  const precio=(await owner.query('SELECT revision::text FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',[config.labId,defaultList,a.item_id])).rows[0];
  const ok=await http.post(admin,precios,{price_list_id:defaultList,catalog_item_id:a.item_id,price_key:'unico',expected_revision:precio.revision,price:'260.00',zero_declared:false,zero_reason:null,reason:'Revisado S28'});
  assert.equal(ok.status,200,JSON.stringify(ok.body));
  const despues=(await http.get(admin,'/api/v1/configuracion/precios')).body.variantes.find(v=>v.catalog_item_id===a.item_id);
  assert.equal(despues.por_revisar,false);
});

test('CA-100: de «por papel» a «por unidad» lista los precios por revisar y la clave nueva no trae precio',async()=>{
  const name=nombre(),a=await crear(complete({display_name:name,charge_unit:'papel_puente'}));
  for(const key of['pilar_puente','pontico'])
    await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,$4,300)',[config.labId,defaultList,a.item_id,key]);
  const r=await http.post(admin,catalogo,body(complete({display_name:name,charge_unit:'unidad_puente'}),a.item_id,a.revision));
  assert.equal(r.status,201,JSON.stringify(r.body));
  assert.deepEqual(r.body.precios_por_revisar.map(p=>p.price_key).sort(),['pilar_puente','pontico']);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM price_list_items WHERE laboratory_id=$1 AND catalog_item_id=$2 AND price_key=\'unico\'',[config.labId,a.item_id])).rows[0].n,0);
  const fila=(await http.get(admin,'/api/v1/configuracion/precios')).body.variantes.find(v=>v.catalog_item_id===a.item_id);
  assert.equal(fila.por_revisar,true);assert.deepEqual(fila.precios,{});
});

test('CA-097: quitar una excepción de segmento sin motivo es MOTIVO_REQUERIDO y con motivo se retira',async()=>{
  const a=await crear(complete({display_name:nombre()}));
  await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,\'unico\',90)',[config.labId,segList,a.item_id]);
  const base={price_list_id:segList,catalog_item_id:a.item_id,price_key:'unico',expected_revision:'1'};
  for(const reason of['','   ']){
    const r=await http.post(admin,precios+'/retirar',{...base,reason});
    assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'MOTIVO_REQUERIDO');
  }
  assert.equal((await owner.query('SELECT retired_at FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',[config.labId,segList,a.item_id])).rows[0].retired_at,null);
  const ok=await http.post(admin,precios+'/retirar',{...base,reason:'Ya no aplica S28'});assert.equal(ok.status,200,JSON.stringify(ok.body));
});

test('CA-097: si la lista baja por debajo de la excepción, la pantalla de segmentos la marca por revisar',async()=>{
  const name=nombre(),a=await crear(complete({display_name:name}));
  await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,\'unico\',200)',[config.labId,defaultList,a.item_id]);
  await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,\'unico\',150)',[config.labId,segList,a.item_id]);
  const antes=(await http.get(admin,'/api/v1/configuracion/segmentos')).body.items.find(s=>s.id===segment);
  assert.ok(!antes.excepciones_por_revisar.some(e=>e.concepto===name));
  await owner.query('UPDATE price_list_items SET price=120,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',[config.labId,defaultList,a.item_id]);
  const despues=(await http.get(admin,'/api/v1/configuracion/segmentos')).body.items.find(s=>s.id===segment);
  const e=despues.excepciones_por_revisar.find(x=>x.concepto===name);
  assert.ok(e,JSON.stringify(despues));assert.equal(e.excepcion,'150.00');assert.equal(e.lista,'120.00');assert.ok(despues.excepciones>=1);
});

test('CA-101: dar de baja un segmento muestra antes los clientes afectados (segmento del cliente responsable)',async()=>{
  const ids=[randomUUID(),randomUUID()];
  for(const [i,id] of ids.entries()){
    await owner.query('INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,\'clinic\',$3)',[config.labId,id,`Clínica SINTÉTICA S28 ${i}`]);
    await owner.query('INSERT INTO customer_profiles(laboratory_id,customer_id,segment_id) VALUES($1,$2,$3)',[config.labId,id,segment]);
  }
  const s=(await http.get(admin,'/api/v1/configuracion/segmentos')).body.items.find(x=>x.id===segment);
  assert.equal(s.clientes,'2');assert.deepEqual(s.clientes_afectados,['Clínica SINTÉTICA S28 0','Clínica SINTÉTICA S28 1']);
  assert.equal(s.active,true,'la consulta no da de baja nada');
});

test('CA-096: el oráculo de la SPEC reproduce Convenio 93 de 93 con 3 excepciones y Maquila 26 de 26 con 2',()=>{
  const r=JSON.parse(readFileSync(new URL('../../../tests/oraculo/resultados-spec.json',import.meta.url),'utf8')).segmentos_como_regla;
  const conv=r.find(x=>x.segmento.startsWith('Convenio')),maq=r.find(x=>x.segmento.startsWith('Maquila'));
  assert.deepEqual([conv.precios_en_lista,conv.reproducidos,conv.distintos.length,conv.excepciones.length],[93,93,0,3]);
  assert.deepEqual([maq.precios_en_lista,maq.reproducidos,maq.distintos.length,maq.excepciones.length],[26,26,0,2]);
});
test.todo('CA-096: reproducción por la API con la lista explícita de 93 y 26 precios (las listas completas de Vértice no están en el repositorio; solo el resultado del oráculo)');
