// Decisión 12 de David (2026-10-21): en Removible, el papel Implante solo se admite en conceptos de sobredentadura y en
// el aditamento (extra cobrado por cantidad, una línea por aditamento). Migración 195.
import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false,implant=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:implant});
const removible=p=>definicionSonda({category:'removible',implant_data_policy:'aviso',charge_unit:'arcada',size_axis:'sin_tamano',material_mode:'incluye_material',restoration_kind:'no_aplica',roles:[role('diente_repuesto',true,true,true)],...p});
const aditamento=p=>definicionSonda({category:'removible',implant_data_policy:'aviso',concept_class:'extra',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[role('anclaje_componente',false,false,true)],...p});
const guardar=concept=>env.post('/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Decisión 12 SINTÉTICA',concept});

test('el catálogo de Removible rechaza implante fuera de la sobredentadura y del aditamento por cantidad',async()=>{
 for(const concept of [removible({display_name:'Total con implante SINTÉTICA',removable_clinical_mode:'total'}),
  aditamento({display_name:'Aditamento por pieza SINTÉTICO',charge_unit:'pieza'})]){
  const before=(await owner.query('SELECT count(*)::int n FROM catalog_item_versions')).rows[0].n;
  const r=await guardar(concept);
  assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'CONCEPTO_INCOMPLETO');
  const after=(await owner.query('SELECT count(*)::int n FROM catalog_item_versions')).rows[0].n;
  assert.equal(after,before,'sin escritura');
 }
 // Sin implante, el total sigue permitido.
 const sin=await guardar(removible({display_name:'Total sin implante SINTÉTICA',removable_clinical_mode:'total',implant_data_policy:null,roles:[role('diente_repuesto',true,true,false)]}));
 assert.equal(sin.status,201,JSON.stringify(sin.body));
});

test('sobredentadura removible con dos aditamentos por cantidad: 6500 + 2 × 400 = 7300',async()=>{
 const sob=await conceptoSonda(env,removible({display_name:'Sobredentadura SINTÉTICA',removable_clinical_mode:'sobredentadura'}),{prices:{unico:'6500.00'}});
 const adit=await conceptoSonda(env,aditamento({display_name:'Aditamento locator SINTÉTICO'}),{prices:{unico:'400.00'}});
 const teeth=[33,43].map(tooth=>({tooth,role:'diente_repuesto'})),principal=lineaSonda(sob,{arch:'inferior',teeth});
 const extra=lineaSonda(adit,{line_no:2,arch:'inferior',quantity:'2',teeth:[33,43].map(tooth=>({tooth,role:'anclaje_componente'}))});
 const made=await crearSonda(env,cuerpoSonda(env,[{...trabajoSonda(sob,principal),selected_type:'removible',lines:[principal,extra]}],{states:[33,43].map(tooth=>({tooth,state:'implante'}))}));
 const q=await cotizarSonda(env,made.order_id);
 assert.equal(q.total,'7300.00');
});
