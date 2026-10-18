import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,admin;
before(async()=>{app=await nuevaApp();http=cliente(app);admin=await sesion('admin');});
after(async()=>{await app.close();await owner.end();});

test('Diferencias y Consumo conservan el resultado canónico si falta la prueba de validez D20',async()=>{
  const paths=['/api/v1/inventario/diferencias?limit=500','/api/v1/inventario/consumo-up'];
  const expected=[];
  for(const path of paths){const r=await http.get(admin,path);assert.equal(r.status,200,JSON.stringify(r.body));expected.push(r.body);}
  const state=(await owner.query('SELECT * FROM health_material_state WHERE laboratory_id=$1',[config.labId])).rows[0];
  assert.ok(state);
  try{
    await owner.query('DELETE FROM health_material_state WHERE laboratory_id=$1',[config.labId]);
    assert.equal((await owner.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,false);
    for(let i=0;i<paths.length;i++){const r=await http.get(admin,paths[i]);assert.equal(r.status,200,JSON.stringify(r.body));assert.deepEqual(r.body,expected[i]);}
  }finally{
    await owner.query('SELECT health_material_rebuild()');
  }
  assert.equal((await owner.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,true);
});
