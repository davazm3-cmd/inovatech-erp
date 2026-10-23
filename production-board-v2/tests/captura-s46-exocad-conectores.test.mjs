// S46-T2 · CA-154 y CA-157 (R-154, R-157, DEC-CAP-58, DEC-CAP-59, DEC-CAP-108). Datos sintéticos.
import test from 'node:test';import assert from 'node:assert/strict';
import{construirDentalProjectCaptura as generar,REGLA_CONECTORES_PROGRAMADA}from'../shared/captura-exocad-xml.mjs';
import{AVISO_EXOCAD}from'../apps/web/src/components/captura/exocadUI.mjs';
const id=n=>`f0000000-0000-4000-8000-00000000000${n}`;
const settings={patient_label:'folio',dental_db_build_date:'2026-01-01',dental_db_product_name:'DentalDB SINTÉTICO',database_guid:id(4),work_params_required:false,antagonist_material_name:'Antagonista SINTÉTICO',implant_types:{},color_codes:{}};
const roles=['unidad','pilar_puente','pontico'].map(role=>({role,pontic_type:null,abutment_type:null,restoration_kind:'definitiva',reconstruction_type:'AnatomicCrown',preparation_type:'Crown',status:'verificado',evidence:'SINTÉTICA'}));
const mappings=new Map([[`${id(3)}/1`,{roles,material:{code:'M',name:'Material SINTÉTICO'}}]]);
const orden=(dientes,conectores)=>({order_id:id(1),header_revision:'1',revision:'1',header:{patient_reference:'P SINTÉTICO',received_at:null,instructions:null},cycle:{folio:'F-1'},tooth_states:[],works:[{work_id:id(2),work_revision:'1',category:'fija',lines:[{line_key:id(3),catalog_item_id:id(3),catalog_item_version:'1',restoration_kind:'definitiva',teeth:dientes.map(([tooth,role])=>({tooth,role})),connectors:conectores}]}]});
const correr=order=>generar({order,practiceName:'Clínica SINTÉTICA',settings,mappings,selectedWorkIds:[id(2)]});
const puente=(a,b,c)=>orden([[a,'pilar_puente'],[b,'pontico'],[c,'pilar_puente']],[{tooth_a:a,tooth_b:b},{tooth_a:b,tooth_b:c}]);

test('CA-154: puentes 12-11-21 y 16-15-14 no exportan estructura y dicen por qué (DEC-CAP-108)',async()=>{
  for(const [a,b,c] of [[12,11,21],[16,15,14]]){
    await assert.rejects(correr(puente(a,b,c)),e=>{
      assert.equal(e.code,'CONFIGURACION_PENDIENTE');
      assert.ok(e.missing.some(m=>m.cause==='ESTRUCTURA_PENDIENTE_VERIFICACION'));
      assert.match(e.message,/estructuras .*no se exportan hasta confirmar la regla de conectores con un puente posterior real/);
      return true;});
  }
});
test('CA-157: sin estructura, el archivo sale marcado pendiente y sin conectores',async()=>{
  const r=await correr(orden([[11,'unidad']],[]));
  assert.equal(r.pending_verification,true);
  const xml=r.content.toString('utf8');
  assert.ok(!/<MesialConnector>true</.test(xml));
  assert.match(AVISO_EXOCAD,/^Pendiente de verificación .*Las estructuras no se exportan\.$/);
});
test('decisión 29a: sin contenido de WorkParams el bloque se omite (no sale vacío)',async()=>{
  const xml=(await correr(orden([[11,'unidad']],[]))).content.toString('utf8');
  assert.ok(!/<WorkParams[ >\/]/.test(xml));
});
test('decisión 30a: aun con las pruebas piloto aprobadas (liberada) el puente sigue retenido mientras la regla de conectores no esté programada',async()=>{
  const rolesP=roles.map(r=>r.role==='pontico'?{...r,pontic_type:'anatomico',reconstruction_type:'AnatomicPontic'}:r),mapP=new Map([[`${id(3)}/1`,{roles:rolesP,material:{code:'M',name:'Material SINTÉTICO'}}]]);
  const o=puente(16,15,14);o.works[0].lines[0].teeth=o.works[0].lines[0].teeth.map(t=>t.role==='pontico'?{...t,pontic_type:'anatomico'}:t);
  await assert.rejects(generar({order:o,practiceName:'Clínica SINTÉTICA',settings,mappings:mapP,selectedWorkIds:[id(2)]}),e=>e.missing.some(m=>m.cause==='ESTRUCTURA_PENDIENTE_VERIFICACION'));
  assert.equal(REGLA_CONECTORES_PROGRAMADA,false);
  await assert.rejects(generar({order:o,practiceName:'Clínica SINTÉTICA',settings,mappings:mapP,selectedWorkIds:[id(2)],liberada:true}),e=>e.missing.some(m=>m.cause==='ESTRUCTURA_PENDIENTE_VERIFICACION'));
  const bloqueada=await generar({order:orden([[11,'unidad']],[]),practiceName:'Clínica SINTÉTICA',settings,mappings,selectedWorkIds:[id(2)]});
  assert.equal(bloqueada.pending_verification,true);
});
