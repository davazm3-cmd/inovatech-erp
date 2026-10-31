import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,definicionSonda,conceptoSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
import{cotizarCaptura}from'../src/dominio/captura-cotizacion.js';
import{textoPorcentajeInvalido,textoMontoDescuentoInvalido}from'../../../shared/captura-textos-cotizacion.mjs';
// CA-222 / R-222: 1.5 unidades, 30.12345 % y 10.005 de descuento se rechazan, sin redondear. Fixtures SINTÉTICO.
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
const descuento=extra=>({context_id:env.context,expected_revision:'0',work_line_key:randomUUID(),line_kind:'concepto',price_key:'unico',action:'descuento',pct:null,amount:null,reason_code:'otro',reason:'Ensayo CA-222 SINTÉTICO',...extra});
const rutaComercial=`/api/v1/captura/ordenes/${randomUUID()}/comercial`;
test('CA-222 / V-084: 30.12345 % por la ruta comercial es 400 DATOS_INVALIDOS con FORMATO_INVALIDO y el texto literal',async()=>{
 const r=await http.post(admin,rutaComercial,descuento({pct:'30.12345'}));
 assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');
 const f=r.body.field_errors.find(e=>e.campo==='pct');assert.ok(f,JSON.stringify(r.body));
 assert.equal(f.codigo,'FORMATO_INVALIDO');assert.equal(f.mensaje,textoPorcentajeInvalido());
});
test('CA-222 / V-085: 10.005 de descuento por la ruta comercial es 400 FORMATO_INVALIDO y el texto literal; con signo también',async()=>{
 for(const amount of['10.005','-10.00']){
  const r=await http.post(admin,rutaComercial,descuento({amount}));
  assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');
  const f=r.body.field_errors.find(e=>e.campo==='amount');assert.ok(f,JSON.stringify(r.body));
  assert.equal(f.codigo,'FORMATO_INVALIDO');assert.equal(f.mensaje,textoMontoDescuentoInvalido());
 }
 const dinero=await http.post(admin,rutaComercial,descuento({amount:10.5}));
 assert.equal(dinero.status,400,'el dinero como number se rechaza: '+JSON.stringify(dinero.body));
});
const linea=d=>({id:'l1',concepto_id:'c1',nombre:'Corona',concepto_revision:'1',clase:'principal',unidad:'pieza',cantidad:'1',precio_lista:'1400.00',precio_especial:null,sin_cargo:false,referencias:{lista_id:'lista',lista_revision:'1'},descuento:d});
const entrada=l=>({politicas:{precios:{precio_por_segmento:true,revision:'1'},descuento_dentista:{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100',revision:'1'}},
 dentista:{id:'d1',descuento_pct:null},segmento:null,trabajos:[{id:'w1',revision:'1',tipo:'fija',urgente:false,urgencia_pct:null,lineas:[l]}]});
test('CA-222: el motor de cotización rechaza 30.12345 % y 10.005 sin redondear, con los textos V-084 y V-085 (400)',async()=>{
 await assert.rejects(cotizarCaptura(owner,entrada(linea({pct:'30.12345',motivo:'Ensayo'}))),e=>{assert.equal(e.code,'FORMATO_INVALIDO');assert.equal(e.status,400);assert.equal(e.message,textoPorcentajeInvalido());return true;});
 await assert.rejects(cotizarCaptura(owner,entrada(linea({monto:'10.005',motivo:'Ensayo'}))),e=>{assert.equal(e.code,'FORMATO_INVALIDO');assert.equal(e.status,400);assert.equal(e.message,textoMontoDescuentoInvalido());return true;});
 await assert.rejects(cotizarCaptura(owner,entrada(linea({monto:10.5,motivo:'Ensayo'}))),e=>{assert.equal(e.code,'FORMATO_INVALIDO');return true;});
});
