import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,readFile,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApp} from '../src/app.js';
import {owner,config,sesion,cliente,capturarOrden} from './helpers.js';

// Proveedor «disco» real (decisión de David, 2026-10-22): carpeta temporal del arnés, sin adaptador inyectado.
let dir,app,http,legacyApp,legacyHttp,recepcion;
const bytes=Buffer.from('%PDF-1.4 Contenido sintético en disco\n');
const MiB=1048576;
const subir=(client,orderId,payload,nombre='disco.pdf')=>client.raw(recepcion,{method:'POST',
 url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:orderId,nombre,visibilidad:'interna'})}`,
 payload,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
before(async()=>{
 dir=await mkdtemp(path.join(tmpdir(),'erp-disco-api-'));
 app=await createApp({...config,almacenamientoArchivos:{provider:'disco',target:'disco-ensayo',dir}});http=cliente(app);
 // Una aplicación sin almacenamiento externo (bytea) sirve de lector del archivo anterior.
 legacyApp=await createApp(config);legacyHttp=cliente(legacyApp);
 recepcion=await sesion('recepcion');
});
after(async()=>{await app.close();await legacyApp.close();await owner.end();await rm(dir,{recursive:true,force:true});});
test('un archivo de orden queda en disco y en attachment_objects, no en attachment_contents, y se descarga idéntico',async()=>{
 const order=await capturarOrden(http,recepcion,{patient:'Archivo en disco · SINTÉTICO'});
 const r=await subir(http,order.orderId,bytes);assert.equal(r.status,201,JSON.stringify(r.body));
 const id=r.body.attachment_id;
 const obj=(await owner.query('SELECT storage_target,object_key,byte_size,sha256 FROM attachment_objects WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id])).rows;
 assert.equal(obj.length,1);assert.equal(obj[0].storage_target,'disco-ensayo');
 assert.equal((await owner.query('SELECT 1 FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id])).rowCount,0);
 const file=path.join(dir,obj[0].object_key);assert.equal((await stat(file)).size,bytes.length);assert.deepEqual(await readFile(file),bytes);
 const down=await http.get(recepcion,`/api/v1/archivos/${id}/contenido`);assert.equal(down.status,200);assert.equal(down.body,bytes.toString());
 // Alterado en disco: integridad, nunca bytes ajenos.
 await writeFile(file,Buffer.alloc(bytes.length,0x41));
 const bad=await http.get(recepcion,`/api/v1/archivos/${id}/contenido`);assert.equal(bad.status,503);assert.equal(bad.body.code,'INTEGRIDAD_ARCHIVO');
});
test('un archivo anterior en bytea se sigue descargando con el proveedor disco activo',async()=>{
 const order=await capturarOrden(legacyHttp,recepcion,{patient:'Archivo bytea previo · SINTÉTICO'});
 const r=await subir(legacyHttp,order.orderId,bytes,'previo.pdf');assert.equal(r.status,201,JSON.stringify(r.body));
 assert.equal((await owner.query('SELECT 1 FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,r.body.attachment_id])).rowCount,1);
 const down=await http.get(recepcion,`/api/v1/archivos/${r.body.attachment_id}/contenido`);assert.equal(down.status,200);assert.equal(down.body,bytes.toString());
});
test('70 MiB entra en disco y 70 MiB más un byte da 413',async()=>{
 const order=await capturarOrden(http,recepcion,{patient:'Tope de 70 MiB en disco · SINTÉTICO'});
 const stl=n=>{const b=Buffer.alloc(n,0x20);b.write('solid escaneo sintetico\n');return b;};
 const ok=await subir(http,order.orderId,stl(70*MiB),'tope.stl');assert.equal(ok.status,201,JSON.stringify(ok.body));
 const obj=(await owner.query('SELECT object_key,byte_size FROM attachment_objects WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,ok.body.attachment_id])).rows[0];
 assert.equal(obj.byte_size,String(70*MiB));assert.equal((await stat(path.join(dir,obj.object_key))).size,70*MiB);
 const big=await subir(http,order.orderId,stl(70*MiB+1),'tope-mas-uno.stl');
 assert.deepEqual([big.status,big.body.code],[413,'ARCHIVO_DEMASIADO_GRANDE']);
});
