import{before,after,test}from'node:test';import assert from'node:assert/strict';import{nuevaApp,cliente,sesion,owner}from'./helpers.js';
import{prepararContextoSondas,parcialAcrilicaSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda}from'./captura-paridad-clinica-builder.mjs';
// Cambia un ajuste compartido (captura.removible): debe correr en grupo aislado de dev/erp/test-api.mjs.
const SCOPE='captura.removible',URL=`/api/v1/configuracion/ajustes/${SCOPE}`,TEXTO='Prótesis unilateral: hay riesgo de que el paciente la trague o la aspire. Considere el diseño bilateral.';
let app,http,admin,env,original;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);original=(await http.get(admin,URL)).body;});
after(async()=>{try{if(original?.payload&&Object.keys(original.payload).length){const cur=(await http.get(admin,URL)).body;await http.post(admin,URL,{expected_revision:cur.revision,payload:original.payload,reason:'Restaurar ajuste tras prueba CA-079'});}}finally{await app?.close();await owner.end();}});
const fijar=async valor=>{const cur=(await http.get(admin,URL)).body,r=await http.post(admin,URL,{expected_revision:cur.revision,payload:{mostrar_aviso_unilateral:valor},reason:'Prueba CA-079 aviso unilateral'});assert.ok([200,201].includes(r.status),JSON.stringify(r.body));};
const read=id=>http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/reporte-clinico`,headers:{'x-order-context':env.context}});
// El reporte clínico de una orden guardada es la instantánea persistida al guardarla: el ajuste rige al momento de guardar.
test('CA-079: V-162 solo sale en el reporte clínico si el laboratorio activó el aviso al guardar la orden',async()=>{
 const item=await parcialAcrilicaSonda(env),teeth=[16,17].map(tooth=>({tooth,role:'diente_repuesto'})),crear=()=>crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{teeth}))],{states:teeth.map(t=>({tooth:t.tooth,state:'ausente'}))}));
 await fijar(false);const apagada=await crear();let r=await read(apagada.order_id);assert.equal(r.status,200,JSON.stringify(r.body));assert.ok(!r.body.warnings.some(w=>w.code==='V-162'),JSON.stringify(r.body));
 await fijar(true);const activa=await crear();r=await read(activa.order_id);assert.equal(r.status,200,JSON.stringify(r.body));const w=r.body.warnings.filter(x=>x.code==='V-162');assert.equal(w.length,1,JSON.stringify(r.body));assert.equal(w[0].tipo,'aviso');assert.equal(w[0].mensaje,TEXTO);assert.deepEqual(r.body.errors,[]);
 await fijar(false);r=await read(apagada.order_id);assert.ok(!r.body.warnings.some(x=>x.code==='V-162'));
});
