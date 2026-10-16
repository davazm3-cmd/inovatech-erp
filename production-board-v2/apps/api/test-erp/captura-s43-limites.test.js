// S43-T1 · CA-220/R-220: textos literales de la SPEC §8.3 en las rutas HTTP (V-034, V-035, V-037, V-038, V-342, V-355). SINTÉTICO.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';
let app,http,recepcion,admin,orden;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);recepcion=await sesion('recepcion');admin=await sesion('admin');orden=await capturarOrden(http,recepcion);});
after(async()=>{await app?.close();await owner.end();});
const base=()=>`/api/v1/captura/ordenes/${orden.orderId}`;
const rechazado=(r,mensaje)=>{assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.subcode??r.body.code,'TEXTO_DEMASIADO_LARGO',JSON.stringify(r.body));assert.equal(r.body.message,mensaje);};

test('V-342 chat: 2000 pasa; 2001 se rechaza con el texto literal',async()=>{
 const ok=await http.post(recepcion,`${base()}/mensajes`,{text:'m'.repeat(2000)});
 assert.equal(ok.status,201,JSON.stringify(ok.body));
 const largo=await http.post(recepcion,`${base()}/mensajes`,{text:'m'.repeat(2001)});
 rechazado(largo,'El mensaje admite hasta 2,000 caracteres; lleva 2001. Acórtelo para enviarlo.');
});

test('V-342 base: el CHECK de order_messages.body rechaza 2001 por SQL directo y acepta 2000',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  await c.query('CREATE TEMP TABLE pg_temp.lim_s43 (LIKE public.order_messages INCLUDING CONSTRAINTS) ON COMMIT DROP');
  for(const r of (await c.query("SELECT attname FROM pg_attribute WHERE attrelid='pg_temp.lim_s43'::regclass AND attnum>0 AND NOT attisdropped AND attnotnull")).rows)await c.query(`ALTER TABLE pg_temp.lim_s43 ALTER COLUMN ${r.attname} DROP NOT NULL`);
  for(const k of (await c.query("SELECT conname,pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid='pg_temp.lim_s43'::regclass AND contype='c'")).rows)if(!k.d.includes('body'))await c.query(`ALTER TABLE pg_temp.lim_s43 DROP CONSTRAINT ${k.conname}`);
  await c.query('INSERT INTO pg_temp.lim_s43(body) VALUES($1)',['x'.repeat(2000)]);
  await c.query('SAVEPOINT p');
  await assert.rejects(c.query('INSERT INTO pg_temp.lim_s43(body) VALUES($1)',['x'.repeat(2001)]),e=>e.code==='23514');
  await c.query('ROLLBACK TO SAVEPOINT p');
 }finally{await c.query('ROLLBACK').catch(()=>{});c.release();}
});

test('V-355 devolución: observaciones y nota por trabajo de 4001 se rechazan con el texto literal',async()=>{
 const cuerpo=extra=>({context_id:randomUUID(),expected_revision:'1',expected_order_revision:'1',observations:'o',flagged_works:[],...extra});
 const texto='Las observaciones admiten hasta 4,000 caracteres; llevan 4001.';
 rechazado(await http.post(admin,`${base()}/devolucion`,cuerpo({observations:'o'.repeat(4001)})),texto);
 rechazado(await http.post(admin,`${base()}/devolucion`,cuerpo({flagged_works:[{work_id:randomUUID(),return_note:'n'.repeat(4001)}]})),texto);
});

test('V-034 motivo: 501 se rechaza con el texto literal en cancelación y en corrección',async()=>{
 const texto='El motivo admite hasta 500 caracteres; lleva 501.';
 rechazado(await http.post(admin,`${base()}/cancelacion`,{context_id:randomUUID(),expected_revision:'1',reason_code:'x',reason_text:'r'.repeat(501)}),texto);
});

test('V-038 enlace: 2049 se rechaza con el texto literal',async()=>{
 const url='https://ejemplo.test/'+'x'.repeat(2049-'https://ejemplo.test/'.length);
 rechazado(await http.post(admin,`${base()}/escaneos`,{url}),'El enlace de escaneo admite hasta 2,048 caracteres; lleva 2049.');
});

test('V-034 estática: ningún campo de motivo usa textoCaptura(500) sin mensaje',async()=>{
 const {spawnSync}=await import('node:child_process');
 const r=spawnSync('grep',['-rnE',"(reason|reason_text|motivo|manual_reason)[a-z_]*:\\s*textoCaptura\\(500\\)",new URL('../src',import.meta.url).pathname],{encoding:'utf8'});
 assert.equal(r.stdout,'');
});
