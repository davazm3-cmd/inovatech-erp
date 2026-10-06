import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
// Deuda D1 · paginación completa de GET /inventario/recepcion/catalogo con códigos de SKU de cualquier
// longitud (skus.code es text sin máximo). PostgreSQL REAL, fixtures propios (prefijo D1<tag>); el
// next_cursor emitido por el servidor se reutiliza SIN modificar, codificado como lo haría un cliente.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const L=config.labId;
const TAG='D1'+randomUUID().slice(0,8);
let app,reader,noPerm,resolverOnly;
const fx={codes:[]};

async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token};
}
const get=async(u,path,params)=>{const r=await app.inject({url:`${path}?${new URLSearchParams(params)}`,headers:{cookie:`innovatech_session=${u.token}`}});return {status:r.statusCode,body:r.body,json:()=>JSON.parse(r.body)};};
const catalog=(u,params)=>get(u,'/api/v1/inventario/recepcion/catalogo',params);
// Recorrido completo reutilizando el cursor emitido tal cual.
async function traverse(u,q,limit,{path='/api/v1/inventario/recepcion/catalogo',key='skus',onPage}={}) {
 const ids=[],pages=[];let cursor=null;
 for(let n=0;n<200;n++) {
  const r=await get(u,path,{q,limit:String(limit),...(cursor?{cursor}:{})});
  pages.push({status:r.status,cursor});
  if(r.status!==200) return {ids,pages,failure:{status:r.status,body:r.json(),cursor}};
  const j=r.json();ids.push(...j[key].map(s=>s.sku_id));cursor=j.next_cursor;
  if(onPage) await onPage(j,n);
  if(!cursor) return {ids,pages};
 }
 throw new Error('demasiadas páginas');
}
const expected=async q=>(await owner.query(`SELECT id,code FROM skus WHERE laboratory_id=$1 AND active AND (code ILIKE $2 OR display_name ILIKE $2) ORDER BY code`,[L,`%${q}%`])).rows;
const pad=(prefix,len,fill)=>{let s=prefix,i=0;while(s.length<len) s+=fill[i++%fill.length];return s;};
async function sku(code) {const id=randomUUID();await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture D1 · SINTÉTICO','g',true)",[L,id,code]);return {id,code};}

before(async()=>{
 app=await createApp(config);
 reader=await makeUser('LECTOR CATÁLOGO '+TAG,[['inventario.leer','laboratorio']]);
 noPerm=await makeUser('SIN INVENTARIO '+TAG,[['ordenes.crear','solicitante_vinculado']]);
 resolverOnly=await makeUser('SOLO RESOLVER '+TAG,[['inventario.resolver','laboratorio']]);
 // Orden controlado por el segmento numérico; los especiales quedan en las posiciones 6–9.
 const specs=[];
 for(let n=0;n<16;n++) {
  const base=`${TAG}-${String(n).padStart(2,'0')}-`;
  specs.push(n===6?pad(base,60,['x']):n===7?pad(base,61,['y']):n===8?pad(base,100,['z']):n===9?pad(base,100,['ñ','€','&','?','#','%','+',' ','/','"','\\','漢']):base+'corto');
 }
 for(const code of specs) fx.codes.push(await sku(code));
});
after(async()=>{await app?.close();await owner.end();});

test('D1-M el modelo no limita la longitud del código de SKU',async()=>{
 const col=(await owner.query("SELECT data_type,character_maximum_length FROM information_schema.columns WHERE table_name='skus' AND column_name='code'")).rows[0];
 assert.deepEqual(col,{data_type:'text',character_maximum_length:null});
 const lens=fx.codes.slice(6,10).map(s=>[s.code.length,Buffer.byteLength(s.code)]);
 console.log('D1 longitudes (caracteres, bytes UTF-8) de los especiales:',JSON.stringify(lens));
 assert.deepEqual(lens.map(x=>x[0]),[60,61,100,100]);
});

test('D1-A/B/C/D frontera de página en códigos de 60, 61, 100 y multibyte/escapables: recorrido completo con el cursor emitido, igual a PostgreSQL',async()=>{
 const all=await expected(TAG);
 assert.deepEqual(all.map(r=>r.id),fx.codes.map(s=>s.id),'orden real de la consulta');
 const results={};
 for(const k of [6,7,8,9]) {
  const t=await traverse(reader,TAG,k+1);
  results[fx.codes[k].code.length+(k===9?'-multibyte':'')]=t.failure?{status:t.failure.status,code:t.failure.body.code,pagina:t.pages.length}:{paginas:t.pages.length,filas:t.ids.length};
  assert.equal(t.failure,undefined,`frontera en el código ${k} (${fx.codes[k].code.length} caracteres): ${JSON.stringify(t.failure)}`);
  assert.deepEqual(t.ids,all.map(r=>r.id),'mismos IDs y orden que PostgreSQL');
  assert.equal(new Set(t.ids).size,t.ids.length,'sin duplicados');
 }
 console.log('D1 fronteras',JSON.stringify(results));
});

test('D1-E primera página, intermedia, última y catálogo vacío',async()=>{
 const t=await traverse(reader,TAG,5);
 assert.equal(t.failure,undefined,JSON.stringify(t.failure));
 assert.deepEqual(t.pages.map(p=>p.cursor===null),[true,false,false,false],'4 páginas: primera sin cursor');
 const last=await catalog(reader,{q:TAG,limit:'5',cursor:t.pages[3].cursor});assert.equal(last.json().next_cursor,null);assert.equal(last.json().skus.length,1);
 const empty=await catalog(reader,{q:'NO-EXISTE-'+TAG,limit:'5'});assert.equal(empty.status,200);assert.deepEqual([empty.json().skus,empty.json().next_cursor],[[],null]);
});

test('D1-F cursores truncados, malformados, excesivos, de formato anterior o de un SKU inexistente: error controlado, nunca 500',async()=>{
 const first=(await catalog(reader,{q:TAG,limit:'8'})).json();const cursor=first.next_cursor;assert.ok(cursor);
 const decoded=JSON.parse(Buffer.from(cursor,'base64url').toString());
 const foreign=Buffer.from(JSON.stringify([randomUUID(),...decoded.slice(1)])).toString('base64url');
 const cases={truncado:cursor.slice(0,-5),malformado:'@@@',json_ajeno:Buffer.from('{"a":1}').toString('base64url'),excesivo:'A'.repeat(401),
  formato_anterior:fx.codes[7].code,sku_inexistente:foreign};
 const out={};
 for(const [name,value] of Object.entries(cases)) {const r=await catalog(reader,{q:TAG,limit:'8',cursor:value});out[name]=[r.status,r.json().code];assert.equal(r.status,400,`${name}: ${r.body}`);}
 console.log('D1 cursores inválidos',JSON.stringify(out));
});

test('D1-G cursor usado con otro filtro: CURSOR_INCOMPATIBLE, sin mezclar resultados',async()=>{
 const other=await sku(`${TAG}-OTRO-filtro`);
 const cursor=(await catalog(reader,{q:TAG,limit:'3'})).json().next_cursor;
 const r=await catalog(reader,{q:`${TAG}-OTRO`,limit:'3',cursor});
 assert.deepEqual([r.status,r.json().code],[400,'CURSOR_INCOMPATIBLE']);
 const alone=(await catalog(reader,{q:`${TAG}-OTRO`,limit:'3'})).json();assert.deepEqual(alone.skus.map(s=>s.sku_id),[other.id]);
});

test('D1-H permisos: sin inventario.leer ni recibir 403; resolver solo no accede a recepción',async()=>{
 assert.equal((await catalog(noPerm,{q:TAG})).status,403);
 assert.equal((await catalog(resolverOnly,{q:TAG})).status,403);
 assert.equal((await catalog(reader,{q:TAG})).status,200);
});

test('D1-I catálogo de SKU de cuarentena (misma consulta compartida) sin regresión en las mismas fronteras',async()=>{
 const all=(await expected(TAG)).map(r=>r.id);
 for(const k of [6,7,8,9]) {
  const t=await traverse(resolverOnly,TAG,k+1,{path:'/api/v1/inventario/resoluciones/skus',key:'items'});
  assert.equal(t.failure,undefined,JSON.stringify(t.failure));assert.deepEqual(t.ids,all);
 }
});

test('D1-K inserciones entre páginas: solo las garantías del orden por código (sin fotografía estable)',async()=>{
 // Tras la 1.ª página (posición en el código 04), se insertan un SKU ANTES y otro DESPUÉS de la posición.
 const beforePos=`${TAG}-03-zz-insertado`,afterPos=`${TAG}-12-zz-insertado`;let inserted={};
 const t=await traverse(reader,TAG,5,{onPage:async(j,n)=>{if(n===0){inserted.before=await sku(beforePos);inserted.after=await sku(afterPos);}}});
 assert.equal(t.failure,undefined,JSON.stringify(t.failure));
 assert.equal(new Set(t.ids).size,t.ids.length,'sin duplicados');
 assert.ok(!t.ids.includes(inserted.before.id),'lo insertado antes de la posición no aparece al continuar');
 assert.ok(t.ids.includes(inserted.after.id),'lo insertado después de la posición aparece al continuar');
 for(const s of fx.codes) assert.ok(t.ids.includes(s.id),'ningún elemento preexistente omitido');
});
