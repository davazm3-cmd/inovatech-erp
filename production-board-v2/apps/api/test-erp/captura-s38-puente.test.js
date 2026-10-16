import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,definicionSonda,conceptoSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
import{validarCapturaOdontograma}from'../../../shared/captura-odontograma.mjs';
// CA-217 / R-217 / V-121: un puente sin pilar da la misma respuesta (estado, código y texto) por pantalla y por API.
// Texto: «pilar de puente» (CA-010/R-10 prohíbe «pilar» a secas; V-121 literal lo trae a secas: decisión pendiente de David).
// La pantalla usa validarCapturaOdontograma (shared); aquí se compara contra lo que devuelve el POST directo. Fixtures SINTÉTICO.
let app,env,bridge,def;
const roles=[{role:'pilar_puente',admits_normal:true,admits_ausente:false,admits_implante:true},{role:'pontico',admits_normal:true,admits_ausente:true,admits_implante:true}];
before(async()=>{app=await nuevaApp({dispatcher:false});env=await prepararContextoSondas(cliente(app),await sesion('admin'));
 def=definicionSonda({display_name:'Puente de ensayo CA-217 SINTÉTICO',charge_unit:'papel_puente',implant_data_policy:'aviso',roles});
 bridge=await conceptoSonda(env,def,{prices:{pilar_puente:'1000.00',pontico:'800.00'}});
});after(async()=>{await app?.close();await owner.end();});
const conteo=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
test('CA-217: puente 35-36 sin pilar, por API directa, da 422 PUENTE_SIN_PILAR con el texto vigente (CA-010 manda sobre V-121) y el mismo que la función de la pantalla',async()=>{
 const teeth=[{tooth:35,role:'pontico',mouth_order:1},{tooth:36,role:'pontico',mouth_order:2}];
 const line=lineaSonda(bridge,{arch:'inferior',teeth,connectors:[{tooth_a:35,tooth_b:36}]});
 const works=[trabajoSonda(bridge,line)],body=cuerpoSonda(env,works,{states:[{tooth:35,state:'ausente'},{tooth:36,state:'ausente'}]});
 const antes=await conteo(),r=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PUENTE_SIN_PILAR');
 const texto='El puente 35-36 no tiene pilar de puente. Marque al menos un diente o un implante como pilar de puente.';
 assert.equal(r.body.message,texto);
 const api=r.body.work_errors.find(e=>e.codigo==='PUENTE_SIN_PILAR');assert.ok(api,JSON.stringify(r.body));assert.equal(api.mensaje,texto);
 // Pantalla: la misma función compartida, con el mismo cuerpo y los metadatos del concepto.
 const meta={...def,roles};
 const pantalla=validarCapturaOdontograma({dentition:body.header?.dentition??'adulta',tooth_states:body.tooth_states??[{tooth:35,state:'ausente'},{tooth:36,state:'ausente'}],
  works:[{id:randomUUID(),revision:'1',catalog_item_id:bridge.id,catalog_item_version:bridge.revision,lines:[line]}]},new Map([[`${bridge.id}/${bridge.revision}`,meta]]));
 const ui=pantalla.errors.find(e=>e.codigo==='PUENTE_SIN_PILAR');assert.ok(ui,JSON.stringify(pantalla.errors));
 assert.equal(ui.mensaje,api.mensaje);assert.equal(ui.mensaje,texto);
 assert.equal(await conteo(),antes);
});
