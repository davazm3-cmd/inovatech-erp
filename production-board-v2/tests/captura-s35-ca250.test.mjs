// S35-T2 (CA-250, R-250): textos V-106/V-356 y conteo por unidad del sitio planeado. Datos de ejemplo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
import {cantidadesCobro} from '../shared/captura-cobro.mjs';
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sitio={role:'sitio_planeado',admits_normal:false,admits_ausente:true,admits_implante:false};
const guia=(extra={})=>({category:'servicios',service_group:'digital',display_name:'Guía quirúrgica (ejemplo)',concept_class:'principal',material_mode:'no_aplica',restoration_kind:'no_aplica',charge_unit:'pieza',roles:[sitio],...extra});
const captura=(teeth,states)=>({dentition:'adulta',tooth_states:states,works:[{id:uid(2),revision:'1',catalog_item_id:uid(1),catalog_item_version:'1',lines:[{line_no:1,line_key:uid(3),catalog_item_id:uid(1),catalog_item_version:'1',teeth,connectors:[]}]}]});
const validar=(c,meta)=>validarCapturaOdontograma(c,new Map([[`${uid(1)}/1`,meta]]));
const sitios=(...ns)=>ns.map(tooth=>({tooth,role:'sitio_planeado'}));
test('CA250: 36 y 46 ausentes como sitio planeado en la guía no dan errores y se cuentan por unidad',()=>{
 const c=captura(sitios(36,46),[{tooth:36,state:'ausente'},{tooth:46,state:'ausente'}]);
 assert.deepEqual(validar(c,guia()).errors,[]);
 assert.deepEqual(cantidadesCobro(c.works[0].lines[0],guia()),[{price_key:'unico',quantity:'2'}]);
});
test('CA250 / V-356: Normal o Implante como sitio planeado, texto literal',()=>{
 for(const [estado,states] of [['normal',[]],['implante',[{tooth:11,state:'implante'}]]]){
  const e=validar(captura(sitios(11),states),guia()).errors;
  assert.deepEqual(e.map(x=>[x.codigo,x.mensaje]),[['ESTADO_PAPEL_IMPOSIBLE',`El diente 11 está ${estado}: un sitio planeado de «Guía quirúrgica (ejemplo)» va en un diente ausente. Cambie el estado del diente.`]]);
 }
});
test('CA250 / V-106: concepto que no declara el papel o no es de Servicios, texto literal',()=>{
 const c=captura(sitios(36),[{tooth:36,state:'ausente'}]);
 const e1=validar(c,guia({display_name:'Modelo impreso (ejemplo)',roles:[]})).errors;
 assert.deepEqual(e1.map(x=>[x.codigo,x.mensaje]),[['PAPEL_NO_ADMITIDO','Modelo impreso (ejemplo) no se usa como un sitio planeado.']]);
 const e2=validar(c,guia({category:'fija',service_group:null,display_name:'Corona (ejemplo)',restoration_kind:'definitiva',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]})).errors;
 assert.deepEqual(e2.map(x=>[x.codigo,x.mensaje]),[['PAPEL_NO_ADMITIDO','Corona (ejemplo) no se usa como un sitio planeado.']]);
});
test('CA250 / R-46: dos conceptos definitivos con el mismo sitio planeado no dan PIEZA_DUPLICADA',()=>{
 const c=captura(sitios(36),[{tooth:36,state:'ausente'}]);
 c.works.push({...structuredClone(c.works[0]),id:uid(4)});c.works[1].catalog_item_id=uid(5);c.works[1].lines[0].catalog_item_id=uid(5);c.works[1].lines[0].line_key=uid(6);
 const meta=guia({restoration_kind:'definitiva'});
 assert.deepEqual(validarCapturaOdontograma(c,new Map([[`${uid(1)}/1`,meta],[`${uid(5)}/1`,meta]])).errors,[]);
});
