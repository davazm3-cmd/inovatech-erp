import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const rol=role=>({role,admits_normal:true,admits_ausente:false,admits_implante:false});
const run=(meta,quantity,teeth)=>{
 const line={line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',teeth,connectors:[],...(quantity===undefined?{}:{quantity})};
 const c={dentition:'adulta',tooth_states:[],works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[line]}]};
 return validarCapturaOdontograma(c,new Map([[`${id(1)}/1`,meta]])).errors;
};
const msgs=(e,codigo)=>e.filter(x=>x.codigo===codigo).map(x=>x.mensaje);

test('V-163: gancho con 2 ganchos marcados',()=>{
 const meta={category:'removible',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'gancho',display_name:'Gancho colado',roles:[rol('pilar_removible')]};
 const e=run(meta,'5',[{tooth:13,role:'pilar_removible'},{tooth:23,role:'pilar_removible'}]);
 assert.deepEqual(msgs(e,'CANTIDAD_DEDUCIDA'),['La cantidad de «Gancho colado» sale de los ganchos marcados (2); no se escribe a mano.']);
});

test('V-163: pieza con 3 dientes marcados',()=>{
 const meta={category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'pieza',display_name:'Corona EJEMPLO',roles:[rol('unidad')]};
 const e=run(meta,'7',[11,12,13].map(tooth=>({tooth,role:'unidad'})));
 assert.deepEqual(msgs(e,'CANTIDAD_DEDUCIDA'),['La cantidad de «Corona EJEMPLO» sale de los dientes marcados (3); no se escribe a mano.']);
});

test('V-176/V-181: cantidad 0 y 1.5 en un aparato',()=>{
 const meta={category:'ortodoncia',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'no_aplica',charge_unit:'aparato',orthodontic_subgroup_code:'ejemplo',roles:[]};
 for(const q of ['0','1.5'])assert.deepEqual(msgs(run(meta,q,[]),'CANTIDAD_INVALIDA'),['Cantidad de «la línea»: escriba un número entero mayor que cero (1, 2, 3…).']);
});
