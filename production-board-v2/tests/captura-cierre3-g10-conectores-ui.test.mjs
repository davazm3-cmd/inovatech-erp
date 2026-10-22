import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
let vite,ui;before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/components/captura/OdontogramaCaptura.jsx');});after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const value=()=>({dentition:'adulta',tooth_states:[],works:[{id:id(1),revision:'1',catalog_item_id:id(2),catalog_item_version:'1',lines:[{line_no:1,line_key:id(3),catalog_item_id:id(2),catalog_item_version:'1',arch:'superior',teeth:[],connectors:[]}]}]});
const catalog=[{id:id(2),category:'fija',revision:'1',definition:{version:'1',display_name:'Puente EJEMPLO',concept_class:'principal',charge_unit:'unidad_puente',material_mode:'incluye_material',restoration_kind:'definitiva'},roles:[{role:'pilar_puente',admits_normal:true,admits_implante:true,admits_ausente:false}]}];
// Decisiones 10 y 13 de David (2026-10-21): conector mayor en la línea de Removible y aviso muy visible del ajuste sin llenar.
const removible=()=>catalog.map(c=>({...c,category:'removible',definition:{...c.definition,concept_class:'principal',removable_clinical_mode:'parcial'}}));
const conectores=[{id:id(9),arch:'superior',name:'Placa EJEMPLO',active:true},{id:id(10),arch:'inferior',name:'Barra EJEMPLO',active:false}];
const render=props=>renderToStaticMarkup(React.createElement(ui.default,{value:value(),catalog:removible(),onChange(){},...props}));
test('Conector mayor: solo en Removible, opcional y sin ofrecer los inactivos',()=>{
 const con=render({conectoresMayores:conectores});assert.match(con,/Conector mayor/);assert.match(con,/Placa EJEMPLO \(superior\)/);assert.doesNotMatch(con,/Barra EJEMPLO/);assert.match(con,/<option value="" ?(selected="")?>Sin especificar/);
 assert.doesNotMatch(render({}),/Conector mayor/);
 assert.doesNotMatch(renderToStaticMarkup(React.createElement(ui.default,{value:value(),catalog,onChange(){},conectoresMayores:conectores})),/Conector mayor/);
});
test('Aviso del ajuste unilateral sin llenar: role=alert con data-capture-id, solo con removible y sin bloquear',()=>{
 const html=render({avisoUnilateralPendiente:true});assert.match(html,/role="alert"[^>]*>El laboratorio no ha llenado el ajuste|data-capture-id="captura\.odontograma-captura\.estado-05"/);
 assert.match(html,/estado-05/);assert.match(html,/role="alert"/);assert.doesNotMatch(render({avisoUnilateralPendiente:false}),/estado-05/);
 assert.doesNotMatch(renderToStaticMarkup(React.createElement(ui.default,{value:value(),catalog,onChange(){},avisoUnilateralPendiente:true})),/estado-05/);
});
