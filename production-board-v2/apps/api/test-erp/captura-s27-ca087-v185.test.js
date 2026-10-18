import {randomUUID} from 'node:crypto';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

// S27-T3 · CA-087 · R-87 · V-185 (sustituye a V-078 para ortodoncia). Datos SINTÉTICOS.
// Desactiva los aparatos activos del laboratorio de prueba: va en grupo aislado de dev/erp/test-api.mjs.
const TEXTO_L='Aún no hay aparatos de ortodoncia en el catálogo. Quien administra el catálogo puede darlos de alta en Configuración › Catálogo.';
const TEXTO_C='Por ahora el laboratorio no recibe pedidos de ortodoncia.';
let app,http,admin,env,clinCtx;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 // Ningún aparato activo: versión nueva deshabilitada para cada concepto de ortodoncia (sin editar versiones existentes).
 await owner.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  SELECT v.laboratory_id,v.item_id,(SELECT max(x.version)+1 FROM catalog_item_versions x WHERE (x.laboratory_id,x.item_id)=(v.laboratory_id,v.item_id)),v.display_name,v.unit,v.details_schema_version,v.synthetic,false,v.concept_class,v.search_key,v.charge_unit,v.material_mode,v.restoration_kind,v.business_days
  FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.category='ortodoncia' AND v.enabled`,[config.labId]);
 await owner.query(`UPDATE catalog_items i SET current_version=(SELECT max(version) FROM catalog_item_versions v WHERE (v.laboratory_id,v.item_id)=(i.laboratory_id,i.id)) WHERE i.laboratory_id=$1 AND i.category='ortodoncia'`,[config.labId]);
 // Contexto de clínica para el texto [C].
 clinCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,clinCtx,USERS.admin,env.customer_id]);
 for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,clinCtx,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id])).rows[0]?.revision??'0';
 const pol=await http.post(admin,`/api/v1/captura/clientes/${env.customer_id}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],
  budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política S27T3 SINTÉTICA'});
 assert.equal(pol.status,200,JSON.stringify(pol.body));
});
after(async()=>{await app?.close();await owner.end();});
const ordenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const trabajoOrtodoncia=async()=>{
 const base=await conceptoSonda(env,definicionSonda({display_name:'Base S27T3 SINTÉTICA'}),{prices:{unico:'100.00'}});
 return {...trabajoSonda(base,lineaSonda(base,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]})),selected_type:'ortodoncia',catalog_item_id:null,catalog_item_version:null,lines:[]};
};

test('V-185 [L]: ortodoncia sin aparatos activos responde 409 CONFIGURACION_PENDIENTE con el texto de laboratorio y no guarda',async()=>{
 const work=await trabajoOrtodoncia(),antes=await ordenes();
 const r=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[work]));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');assert.equal(r.body.message,TEXTO_L);
 assert.equal(await ordenes(),antes);
});

test('V-185 [C]: desde un contexto de clínica el texto es el de la clínica y no guarda',async()=>{
 const work=await trabajoOrtodoncia(),antes=await ordenes();
 const body={...cuerpoSonda(env,[work]),context_id:clinCtx};
 const r=await http.post(admin,'/api/v1/captura/ordenes',body,{extraHeaders:{'x-order-context':clinCtx}});
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');assert.equal(r.body.message,TEXTO_C);
 assert.equal(await ordenes(),antes);
});
