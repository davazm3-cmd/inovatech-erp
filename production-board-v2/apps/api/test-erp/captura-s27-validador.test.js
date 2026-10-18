import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{nuevaApp,cliente,sesion,owner,config}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
// S27-T1: V-173, V-177, V-182 y V-183 por la API (V-178 en captura-ca085-extras-guarda). Datos de ejemplo del arnés.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(body,codigo)=>{const antes=await nOrdenes(),r=await env.post('/api/v1/captura/ordenes',body);assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,codigo,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'no debe crear orden');return r;};
const guardaDef=patch=>definicionSonda({category:'guardas',display_name:'Guarda S27 SINTÉTICA',charge_unit:'aparato',material_mode:'no_aplica',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,roles:[],...patch});

test('V-173: el 36 en una guarda superior es DIENTE_DE_OTRA_ARCADA con el texto de la SPEC',async()=>{
 const g=await conceptoSonda(env,guardaDef({}),{prices:{unico:'500.00'}});
 const r=await rechazar(cuerpoSonda(env,[trabajoSonda(g,lineaSonda(g,{arch:'superior',quantity:'1',teeth:[{tooth:36}]}))]),'DIENTE_DE_OTRA_ARCADA');
 assert.equal(r.body.message,'El diente 36 es inferior y esta guarda es superior. Quítelo o páselo a una guarda de esa arcada.');
});
test('V-177: varias coberturas sin elegir es CAMPO_OBLIGATORIO; elegida, se guarda',async()=>{
 const g=await conceptoSonda(env,guardaDef({display_name:'Guarda cobertura S27 SINTÉTICA',coverages:['completa','parcial_anterior']}),{prices:{unico:'500.00'}});
 const r=await rechazar(cuerpoSonda(env,[trabajoSonda(g,lineaSonda(g,{arch:'superior',quantity:'1'}))]),'CAMPO_OBLIGATORIO');
 assert.equal(r.body.message,'Elija la cobertura de la guarda: completa, parcial anterior.');
 const ok=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajoSonda(g,lineaSonda(g,{arch:'superior',quantity:'1',coverage:'parcial_anterior'}))]));assert.equal(ok.status,201,JSON.stringify(ok.body));
});
test('V-182: servicio por arcada sin arcada es ARCADA_REQUERIDA al guardar',async()=>{
 const s=await conceptoSonda(env,definicionSonda({category:'servicios',service_group:'digital',display_name:'Modelo impreso S27 SINTÉTICO',charge_unit:'arcada',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}),{prices:{unico:'350.00'}});
 const r=await rechazar(cuerpoSonda(env,[trabajoSonda(s,lineaSonda(s,{}))]),'ARCADA_REQUERIDA');
 assert.equal(r.body.message,'Elija las arcadas de «Modelo impreso S27 SINTÉTICO»: se cobra por arcada.');
});
test('V-183: servicio por pieza sin dientes es TRABAJO_SIN_DIENTES al guardar',async()=>{
 const s=await conceptoSonda(env,definicionSonda({category:'servicios',service_group:'digital',display_name:'Diseño por pieza S27 SINTÉTICO',charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'no_aplica'}),{prices:{unico:'200.00'}});
 const r=await rechazar(cuerpoSonda(env,[trabajoSonda(s,lineaSonda(s,{teeth:[]}))]),'TRABAJO_SIN_DIENTES');
 assert.equal(r.body.message,'Marque los dientes de «Diseño por pieza S27 SINTÉTICO»: se cobra por pieza.');
});
