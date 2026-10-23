import{before,after,test}from'node:test';import assert from'node:assert/strict';import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';import{prepararContextoSondas,definicionSonda,conceptoSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
// CA-056 / R-56 / V-129: tipo de pilar (corona_completa | cofia) por diente; solo en pilar de puente; no cambia el precio.
let app,env,bridge;
const roles=[{role:'pilar_puente',admits_normal:true,admits_ausente:false,admits_implante:true},{role:'pontico',admits_normal:true,admits_ausente:true,admits_implante:true}];
before(async()=>{app=await nuevaApp({dispatcher:false});env=await prepararContextoSondas(cliente(app),await sesion('admin'));
 bridge=await conceptoSonda(env,definicionSonda({display_name:'Puente de ensayo CA-056 SINTÉTICO',charge_unit:'papel_puente',implant_data_policy:'aviso',roles}),{prices:{pilar_puente:'1000.00',pontico:'800.00'}});
});after(async()=>{await app?.close();await owner.end();});
const conteo=async()=>{const q=t=>owner.query(`SELECT count(*)::int n FROM ${t} WHERE laboratory_id=$1`,[config.labId]).then(r=>r.rows[0].n);return{orders:await q('orders'),works:await q('works'),lines:await q('work_lines'),teeth:await q('work_line_teeth')};};
function cuerpo(pilar35,ponticoPatch={}){
 const teeth=[{tooth:35,role:'pilar_puente',mouth_order:1,...(pilar35===undefined?{}:{abutment_type:pilar35})},{tooth:36,role:'pontico',mouth_order:2,...ponticoPatch},{tooth:37,role:'pilar_puente',mouth_order:3}];
 const line=lineaSonda(bridge,{arch:'inferior',teeth,connectors:[{tooth_a:35,tooth_b:36},{tooth_a:36,tooth_b:37}]});
 return cuerpoSonda(env,[trabajoSonda(bridge,line)],{states:[{tooth:36,state:'ausente'}]});}
async function guardarYCotizar(pilar35){
 const r=await env.post('/api/v1/captura/ordenes',cuerpo(pilar35));assert.equal(r.status,201,JSON.stringify(r.body));
 const quote=await cotizarSonda(env,r.body.order_id);
 const lines=(await owner.query('SELECT quantity::text,unit_price::text,line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY unit_price,line_amount,quantity',[config.labId,r.body.order_id,quote.quote_revision])).rows;
 const tooth35=(await env.dto(r.body.order_id)).works[0].lines[0].teeth.find(t=>t.tooth===35);
 return{id:r.body.order_id,total:quote.total,lines,abutment:tooth35.abutment_type};}
test('CA-056: pilar sin tipo, cofia y corona_completa dan el mismo total y las mismas líneas de cobro; el tipo se guarda en el diente',async()=>{
 const sin=await guardarYCotizar(undefined),cofia=await guardarYCotizar('cofia'),corona=await guardarYCotizar('corona_completa');
 assert.equal(sin.abutment,null);assert.equal(cofia.abutment,'cofia');assert.equal(corona.abutment,'corona_completa');
 assert.ok(sin.lines.length>0);assert.equal(cofia.total,sin.total);assert.equal(corona.total,sin.total);
 assert.deepEqual(cofia.lines,sin.lines);assert.deepEqual(corona.lines,sin.lines);
 const col=(await owner.query('SELECT abutment_type FROM work_line_teeth t JOIN work_lines l USING(laboratory_id,work_id,work_revision,line_no) WHERE t.laboratory_id=$1 AND l.order_id=$2 AND t.tooth=35',[config.labId,cofia.id])).rows;
 assert.deepEqual(col.map(r=>r.abutment_type),['cofia']);
});
test('CA-056/V-129: «cofia» en un póntico se rechaza con 422 ATRIBUTO_NO_APLICA y no se crea ni cambia nada',async()=>{
 const antes=await conteo(),r=await env.post('/api/v1/captura/ordenes',cuerpo('cofia',{abutment_type:'cofia'}));
 assert.equal(r.status,422,JSON.stringify(r.body));
 assert.equal(r.body.code,'ATRIBUTO_NO_APLICA');assert.ok(r.body.work_errors.some(e=>e.codigo==='ATRIBUTO_NO_APLICA'&&e.diente===36),JSON.stringify(r.body));
 assert.deepEqual(await conteo(),antes);
});
