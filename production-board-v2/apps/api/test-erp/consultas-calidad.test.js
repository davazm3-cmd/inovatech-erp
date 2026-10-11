import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
let app, http, admin, otro, sinPermiso;
const ok = (r, status=200) => {assert.equal(r.status,status,JSON.stringify(r.body)); return r.body;};
before(async () => {
  await exigirBaseDePrueba(owner,config.db.database);
  app=await nuevaApp(); http=cliente(app); admin=await sesion('admin'); otro=await sesion('calidad'); sinPermiso=await sesion('recepcion');
  // Más de 500 registros con el mismo instante: prueba el desempate y el recorte heredado.
  await owner.query(`INSERT INTO nonconformities(laboratory_id,id,unit_id,order_id,severity,description,station_id,detected_by,operation_id,created_at)
    SELECT b.laboratory_id,gen_random_uuid(),b.unit_id,b.order_id,'menor','Ácida 400 · SINTÉTICO',b.station_id,b.detected_by,b.operation_id,
      transaction_timestamp()-interval '400 days' FROM (SELECT * FROM nonconformities WHERE laboratory_id=$1 LIMIT 1) b CROSS JOIN generate_series(1,505)`,[config.labId]);
  await owner.query(`INSERT INTO reworks(laboratory_id,id,unit_id,order_id,origin,reason,station_id,status,created_by,operation_id,created_at)
    SELECT b.laboratory_id,gen_random_uuid(),b.unit_id,b.order_id,'inspeccion','Ácida 400 · SINTÉTICO',b.station_id,'pendiente',b.created_by,b.operation_id,
      transaction_timestamp()-interval '400 days' FROM (SELECT * FROM reworks WHERE laboratory_id=$1 LIMIT 1) b CROSS JOIN generate_series(1,505)`,[config.labId]);
});
after(async()=>{await app?.close(); await owner.end();});
for (const [resource,table] of [['no-conformidades','nonconformities'],['retrabajos','reworks']]) {
  const path='/api/v1/calidad/'+resource;
  const create=async(filters={})=>ok(await http.post(admin,path+'/consultas',filters),201);
  const read=(cut,cursor=null,who=admin)=>http.get(who,`${path}?consulta_id=${cut.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`);
  test(resource+': recorre más de 500, incluye antiguas, totales globales y orden estable',async()=>{
    const expected=(await owner.query(`SELECT id FROM ${table} WHERE laboratory_id=$1 ORDER BY created_at DESC,id`,[config.labId])).rows.map(r=>r.id);
    assert.ok(expected.length>500);
    const legacy=ok(await http.get(admin,path));assert.equal(legacy.items.length,500);assert.equal(legacy.truncated,true);assert.equal(legacy.consulta_path,path+'/consultas');
    const cut=await create(); const ids=[]; let cursor=null;
    do {const p=ok(await read(cut,cursor)); assert.equal(p.total,expected.length); assert.ok(p.items.length<=50);
      ids.push(...p.items.map(r=>r.id)); cursor=p.next_cursor;
    } while(cursor);
    assert.deepEqual(ids,expected); assert.equal(new Set(ids).size,ids.length);
    const filtered=ok(await read(await create({q:'acida 400'}))); assert.equal(filtered.total,505);
    assert.equal(filtered.pendientes,ok(await read(cut)).pendientes);
  });
  test(resource+': dueño, permisos, expiración y cursor incompatible',async()=>{
    const cut=await create(); const first=ok(await read(cut));
    assert.equal((await read(cut,null,otro)).status,404);
    assert.equal((await http.post(sinPermiso,path+'/consultas',{})).status,403);
    const other=await create({q:'acida 400'}); assert.equal((await read(other,first.next_cursor)).status,400);
    await owner.query("UPDATE read_queries SET created_at=now()-interval '10 minutes',expires_at=now()-interval '1 minute' WHERE laboratory_id=$1 AND id=$2",[config.labId,cut.consulta_id]);
    assert.equal((await read(cut)).body.code,'CONSULTA_VENCIDA');
  });
  test(resource+': edición posterior no altera páginas ni totales; una nueva consulta sí la ve',async()=>{
    const cut=await create({q:'acida 400'}); const first=ok(await read(cut));
    const row=first.items[0]; const status=table==='nonconformities'?'en_revision':'en_proceso';
    ok(await http.post(admin,path+'/'+row.id+'/estado',{expected_revision:row.revision,status}));
    assert.deepEqual(ok(await read(cut)),first);
    const current=ok(await read(await create({q:'acida 400'})));
    assert.equal(current.items.find(r=>r.id===row.id)?.status,status);
  });
}
