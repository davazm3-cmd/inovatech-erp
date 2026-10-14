import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import {cambiarLineaClinica,cambiarDienteClinico,paresConectoresClinicos,erroresLineasCambioProductivo} from '../apps/web/src/components/captura/cambioProductivoClinico.mjs';

let vite,Editor;before(async()=>{vite=await createServer({configFile:false,root:'apps/web',plugins:[react()],resolve:{alias:{'@':path.resolve('apps/web/src')}},optimizeDeps:{noDiscovery:true,entries:[]},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});Editor=(await vite.ssrLoadModule('/src/components/captura/LineasClinicasCambioProductivo.jsx')).default;});after(async()=>vite?.close());

const id=n=>`${String(n).padStart(8,'0')}-0000-4000-8000-000000000000`;
const fixture=()=>({catalog_item_id:id(1),catalog_item_version:'1',quantity:'1',urgent:false,lines:[{
 line_key:id(2),line_no:1,catalog_item_id:id(1),catalog_item_version:'1',material_item_id:id(3),material_item_version:'1',arch:'superior',quantity:null,retention:'cementada',clinical_data:{},
 teeth:[{tooth:12,role:'pilar_puente',mouth_order:1},{tooth:11,role:'pontico',mouth_order:2}],connectors:[{tooth_a:12,tooth_b:11}],
}]});
const catalog=new Map([[`${id(1)}/1`,{clinical_fields:['grosor','esquema_oclusal']}]]) ;

test('cambio clínico permitido conserva papel, material, cantidad y concepto congelados',()=>{
 const work=fixture(),before=structuredClone(work);
 let lines=cambiarLineaClinica(work.lines,id(2),line=>{line.retention='atornillada_directa';line.clinical_data={grosor:'1.5',esquema_oclusal:{catalog_key:'guarda_esquemas',code:'otro',other:'Diseño sintético'}};});
 lines=cambiarDienteClinico(lines,id(2),11,tooth=>{tooth.tooth_mark='se_extraera';tooth.mark_text='Indicación sintética';tooth.pontic_type='reducido';});
 assert.deepEqual(erroresLineasCambioProductivo(work,lines,catalog),[]);
 assert.deepEqual(work,before);
 assert.deepEqual(lines[0].teeth.map(t=>t.role),['pilar_puente','pontico']);
 assert.equal(lines[0].material_item_id,id(3));
});

test('validación local bloquea papel, material, cantidad, arcada, concepto y dientes',()=>{
 const mutations=[line=>{line.teeth[0].role='unidad';},line=>{line.material_item_id=id(4);},line=>{line.quantity='2';},line=>{line.arch='inferior';},line=>{line.catalog_item_id=id(5);},line=>{line.teeth.pop();}];
 for(const mutate of mutations){const work=fixture(),lines=structuredClone(work.lines);mutate(lines[0]);assert.match(erroresLineasCambioProductivo(work,lines,catalog)[0],/cotizada/);}
});

test('conectores solamente entre vecinos; Otros y motivo respetan longitud Unicode',()=>{
 const work=fixture();assert.deepEqual(paresConectoresClinicos(work.lines[0]),[{tooth_a:12,tooth_b:11}]);
 const lines=structuredClone(work.lines);lines[0].connectors=[{tooth_a:11,tooth_b:12}];assert.match(erroresLineasCambioProductivo(work,lines,catalog).join(' '),/conector/);
 lines[0].connectors=work.lines[0].connectors;lines[0].teeth[1].tooth_mark='otro';assert.match(erroresLineasCambioProductivo(work,lines,catalog).join(' '),/motivo/);
 lines[0].teeth[1].mark_text='🙂'.repeat(501);assert.match(erroresLineasCambioProductivo(work,lines,catalog).join(' '),/500/);
 lines[0].teeth[1].mark_text='Aprobado';lines[0].teeth[1].shade_other='🙂'.repeat(101);assert.match(erroresLineasCambioProductivo(work,lines,catalog).join(' '),/100/);
});

test('panel permite retención, datos clínicos, conectores y color; papel y material son lectura',()=>{
 const work=fixture(),items=[{id:id(1),revision:'1',definition:{display_name:'Puente sintético',category:'implante',clinical_fields:['grosor','esquema_oclusal'],coverages:['completa']}}];
 const html=renderToStaticMarkup(React.createElement(Editor,{lines:work.lines,catalog:items,technicalCatalog:[{catalog_key:'guarda_esquemas',code:'simple',label:'Simple'},{catalog_key:'colores',code:'a1',label:'A1'}],onChange(){}}));
 for(const label of ['Retención de la línea','Cobertura clínica','Grosor objetivo','Esquema oclusal','Conector 12–11','Marca clínica','Color del diente','Pilar de puente','Póntico'])assert.ok(html.includes(label),label);
 assert.ok(!html.includes('Papel del diente'));
 assert.ok(!html.includes('Material de esta línea'));
 assert.ok(!html.includes('Cantidad de esta línea'));
 assert.match(html,/siguen congelados por la cotización/);
});
