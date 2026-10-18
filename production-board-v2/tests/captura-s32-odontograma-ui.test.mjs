import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

let vite,ui;
test.before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/components/captura/OdontogramaCaptura.jsx');});
test.after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const base=(dentition,teeth=[])=>({dentition,tooth_states:[],works:[{id:id(1),lines:[{line_no:1,line_key:id(2),catalog_item_id:id(3),catalog_item_version:'1',teeth,connectors:[]}]}]});

test('CA-053: cuadrante 1, arcada superior y todos en adulta',()=>{
 assert.deepEqual(ui.zonaEditor('adulta',{tipo:'cuadrante',cuadrante:1}),[18,17,16,15,14,13,12,11]);
 assert.equal(ui.zonaEditor('adulta',{tipo:'arcada',arcada:'superior'}).length,16);
 assert.equal(ui.zonaEditor('adulta',{tipo:'todos'}).length,32);
});

test('CA-053: en mixta toma el diente elegido en cada posición; infantil solo temporales',()=>{
 assert.deepEqual(ui.zonaEditor('mixta',{tipo:'cuadrante',cuadrante:1},[16,11]),[16,11]);
 assert.deepEqual(ui.zonaEditor('mixta',{tipo:'todos'},[]),[]);
 assert.ok(ui.zonaEditor('infantil',{tipo:'todos'}).every(n=>n>50));
 assert.deepEqual(ui.cuadrantesDenticion('adulta'),[1,2,3,4]);
 assert.deepEqual(ui.cuadrantesDenticion('infantil'),[5,6,7,8]);
});

test('CA-052: rango 13 a 23 sigue la línea media; 13 a 33 no salta de arcada; infantil solo temporales',()=>{
 assert.deepEqual(ui.rangoEditor(base('adulta'),13,23),[13,12,11,21,22,23]);
 assert.deepEqual(ui.rangoEditor(base('adulta'),13,33),[]);
 assert.deepEqual(ui.rangoEditor(base('infantil'),13,23),[]);
 assert.deepEqual(ui.rangoEditor(base('infantil'),55,65),[55,54,53,52,51,61,62,63,64,65]);
});

test('CA-048: el diente muestra que falta el material y el tipo de póntico, y ningún texto dice «pilar» a secas',()=>{
 const meta={material_mode:'pide_material'};
 const line={teeth:[{tooth:14,role:'pontico'}]};
 assert.deepEqual(ui.faltantesDienteEditor(meta,line,14),['falta material','falta tipo de póntico']);
 assert.deepEqual(ui.faltantesDienteEditor(meta,{material_item_id:id(4),teeth:[{tooth:14,role:'pontico',pontic_type:'anatomico'}]},14),[]);
 const catalog=[{id:id(3),category:'fija',revision:'1',definition:{display_name:'Puente SINTÉTICO',concept_class:'principal',material_mode:'pide_material',restoration_kind:'definitiva',odontogram_symbol:'■',odontogram_color:'#123456'},roles:[]}];
 const html=renderToStaticMarkup(React.createElement(ui.default,{value:base('adulta',[{tooth:14,role:'pilar_puente'}]),catalog,onChange(){}}));
 assert.match(html,/Diente 14, normal, en línea activa, falta material/);
 assert.match(html,/Falta material/);
 assert.doesNotMatch(html.replace(/<[^>]+>/g,' '),/\b[Pp]ilar(?! (de|del))/);
 for(const label of ['Cuadrante 1','Cuadrante 4','Arcada superior','Arcada inferior','Todos','Aplicar a la selección'])assert.ok(html.includes(label),label);
});
