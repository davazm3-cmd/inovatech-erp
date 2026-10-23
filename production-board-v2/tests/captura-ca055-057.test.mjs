import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
import {construirDentalProjectCaptura,ExocadPendiente} from '../shared/captura-exocad-xml.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const meta={category:'fija',concept_class:'principal',material_mode:'incluye_material',restoration_kind:'definitiva',charge_unit:'unidad_puente',roles:[{role:'pilar_puente',admits_normal:true,admits_ausente:false,admits_implante:true},{role:'pontico',admits_normal:false,admits_ausente:true,admits_implante:false}]};
const capture=()=>({dentition:'adulta',tooth_states:[{tooth:12,state:'ausente'}],works:[{id:id(2),revision:'1',catalog_item_id:id(1),catalog_item_version:'1',lines:[{line_no:1,line_key:id(3),catalog_item_id:id(1),catalog_item_version:'1',arch:'superior',teeth:[{tooth:13,role:'pilar_puente',mouth_order:1,abutment_type:'cofia'},{tooth:12,role:'pontico',mouth_order:2,pontic_type:'anatomico'},{tooth:11,role:'pilar_puente',mouth_order:3}],connectors:[{tooth_a:13,tooth_b:12},{tooth_a:12,tooth_b:11}]}]}]});
const validate=c=>validarCapturaOdontograma(c,new Map([[`${id(1)}/1`,meta]]));
const codes=c=>validate(c).errors.map(e=>e.codigo);

test('CA-055/056: atributos pertenecen al papel y no cambian papeles válidos',()=>{
 const c=capture();assert.deepEqual(validate(c).errors,[]);
 c.works[0].lines[0].teeth[1].pontic_type='reducido';assert.deepEqual(validate(c).errors,[]);
 c.works[0].lines[0].teeth[0].pontic_type='anatomico';assert.deepEqual(codes(c),['ATRIBUTO_NO_APLICA']);
 delete c.works[0].lines[0].teeth[0].pontic_type;
 c.works[0].lines[0].teeth[1].abutment_type='cofia';assert.deepEqual(codes(c),['ATRIBUTO_NO_APLICA']);
 delete c.works[0].lines[0].teeth[1].abutment_type;
 c.works[0].lines[0].teeth[0].role='unidad';c.works[0].lines[0].teeth[0].pontic_type='anatomico';assert.ok(codes(c).includes('PAPEL_NO_ADMITIDO'));assert.ok(!codes(c).includes('ATRIBUTO_NO_APLICA'));
});

test('CA-057: conector de otra arcada se rechaza, un tramo abierto no se guarda y cantiléver avisa',()=>{
 const c=capture();c.works[0].lines[0].connectors=[{tooth_a:13,tooth_b:12}];assert.ok(codes(c).includes('ESTRUCTURA_SEPARADA'));
 c.works[0].lines[0].connectors=[{tooth_a:13,tooth_b:12},{tooth_a:12,tooth_b:11}];
 const crossing=capture();crossing.works[0].lines[0].teeth=[{tooth:16,role:'pilar_puente',mouth_order:1},{tooth:46,role:'pilar_puente',mouth_order:2}];crossing.works[0].lines[0].arch=null;crossing.works[0].lines[0].connectors=[{tooth_a:16,tooth_b:46}];assert.ok(codes(crossing).includes('CONECTOR_INVALIDO'));
 c.works[0].lines[0].connectors=[{tooth_a:13,tooth_b:12},{tooth_a:12,tooth_b:11}];
 c.works[0].lines[0].teeth[2].role='pontico';c.works[0].lines[0].teeth[2].mark_text='Extracción planeada (sintético)';
 assert.ok(validate(c).warnings.some(w=>w.codigo==='PONTICO_EN_EXTREMO'));
});

test('CA-055: un póntico sin tipo no produce archivo exocad parcial',async()=>{
 const c=capture(),line=c.works[0].lines[0];line.teeth[1].pontic_type=null;line.teeth=[line.teeth[1]];line.connectors=[];
 const order={order_id:id(4),header:{received_at:'2026-01-01',patient_reference:'Paciente sintético'},cycle:{folio:'SINTETICO'},tooth_states:c.tooth_states,works:[{work_id:id(2),category:'fija',lines:[{...line,material_item_id:null,restoration_kind:'definitiva'}]}]};
 const settings={patient_label:'folio',dental_db_build_date:'2026-01-01',dental_db_product_name:'DentalDB SINTETICO',database_guid:id(5),work_params_required:false,antagonist_material_name:'Antagonista SINTETICO'};
 const mappings=new Map([[`${id(1)}/1`,{roles:[{role:'pontico',pontic_type:'anatomico',abutment_type:null,restoration_kind:'definitiva',reconstruction_type:'AnatomicPontic',preparation_type:'None',status:'verificado',evidence:'Muestra sintética'}],material:{code:'SINTETICO',name:'Material sintético'}}]]);
 await assert.rejects(construirDentalProjectCaptura({order,practiceName:'Laboratorio sintético',settings,mappings,selectedWorkIds:[id(2)]}),e=>e instanceof ExocadPendiente&&e.code==='CONFIGURACION_PENDIENTE'&&e.missing.some(v=>v.tooth===12&&v.cause==='EQUIVALENCIA_NO_VERIFICADA'));
});
