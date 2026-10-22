import{before,after,test}from'node:test';import assert from'node:assert/strict';import{nuevaApp,cliente,sesion,owner}from'./helpers.js';
import{prepararContextoSondas,parcialAcrilicaSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda}from'./captura-paridad-clinica-builder.mjs';
// Decisiones 10 y 13 de David (2026-10-21). Cambia un ajuste compartido (captura.removible): corre en grupo aislado y lo restaura si ya tenía valor.
const SCOPE='captura.removible',URL=`/api/v1/configuracion/ajustes/${SCOPE}`,CONECTORES='/api/v1/captura/configuracion/conectores-mayores';
let app,http,admin,env,original;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);original=(await http.get(admin,URL)).body;});
after(async()=>{try{if(original?.payload&&Object.keys(original.payload).length){const cur=(await http.get(admin,URL)).body;await http.post(admin,URL,{expected_revision:cur.revision,payload:original.payload,reason:'Restaurar ajuste tras prueba G10'});}}finally{await app?.close();await owner.end();}});
const fijar=async valor=>{const cur=(await http.get(admin,URL)).body,r=await http.post(admin,URL,{expected_revision:cur.revision,payload:{mostrar_aviso_unilateral:valor},reason:'Prueba G10 aviso unilateral'});assert.ok([200,201].includes(r.status),JSON.stringify(r.body));};
const refs=async()=>{const r=await http.raw(admin,{url:`/api/v1/captura/referencias?context_id=${env.context}&customer_id=${env.customer_id}`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const reporte=id=>http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/reporte-clinico`,headers:{'x-order-context':env.context}});
const alta=(arch,name)=>http.post(admin,CONECTORES,{action:'crear',arch,name});
const unilateral=async patch=>{const item=await parcialAcrilicaSonda(env),teeth=[16,17].map(tooth=>({tooth,role:'diente_repuesto'}));
 return crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{teeth,...patch}))],{states:teeth.map(t=>({tooth:t.tooth,state:'ausente'}))}));};
const avisos=async id=>{const r=await reporte(id);assert.equal(r.status,200,JSON.stringify(r.body));return r.body.warnings.map(w=>w.code);};
let superior,inferior;

test('decisión 13: sin valor en el ajuste, refs lo avisa y el guardado pasa; con valor, deja de avisar',async()=>{
 const sinValor=typeof original?.payload?.mostrar_aviso_unilateral!=='boolean';
 if(sinValor){assert.equal((await refs()).aviso_unilateral_pendiente,true);const o=await unilateral({});assert.ok(o.order_id);assert.ok(!(await avisos(o.order_id)).includes('V-162'));}
 await fijar(false);assert.equal((await refs()).aviso_unilateral_pendiente,false);
});

test('decisión 10: el catálogo nace vacío (sin siembra), se da de alta por arcada y refs solo ofrece los activos',async()=>{
 if(!original?.payload?.connectors_seeded){const vacio=await http.get(admin,CONECTORES);assert.equal(vacio.status,200,JSON.stringify(vacio.body));assert.deepEqual(vacio.body.connectors,[]);assert.deepEqual((await refs()).conectores_mayores,[]);}
 let r=await alta('superior','Placa palatina SINTÉTICA');assert.equal(r.status,201,JSON.stringify(r.body));superior=r.body.connector_id;
 r=await alta('inferior','Barra lingual SINTÉTICA');assert.equal(r.status,201,JSON.stringify(r.body));inferior=r.body.connector_id;
 assert.equal((await alta('superior','  placa palatina sintética ')).status,409);
 const lista=(await http.get(admin,CONECTORES)).body.connectors;assert.deepEqual(lista.map(k=>k.arch).sort(),['inferior','superior']);
 assert.deepEqual((await refs()).conectores_mayores.map(k=>k.id).sort(),[inferior,superior].sort());
 r=await http.post(admin,CONECTORES,{action:'editar',connector_id:inferior,name:'Barra lingual SINTÉTICA',active:false});assert.equal(r.status,200,JSON.stringify(r.body));
 assert.deepEqual((await refs()).conectores_mayores.map(k=>k.id),[superior]);
 r=await http.post(admin,CONECTORES,{action:'editar',connector_id:inferior,name:'Barra lingual SINTÉTICA',active:true});assert.equal(r.status,200);
});

test('decisión 10: elegir el conector en la línea es opcional; V-160 y V-358 salen solo con el dato',async()=>{
 await fijar(false);
 const sin=await unilateral({});assert.deepEqual((await avisos(sin.order_id)).filter(c=>['V-160','V-358'].includes(c)),[]);
 const igual=await unilateral({major_connector_id:superior});const a=await avisos(igual.order_id);assert.ok(a.includes('V-160'),a.join());assert.ok(!a.includes('V-358'),a.join());
 const otra=await unilateral({major_connector_id:inferior});const b=await avisos(otra.order_id);assert.ok(b.includes('V-160')&&b.includes('V-358'),b.join());
 const bilateral=await unilateral({major_connector_id:superior,bilateral_design:true});assert.ok(!(await avisos(bilateral.order_id)).includes('V-160'));
 const leida=await env.dto(igual.order_id);assert.equal(leida.works[0].lines[0].major_connector_id,superior,JSON.stringify(leida.works[0].lines[0]));
});

test('decisión 10: un conector inexistente se rechaza y queda fuera del catálogo del laboratorio',async()=>{
 const item=await parcialAcrilicaSonda(env),teeth=[16,17].map(tooth=>({tooth,role:'diente_repuesto'}));
 const body=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{teeth,major_connector_id:'11111111-1111-4111-8111-111111111111'}))],{states:teeth.map(t=>({tooth:t.tooth,state:'ausente'}))});
 const r=await env.post('/api/v1/captura/ordenes',body);assert.ok([400,409,422].includes(r.status),`${r.status} ${JSON.stringify(r.body)}`);
});
