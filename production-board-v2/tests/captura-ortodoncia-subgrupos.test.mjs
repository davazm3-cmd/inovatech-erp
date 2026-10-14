import test from 'node:test';
import assert from 'node:assert/strict';
import {FIELDS} from '../apps/web/src/components/configuracion/serviciosCatalogoUI.mjs';
import {prepararSubgrupoOrtodoncia} from '../apps/web/src/components/configuracion/ortodonciaSubgruposUI.mjs';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';

const item=()=>({id:'00000000-0000-4000-8000-000000000087',revision:'2',category:'ortodoncia',
 definition:Object.fromEntries(FIELDS.filter(k=>k!=='category').map(k=>[k,null])),roles:[],cells:[]});
const subgroup={code:'expansores',label:'Expansores SINTÉTICOS',active:true};

test('CA-087: clasificar aparato conserva la definición vigente y exige subgrupo activo',()=>{
 const apparatus=item();apparatus.definition.display_name='Hyrax con 2 bandas SINTÉTICO';apparatus.definition.concept_class='principal';
 assert.deepEqual(prepararSubgrupoOrtodoncia(apparatus,{...subgroup,active:false},'Motivo').error,'Seleccione un subgrupo activo.');
 const result=prepararSubgrupoOrtodoncia(apparatus,subgroup,'  Clasificación del laboratorio  ');
 assert.equal(result.body.expected_revision,'2');assert.equal(result.body.concept.orthodontic_subgroup_code,'expansores');
 assert.equal(result.body.concept.display_name,'Hyrax con 2 bandas SINTÉTICO');assert.equal(result.body.reason,'Clasificación del laboratorio');
 assert.equal(apparatus.definition.orthodontic_subgroup_code,undefined);
});

test('CA-087: un aparato histórico sin subgrupo conserva lectura pero no admite nueva captura',()=>{
 const workId='00000000-0000-4000-8000-000000000088',itemId=item().id;
 const capture={dentition:'adulta',tooth_states:[],works:[{id:workId,revision:'1',catalog_item_id:itemId,catalog_item_version:'2',lines:[{line_no:1,line_key:'00000000-0000-4000-8000-000000000089',catalog_item_id:itemId,catalog_item_version:'2',quantity:'1',arch:'superior',teeth:[],connectors:[]}]}]};
 const definition={category:'ortodoncia',concept_class:'principal',display_name:'Hyrax histórico SINTÉTICO',material_mode:'no_aplica',restoration_kind:'no_aplica',charge_unit:'aparato',roles:[],orthodontic_subgroup_code:null};
 const catalog=new Map([[`${itemId}/2`,definition]]);
 assert.ok(validarCapturaOdontograma(capture,catalog).errors.some(e=>e.codigo==='CONFIGURACION_PENDIENTE'));
 catalog.set(`${itemId}/2`,{...definition,orthodontic_subgroup_code:'expansores'});
 assert.equal(validarCapturaOdontograma(capture,catalog).errors.some(e=>e.codigo==='CONFIGURACION_PENDIENTE'),false);
});
