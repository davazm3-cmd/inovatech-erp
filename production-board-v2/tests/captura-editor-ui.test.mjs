import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
let vite,ui;before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/pages/CapturaOrdenPage.jsx');});after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const item={id:id(1),category:'servicios',revision:'3',definition:{version:'3',display_name:'Servicio SINTÉTICO',concept_class:'principal',service_group:'digital',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',enabled:true},roles:[]};
const extra={...item,id:id(2),definition:{...item.definition,concept_class:'extra'}};
const ready=()=>{let f=ui.nuevoFormularioCaptura();f.header={...f.header,patient_reference:'  Paciente  SINTÉTICO  ',requesting_dentist_id:id(3),dentition:'adulta',instructions:'  Instrucción íntegra  ',received_at:'2026-10-12T10:30'};f.works[0].category='servicios';f=ui.seleccionarPrincipalCaptura(f,f.works[0].id,item);f.works[0].lines[0].quantity='1';return f;};
// Captura simplificada (David, 2026-10-30): el odontograma es solo adulto; la dentición ya no se elige.
test('Nuevo formulario exige elecciones clínicas sin concepto ni cliente prefabricados y con dentición adulta',()=>{const f=ui.nuevoFormularioCaptura();assert.equal(f.header.dentition,'adulta');assert.equal(f.header.requesting_dentist_id,'');assert.equal(f.works[0].catalog_item_id,'');assert.deepEqual(f.tooth_states,[]);const e=ui.erroresFormularioCaptura(f,[]);assert.ok(!e.some(x=>x.includes('dentición')));assert.ok(e.some(x=>x.includes('dentista')));});
test('Payload conserva identidades, recorta sólo bordes y separa cantidades clínicas de producción',()=>{const f=ready();f.works[0].quantity='2';f.works[0].description='  Descripción  íntegra  ';f.works[0].work_id=id(4);const before=structuredClone(f),p=ui.payloadCaptura(f,id(5),id(6));assert.deepEqual(f,before);assert.equal(p.contract_version,'2');assert.equal(p.header.patient_reference,'Paciente  SINTÉTICO');assert.equal(p.header.instructions,'Instrucción íntegra');assert.equal(p.works[0].description,'Descripción  íntegra');assert.equal(p.works[0].quantity,'2');assert.equal(p.works[0].lines[0].quantity,'1');assert.equal(p.works[0].client_work_key,f.works[0].id);assert.equal(p.works[0].work_id,id(4));assert.equal(Object.hasOwn(p.header,'origin_reference'),false);assert.equal(new Date(p.header.received_at).getTime(),new Date(f.header.received_at).getTime());assert.equal(p.works[0].category,undefined);assert.equal(p.works[0].id,undefined);});
test('Textos largos se conservan completos y bloquean con regla y contador de la SPEC',()=>{const f=ready();f.header.patient_reference='😀'.repeat(301);f.works[0].description='X'.repeat(10001);const errors=ui.erroresFormularioCaptura(f,[item],{contextId:id(5),customerId:id(6)});assert.ok(errors.includes('El nombre del paciente admite hasta 300 caracteres; lleva 301. Acórtalo para guardar.'));assert.ok(errors.some(x=>x.includes('descripción del trabajo 1')&&x.includes('10001')));const p=ui.payloadCaptura(f,id(5),id(6));assert.equal(p.header.patient_reference.length,602);assert.equal(p.works[0].description.length,10001);});
test('Extra tiene clave estable independiente y aplicar odontograma preserva identidad e información del trabajo',()=>{const f=ready();f.works[0].work_id=id(4);const added=ui.agregarExtraCaptura(f,f.works[0].id,extra);assert.equal(f.works[0].lines.length,1);assert.equal(added.works[0].lines[1].line_no,2);assert.notEqual(added.works[0].lines[0].line_key,added.works[0].lines[1].line_key);const dental=ui.odontogramaFormularioCaptura(added);assert.equal(dental.works[0].work_id,undefined);dental.dentition='mixta';const applied=ui.aplicarOdontogramaCaptura(added,dental);assert.equal(applied.works[0].work_id,id(4));assert.equal(applied.works[0].quantity,'1');assert.equal(applied.header.dentition,'mixta');});
test('GET nativo recupera el mismo borrador y conserva todos sus work_id al volver a guardar',()=>{const f=ready(),o={customer_id:id(6),header:{...f.header,received_at:'2026-10-12T16:30:00.000Z'},tooth_states:[],works:[{...f.works[0],work_id:id(4),client_work_key:id(7),work_revision:'5'}]};const recovered=ui.formularioDesdeOrdenCaptura(o);assert.equal(recovered.works[0].id,id(7));assert.equal(recovered.works[0].work_id,id(4));assert.equal(recovered.works[0].revision,'5');assert.equal(ui.payloadCaptura(recovered,id(5),id(6)).works[0].work_id,id(4));assert.equal(ui.instanteRecepcion(recovered.header.received_at),o.header.received_at);});
test('Fecha deseada contrasta con día del laboratorio y recepción inválida no se inventa',()=>{const f=ready();f.works[0].requested_due_date='2026-10-10';f.header.received_at='fecha incorrecta';assert.equal(ui.instanteRecepcion(f.header.received_at),null);const errors=ui.erroresFormularioCaptura(f,[item],{contextId:id(5),customerId:id(6),today:'2026-10-11'});assert.ok(errors.some(x=>x.includes('ya pasó. Elige hoy o una fecha posterior.')));assert.ok(errors.includes('Revisa la fecha y hora de recepción.'));});

test('CA-248: la pantalla bloquea 51 ante tope 50 y deja intacta la cantidad escrita',()=>{
 const f=ready();f.works[0].lines[0].quantity='51';const options={contextId:id(5),customerId:id(6),maximoPorLinea:50};
 assert.ok(ui.erroresFormularioCaptura(f,[item],options).includes('La cantidad máxima es 50.'));
 assert.equal(f.works[0].lines[0].quantity,'51');
 f.works[0].lines[0].quantity='50';assert.ok(!ui.erroresFormularioCaptura(f,[item],options).includes('La cantidad máxima es 50.'));
 f.works[0].lines[0].quantity='120';assert.ok(!ui.erroresFormularioCaptura(f,[item],{...options,maximoPorLinea:null}).includes('La cantidad máxima es 50.'));
});

test('CA-248: la pantalla conserva cantidad histórica sin cambio tras bajar el tope',()=>{
 const f=ready();f.works[0].work_id=id(9);f.works[0].lines[0].quantity='120';
 const saved={works:[{work_id:id(9),lines:structuredClone(f.works[0].lines)}]};
 const options={contextId:id(5),customerId:id(6),maximoPorLinea:50,cantidadesSinCambio:ui.cantidadesSinCambioCaptura(f,saved)};
 f.header.instructions='Cambio de texto';
 assert.ok(!ui.erroresFormularioCaptura(f,[item],options).includes('La cantidad máxima es 50.'));
 f.works[0].lines[0].quantity='121';
 assert.ok(ui.erroresFormularioCaptura(f,[item],options).includes('La cantidad máxima es 50.'));
});

test('El concepto no reemplaza el tipo elegido ni lo infiere si está vacío',()=>{for(const category of ['', 'fija']){const f=ui.nuevoFormularioCaptura();f.works[0].category=category;assert.deepEqual(ui.seleccionarPrincipalCaptura(f,f.works[0].id,item),f);}const f=ready();assert.equal(ui.payloadCaptura(f,id(5),id(6)).works[0].selected_type,'servicios');});
test('Cambiar en qué trabajo va un objeto enviado es un cambio sin guardar; abrir la orden y repartirlo, no',()=>{
 const f=ui.nuevoFormularioCaptura(),b=structuredClone(f.works[0]);f.works[0].id='a';b.id='b';f.works.push(b);f.works.forEach((w,i)=>{w.category='fija';w.work_id=['a','b'][i];delete w.sent_items;});
 f.sent_items=[{kind:'catalogo',item_code:'modelo',label:'Modelo',work_ids:['a']}];
 const abierta=ui.repartirGuardadoCaptura(f,[]);assert.deepEqual(abierta.works.map(w=>w.sent_items.length),[1,0]);
 assert.equal(ui.huellaCaptura(ui.repartirGuardadoCaptura(JSON.parse(JSON.stringify(f)),[])),ui.huellaCaptura(abierta));
 const movida=structuredClone(abierta);movida.works[1].sent_items=movida.works[0].sent_items;movida.works[0].sent_items=[];assert.notEqual(ui.huellaCaptura(movida),ui.huellaCaptura(abierta));
});
test('R-133: lo enviado o un escaneo es falta al registrar, no una opción; en el borrador guardado se recuerda',()=>{
 const f=ui.nuevoFormularioCaptura();assert.match(ui.faltaEnviadoCaptura(f)[0],/Marca «Lo que envía/);assert.deepEqual(ui.faltaEnviadoCaptura(f,{conEscaneo:true}),[]);
 assert.match(ui.recomendacionesRevisionCaptura(f,{borrador:true})[0],/Para registrarla hace falta/);assert.deepEqual(ui.recomendacionesRevisionCaptura(f),[]);
 f.sent_items=[{kind:'otro',other_text:'Llave'}];assert.deepEqual(ui.faltaEnviadoCaptura(f),[]);assert.deepEqual(ui.recomendacionesRevisionCaptura(f,{borrador:true}),[]);
});
