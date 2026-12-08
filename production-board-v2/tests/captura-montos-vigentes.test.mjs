import test from 'node:test';
import assert from 'node:assert/strict';
import {firmaPrecioMontos,crearUltimaPeticion} from '../apps/web/src/components/captura/montos-vigentes.mjs';
// David, 2026-12-08: los montos del laboratorio solo se recalculan por lo que entra al precio y solo aplica la última respuesta.
const cuerpo=extra=>({customer_id:'c1',header:{requesting_dentist_id:'d1',dentition:'adulta',patient_reference:'Paciente',instructions:'a'},tooth_states:[],
 works:[{client_work_key:'w1',selected_type:'fija',catalog_item_id:'i1',catalog_item_version:'1',quantity:'1',description:'x',instructions:'a',requested_due_date:null,details:{},
  planned_proofs:[],cancelled_proofs:[],color:'A2',lines:[{line_no:1,teeth:[{tooth:11,role:'unidad'}]}],...extra}]});
test('la firma no cambia con color, instrucciones, descripción, fechas ni paciente',()=>{
 const base=firmaPrecioMontos(cuerpo());
 assert.equal(firmaPrecioMontos(cuerpo({color:'B1',instructions:'otra',description:'otra',requested_due_date:'2026-12-20'})),base);
 const otro=cuerpo();otro.header.patient_reference='Otro nombre';otro.header.instructions='nota';assert.equal(firmaPrecioMontos(otro),base);
});
test('la firma sí cambia con piezas, cantidad, concepto, doctor o pruebas',()=>{
 const base=firmaPrecioMontos(cuerpo());
 assert.notEqual(firmaPrecioMontos(cuerpo({lines:[{line_no:1,teeth:[{tooth:11,role:'unidad'},{tooth:21,role:'unidad'}]}]})),base);
 assert.notEqual(firmaPrecioMontos(cuerpo({quantity:'2'})),base);
 assert.notEqual(firmaPrecioMontos(cuerpo({catalog_item_id:'i2'})),base);
 assert.notEqual(firmaPrecioMontos(cuerpo({planned_proofs:[{kind:'catalogo'}]})),base);
 const doctor=cuerpo();doctor.header.requesting_dentist_id='d2';assert.notEqual(firmaPrecioMontos(doctor),base);
 assert.equal(firmaPrecioMontos(null),'');
});
test('solo la última petición puede aplicar su respuesta',()=>{
 const g=crearUltimaPeticion(),a=g.nueva(),b=g.nueva();
 assert.equal(g.vigente(a),false,'la respuesta de la petición anterior se descarta');assert.equal(g.vigente(b),true);
 g.invalidar();assert.equal(g.vigente(b),false,'al limpiar el efecto ninguna respuesta pendiente se aplica');
});
