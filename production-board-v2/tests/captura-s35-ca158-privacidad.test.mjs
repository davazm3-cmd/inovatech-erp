import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {construirDentalProjectCaptura} from '../shared/captura-exocad-xml.mjs';
import {puedeExportarExocad} from '../apps/web/src/components/captura/exocadUI.mjs';
// CA-158 · R-158 (SPEC §6.8): el archivo lleva datos del paciente según la configuración; sin archivos reales en el repositorio.
const PACIENTE='Paciente Privacidad SINTÉTICO Ñandú',FOLIO='F-S35-0158',CONSULTORIO='Consultorio SINTÉTICO CA158';
const item=randomUUID(),orderId=randomUUID(),workId=randomUUID();
const order={order_id:orderId,header:{patient_reference:PACIENTE,received_at:null,instructions:null},cycle:{folio:FOLIO},tooth_states:[],works:[{work_id:workId,category:'fija',lines:[{line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
const mappings=new Map([[`${item}/1`,{roles:[{role:'unidad',pontic_type:null,abutment_type:null,restoration_kind:'definitiva',reconstruction_type:'AnatomicCrown',preparation_type:'Crown',status:'verificado',evidence:'Sintética'}],material:{code:'MAT',name:'Material SINTÉTICO'}}]]);
const settings=label=>({patient_label:label,dental_db_build_date:'2026-01-01',dental_db_product_name:'DentalDB SINTÉTICO',database_guid:'f0000000-0000-4000-8000-000000000158',work_params_required:false,antagonist_material_name:'Antagonista SINTÉTICO',implant_types:{},color_codes:{}});
const generar=label=>construirDentalProjectCaptura({order,practiceName:CONSULTORIO,settings:settings(label),mappings,selectedWorkIds:[workId]}).then(a=>a.content.toString('utf8'));
test('CA-158 [repositorio]: ningún .dentalProject versionado',()=>{
 const raiz=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
 const archivos=execFileSync('git',['ls-files','-z'],{cwd:raiz,encoding:'utf8'}).split('\0').filter(Boolean);
 assert.ok(archivos.length>0);
 assert.deepEqual(archivos.filter(f=>/\.dentalproject(\.xml)?$/i.test(f)||/\.dentalproject\./i.test(f)),[]);
});
test('CA-158 [folio]: el XML lleva consultorio y folio, y no el nombre del paciente',async()=>{
 const xml=await generar('folio');
 assert.ok(xml.includes(CONSULTORIO));assert.ok(xml.includes(FOLIO));
 assert.ok(!xml.includes(PACIENTE));assert.ok(!xml.includes('Privacidad'));
 assert.match(xml,/<PatientName \/>/);
});
test('CA-158 [nombre]: con nombre el XML lo lleva y no el folio',async()=>{
 const xml=await generar('nombre');
 assert.ok(xml.includes(CONSULTORIO));assert.ok(xml.includes(PACIENTE));assert.ok(!xml.includes(FOLIO));
});
test('CA-158 [sin valor por defecto]: sin patient_label no se genera',async()=>{
 await assert.rejects(()=>generar(undefined),e=>e.code==='CONFIGURACION_PENDIENTE'||/configuración/i.test(e.message));
});
test('CA-158 [portal]: la vista no ofrece exportar a ningún contexto del portal, ni con permisos',()=>{
 const todos=['ordenes.leer','ordenes.exportar'];
 for(const kind of ['clinic_admin','clinic_staff','clinic_dentist','independent_dentist'])assert.equal(puedeExportarExocad({context:{kind},permissions:todos}),false,kind);
 assert.equal(puedeExportarExocad({context:{kind:'lab_staff'},permissions:todos}),true);
 assert.equal(puedeExportarExocad({context:{kind:'lab_staff'},permissions:['ordenes.leer']}),false);
});
