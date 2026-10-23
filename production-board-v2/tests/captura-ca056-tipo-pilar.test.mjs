import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const rol=(role,admits_normal=true)=>({role,admits_normal,admits_ausente:role==='pontico',admits_implante:true});
const meta={category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'unidad_puente',roles:[rol('pilar_puente'),rol('pontico'),rol('unidad')]};
const linea=(teeth,arch='inferior')=>({line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',arch,teeth,connectors:[{tooth_a:35,tooth_b:36},{tooth_a:36,tooth_b:37}]});
const puente=()=>({dentition:'adulta',tooth_states:[{tooth:36,state:'ausente'}],works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[linea([{tooth:35,role:'pilar_puente',mouth_order:1},{tooth:36,role:'pontico',mouth_order:2,pontic_type:'anatomico'},{tooth:37,role:'pilar_puente',mouth_order:3}])]}]});
const validate=c=>validarCapturaOdontograma(c,new Map([[`${id(1)}/1`,meta]]));
const dientes=c=>c.works[0].lines[0].teeth;
const V129=(n,papel)=>`El tipo de pilar (corona completa o cofia) solo se indica en un pilar de puente; el ${n} es ${papel}.`;

test('CA-056: cofia y corona completa se aceptan en el pilar 35',()=>{
 assert.deepEqual(validate(puente()).errors.filter(e=>e.codigo==='ATRIBUTO_NO_APLICA'),[]);
 for(const tipo of ['cofia','corona_completa']){
  const c=puente();dientes(c)[0].abutment_type=tipo;
  assert.deepEqual(validate(c).errors,[],tipo);
 }
});

test('CA-056/V-129: cofia en póntico se rechaza con el texto literal',()=>{
 const c=puente();dientes(c)[1].abutment_type='cofia';
 const errs=validate(c).errors;
 assert.deepEqual(errs.map(e=>e.codigo),['ATRIBUTO_NO_APLICA']);
 assert.equal(errs[0].mensaje,V129(36,'un póntico'));
 assert.equal(errs[0].diente,36);
});

test('CA-056/V-129: cofia en una unidad se rechaza con el texto literal',()=>{
 const c=puente();dientes(c)[2].role='unidad';dientes(c)[2].abutment_type='cofia';
 const errs=validate(c).errors;
 assert.deepEqual(errs.map(e=>e.codigo),['ATRIBUTO_NO_APLICA']);
 assert.equal(errs[0].mensaje,V129(37,'una unidad'));
 assert.equal(errs[0].diente,37);
});

test('CA-056: un valor fuera del catálogo se rechaza en el pilar',()=>{
 const c=puente();dientes(c)[0].abutment_type='provisional';
 const errs=validate(c).errors;
 assert.deepEqual(errs.map(e=>e.codigo),['ATRIBUTO_NO_APLICA']);
 assert.equal(errs[0].diente,35);
});
