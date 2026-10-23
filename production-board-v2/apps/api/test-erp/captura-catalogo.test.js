import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,other,admin2;
const path='/api/v1/captura/catalogo';
const complete=(changes={})=>({category:'fija',display_name:'Concepto SINTÉTICO de captura',unit:'conjunto',details_schema_version:'sin-detalles-v1',
  synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'pide_material',restoration_kind:'definitiva',
  business_days:0,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,
  allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,
  suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[],...changes});
const body=(concept=complete(),id=null,rev=null)=>({item_id:id,expected_revision:rev,reason:'Ensayo de catálogo',concept});
before(async()=>{
  await owner.query(`INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')`,[randomUUID(),config.labId,USERS.admin]);
  app=await nuevaApp({dispatcher:false});http=cliente(app);
  admin=await sesion('admin');admin2=await sesion('admin');other=await sesion('tecnico');
});
after(async()=>{if(app)await app.close();await owner.end();});
async function create(def=complete()) {
  const r=await http.post(admin,path,body(def));assert.equal(r.status,201,JSON.stringify(r.body));return r.body;
}
test('R59: alta, nueva versión y baja lógica conservan versión y nombre anteriores',async()=>{
  const a=await create();
  const update=await http.post(admin,path,body(complete({display_name:'Nombre cambiado SINTÉTICO'}),a.item_id,a.revision));
  assert.equal(update.status,201,JSON.stringify(update.body));assert.equal(update.body.revision,'2');
  const retired=await http.post(admin,path,body(complete({display_name:'Nombre cambiado SINTÉTICO',enabled:false}),a.item_id,'2'));
  assert.equal(retired.status,201,JSON.stringify(retired.body));
  const old=await owner.query('SELECT display_name,enabled FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 AND version=1',[config.labId,a.item_id]);
  assert.equal(old.rows[0].display_name,'Concepto SINTÉTICO de captura');assert.equal(old.rows[0].enabled,true);
});
test('Idempotencia: misma clave devuelve misma identidad; cuerpo distinto409',async()=>{
  const key=randomUUID(),b=body();
  const a=await http.post(admin,path,b,{key}),replay=await http.post(admin,path,b,{key});
  assert.equal(a.status,201);assert.deepEqual(replay.body,a.body);
  b.concept.display_name='Otro SINTÉTICO';
  const conflict=await http.post(admin,path,b,{key});assert.equal(conflict.status,409);
  assert.equal(conflict.body.code,'OPERACION_REUTILIZADA');
});
test('Dos sesiones editan misma revisión: una nueva versión, otraREVISION_CAMBIO',async()=>{
  const a=await create();
  const rs=await Promise.all([http.post(admin,path,body(complete({display_name:'Carrera A SINTÉTICA'}),a.item_id,'1')),
    http.post(admin2,path,body(complete({display_name:'Carrera B SINTÉTICA'}),a.item_id,'1'))]);
  assert.deepEqual(rs.map(r=>r.status).sort(),[201,409]);
  assert.equal(rs.find(r=>r.status===409).body.code,'REVISION_CAMBIO');
});
test('403 antes de validar o revelar catálogo; sin permiso no se escribe',async()=>{
  const r=await http.post(other,path,{invalid:true});assert.equal(r.status,403);
  const d=await http.get(other,`${path}/${randomUUID()}`);assert.equal(d.status,403);
});
test('Versión/roles inmutables incluso para propietario; runtime no muta catálogo directamente',async()=>{
  const a=await create();
  await assert.rejects(owner.query("UPDATE catalog_item_versions SET display_name='Cambio ilegal' WHERE laboratory_id=$1 AND item_id=$2",[config.labId,a.item_id]));
  await assert.rejects(owner.query('DELETE FROM catalog_item_version_roles WHERE laboratory_id=$1 AND item_id=$2',[config.labId,a.item_id]));
  const c=await owner.connect();try {
    await c.query('SET ROLE innovatech_api');
    await assert.rejects(c.query('UPDATE catalog_items SET current_version=current_version WHERE laboratory_id=$1 AND id=$2',[config.labId,a.item_id]));
  }finally{await c.query('RESET ROLE');c.release();}
});
test('Función no acepta operación no reservada ni laboratorio ajeno',async()=>{
  for(const lab of [config.labId,randomUUID()]) {
    await assert.rejects(owner.query('SELECT captura_guardar_concepto($1,$2,$3,$4,$5,$6)',
      [lab,USERS.admin,randomUUID(),randomUUID(),null,JSON.stringify(complete())]),/NO_AUTORIZADO/);
  }
});
test('Concepto incompleto puede estar inactivo, pero no activarse sin unidad de cobro (los días ya son opcionales: respuesta 5, David 2026-10-22)',async()=>{
  const inactive=complete({enabled:false,business_days:null,charge_unit:null});const a=await create(inactive);
  const r=await http.post(admin,path,body({...inactive,enabled:true},a.item_id,'1'));
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
  const d=await http.get(admin,`${path}/${a.item_id}`);assert.equal(d.body.revision,'1');
});
test('R63: ausente en unidad rechaza; sitio planeado solo Servicios; implante exige política',async()=>{
  for(const def of [complete({roles:[{role:'unidad',admits_normal:false,admits_ausente:true,admits_implante:false}]}),
    complete({roles:[{role:'sitio_planeado',admits_normal:false,admits_ausente:true,admits_implante:false}]}),
    complete({roles:[{role:'unidad',admits_normal:false,admits_ausente:false,admits_implante:true}]})]) {
    const r=await http.post(admin,path,body(def));assert.equal(r.status,422,JSON.stringify(r.body));
  }
});
test('Guardas exigen arcada y double_arch; unidad libre/camposprecio se rechazan',async()=>{
  const r=await http.post(admin,path,body(complete({category:'guardas',charge_unit:'aparato'})));
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
  for(const extra of [{charge_unit:'libre'},{precio:'100.00'}]) {
    const invalid=await http.post(admin,path,body(complete(extra)));assert.equal(invalid.status,400);
  }
});
test('Listado versión vigente sin importes; búsqueda normalizada y filtro tipo',async()=>{
  const a=await create(complete({display_name:'Prótesis Ágil SINTÉTICA'}));
  const r=await http.get(admin,`${path}?category=fija&q=protesis%20agil`);
  assert.equal(r.status,200);assert.ok(r.body.items.some(i=>i.id===a.item_id));
  assert.ok(!JSON.stringify(r.body).includes('precio'));
});
test('R75: tabla de rangos versionada; activar sin precio verificable revierte toda versión',async()=>{
  const cell={extension:'sin_separar',from_pieces:1,to_pieces:null,active:false,charge_unit:null,business_days:null,
    included_pieces:null,all_pieces_included:false,included_clasps:null,all_clasps_included:false,price_key:'rango-1'};
  const def=complete({category:'removible',charge_unit:'celda',material_mode:'no_aplica',business_days:null,
    size_axis:'piezas',cut_points:[],separates_extension:false,cells:[cell]});
  const a=await create(def);
  const active={...def,cells:[{...cell,active:true,charge_unit:'protesis',business_days:0,included_pieces:0,included_clasps:0}]};
  const blocked=await http.post(admin,path,body(active,a.item_id,'1'));
  assert.equal(blocked.status,422,JSON.stringify(blocked.body));assert.equal(blocked.body.code,'PRECIO_CELDA_PENDIENTE');
  const count=await owner.query('SELECT count(*)::int AS n FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2',[config.labId,a.item_id]);
  assert.equal(count.rows[0].n,1);
  const missing=await http.post(admin,path,body({...def,cells:[]},a.item_id,'1'));
  assert.equal(missing.status,422);assert.equal(missing.body.code,'CONCEPTO_INCOMPLETO');
});
test('R93: concepto incluido jamás permite asignar precio, incluso por SQL propietario',async()=>{
  const a=await create(complete({concept_class:'extra',charge_unit:'incluido',material_mode:'no_aplica',roles:[]}));
  const pl=(await owner.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active',[config.labId])).rows[0];
  await assert.rejects(owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price) VALUES($1,$2,$3,$4)',
    [config.labId,pl.id,a.item_id,'0.00']),e=>e.code==='23514'&&e.constraint==='PRECIO_NO_PERMITIDO');
  assert.equal((await owner.query('SELECT count(*)::int n FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',[config.labId,pl.id,a.item_id])).rows[0].n,0);
});
test('R136: prueba sugerida inexistente no se acepta por coincidir con otro código activo',async()=>{
  const proofCode='prueba-'+randomUUID().slice(0,8);
  await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'pruebas',$3,'Prueba SINTÉTICA',$4)`,[config.labId,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['fija']})]);
  const invalid=await http.post(admin,path,body(complete({suggested_proof_codes:['prueba-inexistente-sintetica']})));
  assert.equal(invalid.status,422,JSON.stringify(invalid.body));assert.equal(invalid.body.code,'PRUEBA_NO_VALIDA');
  const valid=await http.post(admin,path,body(complete({suggested_proof_codes:[proofCode]})));
  assert.equal(valid.status,201,JSON.stringify(valid.body));
});
test('R87: aparato exige subgrupo activo del laboratorio y conserva versiones',async()=>{
  const def=complete({category:'ortodoncia',display_name:'Hyrax con 2 bandas SINTÉTICO',unit:'aparato',charge_unit:'aparato',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]});
  const absent=await http.post(admin,path,body(def));
  assert.equal(absent.status,422,JSON.stringify(absent.body));assert.equal(absent.body.code,'CONCEPTO_INCOMPLETO');
  const key='expansores-'+randomUUID().slice(0,8),group=await http.post(admin,'/api/v1/configuracion/catalogos/ortodoncia_subgrupos',
    {code:key,label:'Expansores SINTÉTICOS',description:null,attributes:{}});
  assert.equal(group.status,201,JSON.stringify(group.body));
  const invalid=await http.post(admin,path,body({...def,orthodontic_subgroup_code:'grupo-inexistente'}));
  assert.equal(invalid.status,422,JSON.stringify(invalid.body));assert.equal(invalid.body.code,'SUBGRUPO_NO_VALIDO');
  const hyrax=await create({...def,orthodontic_subgroup_code:key});
  const found=await http.get(admin,`${path}?category=ortodoncia&q=hyrax`);
  assert.equal(found.status,200);assert.equal(found.body.items.find(i=>i.id===hyrax.item_id).subgroup_label,'Expansores SINTÉTICOS');
  const wrongType=await http.post(admin,path,body(complete({orthodontic_subgroup_code:key})));
  assert.equal(wrongType.status,422);assert.equal(wrongType.body.code,'DATOS_INVALIDOS');
  const retired=await http.post(admin,`/api/v1/configuracion/catalogos/ortodoncia_subgrupos/${group.body.item_id}`,
    {expected_revision:'1',label:'Expansores SINTÉTICOS',description:null,active:false,attributes:{}});
  assert.equal(retired.status,200,JSON.stringify(retired.body));
  const blocked=await http.post(admin,path,body({...def,orthodontic_subgroup_code:key,display_name:'Hyrax versión 2 SINTÉTICO'},hyrax.item_id,'1'));
  assert.equal(blocked.status,422);assert.equal(blocked.body.code,'SUBGRUPO_NO_VALIDO');
  assert.equal((await http.get(admin,`${path}/${hyrax.item_id}`)).body.revision,'1');
});
