import {randomUUID} from 'node:crypto';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';
import {TIPOS_CAPTURA} from '../../../shared/captura-catalogo.mjs';

// S25-T1 · CA-061 · R-61 · V-073, V-078, A-09. Datos SINTÉTICOS.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 const op=randomUUID(),rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','S25T1-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'S25T1 SINTÉTICA')",[config.labId,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);
});
after(async()=>{await app?.close();await owner.end();});
const ordenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const sinConceptos=async()=>{
 for(const tipo of TIPOS_CAPTURA){if(tipo==='ortodoncia')continue; // V-185 (R-87) tiene su propia prueba y texto
  const n=(await owner.query(`SELECT count(*)::int n FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=$1 AND i.category=$2 AND v.enabled AND v.concept_class IS NOT NULL AND v.charge_unit IS NOT NULL`,[config.labId,tipo])).rows[0].n;if(!n)return tipo;}
 return null;
};

test('A-09 / V-073: guía quirúrgica (Servicios) en un trabajo de Ortodoncia da 422 CONCEPTO_DE_OTRO_TIPO con el texto literal',async()=>{
 const guia=await conceptoSonda(env,definicionSonda({category:'servicios',service_group:'digital',display_name:'Guía quirúrgica S25T1 SINTÉTICA',charge_unit:'cantidad',roles:[]}),{prices:{unico:'100.00'}});
 const work={...trabajoSonda(guia,lineaSonda(guia,{quantity:'1'})),selected_type:'ortodoncia'},antes=await ordenes();
 const r=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[work]));
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'CONCEPTO_DE_OTRO_TIPO');
 assert.equal(r.body.message,'Guía quirúrgica S25T1 SINTÉTICA es de Servicios y este trabajo es de Ortodoncia. Búsquelo en su tipo o cambie el tipo del trabajo.');
 assert.equal(await ordenes(),antes);
});

test('V-078: un tipo sin conceptos activos responde 409 CONFIGURACION_PENDIENTE con el nombre del tipo y no guarda',async()=>{
 const base=await conceptoSonda(env,definicionSonda({display_name:'Base S25T1 SINTÉTICA'}),{prices:{unico:'100.00'}});
 const tipo=await sinConceptos();assert.ok(tipo,'la base de prueba debe tener un tipo sin conceptos activos');
 const work={...trabajoSonda(base,lineaSonda(base,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]})),selected_type:tipo,catalog_item_id:null,catalog_item_version:null,lines:[]},antes=await ordenes();
 const nombre={fija:'Fija',implante:'Implantes',removible:'Removible',guardas:'Guarda',ortodoncia:'Ortodoncia',servicios:'Servicios'}[tipo];
 const r=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[work]));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal(r.body.message,`El laboratorio no tiene conceptos activos de ${nombre}. Quien administra el catálogo puede darlos de alta en Configuración › Catálogo.`);
 assert.equal(await ordenes(),antes);
});
// V-359 (R-61, decisión de David 2026-10-21): después de enviar, el tipo de un trabajo conservado no cambia.
test('V-359: en una orden enviada, cambiar el concepto de un trabajo a otro tipo da 422 TIPO_NO_EDITABLE y no crea versión',async()=>{
 const unidad=[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],base={material_mode:'no_aplica',restoration_kind:'definitiva',charge_unit:'pieza',roles:unidad};
 const corona=await conceptoSonda(env,definicionSonda({...base,category:'fija',display_name:'Corona V359 SINTÉTICA'}),{prices:{unico:'400.00'}});
 const implante=await conceptoSonda(env,definicionSonda({...base,category:'implante',display_name:'Implante V359 SINTÉTICO'}),{prices:{unico:'1200.00'}});
 const sent=await env.post('/api/v1/configuracion/catalogos/elementos_enviados',{code:'v359-modelo',label:'Modelo V359 SINTÉTICO',description:null,attributes:{tipos_trabajo:['fija','implante'],avisar_si_falta_en:[]}});
 assert.equal(sent.status,201,JSON.stringify(sent.body));
 const linea=lineaSonda(corona,{teeth:[{tooth:11,role:'unidad'}]}),trabajo={...trabajoSonda(corona,linea),selected_type:'fija'};
 const body=cuerpoSonda(env,[trabajo],{items:[{kind:'catalogo',item_code:'v359-modelo'}]});
 const created=await env.post('/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));
 const id=created.body.order_id,work=created.body.works[0].work_id;
 let dto=await env.dto(id);
 const enviado=await env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:dto.revision});assert.equal(enviado.status,200,JSON.stringify(enviado.body));
 dto=await env.dto(id);
 const trabImp={...trabajoSonda(implante,lineaSonda(implante,{teeth:[{tooth:11,role:'unidad'}]})),client_work_key:trabajo.client_work_key,work_id:work,selected_type:'implante'};
 const r=await env.post(`/api/v1/captura/ordenes/${id}/edicion`,{edit:{...body,expected_revision:dto.revision,reason:'Cambio de tipo V359 SINTÉTICO',works:[trabImp]},expected_admin_revision:dto.admin_revision,reenviar:false,quote_reference:null});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'TIPO_NO_EDITABLE');
 assert.equal(r.body.message,'Después de enviar, el tipo de un trabajo no cambia: retire el trabajo y agregue otro.');
 const w=(await owner.query('SELECT work_revision::text r FROM works WHERE laboratory_id=$1 AND id=$2',[config.labId,work])).rows[0];assert.equal(w.r,'1');
 const despues=await env.dto(id);assert.equal(despues.revision,dto.revision);assert.equal(despues.works[0].selected_type,'fija');
});
