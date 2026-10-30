import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {CAMPOS_CLINICOS,TIPOS_CAPTURA} from '../shared/captura-catalogo.mjs';
import {CLAVES_FORMATO_IMPLANTE,ETIQUETAS_FORMATO_IMPLANTE} from '../shared/captura-formato-implante.mjs';
import {datosClinicosValidos} from '../shared/captura-odontograma.mjs';
import {ETIQUETAS_CAMPOS_CLINICOS} from '../shared/captura-etiquetas-clinicas.mjs';
import {htmlHojaProduccion} from '../apps/web/src/components/captura/hojaProduccion.mjs';

// CA-064 / R-64: una sola definición por tipo, la misma en alta, portal, presupuesto, edición, detalle e impresión.
let vite,ui,page;
before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/components/captura/OdontogramaCaptura.jsx');page=await vite.ssrLoadModule('/src/pages/CapturaOrdenPage.jsx');});
after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const src=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const technical=[['guarda_esquemas','plana','Plana'],['guarda_bordes','recto','Recto'],['guarda_ganchos','sin','Sin ganchos'],['guarda_niveles','alto','Alto'],['colores','A2','A2']].map(([catalog_key,code,label])=>({catalog_key,code,label,attributes:{}}));
const roles=[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}];
const guarda={id:id(1),category:'guardas',revision:'1',definition:{display_name:'Guarda SINTÉTICA',concept_class:'principal',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:true,coverages:['completa'],clinical_fields:[...CAMPOS_CLINICOS]},roles:[]};
const fija={id:id(2),category:'fija',revision:'1',definition:{display_name:'Corona SINTÉTICA',concept_class:'principal',charge_unit:'pieza',material_mode:'pide_material',restoration_kind:'ambas',allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[]},roles};
const line=(item,patch={})=>({line_no:1,line_key:id(item.id.endsWith('1')?11:12),catalog_item_id:item.id,catalog_item_version:'1',teeth:[],connectors:[],clinical_data:{},...patch});
const value=(item,patch)=>({dentition:'adulta',tooth_states:[],works:[{id:id(item.id.endsWith('1')?21:22),revision:'1',selected_type:item.category,catalog_item_id:item.id,catalog_item_version:'1',lines:[line(item,patch)]}]});
const render=(item,patch,extra={})=>renderToStaticMarkup(React.createElement(ui.default,{value:value(item,patch),catalog:[item],technicalCatalog:technical,...extra}));
const camposGuarda=['Grosor objetivo en mm','Esquema oclusal','Borde','Ganchos clínicos','Color del trabajo','Nivel de protección','Espacio interoclusal'];
const ajenosAGuarda=['Diseño bilateral','Retención de esta línea','Retención del concepto','Trabajo sobre el que actúa el servicio','Cantidad de esta línea','Material de reposición del diente'];

test('CA-064: guarda muestra exactamente los campos clínicos que declara su concepto y ningún bloque de otro tipo',()=>{
 const html=render(guarda,{arch:'superior'});
 for(const label of camposGuarda)assert.ok(html.includes(label),label);
 assert.ok(html.includes('Arcada de la línea'));
 for(const label of ajenosAGuarda)assert.ok(!html.includes(label),`guarda no debe mostrar «${label}»`);
 const soloDos=renderToStaticMarkup(React.createElement(ui.default,{value:value(guarda),catalog:[{...guarda,definition:{...guarda.definition,clinical_fields:['borde','grosor']}}],technicalCatalog:technical}));
 for(const label of ['Borde','Grosor objetivo en mm'])assert.ok(soloDos.includes(label));
 for(const label of camposGuarda.filter(l=>!['Borde','Grosor objetivo en mm'].includes(l)))assert.ok(!soloDos.includes(label),`no declarado: ${label}`);
});

test('CA-064: fija no muestra campos propios de guarda y sí el bloque de su tipo',()=>{
 const html=render(fija,{});
 for(const label of camposGuarda)assert.ok(!html.includes(label),`fija no debe mostrar «${label}»`);
 assert.ok(!html.includes('Excepción de guarda'));
 assert.ok(!html.includes('Arcada de la línea'),'en fija la arcada se deduce de los dientes (David, 2026-10-18)');
});

test('CA-064: alta, portal, presupuesto y edición montan los mismos componentes con la misma definición (contexto no cambia los campos)',()=>{
 const alta=render(guarda,{arch:'superior'},{contextId:id(90),customerId:id(91)});
 const portal=render(guarda,{arch:'superior'},{contextId:id(92),customerId:id(91),disabled:false});
 const edicion=render(guarda,{arch:'superior'},{contextId:id(90),customerId:id(91),maximoPorLinea:50,cantidadesSinCambio:new Set()});
 const campos=h=>[...h.matchAll(/data-capture-id="([^"]+)"/g)].map(m=>m[1]).sort();
 assert.deepEqual(campos(portal),campos(alta));assert.deepEqual(campos(edicion),campos(alta));
 const p=src('apps/web/src/pages/CapturaOrdenPage.jsx'),app=src('apps/web/src/App.jsx'),ordenes=src('apps/web/src/pages/OrdenesCapturaPage.jsx');
 // Captura simplificada (David, 2026-10-30): cada trabajo se edita con TrabajoCapturaSimple, montado en un solo lugar.
 for(const tag of ['<TrabajoCapturaSimple','<EdicionPublicaOrdenPanel','<ImpresionOrdenPanel'])assert.equal(p.split(tag).length-1,1,`${tag} se monta una sola vez`);
 assert.equal((app.match(/element=\{<Ordenes \/>\}/g)||[]).length,2,'alta (/ordenes) y detalle (/ordenes/:id) usan la misma página');
 assert.equal((ordenes.match(/<CapturaOrdenPage \/>/g)||[]).length,1,'que monta la Captura una sola vez');
});

test('CA-064: la edición devuelve al servidor todo campo visible de guarda (ida y vuelta de formulario a payload)',()=>{
 const clinical={grosor:'2.5',esquema_oclusal:{catalog_key:'guarda_esquemas',code:'plana'},borde:{catalog_key:'guarda_bordes',code:'otro',other:'Borde SINTÉTICO'},ganchos:{catalog_key:'guarda_ganchos',code:'sin'},color:{catalog_key:'colores',code:'A2'},nivel_proteccion:{catalog_key:'guarda_niveles',code:'alto'},espacio_interoclusal:'Nota SINTÉTICA'};
 const l=line(guarda,{arch:'superior',coverage:'completa',clinical_data:clinical,teeth:[{tooth:16,role:null,mouth_order:1,shade_catalog:'colores',shade_code:'A2',tooth_mark:'otro',mark_text:'Excepción SINTÉTICA'}]});
 const order={customer_id:id(91),header:{patient_reference:'Paciente SINTÉTICO',requesting_dentist_id:id(3),dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},tooth_states:[],sent_items:[],works:[{work_id:id(5),client_work_key:id(5),work_revision:'1',category:'guardas',catalog_item_id:guarda.id,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,planned_proofs:[],lines:[l]}]};
 const form=page.formularioDesdeOrdenCaptura(structuredClone(order)),body=page.payloadCaptura(form,id(90),id(91));
 assert.deepEqual(body.works[0].lines,[l]);
 assert.equal(body.works[0].selected_type,'guardas');
 assert.ok(datosClinicosValidos(body.works[0].lines[0].clinical_data,guarda.definition));
 assert.ok(!datosClinicosValidos({...clinical,grosor:'2.5'},{clinical_fields:['borde']}),'campo no declarado por el concepto se rechaza');
});

test('CA-064: las tres listas de campos clínicos (contrato, editor, impresión) coinciden para guarda',()=>{
 const html=render(guarda,{arch:'superior'});
 const visibles=camposGuarda.filter(l=>html.includes(l));
 // Los 12 campos del formato sobre implante (respuesta 4 del cuestionario, David 2026-10-22) los ofrece el concepto que los pide, no la guarda.
 assert.equal(visibles.length,CAMPOS_CLINICOS.length-CLAVES_FORMATO_IMPLANTE.length,'el editor ofrece un campo por cada campo del contrato de guarda');
 const clinical_data={grosor:'2.5',esquema_oclusal:'Plana',borde:'Recto',ganchos:'Sin ganchos',color:'A2',nivel_proteccion:'Alto',espacio_interoclusal:'Nota SINTÉTICA'};
 const doc={folio:'O-1',patient:'P',identity:{},sent_items:[],scan_links:[],works:[{work_id:'w',name:'Guarda SINTÉTICA',quantity:'1',urgent:false,lines:[{concept:'Guarda SINTÉTICA',arch:'superior',coverage:'completa',clinical_data,teeth:[{tooth:16,role:null,warning:'Excepción SINTÉTICA'}],connectors:[]}],proofs:[]}]};
 const out=htmlHojaProduccion(doc,{printedAt:'hoy'});
 for(const [k,v] of Object.entries(clinical_data))assert.ok(out.includes(v),`la impresión muestra ${k}`);
 for(const label of camposGuarda)assert.ok(out.includes(`<strong>${label}:`),label);
 for(const label of ['Diseño bilateral','Retención','Arcada deducida','Trabajo original','Aparato externo','Material de reposición'])assert.ok(!out.includes(`<strong>${label}:`),`la hoja de guarda no imprime «${label}»`);
 for(const k of CAMPOS_CLINICOS.filter(k=>!CLAVES_FORMATO_IMPLANTE.includes(k)))assert.ok(Object.hasOwn(clinical_data,k),`el contrato incluye ${k}`);
});

test('CA-064: la impresión no despacha por tipo; imprime solo lo capturado, igual para guarda y fija',()=>{
 for(const f of ['apps/web/src/components/captura/hojaProduccion.mjs','apps/web/src/components/captura/odontogramaImpresion.mjs'])assert.doesNotMatch(src(f),/category|guardas|['"]fija['"]/,f);
 const base=type=>({folio:'O-2',patient:'P',identity:{},sent_items:[],scan_links:[],works:[{work_id:'w',name:type,quantity:'1',urgent:false,lines:[{concept:type,arch:'inferior',clinical_data:{},teeth:[],connectors:[]}],proofs:[]}]});
 const g=htmlHojaProduccion(base('Guarda'),{printedAt:'hoy'}),f=htmlHojaProduccion(base('Corona'),{printedAt:'hoy'});
 assert.equal(g.replaceAll('Guarda','X'),f.replaceAll('Corona','X'));
 for(const label of ['Esquema oclusal','Borde','Ganchos','Nivel de protección','Espacio interoclusal'])assert.ok(!g.includes(label)&&!f.includes(label));
 assert.deepEqual(TIPOS_CAPTURA,['fija','removible','implante','ortodoncia','guardas','servicios']);
});

test('CA-064: una sola fuente de etiquetas clínicas; editor e impresión muestran las mismas, campo por campo',()=>{
 assert.deepEqual(Object.keys(ETIQUETAS_CAMPOS_CLINICOS),[...CAMPOS_CLINICOS]);
 assert.deepEqual(Object.values(ETIQUETAS_CAMPOS_CLINICOS),[...camposGuarda,...Object.values(ETIQUETAS_FORMATO_IMPLANTE)]);
 for(const f of ['apps/web/src/components/captura/OdontogramaCaptura.jsx','apps/web/src/components/captura/hojaProduccion.mjs']){const t=src(f);
  assert.match(t,/shared\/captura-etiquetas-clinicas\.mjs/,f);assert.ok(!/Grosor objetivo en mm|Ganchos clínicos|Esquema oclusal|Nivel de protección/.test(t),`${f} no duplica etiquetas`);}
 const html=render(guarda,{arch:'superior'});
 const clinical_data={grosor:'2.5',esquema_oclusal:'Plana',borde:'Recto',ganchos:'Sin ganchos',color:'A2',nivel_proteccion:'Alto',espacio_interoclusal:'Nota SINTÉTICA'};
 const out=htmlHojaProduccion({folio:'O-3',patient:'P',identity:{},sent_items:[],scan_links:[],works:[{work_id:'w',name:'G',quantity:'1',urgent:false,lines:[{concept:'G',arch:'superior',clinical_data,teeth:[],connectors:[]}],proofs:[]}]},{printedAt:'hoy'});
 for(const [k,label] of Object.entries(ETIQUETAS_CAMPOS_CLINICOS).filter(([k])=>!CLAVES_FORMATO_IMPLANTE.includes(k))){assert.ok(html.includes(label),`editor: ${k}`);assert.ok(out.includes(`<strong>${label}:</strong>`),`impresión: ${k}`);}
});
