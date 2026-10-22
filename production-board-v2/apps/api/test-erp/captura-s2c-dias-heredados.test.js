import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {proponerFechasCaptura} from '../src/dominio/captura-fechas.js';
import {TIPOS_CAPTURA} from '../../../shared/captura-catalogo.mjs';
// Respuesta 5 (David 2026-10-22), migración 211: un concepto activo puede guardarse sin días y la fecha propuesta usa los de su
// tipo. Datos SINTÉTICOS. 2026-10-23 es viernes (calendario lunes a viernes).
let app,http,admin;
const RECIBIDO='2026-10-23T18:00:00Z',path='/api/v1/captura/catalogo';
const concepto=()=>({category:'fija',display_name:'Concepto sin días SINTÉTICO',unit:'conjunto',details_schema_version:'sin-detalles-v1',
  synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'pide_material',restoration_kind:'definitiva',
  business_days:null,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,
  coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],
  roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]});
before(async()=>{
  await owner.query(`INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'catalogo.gestionar','laboratorio') ON CONFLICT DO NOTHING`,[randomUUID(),config.labId,USERS.admin]);
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
});
after(async()=>{if(app)await app.close();await owner.end();});
async function diasPorTipo(payload){
  const op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','dias-tipo-S2C','confirmed',200,'{}'::jsonb)",[config.labId,USERS.admin,op]);
  const rev=(await owner.query("SELECT coalesce(max(revision),0)+1 AS r FROM settings_versions WHERE laboratory_id=$1 AND scope='captura.dias_habiles_tipo'",[config.labId])).rows[0].r;
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'captura.dias_habiles_tipo',$2,$3::jsonb,$4,$5,'Días por tipo SINTÉTICOS')",[config.labId,rev,JSON.stringify(payload),USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'captura.dias_habiles_tipo',$2) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=EXCLUDED.revision",[config.labId,rev]);
}
test('R5: concepto activo sin días se guarda y su fecha propuesta usa los días del tipo; sin ambos, 409',async()=>{
  const r=await http.post(admin,path,{item_id:null,expected_revision:null,reason:'Ensayo R5',concept:concepto()});
  assert.equal(r.status,201,JSON.stringify(r.body));
  const v=(await owner.query('SELECT enabled,business_days FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 AND version=1',[config.labId,r.body.item_id])).rows[0];
  assert.equal(v.enabled,true);assert.equal(v.business_days,null);
  await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
  const trabajo=()=>({id:randomUUID(),tipo:'fija',conceptos:[{item_id:r.body.item_id,item_version:'1',item_name:'Concepto sin días SINTÉTICO',business_days:v.business_days}]});
  await diasPorTipo(Object.fromEntries(TIPOS_CAPTURA.map(t=>[t,null])));
  await assert.rejects(proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[trabajo()]}),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE');
  await diasPorTipo({...Object.fromEntries(TIPOS_CAPTURA.map(t=>[t,null])),fija:2});
  const [p]=await proponerFechasCaptura(owner,config,{received_at:RECIBIDO,trabajos:[trabajo()]});
  assert.equal(p.proposal_business_days,2);assert.equal(p.proposed_due_date,'2026-10-27');
});
