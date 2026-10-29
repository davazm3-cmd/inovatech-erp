import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env,hawley,bimler;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 const apparatus=(name)=>definicionSonda({category:'ortodoncia',display_name:name,unit:'aparato',charge_unit:'aparato',restoration_kind:'no_aplica',roles:[]});
 hawley=await conceptoSonda(env,apparatus('Placa Hawley con tornillo SINTÉTICA'),{priceSource:'hawley_tornillo'});
 bimler=await conceptoSonda(env,apparatus('Bimler SINTÉTICO'),{priceSource:'bimler'});
});
after(async()=>{await app?.close();await owner.end();});

const count=async()=>Number((await owner.query('SELECT count(*) AS n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n);
const body=(item,quantity='1')=>cuerpoSonda(env,[{...trabajoSonda(item,lineaSonda(item,{quantity})),selected_type:'ortodoncia'}]);
const reject=async(input,code,message)=>{
 const beforeCount=await count(),response=await env.post('/api/v1/captura/ordenes',input);
 assert.equal(response.status,422,JSON.stringify(response.body));assert.equal(response.body.code,code);
 if(message)message instanceof RegExp?assert.match(response.body.message,message):assert.equal(response.body.message,message);
 assert.equal(await count(),beforeCount);return response;
};

test('CA-086: CASO-048 y CASO-064 guardan un aparato y cotizan 900 y 1800',async()=>{
 for(const [item,total] of [[hawley,'900.00'],[bimler,'1800.00']]){
  const created=await env.post('/api/v1/captura/ordenes',body(item));assert.equal(created.status,201,JSON.stringify(created.body));
  const dto=await env.dto(created.body.order_id);assert.equal(dto.works.length,1);assert.equal(dto.works[0].category,'ortodoncia');
  assert.equal(dto.works[0].lines.length,1);assert.equal(dto.works[0].lines[0].quantity,'1');
  assert.equal(dto.works[0].lines[0].arch,null);assert.deepEqual(dto.works[0].lines[0].teeth,[]);
  const quote=await cotizarSonda(env,created.body.order_id);assert.equal(quote.total,total);
  const price=(await owner.query('SELECT quantity::text,unit_price::text,line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,created.body.order_id,quote.quote_revision])).rows;
  assert.equal(price.length,1);assert.equal(price[0].quantity,'1');assert.equal(price[0].line_amount,total);
 }
});

test('CA-086: trabajo sin aparato rechaza TRABAJO_VACIO sin persistir',async()=>{
 const input=body(hawley);input.works[0].lines=[];
 await reject(input,'TRABAJO_VACIO','El trabajo 1 de ortodoncia necesita al menos un aparato.');
});

test('CA-086: cantidad cero y tope configurado se rechazan sin recorte',async()=>{
 await reject(body(hawley,'0'),'CANTIDAD_INVALIDA');
 const scope='/api/v1/configuracion/ajustes/captura.cantidades',current=await http.get(admin,scope);
 assert.equal(current.status,200);const configured=await http.post(admin,scope,{expected_revision:current.body.revision,payload:{tope_por_linea:50},reason:'Límite S3 SINTÉTICO'});
 assert.equal(configured.status,200,JSON.stringify(configured.body));
 await reject(body(hawley,'51'),'CANTIDAD_INVALIDA','La cantidad máxima es 50.');
 const original=body(hawley,'50'),valid=await env.post('/api/v1/captura/ordenes',original);assert.equal(valid.status,201,JSON.stringify(valid.body));
 const saved=await env.dto(valid.body.order_id);assert.equal(saved.works[0].lines[0].quantity,'50');
 const edit=(lines)=>({...original,expected_revision:saved.revision,reason:'Edición S3 SINTÉTICA',works:[{...original.works[0],work_id:saved.works[0].work_id,lines}]});
 for(const [lines,code,message] of [
  [[], 'TRABAJO_VACIO','El trabajo 1 de ortodoncia necesita al menos un aparato.'],
  [[{...original.works[0].lines[0],quantity:'0'}],'CANTIDAD_INVALIDA',/^Cantidad de «.+»: escriba un número entero mayor que cero/],
  [[{...original.works[0].lines[0],quantity:'51'}],'CANTIDAD_INVALIDA','La cantidad máxima es 50.'],
 ]){
  const response=await env.post(`/api/v1/captura/ordenes/${valid.body.order_id}`,edit(lines));
  assert.equal(response.status,422,JSON.stringify(response.body));assert.equal(response.body.code,code);message instanceof RegExp?assert.match(response.body.message,message):assert.equal(response.body.message,message);
  const current=await env.dto(valid.body.order_id);assert.equal(current.revision,saved.revision);assert.equal(current.works[0].lines[0].quantity,'50');
 }
});
