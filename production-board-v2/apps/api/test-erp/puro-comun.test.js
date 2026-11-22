import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../src/security.js';
import {cursorFor,page,receiptFrom,mapDbError,transition,ID,AT,quantity,positiveQuantity,money,positiveMoney,percent,revision} from '../src/comun.js';
// Utilidades compartidas de los módulos 019+: funciones puras, sin base de datos.

test('cursor ligado a sus filtros: ida y vuelta, otra consulta CURSOR_INCOMPATIBLE y forma inválida 400',()=>{
 const id=randomUUID(),at='2026-10-02 18:00:00.123456+00';
 const a=cursorFor({route:'equipos',q:'horno'}),b=cursorFor({route:'equipos',q:'fresa'});
 const value=a.encode([at,id]);
 assert.match(value,/^[A-Za-z0-9_-]+$/);
 assert.deepEqual(a.decode(value,[AT,ID]),[at,id]);
 assert.equal(a.decode(undefined,[AT,ID]),null);
 assert.throws(()=>b.decode(value,[AT,ID]),e=>e instanceof ApiError&&e.status===400&&e.code==='CURSOR_INCOMPATIBLE');
 assert.throws(()=>a.decode(value,[ID,ID]),e=>e.status===400&&e.code==='DATOS_INVALIDOS');
 assert.throws(()=>a.decode('no-es-json',[AT,ID]),e=>e.status===400&&e.code==='DATOS_INVALIDOS');
 assert.throws(()=>a.decode(Buffer.from(JSON.stringify([1,2,3])).toString('base64url'),[AT,ID]),e=>e.code==='DATOS_INVALIDOS');
 // Filtros nulos o ausentes no cambian la huella.
 assert.deepEqual(cursorFor({route:'equipos',q:'horno',sede:null}).decode(value,[AT,ID]),[at,id]);
});

test('page: limit+1 filas producen next_cursor desde la última visible y retiran claves internas',()=>{
 const codec=cursorFor({route:'x'});
 const rows=[{id:'a',k:'1'},{id:'b',k:'2'},{id:'c',k:'3'}];
 const p=page(rows,2,codec,r=>[r.k],['k']);
 assert.deepEqual(p.items,[{id:'a'},{id:'b'}]);
 assert.deepEqual(codec.decode(p.next_cursor,[/^\d$/]),['2']);
 assert.equal(page(rows,3,codec,r=>[r.k]).next_cursor,null);
});

test('receiptFrom: proyección cerrada, rechazos reducidos y resultado ilegible sin reenviar JSON',()=>{
 const receipt=receiptFrom({operation_id:z.string(),equipment_id:z.string(),lines:z.array(z.object({id:z.string(),quantity:z.string()}))});
 assert.deepEqual(receipt({operation_id:'k',equipment_id:'e',secret:'x',lines:[{id:'1',quantity:'2.0000',extra:true}]}),{operation_id:'k',equipment_id:'e',lines:[{id:'1',quantity:'2.0000'}]});
 assert.deepEqual(receipt({code:'NO_AUTORIZADO',message:'m',operation_id:'k',detalle:'interno'}),{code:'NO_AUTORIZADO',message:'m',operation_id:'k'});
 assert.equal(receipt({operation_id:7}).code,'RESULTADO_ILEGIBLE');
});

test('mapDbError: restricción conocida → rechazo de negocio; desconocida sigue técnica',()=>{
 const map={equipment_code_key:[409,'CODIGO_DUPLICADO','el código ya existe'],'23514':[422,'DATOS_INVALIDOS','restricción de dominio']};
 const known=mapDbError(Object.assign(new Error('dup'),{code:'23505',constraint:'equipment_code_key'}),map);
 assert.ok(known instanceof ApiError);assert.equal(known.status,409);assert.equal(known.code,'CODIGO_DUPLICADO');assert.match(known.message,/^CODIGO_DUPLICADO: /);
 assert.equal(mapDbError(Object.assign(new Error('chk'),{code:'23514',constraint:'otra'}),map).code,'DATOS_INVALIDOS');
 const unknown=Object.assign(new Error('fk'),{code:'23503',constraint:'x'});
 assert.equal(mapDbError(unknown,map),unknown);
});

test('mapDbError conserva rechazo de dominio y detalles aunque el código esté en el mapa SQL',()=>{
 const error=new ApiError(409,'ACEPTACION_INCOMPLETA','Faltan compromisos.');
 error.acceptance_errors=[{code:'COMPROMISOS_INCOMPLETOS',message:'Fija la fecha de cada trabajo.'}];
 assert.equal(mapDbError(error,{ACEPTACION_INCOMPLETA:[409,'ACEPTACION_INCOMPLETA','Error SQL']}),error);
 assert.deepEqual(error.acceptance_errors,[{code:'COMPROMISOS_INCOMPLETOS',message:'Fija la fecha de cada trabajo.'}]);
});

test('transition: solo transiciones declaradas',()=>{
 const map={abierta:['en_proceso','cancelada'],en_proceso:['cerrada']};
 assert.doesNotThrow(()=>transition(map,'abierta','en_proceso'));
 assert.throws(()=>transition(map,'cerrada','abierta'),e=>e.status===409&&e.code==='TRANSICION_INVALIDA');
 assert.throws(()=>transition(map,'abierta','cerrada','ESTADO_INVALIDO'),e=>e.code==='ESTADO_INVALIDO');
});

test('formatos de texto numérico: sin signo, exponente ni redondeo implícito',()=>{
 for(const ok of ['0','1','12.5','9999999999.9999']) assert.ok(quantity.safeParse(ok).success,ok);
 for(const bad of ['-1','1e3','01','1.23456','12345678901',' 1','1.']) assert.ok(!quantity.safeParse(bad).success,bad);
 assert.ok(!positiveQuantity.safeParse('0.0000').success);assert.ok(positiveQuantity.safeParse('0.0001').success);
 for(const ok of ['0','320','1450.50','999999999999.9999']) assert.ok(money.safeParse(ok).success,ok);
 for(const bad of ['-5','1,000','1e2','1000000000000']) assert.ok(!money.safeParse(bad).success,bad);
 assert.ok(!positiveMoney.safeParse('0.00').success);
 for(const ok of ['0','16','100','99.9999','100.0000']) assert.ok(percent.safeParse(ok).success,ok);
 for(const bad of ['101','100.01','-1','1000']) assert.ok(!percent.safeParse(bad).success,bad);
 assert.ok(revision.safeParse('0').success);assert.ok(!revision.safeParse('01').success);
});
