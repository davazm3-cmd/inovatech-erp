import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});

const rol=(role,admits_implante=true)=>({role,admits_normal:false,admits_ausente:false,admits_implante});
async function sistemaYConexion(sufijo){
 const sistema='s24t2_sis_'+sufijo,conexion='s24t2_con_'+sufijo;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_sistemas',$3,'Sistema SINTÉTICO','{}'::jsonb)",[config.labId,randomUUID(),sistema]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_conexiones',$3,'Conexión SINTÉTICA',$4::jsonb)",[config.labId,randomUUID(),conexion,JSON.stringify({sistema})]);
 return {sistema,conexion};
}
const estado=(tooth,{sistema,conexion})=>({tooth,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:sistema,implant_connection_catalog:'implante_conexiones',implant_connection_code:conexion});

async function armar(sufijo){
 const datos=await sistemaYConexion(sufijo);
 const corona=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante S24 SINTÉTICA',implant_data_policy:'obligatorio',roles:[rol('unidad')]}),{prices:{unico:'1200.00'}});
 const pilar=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Pilar personalizado S24 SINTÉTICO',concept_class:'extra',charge_unit:'cantidad',implant_data_policy:'obligatorio',roles:[rol('anclaje_componente')]}),{prices:{unico:'450.00'}});
 const l1=lineaSonda(corona,{line_no:1,arch:'inferior',retention:'atornillada_directa',teeth:[{tooth:46,role:'unidad'}]});
 const l2=lineaSonda(pilar,{line_no:2,arch:'inferior',quantity:'1',teeth:[{tooth:46,role:'anclaje_componente'}]});
 const body=cuerpoSonda(env,[{...trabajoSonda(corona,l1),lines:[l1,l2]}],{states:[estado(46,datos)]});
 return {datos,corona,pilar,l1,l2,body};
}

test('CA-070: pilar personalizado cobrado aparte va en otra línea del mismo diente, sin pedir retención, con dos cobros',async()=>{
 const f=await armar('a');
 const r=await env.post('/api/v1/captura/ordenes',f.body);
 assert.equal(r.status,201,JSON.stringify(r.body));
 const dto=await env.dto(r.body.order_id);
 assert.equal(dto.works.length,1,'pilar como segunda línea del MISMO trabajo');
 const lineas=dto.works.flatMap(w=>w.lines);
 assert.equal(lineas.length,2);
 assert.ok(lineas.every(l=>l.teeth.length===1&&l.teeth[0].tooth===46));
 assert.deepEqual(lineas.map(l=>l.teeth[0].role).sort(),['anclaje_componente','unidad']);
 const ancla=lineas.find(l=>l.teeth[0].role==='anclaje_componente'),unidad=lineas.find(l=>l.teeth[0].role==='unidad');
 assert.equal(unidad.retention,'atornillada_directa');
 assert.ok(ancla.retention==null,'la línea de anclaje no pide ni guarda retención');
 const q=await cotizarSonda(env,r.body.order_id);
 assert.equal(q.total,'1650.00');
 const filas=(await owner.query("SELECT display_name,charge_unit,line_kind,tooth_roles,teeth,price_status,line_amount::text AS importe FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_no",[config.labId,r.body.order_id,q.quote_revision])).rows;
 assert.equal(filas.length,2,JSON.stringify(filas));
 assert.ok(filas.every(x=>x.line_kind==='concepto'&&x.price_status==='con_precio'&&x.teeth.length===1&&x.teeth[0]===46));
 const porRol=Object.fromEntries(filas.map(x=>[x.tooth_roles[0],x]));
 assert.equal(porRol.unidad.importe,'1200.00');
 assert.equal(porRol.unidad.charge_unit,'pieza');
 assert.equal(porRol.anclaje_componente.importe,'450.00');
 assert.equal(porRol.anclaje_componente.charge_unit,'cantidad');
});

test('CA-070: el pilar usa el sistema y la conexión del diente; la línea no los guarda ni admite otros',async()=>{
 const f=await armar('b');
 const otro=await sistemaYConexion('b2');
 // la línea de anclaje intenta traer un sistema/conexión propios distintos
 const intento=structuredClone(f.body);
 const lineaAncla=intento.works[0].lines[1];
 lineaAncla.teeth[0]={...lineaAncla.teeth[0],implant_system_catalog:'implante_sistemas',implant_system_code:otro.sistema,implant_connection_catalog:'implante_conexiones',implant_connection_code:otro.conexion};
 const rechazo=await env.post('/api/v1/captura/ordenes',intento);
 assert.equal(rechazo.status,400,JSON.stringify(rechazo.body));
 assert.equal(rechazo.body.code,'DATOS_INVALIDOS');
 assert.deepEqual(rechazo.body.field_errors,[]);
 assert.deepEqual(rechazo.body.work_errors.map(e=>[e.campo,e.codigo,e.trabajo]).sort(),['implant_system_catalog','implant_system_code','implant_connection_catalog','implant_connection_code'].map(k=>['works[0].lines[1].teeth[0].'+k,'CAMPO_NO_PERMITIDO',1]).sort());
 const r=await env.post('/api/v1/captura/ordenes',f.body);
 assert.equal(r.status,201,JSON.stringify(r.body));
 const dto=await env.dto(r.body.order_id);
 const estados=dto.tooth_states;
 const e=estados.find(x=>x.tooth===46);
 assert.equal(e.implant_system_code,f.datos.sistema);
 assert.equal(e.implant_connection_code,f.datos.conexion);
 assert.equal(estados.filter(x=>x.tooth===46).length,1);
 const ancla=dto.works.flatMap(w=>w.lines).find(l=>l.teeth[0].role==='anclaje_componente');
 const diente=ancla.teeth[0];
 assert.ok(!Object.keys({...ancla,...diente}).some(k=>/implant_(system|connection)/.test(k)),'la línea no guarda sistema ni conexión propios');
 const filas=(await owner.query("SELECT implant_system_code,implant_connection_code FROM order_tooth_states WHERE laboratory_id=$1 AND order_id=$2 AND tooth=46",[config.labId,r.body.order_id])).rows;
 assert.deepEqual(filas,[{implant_system_code:f.datos.sistema,implant_connection_code:f.datos.conexion}]);
});
