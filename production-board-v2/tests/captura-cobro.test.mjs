import test from 'node:test';
import assert from 'node:assert/strict';
import {cantidadesCobro} from '../shared/captura-cobro.mjs';

test('R91/DP24: un puente por papel separa pilares y pónticos, sin duplicar material',()=>{
 const line={teeth:[{tooth:11,role:'pilar_puente'},{tooth:12,role:'pontico'},{tooth:13,role:'pilar_puente'}]};
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'papel_puente'}),[{price_key:'pilar_puente',quantity:'2'},{price_key:'pontico',quantity:'1'}]);
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'unidad_puente'}),[{price_key:'unico',quantity:'3'}]);
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'pieza'}),[{price_key:'unico',quantity:'3'}]);
});
test('R91/R74: ambas son dos arcadas, una total es una prótesis sin dientes',()=>{
 assert.deepEqual(cantidadesCobro({arch:'ambas'},{charge_unit:'arcada'}),[{price_key:'unico',quantity:'2'}]);
 assert.deepEqual(cantidadesCobro({arch:'superior'},{charge_unit:'protesis'}),[{price_key:'unico',quantity:'1'}]);
 assert.throws(()=>cantidadesCobro({arch:'ambas'},{charge_unit:'protesis'}),{code:'ARCADA_REQUERIDA'});
});
test('R91: cantidad clínica entera capturada, sin convertirla a cantidad de UP',()=>{
 assert.deepEqual(cantidadesCobro({quantity:'12'},{charge_unit:'aparato'}),[{price_key:'unico',quantity:'12'}]);
 for(const quantity of ['0','1.5','01','-1'])assert.throws(()=>cantidadesCobro({quantity},{charge_unit:'cantidad'}),{code:'CANTIDAD_INVALIDA'});
});
test('R75/R76: celda por pieza y prótesis, inactiva como faltante y nunca cero',()=>{
 const line={teeth:[{tooth:16,role:'diente_repuesto'},{tooth:17,role:'diente_repuesto'}]};
 const cell={active:true,price_key:'unilateral_1_3',from_pieces:1,to_pieces:3,charge_unit:'pieza'};
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'celda'},{cell}),[{price_key:'unilateral_1_3',quantity:'2'}]);
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'celda'},{cell:{...cell,charge_unit:'protesis'}}),[{price_key:'unilateral_1_3',quantity:'1'}]);
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'celda'},{cell:{...cell,active:false}}),[{price_key:'unilateral_1_3',quantity:null,pending:'CELDA_INACTIVA'}]);
});
test('R76: gancho incluible requiere inclusión explícita y no admite saldo negativo',()=>{
 const line={teeth:[{tooth:16,role:'anclaje_componente'},{tooth:26,role:'anclaje_componente'}]};
 assert.throws(()=>cantidadesCobro(line,{charge_unit:'gancho',clasp_includable:true}),{code:'INCLUSION_GANCHOS_PENDIENTE'});
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'gancho',clasp_includable:true},{includedClasps:1}),[{price_key:'unico',quantity:'1',included_quantity:'1'}]);
 assert.throws(()=>cantidadesCobro(line,{charge_unit:'gancho',clasp_includable:false},{includedClasps:1}),{code:'GANCHO_NO_INCLUIBLE'});
 assert.deepEqual(cantidadesCobro(line,{charge_unit:'incluido'}),[]);
});
