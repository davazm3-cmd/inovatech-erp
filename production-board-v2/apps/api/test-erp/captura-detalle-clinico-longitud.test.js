import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {config,owner,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';
let app,http,admin,env,item;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 item=await conceptoSonda(env,definicionSonda({category:'guardas',display_name:'Guarda texto SINTÉTICA R220',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior'],double_arch:false,coverages:['completa'],roles:[],clinical_fields:['espacio_interoclusal','esquema_oclusal']}));
});
after(async()=>{await app?.close();await owner.end();});
const body=clinical_data=>cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',coverage:'completa',clinical_data}))]);
test('R220 API/DB: guarda conserva 10,000 emojis de nota clínica y rechaza 10,001',async()=>{
 const text='😀'.repeat(10000),accepted=await env.post('/api/v1/captura/ordenes',body({espacio_interoclusal:text}));
 assert.equal(accepted.status,201,JSON.stringify(accepted.body));
 const rows=(await owner.query('SELECT clinical_data FROM work_lines WHERE laboratory_id=$1 AND order_id=$2',[config.labId,accepted.body.order_id])).rows;
 assert.equal(rows.length,1);assert.equal(rows[0].clinical_data.espacio_interoclusal,text);
 const rejected=await env.post('/api/v1/captura/ordenes',body({espacio_interoclusal:'😀'.repeat(10001)}));
 assert.equal(rejected.status,400,JSON.stringify(rejected.body));
});
test('R220 API/DB: opción clínica Otro conserva 100 emojis y rechaza 101',async()=>{
 const other='😀'.repeat(100),accepted=await env.post('/api/v1/captura/ordenes',body({esquema_oclusal:{catalog_key:'guarda_esquemas',code:'otro',other}}));
 assert.equal(accepted.status,201,JSON.stringify(accepted.body));
 const rows=(await owner.query('SELECT clinical_data FROM work_lines WHERE laboratory_id=$1 AND order_id=$2',[config.labId,accepted.body.order_id])).rows;
 assert.equal(rows.length,1);assert.equal(rows[0].clinical_data.esquema_oclusal.other,other);
 const rejected=await env.post('/api/v1/captura/ordenes',body({esquema_oclusal:{catalog_key:'guarda_esquemas',code:'otro',other:'😀'.repeat(101)}}));
 assert.equal(rejected.status,400,JSON.stringify(rejected.body));
});
