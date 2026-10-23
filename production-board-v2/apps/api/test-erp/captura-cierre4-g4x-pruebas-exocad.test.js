import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
// Cierre 4 · decisión 32a. Registro de las dos pruebas piloto de exocad. Todo SINTÉTICO. La tabla es append-only: la prueba exige una base sin pruebas previas.
const lab=config.labId,URL='/api/v1/captura/exocad/pruebas';let app,http,admin,otro,archivo;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');otro=await sesion('tecnico');
 const op=randomUUID();await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'subirArchivo','SINTETICO-PRUEBAS-EXOCAD','confirmed',200,'{}')",[lab,USERS.admin,op]);
 archivo=randomUUID();await owner.query("INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,uploaded_by,operation_id)VALUES($1,$2,'laboratorio',$1,'Prueba exocad SINTÉTICA.pdf','application/pdf',1,repeat('b',64),'interna',$3,$4)",[lab,archivo,USERS.admin,op]);});
after(async()=>{await app?.close();await owner.end();});
const registrar=(s,kind,result,attachment=archivo)=>http.post(s,URL,{test_kind:kind,result,reason:`Prueba ${kind} SINTÉTICA`,attachment_id:attachment});
const estado=async()=>{const r=await http.get(admin,URL);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};

test('CA-157 (R-157): sin pruebas registradas, las estructuras no están liberadas y nada viene sembrado',async()=>{
 const e=await estado();assert.equal(e.released,false);assert.deepEqual(e.history,[],'la prueba exige una base sin pruebas exocad previas');assert.equal(e.tests.apertura_dentaldb,null);assert.equal(e.tests.puente_posterior,null);
});
test('registrar exige configuracion.gestionar: 403 sin permiso y no escribe',async()=>{
 const r=await registrar(otro,'apertura_dentaldb','aprobada');assert.equal(r.status,403,JSON.stringify(r.body));
 assert.equal((await owner.query('SELECT count(*)::int n FROM exocad_pilot_tests WHERE laboratory_id=$1',[lab])).rows[0].n,0);
});
test('un archivo inexistente responde 422 ARCHIVO_NO_ENCONTRADO',async()=>{
 const r=await registrar(admin,'apertura_dentaldb','aprobada',randomUUID());assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'ARCHIVO_NO_ENCONTRADO');
});
test('0, 1 y 2 aprobadas: con las dos aprobadas siguen retenidas hasta programar la regla de conectores (decisión 30 a); una fallida posterior las desaprueba; cada registro audita',async()=>{
 let r=await registrar(admin,'apertura_dentaldb','aprobada');assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.released,false);assert.equal((await estado()).released,false);
 r=await registrar(admin,'puente_posterior','fallida');assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.released,false);
 r=await registrar(admin,'puente_posterior','aprobada');assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.released,false,'decisión 30 a: sin la regla de conectores no se liberan');
 let e=await estado();assert.equal(e.tests_approved,true);assert.equal(e.connector_rule_ready,false);assert.equal(e.released,false);assert.equal(e.history.length,3);assert.equal(e.tests.puente_posterior.result,'aprobada');
 r=await registrar(admin,'apertura_dentaldb','fallida');assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.released,false);e=await estado();assert.equal(e.released,false);assert.equal(e.tests_approved,false);
 const a=(await owner.query("SELECT actor_id,data->>'test_kind' kind,data->>'result' result FROM audit_entries WHERE laboratory_id=$1 AND action='prueba_exocad_piloto' ORDER BY id",[lab])).rows;
 assert.equal(a.length,4);assert.ok(a.every(x=>x.actor_id===USERS.admin));
});
test('el historial es append-only: ni el dueño de la API puede modificar ni borrar una prueba',async()=>{
 await assert.rejects(()=>owner.query('UPDATE exocad_pilot_tests SET result=$2 WHERE laboratory_id=$1',[lab,'aprobada']));
 await assert.rejects(()=>owner.query('DELETE FROM exocad_pilot_tests WHERE laboratory_id=$1',[lab]));
});
