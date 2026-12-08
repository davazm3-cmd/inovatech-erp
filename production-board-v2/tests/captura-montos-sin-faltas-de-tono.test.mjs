import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
let vite,ui;before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/pages/CapturaOrdenPage.jsx');});after(async()=>vite?.close());
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const item={id:id(1),category:'servicios',revision:'3',definition:{version:'3',display_name:'Servicio SINTÉTICO',concept_class:'principal',service_group:'digital',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',enabled:true},roles:[]};
const ready=()=>{let f=ui.nuevoFormularioCaptura();f.header={...f.header,patient_reference:'Paciente SINTÉTICO',requesting_dentist_id:id(3),dentition:'adulta'};f.works[0].category='servicios';f=ui.seleccionarPrincipalCaptura(f,f.works[0].id,item);f.works[0].lines[0].quantity='1';return f;};
const precio=(f,o={})=>ui.erroresFormularioCaptura(f,[item],{...opciones,...o,soloPrecio:true});
const opciones={contextId:id(5),customerId:id(6),guias:[{id:id(7),label:'Vita'}]};
// David, 2026-12-08: las faltas que no cambian el precio (tono, paciente) no ocultan los montos; las que sí (concepto, dentista) los ocultan.
test('con guía sin tono el botón sigue apagado pero los montos siguen a la vista', () => {
 const f = ready(); f.works[0].shade = {guide: id(7), tone: ''};
 assert.ok(ui.erroresFormularioCaptura(f, [item], opciones).some(e => /Elige un tono de la guía Vita/.test(e)), 'la falta de tono bloquea registrar');
 assert.deepEqual(precio(f), precio(ready()), 'la falta de tono no cambia lo que oculta los montos');
});
test('paciente, color y textos no ocultan los montos; concepto y dentista sí', () => {
 const f = ready(); f.header.patient_reference = '';
 assert.ok(ui.erroresFormularioCaptura(f, [item], opciones).length > 0);
 assert.deepEqual(precio(f), precio(ready()), 'sin paciente los montos siguen a la vista');
 const sinDentista = ready(); sinDentista.header.requesting_dentist_id = '';
 assert.ok(precio(sinDentista).some(e => /dentista/.test(e)));
 const sinConcepto = ready(); sinConcepto.works[0].catalog_item_id = null;
 assert.ok(precio(sinConcepto).some(e => /concepto principal/.test(e)));
});
// Ronda 2 del revisor: toda falta sobre un campo que entra a la firma (pruebas, piezas, boca) también oculta los montos.
test('un plan de pruebas inválido o un choque de boca ocultan los montos', () => {
 const conPlan = ready(); conPlan.works[0].planned_proofs = [{kind: 'otro', other_text: ''}];
 assert.ok(ui.erroresPrecioCaptura(conPlan, [item], opciones).length > 0, 'pruebas sin texto: sin montos');
 assert.deepEqual(ui.erroresPrecioCaptura(ready(), [item], opciones), precio(ready()), 'sin faltas de pruebas coincide con el caso base');
 const choque = ready(); const w2 = structuredClone(choque.works[0]); w2.id = 'w2';
 choque.works[0].lines = [{line_no: 1, quantity: '1', teeth: [{tooth: 11, role: 'unidad'}]}];
 w2.lines = [{line_no: 1, quantity: '1', teeth: [{tooth: 11, role: 'diente_repuesto'}]}]; choque.works.push(w2);
 assert.ok(ui.erroresPrecioCaptura(choque, [item], opciones).some(e => /estados distintos en boca/.test(e)), 'choque de boca: sin montos');
});
test('la firma de montos depende de cada campo de CAMPOS_PRECIO_TRABAJO', async () => {
 const {firmaPrecioMontos, CAMPOS_PRECIO_TRABAJO} = await import('../apps/web/src/components/captura/montos-vigentes.mjs');
 const base = {customer_id: 'c', header: {}, tooth_states: [], works: [{client_work_key: 'k', selected_type: 'fija', catalog_item_id: 'i', catalog_item_version: '1', quantity: '1', details: {}, planned_proofs: [], cancelled_proofs: [], lines: []}]};
 for (const campo of CAMPOS_PRECIO_TRABAJO) {
  const otro = structuredClone(base); otro.works[0][campo] = ['planned_proofs', 'cancelled_proofs', 'lines'].includes(campo) ? [{x: 1}] : {x: 'distinto'};
  assert.notEqual(firmaPrecioMontos(otro), firmaPrecioMontos(base), `${campo} entra a la firma`);
 }
});
// Guardar con guía sin tono se apaga igual que registrar (SPEC §6.3).
