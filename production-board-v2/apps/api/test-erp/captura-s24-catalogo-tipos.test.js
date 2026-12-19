import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda} from './captura-paridad-clinica-builder.mjs';
let app,http,admin,env;
const path='/api/v1/captura/catalogo';
const complete=(changes={})=>({category:'fija',display_name:'Concepto S24T4 SINTÉTICO',unit:'conjunto',details_schema_version:'sin-detalles-v1',
  synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'pide_material',restoration_kind:'definitiva',
  business_days:0,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,
 clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,
  suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[],...changes});
const body=(concept=complete(),id=null,rev=null)=>({item_id:id,expected_revision:rev,reason:'Ensayo S24-T4',concept});
before(async()=>{
  await owner.query(`INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'catalogo.gestionar','laboratorio') ON CONFLICT DO NOTHING`,[randomUUID(),config.labId,USERS.admin]);
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
});
after(async()=>{if(app)await app.close();await owner.end();});
async function create(def=complete()){const r=await http.post(admin,path,body(def));assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}

test('CA-059: concepto desactivado conserva el precio de la orden que ya lo tiene y rechaza una orden nueva',async()=>{
  const principal=await conceptoSonda(env,definicionSonda({display_name:'Corona S24T4 SINTÉTICA',material_mode:'pide_material'}),{priceSource:'corona'});
  const material=await conceptoSonda(env,definicionSonda({display_name:'Metal porcelana S24T4 SINTÉTICO',concept_class:'material',roles:[]}),{priceSource:'metal_porcelana'});
  const makeBody=()=>cuerpoSonda(env,[trabajoSonda(principal,lineaSonda(principal,{arch:'superior',teeth:[{tooth:15,role:'unidad'}],material_item_id:material.id,material_item_version:material.revision}))]);
  const created=await crearSonda(env,makeBody()),first=await cotizarSonda(env,created.order_id);
  const retired=await http.post(admin,path,body({...material.definition,enabled:false},material.id,material.revision));
  assert.equal(retired.status,201,JSON.stringify(retired.body));
  const v=await owner.query('SELECT version,enabled FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 ORDER BY version',[config.labId,material.id]);
  assert.deepEqual(v.rows.map(r=>r.enabled),[true,false]);
  const dto=await env.dto(created.order_id);
  const requote=await env.post(`/api/v1/captura/ordenes/${created.order_id}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'recotizacion',reason:'Material desactivado S24T4'});
  assert.equal(requote.status,201,JSON.stringify(requote.body));assert.equal(requote.body.total,first.total);
  const current=await http.raw(admin,{url:`/api/v1/captura/ordenes/${created.order_id}/cotizacion`,headers:{'x-order-context':env.context}});
  const carried=current.body.current.lines.find(l=>l.catalog_item_id===material.id);
  assert.ok(carried);assert.equal(carried.concept_inactive,true);assert.equal(String(carried.carried_from_quote_revision),first.quote_revision);
  const antes=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
  const nuevo=await env.post('/api/v1/captura/ordenes',makeBody());
  assert.equal(nuevo.status,422,JSON.stringify(nuevo.body));assert.equal(nuevo.body.code,'CONCEPTO_INACTIVO');
  assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,antes);
});
test('CA-059: no existe ruta para borrar un concepto y el concepto sigue',async()=>{
  const a=await create();
  const r=await http.raw(admin,{method:'DELETE',url:`${path}/${a.item_id}`});
  assert.equal(r.status,404,JSON.stringify(r.body));
  const d=await http.get(admin,`${path}/${a.item_id}`);assert.equal(d.status,200);assert.equal(d.body.id,a.item_id);
  assert.equal((await owner.query('SELECT count(*)::int n FROM catalog_items WHERE laboratory_id=$1 AND id=$2',[config.labId,a.item_id])).rows[0].n,1);
});
test('CA-059: un usuario sin catalogo.gestionar recibe 403 al crear un concepto',async()=>{
  const other=await sesion('tecnico');
  const r=await http.post(other,path,body());assert.equal(r.status,403,JSON.stringify(r.body));
});
test('CA-060: cinco tipos cerrados con su clase (Modelos, 275); tipo fuera de la lista se rechaza',async()=>{
  const tipos={fija:{},implante:{},barras:{},modelos:{},removible:{category:'removible',charge_unit:'protesis',material_mode:'no_aplica',business_days:0,roles:[]}};
  const clases=['principal','material','extra'];
  assert.deepEqual(Object.keys(tipos).sort(),['barras','fija','implante','modelos','removible']);
  for(const [tipo,patch] of Object.entries(tipos)){
    const def=complete({category:tipo,display_name:`Tipo ${tipo} S24T4 SINTÉTICO`,...patch});
    const probe=await http.post(admin,path,body(def));
    assert.equal(probe.status,201,`${tipo}: ${JSON.stringify(probe.body)}`);
    const d=await http.get(admin,`${path}/${probe.body.item_id}`);
    assert.equal(d.body.category,tipo);assert.ok(clases.includes(d.body.definition.concept_class));
  }
  for(const quitado of['ortodoncia','guardas','servicios','implantologia']){
    const fuera=await http.post(admin,path,body(complete({category:quitado,display_name:`Tipo ${quitado} S24T4 SINTÉTICO`})));
    assert.equal(fuera.status,400,`${quitado}: ${JSON.stringify(fuera.body)}`);
  }
  const lista=await http.get(admin,`${path}?category=implantologia`);assert.equal(lista.status,400,JSON.stringify(lista.body));
  const clase=await http.post(admin,path,body(complete({concept_class:'otra'})));assert.equal(clase.status,400,JSON.stringify(clase.body));
});
test('CA-060: un concepto no puede pasar a otro tipo',async()=>{
  const a=await create();
  const r=await http.post(admin,path,body(complete({category:'removible',charge_unit:'protesis',material_mode:'no_aplica',roles:[]}),a.item_id,a.revision));
  assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');
  const d=await http.get(admin,`${path}/${a.item_id}`);assert.equal(d.body.category,'fija');assert.equal(d.body.revision,a.revision);
});
