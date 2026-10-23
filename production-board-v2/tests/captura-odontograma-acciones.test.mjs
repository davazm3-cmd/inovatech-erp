import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

let vite,ui;
before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/components/captura/OdontogramaCaptura.jsx');});
after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const value=()=>({dentition:'adulta',tooth_states:[{tooth:13,state:'ausente'}],works:[{id:id(1),lines:[{line_no:1,line_key:id(2),catalog_item_id:id(3),catalog_item_version:'1',arch:'superior',teeth:[],connectors:[],material_item_id:id(4),material_item_version:'1',restoration_kind:'definitiva'}]}]});
const catalog=[{id:id(3),category:'fija',revision:'1',definition:{display_name:'Corona zirconia SINTÉTICA',concept_class:'principal',material_mode:'pide_material',restoration_kind:'ambas'},roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]}];
const meta=uiCatalog=>uiCatalog.get(`${id(3)}/1`);

test('CA-051: Corona en 13 ausente, 14 y 15 normales aplica 2 de 3 con motivo por diente',()=>{
 const original=value(),metadata=meta(ui.catalogoEditor(catalog));
 const result=ui.aplicarSeleccionEditor(original,{workId:id(1),lineKey:id(2),teeth:[13,14,15],role:'unidad',meta:metadata});
 assert.deepEqual(result.applied,[15,14]);
 assert.deepEqual(result.rejected,[{tooth:13,reason:'El diente está ausente.'}]);
 assert.deepEqual(result.value.works[0].lines[0].teeth.map(t=>t.tooth),[15,14]);
 assert.deepEqual(original.works[0].lines[0].teeth,[]);
 assert.equal(result.value.works[0].lines[0].material_item_id,id(4));
 assert.equal(result.value.works[0].lines[0].restoration_kind,'definitiva');
});

test('CA-050/051: Copiar a 15, 16 y 13 conserva el ausente y copia color válido',()=>{
 const original=value(),metadata=meta(ui.catalogoEditor(catalog));
 original.works[0].lines[0].teeth=[{tooth:14,role:'unidad',shade_catalog:'colores',shade_code:'A2',mouth_order:1}];
 const result=ui.copiarDienteEditor(original,{workId:id(1),lineKey:id(2),source:14,destinations:[15,16,13],meta:metadata});
 assert.deepEqual(result.applied,[16,15]);
 assert.deepEqual(result.rejected,[{tooth:13,reason:'El diente está ausente.'}]);
 assert.deepEqual(result.value.works[0].lines[0].teeth.map(t=>t.tooth),[14,16,15]);
 assert.ok(result.value.works[0].lines[0].teeth.slice(1).every(t=>t.shade_code==='A2'&&t.role==='unidad'));
 assert.deepEqual(original.works[0].lines[0].teeth.map(t=>t.tooth),[14]);
});

test('CA-049/050: pantalla ofrece aplicar, copiar, zonas, limpiar y deshacer',()=>{
 const html=renderToStaticMarkup(React.createElement(ui.default,{value:value(),catalog,onChange(){}}));
 for(const label of ['Aplicar a la selección','Copiar a la selección','Seleccionar rango','Seleccionar:','Cuadrante 1','Arcada superior','Arcada inferior','Todos','Borrar selección','Deshacer acción del editor'])assert.ok(html.includes(label),label);
 assert.match(html,/Shift \+ clic o arrastre/);
 const linked=value();linked.works[0].lines[0].teeth=[{tooth:14,role:'unidad'},{tooth:15,role:'unidad'}];linked.works[0].lines[0].connectors=[{tooth_a:15,tooth_b:14}];
 const bridgeCatalog=[{...catalog[0],definition:{...catalog[0].definition,charge_unit:'unidad_puente',odontogram_color:'#123456',odontogram_symbol:'■'}}];
 const rendered=renderToStaticMarkup(React.createElement(ui.default,{value:linked,catalog:bridgeCatalog,onChange(){}}));
 assert.match(rendered,/Puente con dientes 15, 14 y conectores 15 a 14/);
 assert.match(rendered,/<line[^>]+x1="36"[^>]+x2="108"/);
});

test('David 2026-10-18: la arcada se deduce de los dientes salvo en conceptos que la eligen',()=>{
 const fija={category:'fija',charge_unit:'pieza'},con=teeth=>{const v=value();v.works[0].lines[0].arch=null;v.works[0].lines[0].teeth=teeth.map(tooth=>({tooth,role:'unidad'}));return v;};
 const arch=v=>ui.conArcadaDeducidaEditor(v,id(1),id(2),fija).works[0].lines[0].arch;
 assert.equal(arch(con([14,15])),'superior');
 assert.equal(arch(con([36])),'inferior');
 assert.equal(arch(con([14,36])),null,'dientes en las dos arcadas: sin especificar');
 assert.equal(arch(con([])),null);
 for(const m of [{category:'removible'},{category:'guardas'},{category:'ortodoncia'},{category:'fija',charge_unit:'arcada'},{category:'fija',double_arch:true}]){
  assert.equal(ui.arcadaManualEditor(m),true,JSON.stringify(m));
  const v=con([14]);assert.equal(ui.conArcadaDeducidaEditor(v,id(1),id(2),m),v,'no toca la arcada elegida a mano');}
 assert.equal(ui.arcadaManualEditor(fija),false);
});

test('decisión 6: «Quitar puente» borra la línea extra entera y vacía la principal sin perder su concepto',()=>{
 const base=value(),work=base.works[0],extraKey=id(9);
 work.lines[0].teeth=[{tooth:14,role:'pilar'},{tooth:15,role:'pontico'},{tooth:16,role:'pilar'}];
 work.lines[0].connectors=[{tooth_a:14,tooth_b:15},{tooth_a:15,tooth_b:16}];
 work.lines.push({...structuredClone(work.lines[0]),line_no:2,line_key:extraKey,teeth:[{tooth:24,role:'pilar'}],connectors:[]});
 const sinExtra=ui.quitarPuenteEditor(base,work.id,extraKey);
 assert.deepEqual(sinExtra.works[0].lines.map(l=>l.line_key),[work.lines[0].line_key]);
 const vacia=ui.quitarPuenteEditor(base,work.id,work.lines[0].line_key),principal=vacia.works[0].lines[0];
 assert.deepEqual([principal.teeth,principal.connectors],[[],[]]);
 assert.equal(principal.catalog_item_id,work.lines[0].catalog_item_id);
 assert.equal(vacia.works[0].lines.length,2);
 assert.equal(base.works[0].lines[0].teeth.length,3,'no muta el valor anterior: deshacer lo restaura');
 assert.equal(ui.quitarPuenteEditor(base,work.id,id(99)),base);
});
