import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,sesion,nuevaApp,cliente,config,USERS} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';

// S34-T2 · CA-229 (código y texto literal de la SPEC): V-305, V-306, V-314.
// Toca configuración global `clientes.independientes` (permitir_independientes): se captura y restaura en finally.
// V-317 (customer-access.js) no se cubre aquí: exige un contexto de portal de independiente armado a mano.
const lab=config.labId;
let app,http,admin,recepcion;
before(async()=>{app=await nuevaApp();http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');});
after(async()=>{await app.close();await owner.end();});
const politica=(cambios={})=>({who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:'0',reason:'Prueba S34 SINTÉTICA',...cambios});

test('V-305: políticas en una cuenta que no es clínica → 422 SOLO_CLINICA con el nombre del cliente',async()=>{
 const ind=(await owner.query("SELECT id,display_name FROM customers WHERE laboratory_id=$1 AND kind='independent_dentist' LIMIT 1",[lab])).rows[0];
 const r=await http.post(admin,`/api/v1/captura/clientes/${ind.id}/politicas`,politica());
 assert.equal(r.status,422,JSON.stringify(r.body));
 assert.equal(r.body.code,'SOLO_CLINICA');
 assert.equal(r.body.message,`${ind.display_name} es un dentista independiente: no lleva políticas del portal ni personal. Si trabaja con personal, dé de alta una clínica.`);
});

test('V-306: quitar «Órdenes» → 422 OPCION_NO_DISPONIBLE con el texto literal',async()=>{
 const clinica=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' LIMIT 1",[lab])).rows[0];
 for(const visibility of [['estado_cuenta'],[]]){
  const r=await http.post(admin,`/api/v1/captura/clientes/${clinica.id}/politicas`,politica({visibility}));
  assert.equal(r.status,422,JSON.stringify(r.body));
  assert.equal(r.body.code,'OPCION_NO_DISPONIBLE');
  assert.equal(r.body.message,'Esta opción no se ofrece: cada usuario de la clínica ve las órdenes que alcanza.');
 }
});

test('V-314: alta de independiente con permitir_independientes apagada → 422 OPCION_NO_DISPONIBLE',async()=>{
 const snapshot=await capturarConfiguracion(owner,lab,['clientes.independientes']);
 assert.equal(snapshot.length,1);
 try{
  const cfg=(await http.get(admin,'/api/v1/configuracion/ajustes/clientes.independientes')).body;
  const off=await http.post(admin,'/api/v1/configuracion/ajustes/clientes.independientes',{expected_revision:cfg.revision,payload:{...cfg.payload,permitir_independientes:false},reason:'Prueba S34 SINTÉTICA'});
  assert.equal(off.status,200,JSON.stringify(off.body));
  const texto='Este laboratorio no da de alta dentistas independientes como clientes. Da de alta una clínica o cambia la configuración de Clientes.';
  const sufijo=Date.now().toString(36);
  const conCuenta=await http.post(recepcion,'/api/v1/dentistas/doctores',{nombre:`Dra. S34 ${sufijo} · SINTÉTICA`,codigo:`S34-${sufijo}`,especialidad:'implantologia',telefono:null,email:null,canal:null,segmento:null,clinicas:[],cuenta_independiente:{nombre:`Consultorio S34 ${sufijo}`,estado:'activo'}});
  assert.equal(conCuenta.status,422,JSON.stringify(conCuenta.body));
  assert.equal(conCuenta.body.code,'OPCION_NO_DISPONIBLE');
  assert.equal(conCuenta.body.message,texto);
  const sinClinica=await http.post(recepcion,'/api/v1/dentistas/doctores',{nombre:`Dra. S34b ${sufijo} · SINTÉTICA`,codigo:`S34B-${sufijo}`,especialidad:'implantologia',telefono:null,email:null,canal:null,segmento:null,clinicas:[],cuenta_independiente:null});
  assert.equal(sinClinica.status,422,JSON.stringify(sinClinica.body));
  assert.equal(sinClinica.body.code,'OPCION_NO_DISPONIBLE');
 }finally{await restaurarConfiguracion(owner,lab,admin.user,snapshot);}
});

test('«Independiente» del alta rápida: las referencias dicen si la configuración lo admite (permitir_independientes y estado inicial «activo»)',async()=>{
 const snapshot=await capturarConfiguracion(owner,lab,['clientes.independientes','clientes.transiciones']);
 assert.equal(snapshot.length,2);
 const contexto=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND capture_duty='reception' AND customer_id IS NULL AND active LIMIT 1",[lab,USERS.recepcion])).rows[0]?.id;
 assert.ok(contexto,'contexto de recepción global SINTÉTICO');
 const leer=async()=>(await http.raw(recepcion,{url:`/api/v1/captura/referencias?context_id=${contexto}`,headers:{'x-order-context':contexto}})).body.independientes_permitidos;
 const ajustar=async(ambito,cambio)=>{const cfg=(await http.get(admin,`/api/v1/configuracion/ajustes/${ambito}`)).body;
  const r=await http.post(admin,`/api/v1/configuracion/ajustes/${ambito}`,{expected_revision:cfg.revision,payload:{...cfg.payload,...cambio},reason:'Prueba SINTÉTICA'});assert.equal(r.status,200,JSON.stringify(r.body));return cfg.payload;};
 try{
  assert.equal(await leer(),true,'de fábrica se admiten');
  const previo=await ajustar('clientes.independientes',{permitir_independientes:false});assert.equal(await leer(),false);
  await ajustar('clientes.independientes',{permitir_independientes:previo.permitir_independientes});assert.equal(await leer(),true);
  await ajustar('clientes.transiciones',{estados_iniciales:['prospecto']});assert.equal(await leer(),false,'sin «activo» entre los estados iniciales');
 }finally{await restaurarConfiguracion(owner,lab,admin.user,snapshot);}
});
