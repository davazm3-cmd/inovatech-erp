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

import {seleccionarCuadrante,arcadaFDI,dientesDenticion} from '../shared/captura-odontograma.mjs';
const W=id(1),L=id(2),metadata=()=>meta(ui.catalogoEditor(catalog));
const aplicar=(v,teeth)=>ui.aplicarSeleccionEditor(v,{workId:W,lineKey:L,teeth,role:'unidad',meta:metadata()});

// Las vías de zona (cuadrante, arcada, todos) arman la lista dentro del componente (OdontogramaCaptura.jsx, botones «Seleccionar …»);
// la lógica pura solo expone rangoEditor y seleccionarCuadrante. Aquí se arma la lista igual que el componente y se aplica con la función pura.
const vias={
 rango:v=>ui.rangoEditor(v,15,11),
 cuadrante:v=>seleccionarCuadrante(1,v.dentition),
 arcada:v=>dientesDenticion(v.dentition).filter(n=>arcadaFDI(n)==='superior'),
 todos:v=>dientesDenticion(v.dentition),
};
for(const [via,lista] of Object.entries(vias))test(`CA-051/V-127: ${via} informa los rechazados con motivo, nunca en silencio`,()=>{
 const v=value();v.tooth_states.push({tooth:12,state:'implante'});
 const teeth=lista(v);
 assert.ok(teeth.includes(13)&&teeth.includes(12),'la vía incluye el 13 ausente y el 12 implante');
 const r=aplicar(v,teeth);
 assert.deepEqual(r.rejected.map(x=>x.tooth).sort(),[12,13]);
 assert.equal(r.rejected.find(x=>x.tooth===13).reason,'El diente está ausente.');
 assert.equal(r.rejected.find(x=>x.tooth===12).reason,'El concepto no admite implante.');
 assert.equal(r.applied.length+r.rejected.length,teeth.length);
 const aviso=ui.avisoAplicacionEditor('Corona zirconia SINTÉTICA',r.applied.length,teeth.length,r.rejected);
 const lineas=aviso.split('\n');
 assert.equal(lineas[0],`Se aplicó «Corona zirconia SINTÉTICA» a ${r.applied.length} de ${teeth.length} dientes.`);
 assert.equal(lineas.length,3);
 assert.ok(lineas.includes('No se aplicó a: 13: El diente está ausente.'));
 assert.ok(lineas.includes('No se aplicó a: 12: El concepto no admite implante.'));
});

test('V-127: texto literal del aviso de CA-051 (13 ausente, 14 y 15)',()=>{
 const r=aplicar(value(),[13,14,15]);
 assert.equal(ui.avisoAplicacionEditor('Corona',r.applied.length,3,r.rejected),'Se aplicó «Corona» a 2 de 3 dientes.\nNo se aplicó a: 13: El diente está ausente.');
 assert.equal(ui.avisoAplicacionEditor('Corona',3,3,[]),'Se aplicó «Corona» a 3 de 3 dientes.');
});

test('CA-054: copiar de 14 a 15, 16 y 13 deja el 13 ausente sin cambio, copia póntico y pilar y no copia estado de boca',()=>{
 const v=value();v.tooth_states.push({tooth:14,state:'implante'});
 v.works[0].lines[0].teeth=[{tooth:14,role:'unidad',mouth_order:1,shade_catalog:'colores',shade_code:'A2',pontic_type:'ovoide',abutment_type:'inlay'}];
 const antes=structuredClone(v);
 const r=ui.copiarDienteEditor(v,{workId:W,lineKey:L,source:14,destinations:[15,16,13],meta:metadata()});
 assert.deepEqual(r.rejected,[{tooth:13,reason:'El diente está ausente.'}]);
 assert.deepEqual([...r.applied].sort(),[15,16]);
 const out=r.value.works[0].lines[0].teeth;
 assert.ok(!out.some(t=>t.tooth===13));
 assert.deepEqual(r.value.tooth_states.find(s=>s.tooth===13),{tooth:13,state:'ausente'});
 for(const n of [15,16]){const t=out.find(x=>x.tooth===n);assert.equal(t.pontic_type,'ovoide');assert.equal(t.abutment_type,'inlay');assert.equal(t.shade_code,'A2');}
 assert.deepEqual(r.value.tooth_states,antes.tooth_states,'copiar no cambia tooth_states (no copia el estado de la boca)');
 assert.ok(!r.value.tooth_states.some(s=>[15,16].includes(s.tooth)));
 assert.deepEqual(v,antes,'la entrada no se muta');
 const aviso=ui.avisoAplicacionEditor('Corona zirconia SINTÉTICA',r.applied.length,3,r.rejected);
 assert.equal(aviso,'Se aplicó «Corona zirconia SINTÉTICA» a 2 de 3 dientes.\nNo se aplicó a: 13: El diente está ausente.');
});
