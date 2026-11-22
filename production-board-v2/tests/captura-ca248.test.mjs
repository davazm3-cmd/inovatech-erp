import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const meta={category:'ortodoncia',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'no_aplica',charge_unit:'aparato',orthodontic_subgroup_code:'ejemplo',roles:[]};
const catalog=new Map([[`${id(1)}/1`,meta]]);
const capture=quantity=>({dentition:'adulta',tooth_states:[],works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[{line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',quantity,teeth:[],connectors:[]}]}]});
const errors=(quantity,limit)=>validarCapturaOdontograma(capture(quantity),catalog,{tope_por_linea:limit}).errors;

test('CA-248: 50 se acepta; 51 muestra el tope exacto sin alterar la cantidad',()=>{
 assert.deepEqual(errors('50',50),[]);
 assert.deepEqual(errors('51',50).filter(e=>e.codigo==='CANTIDAD_INVALIDA').map(e=>e.mensaje),['La cantidad máxima es 50.']);
 assert.equal(capture('51').works[0].lines[0].quantity,'51');
});

test('CA-248: sin tope, 120 se acepta; el formato entero sigue obligatorio',()=>{
 assert.deepEqual(errors('120',null),[]);
 {const m=errors('1.5',null).filter(e=>e.codigo==='CANTIDAD_INVALIDA').map(e=>e.mensaje);assert.equal(m.length,1);assert.match(m[0],/^Cantidad de «.+»: escribe un número entero mayor que cero/);}
});

test('CA-248: cantidades derivadas de dientes no reciben el tope',()=>{
 const derived=new Map([[`${id(1)}/1`,{...meta,category:'fija',charge_unit:'pieza',restoration_kind:'definitiva',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]}]]);
 const c=capture(undefined);c.works[0].lines[0].teeth=[{tooth:11,role:'unidad'}];delete c.works[0].lines[0].quantity;
 assert.deepEqual(validarCapturaOdontograma(c,derived,{tope_por_linea:1}).errors,[]);
});
