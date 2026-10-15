import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

// CA-063 / V-105: «Corona sobre implante» en un diente Normal se bloquea con la sugerencia literal de la SPEC.
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const meta={display_name:'Corona sobre implante',category:'implante',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'pieza',retention:'atornillada_directa',roles:[{role:'unidad',admits_normal:false,admits_ausente:false,admits_implante:true}]};
const capture=estados=>({dentition:'adulta',tooth_states:estados,works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[{line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',teeth:[{tooth:14,role:'unidad'}],connectors:[]}]}]});
const validate=c=>validarCapturaOdontograma(c,new Map([[`${id(1)}/1`,meta]]));

test('CA-063 S24: corona sobre implante en un diente Normal da ESTADO_NO_ADMITIDO con el texto de V-105',()=>{
 const errores=validate(capture([])).errors.filter(e=>e.codigo==='ESTADO_NO_ADMITIDO');
 assert.equal(errores.length,1);
 assert.equal(errores[0].mensaje,'Corona sobre implante solo se usa en dientes Implante; el 14 está Normal. Cambie el estado del diente o el concepto.');
 assert.equal(errores[0].diente,14);
});

test('CA-063 S24: el mismo diente marcado Implante no tiene ese bloqueo',()=>{
 const codigos=validate(capture([{tooth:14,state:'implante'}])).errors.map(e=>e.codigo);
 assert.ok(!codigos.includes('ESTADO_NO_ADMITIDO'),JSON.stringify(codigos));
});
