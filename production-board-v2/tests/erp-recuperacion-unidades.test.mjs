import test from 'node:test';
import assert from 'node:assert/strict';
import {verificarFallbackUnidadesRestauradas} from '../dev/erp/archivos/verificar-unidades-fallback.mjs';
const config={environment:'desarrollo',labId:'lab',db:{database:'innovatech_erp_local_test_rec_123456abcdef'}};
const manifest={migrations:[{name:'101_unidades_marcas_fuente.sql'}],sources:{orders:'3'}};
function fixture({valid=false,fingerprint='a'.repeat(32),sources=manifest.sources,rows=[{unit_id:'unidad',quantity:'2'}],actual=rows,presence=true,logState=true,reuse=false}={}) {
 const sql=[],seen=new WeakSet();
 const client={query:async(text)=>{sql.push(text);
  if(typeof text==='object')return {rows:[]};
  if(text.includes("to_regclass('public.unit_changes')"))return {rows:[{log:presence,state:presence,fingerprint:presence,valid:presence}]};
  if(text.includes('current_user AS owner'))return {rows:[{owner:'innovatech_owner',database:config.db.database,marker:'entorno-prueba'}]};
  if(text==='SELECT id,environment FROM laboratory_context')return {rows:[{id:config.labId,environment:config.environment}]};
  if(text.includes(' AS log_state_complete'))return {rows:[{log_state_complete:logState}]};
  if(text.includes('public.unit_change_fingerprint()'))return {rows:[{valid,fingerprint,previous:'stale'}]};
  if(text.includes(' AS previous'))return {rows:[{valid,previous:'stale'}]};
  if(text.startsWith('SELECT public.unit_change_valid()'))return {rows:[{valid}]};
  if(/^(UPDATE|INSERT|DELETE|TRUNCATE)/.test(text))throw new Error('La verificación no escribe estado');
  return {rows:[]};
 }};
 const options={contar:async()=>sources,leerRaw:async(c,cfg)=>{
  const result=await c.query('SELECT public.unit_change_state AS disponible');
  if(result.rows[0]?.disponible===false)return rows;
  if(!reuse||!seen.has(cfg)){seen.add(cfg);await c.query({name:'produccion-lista-unidades'});}
  return actual;
 }};
 return {client,sql,options};
}
test('huella stale conserva estado y verifica RAW canónico con caché deshabilitada',async()=>{
 const f=fixture();assert.deepEqual(await verificarFallbackUnidadesRestauradas(f.client,config,manifest,f.options),{required:true,valid:false,raw_rows:1,canonical_equal:true,cache_disabled:true,automatic_recertification:false});
 assert.ok(f.sql.includes('COMMIT'));assert.equal(f.sql.filter(x=>typeof x==='object').length,2);
});
test('fallback no usa un hash no nulo como certificado ni renueva estado',async()=>{
 const f=fixture({fingerprint:null});assert.equal((await verificarFallbackUnidadesRestauradas(f.client,config,manifest,f.options)).automatic_recertification,false);
  assert.ok(!f.sql.some(x=>typeof x==='string'&&x.includes('public.unit_change_fingerprint() AS fingerprint')));
});
test('log incompleto, fuentes discordantes o guarda inesperadamente válida abortan',async()=>{
 for(const options of [{logState:false},{sources:{orders:'2'}},{valid:true}]){
  const f=fixture(options);await assert.rejects(verificarFallbackUnidadesRestauradas(f.client,config,manifest,f.options));
  assert.equal(f.sql.at(-1),'ROLLBACK');assert.ok(!f.sql.includes('COMMIT'));
 }
});
test('RAW distinto del canónico o reuso de certificado stale abortan',async()=>{
 for(const options of [{actual:[{unit_id:'unidad',quantity:'3'}]},{reuse:true}]){
  const f=fixture(options);await assert.rejects(verificarFallbackUnidadesRestauradas(f.client,config,manifest,f.options));
  assert.equal(f.sql.at(-1),'ROLLBACK');assert.ok(!f.sql.includes('COMMIT'));
 }
});
test('error canónico conserva su causa y no reintenta',async()=>{
 const f=fixture(),error=Object.assign(new Error('plazo canónico'),{code:'57014'});let attempts=0;
 await assert.rejects(verificarFallbackUnidadesRestauradas(f.client,config,manifest,{...f.options,leerRaw:async()=>{attempts++;throw error;}}),e=>e===error);
 assert.equal(attempts,1);assert.equal(f.sql.at(-1),'ROLLBACK');
});
test('fuente parcial/destino ajeno fallan antes de BEGIN y pre101 sigue compatible',async()=>{
 const f=fixture({presence:false});await assert.rejects(verificarFallbackUnidadesRestauradas(f.client,config,manifest,f.options),/incompleta/);
 assert.ok(!f.sql.some(x=>typeof x==='string'&&x.startsWith('BEGIN')));
 assert.deepEqual(await verificarFallbackUnidadesRestauradas(f.client,config,{...manifest,migrations:[]},f.options),{required:false});
 const foreign=fixture();await assert.rejects(verificarFallbackUnidadesRestauradas(foreign.client,{...config,db:{database:'base_real'}},manifest,foreign.options));
 assert.ok(!foreign.sql.some(x=>typeof x==='string'&&x.startsWith('BEGIN')));
});
