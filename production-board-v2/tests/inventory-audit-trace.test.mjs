import assert from 'node:assert/strict';
import test from 'node:test';
import {auditarInventario} from '../apps/api/src/dominio/consistencia-inventario.js';

test('traza opt-in mide cada comprobación sin cambiar la auditoría ni revelar datos',async()=>{
  const lab='id-privado-de-prueba',lineas=[];
  const cliente={async query(sql){
    if(sql.startsWith('SELECT public.health_custody_valid'))return {rows:[{custodia:true,material:true}]};
    if(sql.includes('AS n FROM ('))return {rows:[]};
    if(sql.includes('FULL JOIN m ON'))return sql.startsWith('SELECT count(*)')?{rows:[{total:1}]}:{rows:[{ref:'referencia privada'}]};
    return {rows:[{total:0}]};
  }};
  const anterior=process.env.P7_PHASE_TRACE,info=console.info;
  try {
    delete process.env.P7_PHASE_TRACE;
    const canonica=await auditarInventario(cliente,{labId:lab},{lecturasConcurrentes:false,
      avisos:['SOBRANTE_ENTREGADO','EVENTOS_PENDIENTES']});
    console.info=line=>lineas.push(line);
    process.env.P7_PHASE_TRACE='1';
    const trazada=await auditarInventario(cliente,{labId:lab},{lecturasConcurrentes:false,
      avisos:['SOBRANTE_ENTREGADO','EVENTOS_PENDIENTES']});
    assert.deepEqual(trazada,canonica);
    assert.equal(lineas.length,1);
    assert.equal(lineas[0].includes(lab),false);
    assert.equal(lineas[0].includes('SELECT'),false);
    assert.equal(lineas[0].includes('referencia privada'),false);
    const traza=JSON.parse(lineas[0]);
    assert.equal(traza.event,'p7_inventory_audit_trace');
    assert.equal(traza.projected_material,true);
    assert.equal(traza.projected_custody,true);
    assert.equal(traza.lanes,1);
    assert.ok(traza.validity_query_wall_ms>=0);
    assert.equal(traza.checks.length,trazada.checks.length);
    assert.deepEqual(traza.groups.map(x=>x.code),['LINEA_D20']);
    assert.ok(traza.checks.every(x=>typeof x.code==='string'&&x.elapsed_ms>=0));
    assert.ok(traza.checks.filter(x=>!['TRABAJO_ENTREGADO','CONSUMO_SUPERIOR_SIN_MOTIVO'].includes(x.code))
      .every(x=>x.count_query_wall_ms>=0));
    assert.ok(traza.checks.find(x=>x.code==='SALDO_LIBRO').examples_query_wall_ms>=0);
    assert.ok(traza.checks.every(x=>x.elapsed_ms>=x.count_query_wall_ms||x.count_query_wall_ms===undefined));
    assert.ok(traza.checks.filter(x=>x.count_query_wall_ms!==undefined)
      .every(x=>x.count_queue_wait_ms>=0&&x.count_client_roundtrip_ms>=0));
  } finally {
    console.info=info;
    if(anterior===undefined)delete process.env.P7_PHASE_TRACE;
    else process.env.P7_PHASE_TRACE=anterior;
  }
});

test('fallo de una consulta drena las demás comprobaciones y no contamina la siguiente auditoría',async()=>{
  let fallar=true,restantes=0,cargos=0;
  const cliente={async query(sql){
    if(sql.startsWith('SELECT public.health_custody_valid'))return {rows:[{custodia:true,material:true}]};
    if(sql.includes('inventory_material_charges($1,NULL,NULL)')){
      cargos++;
      if(fallar)throw new Error('fuente sintética fallida');
      return {rows:[{total:0}]};
    }
    restantes++;
    return sql.includes('AS n FROM (')?{rows:[]}:{rows:[{total:0}]};
  }};
  await assert.rejects(auditarInventario(cliente,{labId:'laboratorio-sintético'},
    {avisos:['SOBRANTE_ENTREGADO','EVENTOS_PENDIENTES']}),/fuente sintética fallida/);
  assert.ok(restantes>10,'se esperó a las otras comprobaciones antes de propagar el error');
  assert.equal(cargos,1,'falló la consulta seleccionada');
  fallar=false;
  const resultado=await auditarInventario(cliente,{labId:'laboratorio-sintético'},
    {avisos:['SOBRANTE_ENTREGADO','EVENTOS_PENDIENTES']});
  assert.equal(resultado.ok,true);
  assert.equal(cargos,2,'una siguiente auditoría inicia su propia consulta');
});
