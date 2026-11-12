import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,definicionSonda,conceptoSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
// CA-222 / R-222: 1.5 unidades se rechaza, sin redondear. Fixtures SINTÉTICO.
// No cambia configuración global: el tope de cantidad (captura.cantidades) no se toca.
let app,http,admin,env,item;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 item=await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Concepto por cantidad CA-222 SINTÉTICO',charge_unit:'cantidad',restoration_kind:'no_aplica',roles:[]}));
});after(async()=>{await app?.close();await owner.end();});
const conteo=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
test('CA-222 / V-181: 1.5 unidades es 422 CANTIDAD_INVALIDA con su texto y no crea la orden',async()=>{
 const antes=await conteo(),r=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity:'1.5'}))]));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'CANTIDAD_INVALIDA');
 assert.match(r.body.message,/^Cantidad de «.+»: escriba un número entero mayor que cero/);assert.equal(await conteo(),antes);
 const num=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity:2}))]));
 assert.equal(num.status,400,'una cantidad como número (no texto) tampoco se acepta: '+JSON.stringify(num.body));assert.equal(await conteo(),antes);
});
// C5 (David, 2026-11-10): se quitaron V-084 y V-085 (formato de % y monto del descuento por línea, que ya no existe);
// la acción retirada responde 400 DATOS_INVALIDOS y lo prueba captura-s30-cierre.
