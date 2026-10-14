import test from 'node:test';
import assert from 'node:assert/strict';
import {fdiValido,dientesDenticion,arcadaFDI,ordenBoca,seleccionarRango,seleccionarCuadrante,deducirRemovible,validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const concept=(extra={})=>({category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'pieza',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:true}],...extra});
const line=(extra={})=>({line_no:1,line_key:uid(3),catalog_item_id:uid(1),catalog_item_version:'1',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[],...extra});
const capture=(extra={})=>({dentition:'adulta',tooth_states:[],works:[{id:uid(2),revision:'1',catalog_item_id:uid(1),catalog_item_version:'1',lines:[line()]}],...extra});
const validate=(c,meta=concept())=>validarCapturaOdontograma(c,new Map([[`${uid(1)}/1`,meta]]));
const codes=r=>r.errors.map(e=>e.codigo);
test('CA039: adultos32, infantiles20, mixtos52; FDI no acepta décimas/temporales6–8',()=>{
 assert.equal(dientesDenticion('adulta').length,32);assert.equal(dientesDenticion('infantil').length,20);assert.equal(dientesDenticion('mixta').length,52);
 for(const n of [0,19,49,56,86,11.5,99])assert.equal(fdiValido(n),false);
 assert.equal(arcadaFDI(75),'inferior');assert.equal(arcadaFDI(65),'superior');
 const c=capture();c.works[0].lines[0].teeth=[{tooth:51,role:'unidad'}];assert.ok(codes(validate(c)).includes('DIENTE_FUERA_DE_DENTICION'));
});
test('CA039/040: mixta elige un número por posición y comparte estado orden',()=>{
 const c=capture({dentition:'mixta',tooth_states:[{tooth:51,state:'ausente'}]});assert.ok(codes(validate(c)).includes('POSICION_DUPLICADA'));
 c.tooth_states=[{tooth:11,state:'ausente'}];assert.ok(codes(validate(c)).includes('ESTADO_PAPEL_IMPOSIBLE'));
 c.tooth_states=[{tooth:11,state:'normal'}];assert.ok(codes(validate(c)).includes('DATOS_INVALIDOS'));
});
test('CA051/053/067: rango respeta orden boca en ambas arcadas y cuadrante',()=>{
 assert.deepEqual(ordenBoca([31,43,32,41,42,33]),[43,42,41,31,32,33]);
 assert.deepEqual(seleccionarRango(13,22,'adulta'),[13,12,11,21,22]);
 assert.deepEqual(seleccionarRango(43,33,'adulta'),[43,42,41,31,32,33]);
 assert.deepEqual(seleccionarRango(11,31,'adulta'),[]);assert.deepEqual(seleccionarCuadrante(5,'infantil'),[55,54,53,52,51]);
});
test('CA046: definitiva/provisional compatibles; dos piezas de igual modalidad bloquean globalmente',()=>{
 const c=capture();c.works.push({...structuredClone(c.works[0]),id:uid(4)});assert.ok(codes(validate(c)).includes('PIEZA_DUPLICADA'));
 const m=new Map([[`${uid(1)}/1`,concept()],[`${uid(5)}/1`,concept({restoration_kind:'provisional'})]]);
 c.works[1].catalog_item_id=uid(5);c.works[1].lines[0].catalog_item_id=uid(5);assert.deepEqual(validarCapturaOdontograma(c,m).errors,[]);
 m.get(`${uid(5)}/1`).restoration_kind='no_aplica';assert.deepEqual(validarCapturaOdontograma(c,m).errors,[]);
});
test('CA043: raro real requiere motivo; ausente no fabrica unidad; sitio planeado sólo Servicios ausente',()=>{
 const c=capture();c.works[0].lines[0].teeth=[{tooth:11,role:'pontico'}];const meta=concept({roles:[{role:'pontico',admits_normal:true,admits_ausente:true,admits_implante:true}]});
 assert.ok(codes(validate(c,meta)).includes('AVISO_SIN_MOTIVO'));c.works[0].lines[0].teeth[0].mark_text='Se extraerá (ejemplo)';assert.deepEqual(validate(c,meta).errors,[]);
 c.works[0].lines[0].teeth[0].role='sitio_planeado';assert.ok(codes(validate(c,meta)).includes('ESTADO_PAPEL_IMPOSIBLE'));
 c.tooth_states=[{tooth:11,state:'ausente'}];assert.deepEqual(validate(c,concept({category:'servicios',service_group:'digital',restoration_kind:'no_aplica',roles:[{role:'sitio_planeado',admits_normal:false,admits_ausente:true,admits_implante:false}]})).errors,[]);
});
test('CA057/067: puente medianoche clínica con conectores confirmados; separado/sinpilar bloquea',()=>{
 const c=capture({tooth_states:[{tooth:11,state:'ausente'}]});c.works[0].lines[0]=line({teeth:[{tooth:12,role:'pilar_puente',mouth_order:1},{tooth:11,role:'pontico',mouth_order:2},{tooth:21,role:'pilar_puente',mouth_order:3}],connectors:[{tooth_a:12,tooth_b:11},{tooth_a:11,tooth_b:21}]});
 const meta=concept({charge_unit:'unidad_puente',roles:[{role:'pilar_puente',admits_normal:true,admits_ausente:false,admits_implante:true},{role:'pontico',admits_normal:true,admits_ausente:true,admits_implante:true}]});
 assert.deepEqual(validate(c,meta).errors,[]);c.works[0].lines[0].connectors=[];assert.ok(codes(validate(c,meta)).includes('ESTRUCTURA_SEPARADA'));
});
test('CA073: remoción usa dientes repuestos y ganchos sin cobrarlos como piezas; diseño bilateral',()=>{
 assert.deepEqual(deducirRemovible([16,17]),{arch:'superior',extension:'unilateral',pieces:2});
 assert.deepEqual(deducirRemovible([16,17],[],true),{arch:'superior',extension:'bilateral',pieces:2});
 assert.deepEqual(deducirRemovible([36,37,45,46,47]),{arch:'inferior',extension:'bilateral',pieces:5});
 assert.deepEqual(deducirRemovible([11,12,13,14,15,16,17,21,22,23,24,25],[26]),{arch:'superior',extension:'bilateral',pieces:12});
});
test('CA047/082: JSON clínico rechaza precios y datos fuera del concepto; guarda no cambia arcada',()=>{
 const c=capture();c.works[0].lines[0].clinical_data={precio:'0'};assert.ok(codes(validate(c)).includes('DETALLE_CLINICO_INVALIDO'));
 c.works[0].lines[0].clinical_data={};c.works[0].lines[0].arch='inferior';assert.ok(codes(validate(c,concept({category:'guardas',allowed_arches:['inferior']}))).includes('DIENTE_FUERA_DE_ARCADA'));
 c.works[0].lines[0].quantity='2';assert.ok(codes(validate(c)).includes('CANTIDAD_DEDUCIDA'));
});

test('CA083/084: excepción sin papel no cobra; dato clínico Otro es cerrado y configurable',()=>{
 const c=capture({tooth_states:[{tooth:11,state:'ausente'}]}),meta=concept({category:'guardas',allowed_arches:['superior'],clinical_fields:['esquema_oclusal','espacio_interoclusal']});
 c.works[0].lines[0].teeth=[{tooth:11}];c.works[0].lines[0].clinical_data={esquema_oclusal:{catalog_key:'guarda_esquemas',code:'otro',other:'Diseño EJEMPLO'},espacio_interoclusal:''};assert.deepEqual(validate(c,meta).errors,[]);
 c.works[0].lines[0].clinical_data.esquema_oclusal.precio='0';assert.ok(codes(validate(c,meta)).includes('DETALLE_CLINICO_INVALIDO'));
 delete c.works[0].lines[0].clinical_data.esquema_oclusal.precio;c.works[0].lines[0].clinical_data.esquema_oclusal.other='';assert.ok(codes(validate(c,meta)).includes('DETALLE_CLINICO_INVALIDO'));
});
