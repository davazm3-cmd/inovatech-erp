import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

// Formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22). Datos SINTÉTICOS.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});

const CAMPOS=['guia_color','dimension_cervical','altura_pilar','diametro_pilar','altura_gingival','angulacion_pilar','manchas_blancas','caracterizacion_cervical','envia_fotos','requiere_diseno_digital','diseno_digital_folio','envio_en_ruta'];
const VALIDOS={guia_color:'Vita 3D',dimension_cervical:'Cuello ancho SINTÉTICO',altura_pilar:'4.5',diametro_pilar:'5',altura_gingival:'2.25',angulacion_pilar:17,manchas_blancas:true,caracterizacion_cervical:false,envia_fotos:true,requiere_diseno_digital:true,diseno_digital_folio:'DD-SINT-1',envio_en_ruta:false};
const roles=[{role:'unidad',admits_normal:false,admits_ausente:false,admits_implante:true}];
const concepto=(fields,patch={})=>conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante SINTÉTICA '+fields.length,implant_data_policy:'aviso',clinical_fields:fields,roles,...patch}));
const cuerpo=(item,patch={})=>{const b=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'inferior',retention:'cemento_atornillada',teeth:[{tooth:35,role:'unidad'}],...patch}))],{states:[{tooth:35,state:'implante'}]});return b;};
const crear=(item,patch)=>env.post('/api/v1/captura/ordenes',cuerpo(item,patch));

test('S3: el concepto que pide los campos del formato guarda una captura válida con retención cemento-atornillada',async()=>{
 const item=await concepto(CAMPOS);
 const r=await crear(item,{clinical_data:VALIDOS});
 assert.equal(r.status,201,JSON.stringify(r.body));
 const linea=(await env.dto(r.body.order_id)).works[0].lines[0];
 assert.equal(linea.retention,'cemento_atornillada');
 assert.deepEqual(linea.clinical_data,VALIDOS);
});

test('S3: valores inválidos dan 422 DETALLE_CLINICO_INVALIDO y no crean la orden',async()=>{
 const item=await concepto(CAMPOS);
 const n=async()=>(await owner.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 const antes=await n();
 for(const malo of [{angulacion_pilar:20},{altura_pilar:'-1'},{altura_pilar:'0'},{diametro_pilar:'1.234'},{guia_color:'Otra'},{dimension_cervical:''},{envia_fotos:'si'},{diseno_digital_folio:'x'.repeat(101)}]){
  const r=await crear(item,{clinical_data:{...VALIDOS,...malo}});
  assert.equal(r.status,422,JSON.stringify(malo)+JSON.stringify(r.body));
  assert.equal(r.body.code,'DETALLE_CLINICO_INVALIDO',JSON.stringify(malo)+JSON.stringify(r.body));
 }
 assert.equal(await n(),antes);
});

test('S3: un campo del formato que el concepto no pide se rechaza',async()=>{
 const item=await concepto(['guia_color']);
 const ok=await crear(item,{clinical_data:{guia_color:'Chromascop'}});
 assert.equal(ok.status,201,JSON.stringify(ok.body));
 const r=await crear(item,{clinical_data:{guia_color:'Vita',altura_pilar:'4'}});
 assert.equal(r.status,422,JSON.stringify(r.body));
 assert.equal(r.body.code,'DETALLE_CLINICO_INVALIDO');
});

test('S3: ningún concepto de fábrica pide los campos del formato y los CHECK los admiten',async()=>{
 const pedidos=(await owner.query(`SELECT count(*)::int AS n FROM catalog_item_versions WHERE laboratory_id=$1 AND synthetic=false AND clinical_fields && $2::text[]`,[config.labId,CAMPOS])).rows[0].n;
 assert.equal(pedidos,0);
 const defs=(await owner.query(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE contype='c' AND conrelid IN('public.catalog_item_versions'::regclass,'public.work_lines'::regclass)`)).rows.map(r=>r.d).join('\n');
 assert.match(defs,/cemento_atornillada/);
 for(const c of CAMPOS)assert.ok(defs.includes(c),c);
});
