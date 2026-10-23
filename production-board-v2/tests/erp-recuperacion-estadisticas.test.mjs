import test from 'node:test';
import assert from 'node:assert/strict';
import {analizarRestaurado} from '../dev/erp/archivos/analizar-restaurado.mjs';

const config={environment:'desarrollo',db:{database:'innovatech_erp_local_test_rec_123456abcdef'}};
function fixture({owner='innovatech_owner',marker='entorno-prueba',failure=null,rollbackFailure=null}={}) {
  const sql=[],events=[];
  const client={query:async text=>{
    sql.push(text);
    if(text.startsWith('SELECT current_user'))return {rows:[{owner,database:config.db.database,marker}]};
    if(text==='SHOW statement_timeout')return {rows:[{statement_timeout:'10s'}]};
    if(text==='ANALYZE'&&failure)throw failure;
    if(text==='ROLLBACK'&&rollbackFailure)throw rollbackFailure;
    return {rows:[]};
  }};
  return {client,sql,events,options:{informar:event=>events.push(event)}};
}
test('estadísticas del destino usan plazo local y se confirman antes de las lecturas',async()=>{
  const f=fixture(),result=await analizarRestaurado(f.client,config,f.options);
  assert.deepEqual(f.sql.slice(1),['SHOW statement_timeout','BEGIN',"SET LOCAL statement_timeout='120s'",'ANALYZE','COMMIT','SHOW statement_timeout']);
  assert.equal(result.stage,'restored_statistics');assert.equal(result.administrative_limit_ms,120000);
  assert.equal(f.events.length,1);assert.ok(result.elapsed_ms>=0);
  assert.equal(result.runtime_timeout,'10s');
  assert.ok(!f.sql.some(text=>/UPDATE|set_config|fingerprint/.test(text)),'No recertificar ni alterar el plazo de sesión');
});
test('timeout de ANALYZE revierte y conserva error, sin declarar estadísticas listas',async()=>{
  const failure=Object.assign(new Error('timeout'),{code:'57014'}),f=fixture({failure});
  await assert.rejects(analizarRestaurado(f.client,config,f.options),error=>error===failure);
  assert.equal(f.sql.at(-1),'ROLLBACK');assert.ok(!f.sql.includes('COMMIT'));assert.deepEqual(f.events,[]);
});
test('error de cierre no sustituye el fallo administrativo original',async()=>{
  const failure=Object.assign(new Error('timeout'),{code:'57014'}),f=fixture({failure,rollbackFailure:Object.assign(new Error('closed'),{code:'08006'})});
  await assert.rejects(analizarRestaurado(f.client,config,f.options),error=>error===failure&&error.rollback_error==='08006');
  assert.deepEqual(f.events,[]);
});
test('no analizar base de trabajo ni ambiente real',async()=>{
  for(const cfg of [{...config,environment:'produccion'},{...config,db:{database:'innovatech_erp_local'}}]) {
    const f=fixture();await assert.rejects(analizarRestaurado(f.client,cfg,f.options));assert.deepEqual(f.sql,[]);
  }
});
test('dueño o marcador ajeno rechaza antes de BEGIN',async()=>{
  for(const change of [{owner:'innovatech_api'},{marker:'foreign'}]) {
    const f=fixture(change);await assert.rejects(analizarRestaurado(f.client,config,f.options));
    assert.equal(f.sql.length,1);assert.ok(!f.sql.includes('ANALYZE'));
  }
});
