import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
// S25-T3: CA-066 (R-66; V-140, V-147; A-10). Datos de ejemplo del arnés; los precios salen de la lista, no del código.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(body,codigo)=>{const antes=await nOrdenes(),r=await env.post('/api/v1/captura/ordenes',body);assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,codigo,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'no debe crear orden');return r;};
const MSG_V140='Marque al menos un diente en el trabajo 1. Si el pedido es solo un servicio (guía, modelo, diseño o escaneo), use el apartado de Servicios.';

test('CA-066 / A-10: CASO-024 capturado como Fija se rechaza con TRABAJO_SIN_DIENTES; en Servicios se guarda en 1,900',async()=>{
 const guiaFija=await conceptoSonda(env,definicionSonda({display_name:'Guía quirúrgica en Fija A10 SINTÉTICA'}),{prices:{unico:'1900.00'}});
 const r=await rechazar(cuerpoSonda(env,[trabajoSonda(guiaFija,lineaSonda(guiaFija,{teeth:[]}))]),'TRABAJO_SIN_DIENTES');
 assert.equal(r.body.message,MSG_V140);assert.equal(r.body.work_errors[0].codigo,'TRABAJO_SIN_DIENTES');assert.equal(r.body.work_errors[0].trabajo,1);
 assert.ok(!JSON.stringify(r.body).includes('CANTIDAD_CLINICA_REQUERIDA'),'el error de dientes no lo tapa el de cantidad clínica');
 const guiaServicio=await conceptoSonda(env,definicionSonda({category:'servicios',service_group:'digital',display_name:'Guía quirúrgica A10 SINTÉTICA',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}),{prices:{unico:'1900.00'}});
 const creada=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(guiaServicio,lineaSonda(guiaServicio,{quantity:'1'}))]));
 assert.equal((await cotizarSonda(env,creada.order_id)).total,'1900.00');
});

test('CA-066 / V-147: prótesis híbrida de Implantes sin arcada se rechaza con ARCADA_REQUERIDA; con arcada se guarda',async()=>{
 const hibrida=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Prótesis híbrida V147 SINTÉTICA',charge_unit:'arcada',roles:[]}),{prices:{unico:'8000.00'}});
 const r=await rechazar(cuerpoSonda(env,[trabajoSonda(hibrida,lineaSonda(hibrida,{teeth:[]}))]),'ARCADA_REQUERIDA');
 assert.equal(r.body.message,'Elija la arcada de «Prótesis híbrida V147 SINTÉTICA»: superior o inferior.');
 await crearSonda(env,cuerpoSonda(env,[trabajoSonda(hibrida,lineaSonda(hibrida,{arch:'inferior',teeth:[]}))]));
});

test('CA-066 / CASO-043: 5 coronas (13 a 17) × 400 y zirconia × 5 × 900 cotizan 6,500',async()=>{
 const corona=await conceptoSonda(env,definicionSonda({display_name:'Corona C43 SINTÉTICA',material_mode:'pide_material'}),{prices:{unico:'400.00'}});
 const zirconia=await conceptoSonda(env,definicionSonda({display_name:'Zirconia monolítica C43 SINTÉTICA',concept_class:'material',roles:[]}),{prices:{unico:'900.00'}});
 const dientes=[13,14,15,16,17].map(tooth=>({tooth,role:'unidad'}));
 const creada=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(corona,lineaSonda(corona,{arch:'superior',teeth:dientes,material_item_id:zirconia.id,material_item_version:zirconia.revision}))]));
 const q=await cotizarSonda(env,creada.order_id);
 assert.equal(q.total,'6500.00');
});
