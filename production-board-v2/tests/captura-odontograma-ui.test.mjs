import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
let vite,ui;before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/components/captura/OdontogramaCaptura.jsx');});after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const value=()=>({dentition:'adulta',tooth_states:[],works:[{id:id(1),revision:'1',catalog_item_id:id(2),catalog_item_version:'1',lines:[{line_no:1,line_key:id(3),catalog_item_id:id(2),catalog_item_version:'1',arch:'superior',teeth:[],connectors:[]}]}]});
const catalog=[{id:id(2),category:'fija',revision:'1',definition:{version:'1',display_name:'Puente EJEMPLO',concept_class:'principal',charge_unit:'unidad_puente',material_mode:'incluye_material',restoration_kind:'definitiva'},roles:[{role:'pilar_puente',admits_normal:true,admits_implante:true,admits_ausente:false}]}];
test('Componente controlado: accesible, catálogo sin precio, botones no envían formularios',()=>{
 const html=renderToStaticMarkup(React.createElement(ui.default,{value:value(),catalog,onChange(){}}));
 assert.match(html,/Odontograma de captura/);assert.match(html,/Diente 11, normal/);assert.match(html,/Material incluido por el concepto/);assert.match(html,/Proponer conectores entre vecinos/);
 assert.doesNotMatch(html,/<button(?![^>]*type="button")/);assert.doesNotMatch(html,/\$0|precio_unitario|amount/);
});
test('Selección mantiene fuente y no fabrica conectores/material; quitar borra sólo referencias propias',()=>{
 const v=value(),before=structuredClone(v);let next=ui.alternarDienteEditor(v,id(1),id(3),12,'pilar_puente');next=ui.alternarDienteEditor(next,id(1),id(3),11,'pontico');next=ui.alternarDienteEditor(next,id(1),id(3),21,'pilar_puente');
 assert.deepEqual(v,before);const l=next.works[0].lines[0];assert.deepEqual(l.teeth.map(t=>[t.tooth,t.mouth_order]),[[12,1],[11,2],[21,3]]);assert.deepEqual(l.connectors,[]);assert.equal(l.material_item_id,undefined);
 const proposal=ui.proponerConectoresEditor(l);assert.deepEqual(proposal,[{tooth_a:12,tooth_b:11},{tooth_a:11,tooth_b:21}]);assert.deepEqual(l.connectors,[]);
 next.works[0].lines[0].connectors=proposal;const removed=ui.alternarDienteEditor(next,id(1),id(3),11,'pontico');assert.equal(removed.works[0].lines[0].teeth.length,2);assert.deepEqual(removed.works[0].lines[0].connectors,[]);
});
test('CA-224: el papel inicial del puente sale del estado y se puede cambiar expresamente',()=>{
 const v=value(),before=structuredClone(v),meta={charge_unit:'unidad_puente',roles:[{role:'pilar_puente',admits_normal:true,admits_ausente:false},{role:'pontico',admits_normal:true,admits_ausente:true}]};
 v.tooth_states=[{tooth:12,state:'ausente'}];const selected=ui.aplicarSeleccionEditor(v,{workId:id(1),lineKey:id(3),teeth:[13,12],role:'',meta});
 assert.deepEqual(selected.applied,[13,12]);assert.deepEqual(selected.value.works[0].lines[0].teeth.map(t=>[t.tooth,t.role,t.mouth_order]),[[13,'pilar_puente',1],[12,'pontico',2]]);
 const overridden=ui.aplicarSeleccionEditor(v,{workId:id(1),lineKey:id(3),teeth:[13],role:'pontico',meta});assert.equal(overridden.value.works[0].lines[0].teeth[0].role,'pontico');
 assert.deepEqual(v.works,before.works);
});
test('Cambiar boca comparte estado sin cambiar líneas ni inventar sistema de implante',()=>{
 const v=value();v.works[0].lines[0].teeth=[{tooth:11,role:'unidad'}];const next=ui.estadoDienteEditor(v,11,'implante');assert.deepEqual(next.tooth_states,[{tooth:11,state:'implante'}]);assert.deepEqual(next.works,v.works);assert.deepEqual(v.tooth_states,[]);
 const normal=ui.estadoDienteEditor(next,11,'normal');assert.deepEqual(normal.tooth_states,[]);assert.deepEqual(normal.works,next.works);
});
test('Mixta muestra ambos números; posición ocupada no permite temporal alternativo silencioso',()=>{
 const v=value();v.dentition='mixta';v.works[0].lines[0].teeth=[{tooth:11,role:'pilar_puente',mouth_order:1}];
 const html=renderToStaticMarkup(React.createElement(ui.default,{value:v,catalog,onChange(){}}));assert.match(html,/Diente 51, normal/);assert.match(html,/quita explícitamente sus referencias/);
 const b=html.match(/<button[^>]*aria-label="Diente 51, normal"[^>]*>/)?.[0];assert.ok(b);assert.match(b,/disabled/);
});

test('Rango de mixta nunca agrega temporal y permanente en una posición',()=>{
 const v=value();v.dentition='mixta';assert.deepEqual(ui.rangoEditor(v,53,51),[53,52,51]);assert.deepEqual(ui.rangoEditor(v,13,11),[13,12,11]);assert.deepEqual(ui.rangoEditor(v,53,11),[]);
});
