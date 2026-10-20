import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

// Decisión de David (2026-10-19, reemplaza DEC-CAP-87 para la fecha deseada): la fecha deseada de la orden y la de cada
// trabajo admiten una hora opcional; sin fecha no hay hora. La fecha compromiso sigue siendo solo fecha.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});

test('Hora deseada: opcional en la orden y en cada trabajo, siempre con su fecha',async()=>{
 const item=await conceptoSonda(env,definicionSonda());
 const trabajo=dientes=>trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:dientes.map(tooth=>({tooth,role:'unidad'}))}));

 const sinFecha=cuerpoSonda(env,[trabajo([11])]);sinFecha.header.requested_due_time='10:00';
 const rechazada=await env.post('/api/v1/captura/ordenes',sinFecha);
 assert.equal(rechazada.status,400,'la hora sin fecha no existe');

 const malFormato=cuerpoSonda(env,[trabajo([11])]);malFormato.header.requested_due_date='2030-01-15';malFormato.header.requested_due_time='25:00';
 assert.equal((await env.post('/api/v1/captura/ordenes',malFormato)).status,400,'hora fuera de 00:00–23:59');

 const unico=cuerpoSonda(env,[{...trabajo([11]),requested_due_date:'2030-01-15',requested_due_time:'09:00'}]);
 const v329=await env.post('/api/v1/captura/ordenes',unico);
 assert.equal(v329.status,400,'con un solo trabajo la fecha y la hora son las de la orden (V-329)');
 assert.equal(v329.body.code,'CAMPO_NO_PERMITIDO');

 const body=cuerpoSonda(env,[trabajo([11]),{...trabajo([21]),requested_due_date:'2030-01-20',requested_due_time:'16:45'},{...trabajo([22]),requested_due_date:'2030-01-21'}]);
 body.header.requested_due_date='2030-01-15';body.header.requested_due_time='14:30';
 const saved=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(saved.status,201,JSON.stringify(saved.body));
 let dto=await env.dto(saved.body.order_id);
 assert.deepEqual([dto.header.requested_due_date,dto.header.requested_due_time],['2030-01-15','14:30']);
 assert.deepEqual(dto.works.map(w=>[w.requested_due_date,w.requested_due_time]),[[null,null],['2030-01-20','16:45'],['2030-01-21',null]]);

 const next=structuredClone(body);next.expected_revision=dto.revision;next.reason='Edición SINTÉTICA de hora';
 next.works.forEach((w,i)=>{w.work_id=saved.body.works[i].work_id;});
 delete next.header.requested_due_time;
 const editada=await env.post(`/api/v1/captura/ordenes/${saved.body.order_id}`,next);
 assert.equal(editada.status,200,JSON.stringify(editada.body));
 dto=await env.dto(saved.body.order_id);
 assert.deepEqual([dto.header.requested_due_date,dto.header.requested_due_time],['2030-01-15',null],'quitar la hora deja solo la fecha');

 const fila=(await owner.query('SELECT requested_due_time::text AS t FROM work_versions v JOIN works w ON(w.laboratory_id,w.id,w.work_revision)=(v.laboratory_id,v.work_id,v.work_revision) WHERE w.id=$1',[saved.body.works[1].work_id])).rows[0];
 assert.equal(fila.t,'16:45:00','la hora se guarda sin segundos ni zona');
});
