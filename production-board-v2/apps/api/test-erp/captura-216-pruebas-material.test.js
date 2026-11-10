// 216 · Pruebas por material: no_proofs, charged_proof_code y pruebas sugeridas en el catálogo y al agregar pruebas a un trabajo.
// Datos SINTÉTICOS. Inserta la política ordenes.pruebas (configuración versionada): va en grupo aislado.
import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import * as T from '../../../shared/captura-textos-pruebas.mjs';
import{config,owner,nuevaApp,cliente,sesion}from './helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env,fijaA,fijaB,remA;
const lab=config.labId,sfx=randomUUID().slice(0,8);
const catalogo='/api/v1/captura/catalogo';
const guardar=concept=>env.post(catalogo,{item_id:null,expected_revision:null,reason:'216 SINTÉTICO',concept});
const principal=p=>definicionSonda({category:'fija',material_mode:'no_aplica',...p});
const extraCantidad=p=>definicionSonda({category:'fija',concept_class:'extra',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[],...p});
async function politica(payload){
 const operation=randomUUID(),actor=admin.user;
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'guardarConfiguracion','216-SINTETICO','confirmed',200,'{}')",[lab,actor,operation]);
 const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.pruebas'",[lab])).rows[0].r;
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.pruebas',$2,$3,$4,$5,'216 SINTÉTICO')",[lab,rev,JSON.stringify(payload),actor,operation]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.pruebas',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);
}
const prueba=(code,label,tipos)=>owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,$4,$5)",[lab,randomUUID(),code,label,JSON.stringify({tipos_trabajo:tipos})]);
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 fijaA='p216a-'+sfx;fijaB='p216b-'+sfx;remA='p216r-'+sfx;
 await prueba(fijaA,'Prueba 216 fija A SINTÉTICA',['fija']);await prueba(fijaB,'Prueba 216 fija B SINTÉTICA',['fija']);await prueba(remA,'Prueba 216 removible SINTÉTICA',['removible']);
 await politica({admite_otro:true,maximo_por_trabajo:null});
});
after(async()=>{await app?.close();await owner.end();});

test('catálogo: principal con no_proofs se guarda y la versión leída lo trae',async()=>{
 const r=await guardar(principal({display_name:'Material sin pruebas 216 SINTÉTICO',no_proofs:true}));assert.equal(r.status,201,JSON.stringify(r.body));
 const l=await env.post(catalogo,{item_id:null,expected_revision:null,reason:'x',concept:principal({display_name:'Control sin no_proofs 216 SINTÉTICO'})});assert.equal(l.status,201,JSON.stringify(l.body));
 const d=await http.get(admin,`${catalogo}/${r.body.item_id}`);assert.equal(d.status,200,JSON.stringify(d.body));assert.equal(d.body.definition.no_proofs,true);
 const c=await http.get(admin,`${catalogo}/${l.body.item_id}`);assert.equal(c.body.definition.no_proofs,false);
 const lista=await http.get(admin,`${catalogo}?category=fija&q=${encodeURIComponent('Material sin pruebas 216')}`);assert.equal(lista.status,200);
 const it=lista.body.items.find(i=>i.id===r.body.item_id);if(it?.definition)assert.equal(it.definition.no_proofs,true);
});
test('catálogo: no_proofs con pruebas sugeridas, charged_proof_code en principal y prueba de otro tipo dan 422',async()=>{
 let r=await guardar(principal({display_name:'Contradictorio 216 SINTÉTICO',no_proofs:true,suggested_proof_codes:[fijaA]}));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');
 r=await guardar(principal({display_name:'Principal que cobra 216 SINTÉTICO',charged_proof_code:fijaA}));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');
 r=await guardar(extraCantidad({display_name:'Extra con prueba ajena 216 SINTÉTICO',charged_proof_code:remA}));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PRUEBA_NO_VALIDA');
 r=await guardar(extraCantidad({display_name:'Extra con prueba inexistente 216 SINTÉTICO',charged_proof_code:'no-existe-216-sintetica'}));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PRUEBA_NO_VALIDA');
 r=await guardar(extraCantidad({display_name:'Extra por pieza con prueba 216 SINTÉTICO',charge_unit:'pieza',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],charged_proof_code:fijaA}));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');
});
test('catálogo: extra por cantidad con prueba válida del mismo tipo se guarda',async()=>{
 const r=await guardar(extraCantidad({display_name:'Extra que cobra la prueba 216 SINTÉTICO',charged_proof_code:fijaA}));assert.equal(r.status,201,JSON.stringify(r.body));
 const d=await http.get(admin,`${catalogo}/${r.body.item_id}`);assert.equal(d.body.definition.charged_proof_code,fijaA);
});

const urlPruebas=id=>`/api/v1/captura/ordenes/${id}/pruebas`;
async function ordenCon(material){
 const item=await conceptoSonda(env,principal(material),{prices:{unico:'100.00'}});
 const l=lineaSonda(item,{teeth:[{tooth:11,role:'unidad'}]}),made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,l)]));
 return{made,workId:made.works[0].work_id};
}
const agregar=(o,body)=>env.post(urlPruebas(o.made.order_id),{context_id:env.context,work_id:o.workId,...body});

test('trabajo: material con no_proofs rechaza agregar prueba con SIN_PRUEBAS',async()=>{
 const o=await ordenCon({display_name:'Zirconio sin pruebas 216 SINTÉTICO',no_proofs:true});
 const r=await agregar(o,{kind:'catalogo',proof_code:fijaA});assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'SIN_PRUEBAS');
 assert.equal(r.body.message,T.textoMaterialSinPruebas({n:1,material:'Zirconio sin pruebas 216 SINTÉTICO'}));
 const otro=await agregar(o,{kind:'otro',other_text:'Paso SINTÉTICO'});assert.equal(otro.status,422,JSON.stringify(otro.body));assert.equal(otro.body.code,'SIN_PRUEBAS');
});
test('trabajo: material con pruebas sugeridas solo admite las sugeridas',async()=>{
 const o=await ordenCon({display_name:'Metal-porcelana sugeridas 216 SINTÉTICO',suggested_proof_codes:[fijaA]});
 let r=await agregar(o,{kind:'catalogo',proof_code:fijaB});assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PRUEBA_NO_SUGERIDA');
 assert.equal(r.body.message,T.textoPruebaNoSugerida({n:1,material:'Metal-porcelana sugeridas 216 SINTÉTICO'}));
 r=await agregar(o,{kind:'catalogo',proof_code:fijaA});assert.equal(r.status,201,JSON.stringify(r.body));
});
test('cotización: extra por cantidad que cobra la prueba, cantidad 2 a lista 100 aporta 200 (principal 100 + 200 = 300)',async()=>{
 const base=await conceptoSonda(env,principal({display_name:'Principal cotización 216 SINTÉTICO'}),{prices:{unico:'100.00'}});
 const ext=await conceptoSonda(env,extraCantidad({display_name:'Extra prueba cotizada 216 SINTÉTICO',charged_proof_code:fijaA}),{prices:{unico:'100.00'}});
 const p=lineaSonda(base,{teeth:[{tooth:11,role:'unidad'}]}),e=lineaSonda(ext,{line_no:2,quantity:'2'});
 const made=await crearSonda(env,cuerpoSonda(env,[{...trabajoSonda(base,p),lines:[p,e]}]));
 const q=await cotizarSonda(env,made.order_id);
 assert.equal(q.total,'300.00',JSON.stringify(q));
});
