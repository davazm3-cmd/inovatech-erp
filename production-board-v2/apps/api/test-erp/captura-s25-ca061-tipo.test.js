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
// Bloqueo del cambio de tipo después de enviar: sin código ni texto en la SPEC (R-61 solo lo enuncia); el servidor hoy responde 200. Pendiente de decisión.
