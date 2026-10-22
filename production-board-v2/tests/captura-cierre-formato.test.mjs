// Decisión 16 de David (2026-10-21): formato de listas, estados, papeles y fechas dentro de V-101, V-105, V-106, V-311 y V-356.
import test from 'node:test';
import assert from 'node:assert/strict';
import {listaConY,fechaLargaCaptura,ordenTextoDientes} from '../shared/captura-formato.mjs';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
test('listas: «13», «13 y 14», «13, 14 y 15»',()=>{
 assert.equal(listaConY([13]),'13');
 assert.equal(listaConY([13,14]),'13 y 14');
 assert.equal(listaConY([13,14,15]),'13, 14 y 15');
 assert.equal(listaConY([]),'');
});
test('fechas: «21 de octubre de 2026», también desde un instante ISO',()=>{
 assert.equal(fechaLargaCaptura('2026-10-21'),'21 de octubre de 2026');
 assert.equal(fechaLargaCaptura('2026-01-05T10:00:00Z'),'5 de enero de 2026');
});
test('V-105: estados en minúsculas; V-106: papel con artículo',()=>{
 const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const meta={category:'fija',display_name:'Corona (ejemplo)',concept_class:'principal',material_mode:'no_aplica',restoration_kind:'definitiva',charge_unit:'pieza',
  roles:[{role:'unidad',admits_normal:false,admits_ausente:false,admits_implante:true}]};
 const captura=teeth=>({dentition:'adulta',tooth_states:[],works:[{id:uid(2),revision:'1',catalog_item_id:uid(1),catalog_item_version:'1',lines:[{line_no:1,line_key:uid(3),catalog_item_id:uid(1),catalog_item_version:'1',teeth,connectors:[]}]}]});
 const e=validarCapturaOdontograma(captura([{tooth:14,role:'unidad'}]),new Map([[`${uid(1)}/1`,meta]])).errors;
 assert.deepEqual(e.map(x=>x.mensaje),['Corona (ejemplo) solo se usa en dientes implante; el 14 está normal. Cambie el estado del diente o el concepto.']);
 const e2=validarCapturaOdontograma(captura([{tooth:14,role:'pontico'}]),new Map([[`${uid(1)}/1`,meta]])).errors;
 assert.ok(e2.some(x=>x.mensaje==='Corona (ejemplo) no se usa como un póntico.'),JSON.stringify(e2));
});

test('decisión 18: dientes en orden de lectura, del 18 al 28 y del 38 al 48',()=>{
 assert.deepEqual(ordenTextoDientes([21,11,18,28,48,38,31,41]),[18,11,21,28,38,31,41,48]);
 assert.deepEqual(ordenTextoDientes([16,55,15,65]),[16,15,55,65]);
});
