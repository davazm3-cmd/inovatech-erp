// S2-B R9 (respuesta 9 del cuestionario, David 2026-10-22): marca y conexión de implante como «lista que crece».
// Quien captura (ordenes.crear) da de alta en el momento; la clínica del portal no; no hay edición ni baja. Datos SINTÉTICOS.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,portal;
const ruta='/api/v1/captura/implante-catalogo';
const sufijo=randomUUID().slice(0,8);
before(async()=>{
  await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'ordenes.crear','laboratorio') ON CONFLICT DO NOTHING",[randomUUID(),config.labId,USERS.admin]);
  app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
});
after(async()=>{if(app)await app.close();await owner.end();});
const alta=(s,body,key)=>http.post(s,ruta,body,key?{key}:{});
test('R9 alta de un sistema: 201, versión 1 con actor y operación, bitácora',async()=>{
  const label=`Sistema SINTÉTICO ${sufijo}`;
  const r=await alta(admin,{catalog:'implante_sistemas',label});assert.equal(r.status,201,JSON.stringify(r.body));
  assert.equal(r.body.revision,'1');assert.ok(r.body.item_code);
  const fila=(await owner.query("SELECT label,active FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='implante_sistemas' AND id=$2",[config.labId,r.body.item_id])).rows[0];
  assert.deepEqual(fila,{label,active:true});
  const v=(await owner.query('SELECT actor_id,operation_id FROM tech_catalog_versions WHERE laboratory_id=$1 AND item_id=$2',[config.labId,r.body.item_id])).rows;
  assert.equal(v.length,1);assert.equal(v[0].actor_id,USERS.admin);assert.equal(v[0].operation_id,r.body.operation_id);
  const a=(await owner.query("SELECT count(*)::int n FROM audit_entries WHERE laboratory_id=$1 AND action='catalogo_alta_en_captura' AND entity_id=$2",[config.labId,r.body.item_id])).rows[0];
  assert.equal(a.n,1);
});
test('R9 duplicado da 409; conexión con sistema vigente da 201',async()=>{
  const label=`Sistema SINTÉTICO B ${sufijo}`;
  const s=await alta(admin,{catalog:'implante_sistemas',label});assert.equal(s.status,201,JSON.stringify(s.body));
  const d=await alta(admin,{catalog:'implante_sistemas',label:label.toUpperCase()});assert.equal(d.status,409,JSON.stringify(d.body));
  const c=await alta(admin,{catalog:'implante_conexiones',label:`Conexión SINTÉTICA ${sufijo}`,attributes:{sistema:s.body.item_code}});
  assert.equal(c.status,201,JSON.stringify(c.body));
});
test('R9 conexión con sistema inexistente, atributos desconocidos, catálogo ajeno y etiqueta vacía se rechazan',async()=>{
  const malo=await alta(admin,{catalog:'implante_conexiones',label:`Conexión huérfana ${sufijo}`,attributes:{sistema:'no-existe-'+sufijo}});assert.equal(malo.status,422,JSON.stringify(malo.body));
  const attrs=await alta(admin,{catalog:'implante_sistemas',label:`Sistema attrs ${sufijo}`,attributes:{inventado:1}});assert.equal(attrs.status,400,JSON.stringify(attrs.body));
  const otro=await alta(admin,{catalog:'elementos_enviados',label:`Otro ${sufijo}`});assert.equal(otro.status,400,JSON.stringify(otro.body));
  const vacio=await alta(admin,{catalog:'implante_sistemas',label:'   '});assert.equal(vacio.status,400,JSON.stringify(vacio.body));
});
test('R9 la clínica del portal no puede dar de alta (403) y no deja fila',async()=>{
  const r=await alta(portal,{catalog:'implante_sistemas',label:`Sistema portal ${sufijo}`});assert.equal(r.status,403,JSON.stringify(r.body));
  const n=(await owner.query("SELECT count(*)::int n FROM tech_catalog_items WHERE laboratory_id=$1 AND label=$2",[config.labId,`Sistema portal ${sufijo}`])).rows[0].n;assert.equal(n,0);
});
test('R9 sin ruta de edición ni baja desde Captura',async()=>{
  for(const method of['PUT','PATCH','DELETE']){const r=await http.raw(admin,{method,url:ruta,payload:{}});assert.ok([404,405].includes(r.status),method+' '+r.status);}
});
