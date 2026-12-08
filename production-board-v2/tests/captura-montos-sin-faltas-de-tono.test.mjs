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
