import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararParidad70} from './captura-paridad-clinica-api-70-fixture.mjs';
import {casosReferencia,sourceConcept} from './captura-paridad-clinica-api-70-casos.mjs';
import {conceptoSonda,definicionSonda,lineaSonda,trabajoSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,fixture;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);fixture=await prepararParidad70(http,await sesion('admin'),await sesion('logistica'));});
after(async()=>{await app?.close();await owner.end();});

test('CA-085: ajuste en guarda, modelo en Servicios y gancho cobrado por el 17',async()=>{
 const original=casosReferencia.find(c=>c.id==='CASO-046');assert.ok(original);
 const source={...original,trabajo:{...original.trabajo,arcada:'ambas',material_base_inferior:structuredClone(original.trabajo.material_base)}};
 const {env,body}=await fixture.bodyFor(source);assert.deepEqual(body.works.map(w=>w.lines[0].arch),['superior','inferior']);
 const adjustment=await conceptoSonda(env,definicionSonda({category:'guardas',concept_class:'extra',display_name:'Ajuste de guarda CA-085 SINTÉTICO',charge_unit:'aparato',material_mode:'no_aplica',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,roles:[]}),{prices:{unico:`${sourceConcept('ajuste_guarda').precio}.00`}});
 const clasp=await conceptoSonda(env,definicionSonda({category:'guardas',concept_class:'extra',display_name:'Gancho de guarda CA-085 SINTÉTICO',charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]}),{prices:{unico:'100.00'}});
 const model=await conceptoSonda(env,definicionSonda({category:'servicios',service_group:'digital',display_name:'Modelo impreso CA-085 SINTÉTICO',charge_unit:'arcada',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}),{prices:{unico:`${sourceConcept('modelo_impreso','oclusal').precio}.00`}});
 const sent=await env.post('/api/v1/configuracion/catalogos/elementos_enviados',{code:'ca085-servicio',label:'Elemento SINTÉTICO para Guardas y Servicios CA-085',description:null,attributes:{tipos_trabajo:['guardas','servicios'],avisar_si_falta_en:[]}});
 assert.equal(sent.status,201,JSON.stringify(sent.body));
 body.works[0].lines.push(lineaSonda(adjustment,{line_no:2,arch:'superior',quantity:'1'}));
 body.works[0].lines.push(lineaSonda(clasp,{line_no:3,arch:'superior',teeth:[{tooth:17,role:'unidad'}]}));
 const service=trabajoSonda(model,lineaSonda(model,{arch:'inferior'}));service.selected_type='servicios';body.works.push(service);
 const created=await env.post('/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));
 const order=await env.dto(created.body.order_id);assert.equal(order.works.length,3);
 assert.deepEqual(order.works.map(w=>w.lines[0].arch),['superior','inferior','inferior']);
 assert.equal(order.works[0].lines[1].catalog_item_id,adjustment.id);
 assert.equal(order.works[0].lines[2].catalog_item_id,clasp.id);
 assert.deepEqual(order.works[0].lines[2].teeth.map(t=>t.tooth),[17]);
 assert.equal(order.works[2].selected_type,'servicios');assert.equal(order.works[2].lines[0].catalog_item_id,model.id);
 const quote=await env.post(`/api/v1/captura/ordenes/${created.body.order_id}/cotizacion`,{context_id:env.context,expected_revision:order.admin_revision,kind:'guardada',reason:null});
 assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,'4300.00');
 const lines=(await owner.query('SELECT work_id,work_line_key,quantity::text,line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,created.body.order_id,quote.body.quote_revision])).rows;
 assert.equal(lines.length,5);assert.deepEqual(new Set(lines.map(l=>l.work_id)),new Set(created.body.works.map(w=>w.work_id)));
 const forLine=key=>lines.find(l=>l.work_line_key===key);
 assert.equal(forLine(body.works[0].lines[1].line_key).quantity,'1');assert.equal(forLine(body.works[0].lines[1].line_key).line_amount,'250.00');
 assert.equal(forLine(body.works[0].lines[2].line_key).quantity,'1');assert.equal(forLine(body.works[0].lines[2].line_key).line_amount,'100.00');
 assert.equal(forLine(service.lines[0].line_key).quantity,'1');assert.equal(forLine(service.lines[0].line_key).line_amount,'350.00');
});

test('CA-085: gancho en el 37 no se guarda en la guarda superior',async()=>{
 const original=casosReferencia.find(c=>c.id==='CASO-046');assert.ok(original);
 const {env,body}=await fixture.bodyFor(original);
 const clasp=await conceptoSonda(env,definicionSonda({category:'guardas',concept_class:'extra',display_name:'Gancho guardia CA-085 SINTÉTICO',charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]}));
 body.works[0].lines.push(lineaSonda(clasp,{line_no:2,arch:'superior',teeth:[{tooth:37,role:'unidad'}]}));
 const beforeCount=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 const rejected=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(rejected.status,422,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'DIENTE_FUERA_DE_ARCADA');
 assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,beforeCount);
});
