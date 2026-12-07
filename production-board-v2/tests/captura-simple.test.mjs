import {test} from 'node:test';import assert from 'node:assert/strict';
import {arcadasCaptura,modoToqueCaptura,tocarDienteCaptura,fijarRetencionCaptura,pideRetencionCaptura,fijarArcadaCaptura,estadosBocaCaptura,choquesBocaCaptura,fijarRequierePruebasCaptura,textoPruebasCaptura,numeroPruebasCaptura,erroresPruebasSimplesCaptura,marcarEnviadoCaptura,repartirEnviadosCaptura,pruebasDelTrabajoCaptura,ajustarPruebasAlMaterialCaptura,cobrarPruebasCaptura,pideCantidadCaptura,fijarCantidadCaptura,avisoAmbasCaptura} from '../apps/web/src/components/captura/capturaSimple.mjs';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const rol=(role,n,a,i)=>({role,admits_normal:n,admits_ausente:a,admits_implante:i});
const corona={id:'c',category:'fija',definition:{display_name:'Zirconio · unidad monolítica',concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',roles:[rol('unidad',true,false,false)]}};
const coronaImp={id:'ci',category:'implante',definition:{display_name:'Zirconio · corona sobre implantes',concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',implant_data_policy:'aviso',roles:[rol('unidad',false,false,true)]}};
const barras={id:'bb',category:'barras',definition:{display_name:'Barra sobre implantes (All on X)',concept_class:'principal',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'definitiva',roles:[rol('anclaje_componente',false,false,true)],cells:[]}};
const barra={id:'b',category:'implante',definition:{display_name:'Barra',concept_class:'principal',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'definitiva',implant_data_policy:'aviso',roles:[rol('anclaje_componente',false,false,true),rol('diente_repuesto',false,true,false)]}};
const placa={id:'p',category:'removible',definition:{display_name:'Placa bilateral',concept_class:'principal',charge_unit:'protesis',material_mode:'incluye_material',restoration_kind:'definitiva',roles:[rol('diente_repuesto',false,true,false),rol('pilar_removible',true,false,false)]}};
const total={id:'t',category:'removible',definition:{display_name:'Placa total',concept_class:'principal',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'definitiva',roles:[rol('diente_repuesto',false,true,false)]}};
const trabajo=(id,item)=>({id,category:item.category,catalog_item_id:item.id,lines:[{line_key:`${id}-l`,line_no:1,catalog_item_id:item.id,teeth:[],connectors:[]}]});
const form=(...works)=>({header:{dentition:'adulta'},tooth_states:[],sent_items:[],works});
const catalogo=[corona,coronaImp,barra,placa,total];

test('El tipo y el concepto deciden qué hace cada toque',()=>{
 assert.deepEqual([corona,coronaImp,barra,placa,total].map(modoToqueCaptura),['unidad','implante','barra','removible','arcada']);
});
test('Barras: el tipo manda, el modo es barra y el validador pide arcada',()=>{
 assert.equal(modoToqueCaptura(barras),'barra');
 assert.equal(modoToqueCaptura({...barras,definition:{...barras.definition,charge_unit:'protesis'}}),'barra');
 const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,item={...barras,id:U(7)};
 const mapa=new Map([[`${item.id}/1`,{...item.definition,id:item.id,category:'barras',roles:item.definition.roles,cells:[]}]]);
 const trab={id:U(1),revision:'1',selected_type:'barras',catalog_item_id:item.id,catalog_item_version:'1',lines:[{line_key:U(2),line_no:1,catalog_item_id:item.id,catalog_item_version:'1',teeth:[{tooth:14,role:'anclaje_componente'},{tooth:34,role:'anclaje_componente'}],connectors:[]}]};
 const estados=[14,34].map(tooth=>({tooth,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:'x'}));
 const r=validarCapturaOdontograma({dentition:'adulta',tooth_states:estados,works:[trab]},mapa);
 assert.ok(r.errors.some(e=>e.codigo==='ARCADA_REQUERIDA'),JSON.stringify(r.errors));
});
test('Fija: un toque agrega la corona, otro la quita, y la arcada se deduce',()=>{
 let f=form(trabajo('w',corona));f=tocarDienteCaptura(f,'w',11,corona).form;f=tocarDienteCaptura(f,'w',21,corona).form;
 assert.deepEqual(f.works[0].lines[0].teeth.map(t=>[t.tooth,t.role]),[[11,'unidad'],[21,'unidad']]);assert.equal(f.works[0].lines[0].arch,'superior');
 f=tocarDienteCaptura(f,'w',11,corona).form;assert.deepEqual(f.works[0].lines[0].teeth.map(t=>t.tooth),[21]);
});
test('Removible: pide arcada; un toque repone, dos ponen gancho, tres quitan',()=>{
 let f=form(trabajo('w',placa));assert.match(tocarDienteCaptura(f,'w',36,placa).aviso,/arcada/);
 f=fijarArcadaCaptura(f,'w','inferior');assert.match(tocarDienteCaptura(f,'w',11,placa).aviso,/no es de la arcada/);
 f=tocarDienteCaptura(f,'w',36,placa).form;assert.equal(f.works[0].lines[0].teeth[0].role,'diente_repuesto');
 f=tocarDienteCaptura(f,'w',36,placa).form;assert.equal(f.works[0].lines[0].teeth[0].role,'pilar_removible');
 f=tocarDienteCaptura(f,'w',36,placa).form;assert.equal(f.works[0].lines[0].teeth.length,0);
});
test('Placa total no lleva dientes; cambiar de arcada quita los de la otra',()=>{
 assert.match(tocarDienteCaptura(form(trabajo('w',total)),'w',11,total).aviso,/solo elija la arcada/);
 let f=fijarArcadaCaptura(form(trabajo('w',barra)),'w','superior');f=tocarDienteCaptura(f,'w',14,barra).form;f=fijarArcadaCaptura(f,'w','inferior');
 assert.equal(f.works[0].lines[0].teeth.length,0);
});
test('Los estados en boca salen de los trabajos y el validador compartido los acepta',()=>{
 const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,v=item=>({...item,id:U(item.id.charCodeAt(0)+item.id.length)});
 const [ci,pl,co]=[coronaImp,placa,corona].map(v),cat=[ci,pl,co],t=(id,item)=>({id,revision:'1',category:item.category,catalog_item_id:item.id,catalog_item_version:'1',lines:[{line_key:U(id.length+100+item.id.length),line_no:1,catalog_item_id:item.id,catalog_item_version:'1',teeth:[],connectors:[]}]});
 let f=form(t(U(1),ci),t(U(2),pl),t(U(3),co));f.works[1].lines[0].line_key=U(201);f.works[2].lines[0].line_key=U(202);
 assert.equal(pideRetencionCaptura(ci),true);assert.equal(pideRetencionCaptura(co),false);
 f=tocarDienteCaptura(f,U(1),14,ci).form;f=fijarRetencionCaptura(f,U(1),'cementada');f=fijarArcadaCaptura(f,U(2),'inferior');f=tocarDienteCaptura(f,U(2),36,pl).form;f=tocarDienteCaptura(f,U(2),34,pl).form;f=tocarDienteCaptura(f,U(2),34,pl).form;f=tocarDienteCaptura(f,U(3),11,co).form;
 const previo={tooth:14,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:'x'};
 const estados=estadosBocaCaptura(f.works,cat,[previo]);
 assert.deepEqual(estados.map(s=>[s.tooth,s.state]),[[14,'implante'],[36,'ausente']]);assert.equal(estados[0].implant_system_code,'x');
 const mapa=new Map(cat.map(i=>[`${i.id}/1`,{...i.definition,id:i.id,category:i.category,roles:i.definition.roles,cells:[]}]));
 const r=validarCapturaOdontograma({dentition:'adulta',tooth_states:estados,works:f.works.map(w=>({id:w.id,revision:w.revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,selected_type:w.category,lines:w.lines}))},mapa);
 assert.deepEqual(r.errors,[]);
});
test('Un diente con estados distintos en dos trabajos se avisa',()=>{
 let f=form(trabajo('a',corona),trabajo('b',coronaImp));f=tocarDienteCaptura(f,'a',11,corona).form;f=tocarDienteCaptura(f,'b',11,coronaImp).form;
 assert.equal(choquesBocaCaptura(f.works,catalogo).length,1);
});
test('Pruebas en texto libre (David, 2026-12-06): marcar abre un texto, vacío no pasa y desmarcar no toca las guardadas',()=>{
 let plan=fijarRequierePruebasCaptura([],true,'w');assert.equal(numeroPruebasCaptura(plan),1);assert.equal(plan[0].kind,'otro');
 assert.equal(numeroPruebasCaptura(fijarRequierePruebasCaptura(plan,true,'w')),1);
 assert.deepEqual(erroresPruebasSimplesCaptura([{planned_proofs:plan}]),['Trabajo 1: escribe qué pruebas requiere.']);
 plan=textoPruebasCaptura(plan,plan[0].client_key,'Prueba de metal y de bizcocho');assert.deepEqual(erroresPruebasSimplesCaptura([{planned_proofs:plan}]),[]);
 assert.equal(numeroPruebasCaptura(fijarRequierePruebasCaptura(plan,false,'w')),0);
 assert.equal(numeroPruebasCaptura(fijarRequierePruebasCaptura([{id:'x',kind:'catalogo',proof_code:'a',state:'creada'}],false,'w')),1);
});
test('Lo enviado se marca por trabajo y viaja como unión de la orden',()=>{
 let f=form({...trabajo('a',corona),sent_items:[]},{...trabajo('b',coronaImp),sent_items:[]});
 f=marcarEnviadoCaptura(f,'a',{kind:'catalogo',item_code:'modelo_fisico'},true);f=marcarEnviadoCaptura(f,'b',{kind:'catalogo',item_code:'modelo_fisico'},true);f=marcarEnviadoCaptura(f,'b',{kind:'catalogo',item_code:'analogo'},true);
 assert.deepEqual(f.sent_items.map(e=>e.item_code),['modelo_fisico','analogo']);
 f=marcarEnviadoCaptura(f,'a',{kind:'catalogo',item_code:'modelo_fisico'},false);assert.deepEqual(f.sent_items.map(e=>e.item_code),['modelo_fisico','analogo']);
 const disp=[{code:'modelo_fisico',attributes:{tipos_trabajo:['fija','implante']}},{code:'analogo',attributes:{tipos_trabajo:['implante']}}];
 const r=repartirEnviadosCaptura({...f,works:f.works.map(w=>({...w,sent_items:undefined}))},disp);
 assert.deepEqual(r.works.map(w=>w.sent_items.map(e=>e.item_code)),[['modelo_fisico'],['modelo_fisico','analogo']]);
 // Orden guardada con 217: cada elemento vuelve a los trabajos donde se marcó, no a todos los que lo admiten.
 const g=repartirEnviadosCaptura({...f,sent_items:[{kind:'catalogo',item_code:'modelo_fisico',work_ids:['b']},{kind:'otro',other_text:'Llave',work_ids:['b']}],works:f.works.map(w=>({...w,sent_items:undefined}))},disp);
 assert.deepEqual(g.works.map(w=>w.sent_items.map(e=>e.item_code??e.other_text)),[[],['modelo_fisico','Llave']]);
});
test('La lista de pruebas sale del tipo y, si el material las declara, solo de sus pruebas sugeridas',()=>{
 const pr=(code,tipos)=>({catalog_key:'pruebas',code,label:code,active:true,attributes:{tipos_trabajo:tipos}});
 const tecnico=[pr('resina',['fija']),pr('metal',['fija']),pr('color',['fija']),pr('cera',['removible'])];
 assert.deepEqual(pruebasDelTrabajoCaptura(tecnico,'fija',corona).map(t=>t.code),['resina','metal','color']);
 const mp={...corona,definition:{...corona.definition,suggested_proof_codes:['metal','color']}};
 assert.deepEqual(pruebasDelTrabajoCaptura(tecnico,'fija',mp).map(t=>t.code),['metal','color']);
 const plan=[{client_key:'a',kind:'catalogo',proof_code:'resina',name:'resina'},{client_key:'b',kind:'catalogo',proof_code:'metal',name:'metal'},{id:'g',kind:'catalogo',proof_code:'resina',name:'resina'}];
 assert.deepEqual(ajustarPruebasAlMaterialCaptura(plan,pruebasDelTrabajoCaptura(tecnico,'fija',mp)).map(p=>p.proof_code),['','metal','resina']);
});
test('Material sin pruebas: lista vacía y se quitan las pruebas sin guardar',()=>{
 const sin={...corona,definition:{...corona.definition,no_proofs:true}},tecnico=[{catalog_key:'pruebas',code:'resina',label:'Resina',active:true,attributes:{tipos_trabajo:['fija']}}];
 assert.deepEqual(pruebasDelTrabajoCaptura(tecnico,'fija',sin),[]);
 assert.deepEqual(ajustarPruebasAlMaterialCaptura([{client_key:'a',kind:'catalogo',proof_code:'resina'},{id:'g',kind:'catalogo',proof_code:'resina'}],[],sin).map(p=>p.id??p.client_key),['g']);
});
test('Cada prueba que se cobra suma una unidad al extra que la cobra y se quita al quedar en cero',()=>{
 const cargo={id:'r',category:'fija',revision:'2',definition:{display_name:'Prueba de resina',concept_class:'extra',charge_unit:'cantidad',enabled:true,charged_proof_code:'resina'}};
 const cat=[corona,cargo];let f=form({...trabajo('w',corona),planned_proofs:[{client_key:'a',kind:'catalogo',proof_code:'resina'},{client_key:'b',kind:'catalogo',proof_code:'metal'}]});
 f=cobrarPruebasCaptura(f,'w',cat);let extra=f.works[0].lines.filter(l=>l.line_no>1);
 assert.deepEqual(extra.map(l=>[l.catalog_item_id,l.catalog_item_version,l.quantity,l.line_no]),[['r','2','1',2]]);
 f.works[0].planned_proofs.push({client_key:'c',kind:'catalogo',proof_code:'resina'},{id:'x',kind:'catalogo',proof_code:'resina',state:'cancelada'});
 f=cobrarPruebasCaptura(f,'w',cat);assert.equal(f.works[0].lines.find(l=>l.line_no>1).quantity,'2');
 f.works[0].planned_proofs=[];f=cobrarPruebasCaptura(f,'w',cat);assert.equal(f.works[0].lines.length,1);
});

test('solo el material principal que se cobra por cantidad pide la cantidad y se guarda en su línea (David, 2026-10-30)',()=>{
 assert.equal(pideCantidadCaptura({definition:{concept_class:'principal',charge_unit:'cantidad'}}),true);
 assert.equal(pideCantidadCaptura({definition:{concept_class:'principal',charge_unit:'pieza'}}),false);
 assert.equal(pideCantidadCaptura({definition:{concept_class:'extra',charge_unit:'cantidad'}}),false);
 const form={works:[{id:'w1',lines:[{line_no:1,quantity:'1',teeth:[]},{line_no:2,quantity:'1',teeth:[]}]}]};
 const f=fijarCantidadCaptura(form,'w1',' 2 ');
 assert.deepEqual(f.works[0].lines.map(l=>l.quantity),['2','1']);
 assert.equal(form.works[0].lines[0].quantity,'1');
});

test('pasos 4 a 6: colorímetro, terminación y diseño se fijan por trabajo y solo viaja lo completo',async()=>{
 const {fijarColorimetroCaptura,fijarTerminacionCaptura,fijarTerminacionOtraCaptura,erroresTerminacionCaptura,TERMINACION_OTRA,fijarDisenoCaptura,dtoPasosTrabajoCaptura}=await import('../apps/web/src/components/captura/capturaSimple.mjs');
 let f=form(trabajo('w1',corona),trabajo('w2',corona));
 f=fijarColorimetroCaptura(f,'w1',{guide:'g1'});
 assert.deepEqual(f.works[0].shade,{guide:'g1',tone:''});assert.equal(f.works[1].shade,undefined);
 assert.equal('shade' in dtoPasosTrabajoCaptura(f.works[0]),false,'guía sin tono no se manda');
 f=fijarColorimetroCaptura(f,'w1',{tone:'A2'});assert.deepEqual(dtoPasosTrabajoCaptura(f.works[0]).shade,{guide:'g1',tone:'A2'});
 f=fijarColorimetroCaptura(f,'w1',{guide:'g2'});assert.deepEqual(f.works[0].shade,{guide:'g2',tone:''},'cambiar la guía vacía el tono');
 f=fijarColorimetroCaptura(f,'w1',{other:' Bleach '});assert.deepEqual(dtoPasosTrabajoCaptura(f.works[0]).shade,{other:'Bleach'});
 f=fijarColorimetroCaptura(f,'w1',{guide:''});assert.equal(dtoPasosTrabajoCaptura(f.works[0]).shade,null,'sin color quita el guardado');
 f=fijarTerminacionCaptura(f,'w2','hombro');assert.equal(dtoPasosTrabajoCaptura(f.works[1]).cervical_finish_code,'hombro');
 f=fijarTerminacionCaptura(f,'w2','');assert.equal(dtoPasosTrabajoCaptura(f.works[1]).cervical_finish_code,null);
 // «Otra» (David, 2026-12-06): vacía el código, pide la descripción (obligatoria, hasta 100) y viaja recortada.
 f=fijarTerminacionCaptura(f,'w2','hombro');f=fijarTerminacionCaptura(f,'w2',TERMINACION_OTRA);
 assert.deepEqual([f.works[1].cervical_finish_code,f.works[1].cervical_finish_other],[null,'']);
 assert.deepEqual(erroresTerminacionCaptura(f.works),['Trabajo 2: describe la terminación cervical.']);
 f=fijarTerminacionOtraCaptura(f,'w2','x'.repeat(101));assert.match(erroresTerminacionCaptura(f.works)[0],/hasta 100 caracteres; lleva 101/);
 f=fijarTerminacionOtraCaptura(f,'w2','  Chaflán invertido  ');assert.deepEqual(erroresTerminacionCaptura(f.works),[]);
 assert.deepEqual([dtoPasosTrabajoCaptura(f.works[1]).cervical_finish_code,dtoPasosTrabajoCaptura(f.works[1]).cervical_finish_other],[null,'Chaflán invertido']);
 f=fijarTerminacionCaptura(f,'w2','');assert.equal(f.works[1].cervical_finish_other,null);
 f=fijarDisenoCaptura(f,'w1',{nota:'antes'});assert.equal(f.works[0].design_note,undefined,'sin Sí no hay nota');
 f=fijarDisenoCaptura(f,'w1',{requiere:true});f=fijarDisenoCaptura(f,'w1',{nota:'  Mandar diseño  '});
 assert.deepEqual(dtoPasosTrabajoCaptura(f.works[0]),{shade:null,cervical_finish_code:null,cervical_finish_other:null,requires_design:true,design_note:'Mandar diseño',metal_process:null,dentist_questions:null});
 f=fijarDisenoCaptura(f,'w1',{requiere:false});assert.deepEqual({r:f.works[0].requires_design,n:f.works[0].design_note},{r:false,n:null});
 assert.deepEqual(dtoPasosTrabajoCaptura(f.works[1]),{shade:null,cervical_finish_code:null,cervical_finish_other:null,requires_design:null,design_note:null,metal_process:null,dentist_questions:null},'sin tocar: nada elegido por fábrica');
});

test('metal del trabajo (220): se fija por trabajo y viaja vacío si no se eligió',async()=>{
 const {fijarMetalCaptura,dtoPasosTrabajoCaptura,METALES_SIMPLES}=await import('../apps/web/src/components/captura/capturaSimple.mjs');
 assert.deepEqual(METALES_SIMPLES.map(([v])=>v),['impreso','colado_ceramico','colado_npg']);
 let f=form(trabajo('w1',corona),trabajo('w2',corona));
 f=fijarMetalCaptura(f,'w1','colado_npg');
 assert.deepEqual([dtoPasosTrabajoCaptura(f.works[0]).metal_process,dtoPasosTrabajoCaptura(f.works[1]).metal_process],['colado_npg',null]);
 f=fijarMetalCaptura(f,'w1','');assert.equal(dtoPasosTrabajoCaptura(f.works[0]).metal_process,null);
});
test('Odontograma en arcada: «Ambas» solo en conceptos por arcada que no son removibles, y admite dientes de las dos',()=>{
 assert.deepEqual(arcadasCaptura(barras).map(a=>a[0]),['superior','inferior','ambas']);
 assert.deepEqual(arcadasCaptura(total).map(a=>a[0]),['superior','inferior']);
 assert.deepEqual(arcadasCaptura(placa).map(a=>a[0]),['superior','inferior']);
 let f=fijarArcadaCaptura(form(trabajo('w',barras)),'w','ambas');f=tocarDienteCaptura(f,'w',14,barras).form;f=tocarDienteCaptura(f,'w',36,barras).form;
 assert.deepEqual(f.works[0].lines[0].teeth.map(t=>t.tooth),[14,36]);
 f=fijarArcadaCaptura(f,'w','superior');assert.deepEqual(f.works[0].lines[0].teeth.map(t=>t.tooth),[14]);
});
test('V-175 (R-81, David 2026-12-05): «Ambas» en Barras avisa que son dos barras y que cada una se cobra; sin «Ambas» o fuera de Barras no hay aviso',()=>{
 const f=fijarArcadaCaptura(form(trabajo('w',barras)),'w','ambas');
 assert.equal(avisoAmbasCaptura(barras,f.works[0].lines[0]),'Ambas arcadas son dos barras, una superior y una inferior. Cada una se cobra.');
 assert.equal(avisoAmbasCaptura(barras,fijarArcadaCaptura(f,'w','superior').works[0].lines[0]),null);
 assert.equal(avisoAmbasCaptura({...barras,category:'implante'},{arch:'ambas'}),null);
});
test('Pruebas en texto libre no exigen «Permitir prueba Otro» en la captura; el panel aparte sí',async()=>{
 const {erroresPlanCaptura}=await import('../apps/web/src/components/captura/captura-plan-editor.mjs');
 const plan=[{kind:'otro',other_text:'Prueba de metal',state:'creada'}];
 assert.deepEqual(erroresPlanCaptura(plan,{admite_otro:false},{textoLibre:true}),[]);
 assert.ok(erroresPlanCaptura(plan,{admite_otro:false}).length>0);
 // Repetición (David, 2026-12-06): también texto libre; el panel trata el ajuste como permitido, pero el texto sigue obligatorio.
 const {readFileSync}=await import('node:fs');
 const panel=readFileSync(new URL('../apps/web/src/components/captura/RepeticionOrdenPanel.jsx',import.meta.url),'utf8');
 assert.match(panel,/policy=\{data\.proof_policy\}textoLibre=\{true\}/);
 assert.deepEqual(erroresPlanCaptura([{kind:'otro',other_text:'  ',state:'creada'}],{admite_otro:true}),['Escribe el nombre de la prueba en «Otro».']);
});
